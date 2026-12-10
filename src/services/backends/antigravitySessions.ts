import type { AntigravityManagedRuntime, AntigravityRuntimeCandidate, AntigravityRuntimeFactory, AntigravityRuntimeLease } from '../../types';
import { ANTIGRAVITY_UNAVAILABLE_REASON } from '../../contracts/cliProfiles';
import { BackendCleanupError } from './base';
import type { AntigravityAdmission } from './antigravityAdmission';

interface Entry {
  fingerprint: string;
  abort: AbortController;
  starting: Promise<AntigravityManagedRuntime>;
  runtime?: AntigravityManagedRuntime;
  closing?: Promise<void>;
  active: boolean;
  token: symbol;
  lastUsed: number;
  draining?: Promise<void>;
  removeAbort?: () => void;
}

/** Lifecycle foundations only: the default factory never starts a native process. */
export class AntigravitySessions {
  private readonly entries = new Map<string, Entry>();
  private readonly failures = new Map<string, Error>();
  private readonly admissions = new Set<AntigravityAdmission>();
  private readonly watched = new WeakSet<AntigravityManagedRuntime>();
  private generation = 0;
  private permanent = false;
  private shutdownDrain: Promise<void> | null = null;
  private shutdownFailed = false;

  constructor(
    private readonly start: AntigravityRuntimeFactory = async () => { throw new Error(ANTIGRAVITY_UNAVAILABLE_REASON); },
    admission?: AntigravityAdmission,
  ) {
    if (admission) this.bindAdmission(admission);
  }

  bindAdmission(admission: AntigravityAdmission): void {
    this.admissions.add(admission);
    if (this.failures.size || this.shutdownFailed) admission.fail();
  }

  private assertPoolAdmission(id: string): void {
    if (this.permanent || this.shutdownDrain || this.shutdownFailed) throw new Error('Antigravity runtime admission is closed');
    if (this.failures.has(id)) throw new Error('Antigravity previous runtime cleanup failed');
    for (const admission of this.admissions) admission.assert();
    if (this.failures.size) {
      throw new BackendCleanupError('Antigravity native cleanup failed; runtime admission is closed until server restart');
    }
  }

  async acquire(id: string, candidate: AntigravityRuntimeCandidate, signal?: AbortSignal): Promise<AntigravityRuntimeLease> {
    this.assertPoolAdmission(id);
    if (signal?.aborted) throw new Error('Antigravity startup cancelled');
    const previous = this.entries.get(id);
    if (previous?.active && !previous.draining) throw new Error('Antigravity conversation is already active');
    const token = Symbol();
    let entry: Entry;
    if (previous && !previous.draining && previous.fingerprint === candidate.fingerprint && previous.runtime && !previous.runtime.isClosed) {
      entry = previous; entry.active = true; entry.token = token;
    } else {
      const generation = this.generation;
      entry = { fingerprint: candidate.fingerprint, abort: new AbortController(), active: true, token,
        lastUsed: Date.now(), starting: Promise.resolve(undefined as unknown as AntigravityManagedRuntime) };
      this.entries.set(id, entry);
      const owned = entry;
      entry.starting = Promise.resolve().then(async () => {
        if (previous) await this.dispose(id, previous);
        if (owned.abort.signal.aborted || generation !== this.generation || this.entries.get(id) !== owned) {
          throw new Error('Antigravity startup cancelled');
        }
        this.assertPoolAdmission(id);
        const runtime = await this.start(candidate, owned.abort.signal, runtime => {
          if (owned.runtime && owned.runtime !== runtime) throw new Error('Antigravity factory changed runtime ownership');
          owned.runtime = runtime;
          this.watchRuntime(id, owned, runtime);
          if (owned.abort.signal.aborted) this.closeRuntime(owned);
        });
        if (owned.runtime && owned.runtime !== runtime) throw new Error('Antigravity factory returned another runtime');
        owned.runtime = runtime;
        this.watchRuntime(id, owned, runtime);
        if (owned.abort.signal.aborted) this.closeRuntime(owned);
        return runtime;
      });
      void entry.starting.catch(() => {});
    }
    const owned = entry;
    if (signal) {
      const cancel = () => { void this.dispose(id, owned).catch(() => {}); };
      signal.addEventListener('abort', cancel, { once: true });
      owned.removeAbort = () => signal.removeEventListener('abort', cancel);
      if (signal.aborted) cancel();
    }
    try {
      const runtime = await owned.starting;
      if (owned.abort.signal.aborted || this.entries.get(id) !== owned || owned.token !== token || runtime.isClosed) {
        throw new Error('Antigravity startup cancelled');
      }
      return Object.freeze({ runtime, release: () => {
        if (this.entries.get(id) !== owned || owned.token !== token || !owned.active || owned.draining) return false;
        owned.removeAbort?.(); owned.removeAbort = undefined;
        owned.active = false; owned.lastUsed = Date.now();
        return true;
      } });
    } catch (error) {
      await this.dispose(id, owned);
      throw error;
    }
  }

  reset(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (entry) return this.dispose(id, entry);
    return this.failures.has(id) ? Promise.reject(new Error('Antigravity previous runtime cleanup failed')) : Promise.resolve();
  }

  async evictIdle(idleMs: number, now = Date.now()): Promise<void> {
    if (!Number.isFinite(idleMs) || idleMs < 0 || !Number.isFinite(now)) throw new Error('Antigravity idle deadline is invalid');
    const drains = [...this.entries].filter(([, entry]) => !entry.active && !entry.draining && now - entry.lastUsed >= idleMs)
      .map(([id, entry]) => this.dispose(id, entry));
    const results = await Promise.allSettled(drains);
    if (results.some(result => result.status === 'rejected')) throw new Error('Antigravity idle cleanup failed');
  }

  /** Reusable shutdown blocks new starts until every owner drains; permanent stays closed. */
  shutdown(permanent = false): Promise<void> {
    this.permanent ||= permanent;
    if (this.shutdownDrain) return this.shutdownDrain;
    this.generation++;
    this.shutdownDrain = Promise.resolve().then(async () => {
      const results = await Promise.allSettled([...this.entries].map(([id, entry]) => this.dispose(id, entry)));
      if (this.failures.size || [...this.admissions].some(item => item.isFailed) || results.some(result => result.status === 'rejected')) {
        this.shutdownFailed = true;
        for (const admission of this.admissions) admission.fail();
        throw new Error('Antigravity shutdown cleanup failed');
      }
    }).finally(() => { if (!this.shutdownFailed) this.shutdownDrain = null; });
    void this.shutdownDrain.catch(() => {});
    return this.shutdownDrain;
  }

  private recordFailure(id: string): void {
    this.failures.set(id, new Error('Antigravity runtime cleanup failed'));
    for (const admission of this.admissions) admission.fail();
  }

  private watchRuntime(id: string, entry: Entry, runtime: AntigravityManagedRuntime): void {
    const closed = runtime.client?.closed;
    if (!closed || this.watched.has(runtime)) return;
    this.watched.add(runtime);
    void closed.then(() => runtime.close()).then(
      () => { if (!entry.active && !entry.draining && this.entries.get(id) === entry) this.entries.delete(id); },
      () => { this.recordFailure(id); },
    );
  }

  private dispose(id: string, entry: Entry): Promise<void> {
    if (entry.draining) return entry.draining;
    entry.draining = Promise.resolve().then(async () => {
      try { await entry.starting; } catch { /* factory failures are not cleanup success; registered ownership still drains */ }
      this.closeRuntime(entry);
      await entry.closing;
    }).then(() => {
      if (this.entries.get(id) === entry) this.entries.delete(id);
    }, () => {
      this.recordFailure(id);
      throw new Error('Antigravity runtime cleanup failed');
    });
    void entry.draining.catch(() => {});
    // Publish the drain before abort listeners can re-enter reset/shutdown.
    entry.removeAbort?.(); entry.removeAbort = undefined;
    entry.abort.abort();
    this.closeRuntime(entry);
    return entry.draining;
  }

  private closeRuntime(entry: Entry): void {
    if (!entry.runtime || entry.closing) return;
    entry.closing = Promise.resolve().then(() => entry.runtime!.close());
    void entry.closing.catch(() => {});
  }
}
