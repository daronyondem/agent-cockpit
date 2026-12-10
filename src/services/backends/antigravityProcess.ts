import { execFile, type ChildProcess } from 'child_process';
import { promisify } from 'util';
import type { AntigravityProcessIdentity, AntigravityProcessInspector } from '../../types';
export type { AntigravityProcessIdentity } from '../../types';

const exec = promisify(execFile);
export const ANTIGRAVITY_PROCESS_SCOPE_ENV = 'AGENT_COCKPIT_ANTIGRAVITY_SCOPE';

/** Raw command/environment text is parsed transiently and never retained. */
export function parseAntigravityProcessTable(text: string, uid: number, token?: string): AntigravityProcessIdentity[] {
  const seen = new Set<number>();
  return text.split('\n').filter(line => line.trim()).flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\d{4})(?:\s+(.*))?$/);
    if (!match) throw new Error('Antigravity process snapshot is invalid');
    const [pid, parent, group, owner] = match.slice(1, 5).map(Number);
    const started = match[6].replace(/\s+/g, ' ');
    if (![pid, parent, group, owner].every(value => Number.isSafeInteger(value) && value >= 0)
      || pid < 1 || group < 1 || seen.has(pid) || !Number.isFinite(Date.parse(`${started} UTC`))) {
      throw new Error('Antigravity process snapshot is invalid');
    }
    seen.add(pid);
    // Preserve UID changes for rejection; such rows never grant signal authority.
    return [{ pid, parent, group, uid: owner, started, zombie: match[5].startsWith('Z'), stopped: match[5].startsWith('T'),
      marked: token !== undefined && (match[7] || '').split(/\s+/).includes(`${ANTIGRAVITY_PROCESS_SCOPE_ENV}=${token}`) }];
  });
}

/** Tracked POSIX ownership only; no universal containment or Windows fallback. */
export class AntigravityProcessScope {
  private readonly identities = new Map<number, AntigravityProcessIdentity>();
  private readonly uid: number;
  private timer?: NodeJS.Timeout;
  private scanning: Promise<AntigravityProcessIdentity[]> | null = null;
  private stopping: Promise<void> | null = null;
  private watchFailure = false;
  private rootStarted: string | null = null;
  private rootInvalid = false;
  private ownershipGap = false;
  private snapshotFailure: 'command' | 'invalid' | 'ownership' | null = null;
  private firstCommandFailure: { code: string; killed: boolean; signal: string | null; stdoutBytes: number } | null = null;
  private nativeFailure: 'snapshot' | 'validation' | 'identity' | null = null;
  private nativeFailureCode: string | null = null;

  /** Sanitized failure category only, never ps command/environment output. */
  get diagnostics() {
    return { snapshotFailure: this.snapshotFailure, firstCommandFailure: this.firstCommandFailure && { ...this.firstCommandFailure }, nativeFailure: this.nativeFailure, nativeFailureCode: this.nativeFailureCode };
  }

  /** Sanitized successful-observation barrier; never grants caller signal authority. */
  hasObserved(pid: number): boolean { return this.identities.has(pid); }

  observedProcesses(): ReadonlyArray<AntigravityProcessIdentity> {
    return [...this.identities.values()].map(identity => ({ ...identity }));
  }

  constructor(private readonly child: Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode'>, private readonly token: string,
    private readonly inspector?: AntigravityProcessInspector) {
    if (!['darwin', 'linux'].includes(process.platform) || !process.getuid) throw new Error('Antigravity process ownership requires POSIX support');
    if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(token)) {
      throw new Error('Antigravity process ownership token is invalid');
    }
    if (child.pid !== undefined && (!Number.isSafeInteger(child.pid) || child.pid <= 1 || child.pid === process.pid)) {
      throw new Error('Antigravity process root is invalid');
    }
    this.uid = process.getuid();
  }

  /** Keep scanning idle owners too; completed prompts do not imply tool exit. */
  watch(): void {
    if (this.timer || this.stopping || !this.child.pid) return;
    const capture = () => { void this.scan(false).catch(() => { this.watchFailure = true; }); };
    capture();
    this.timer = setInterval(capture, 250);
    this.timer.unref();
  }

  /** Native-only admission barrier; cancellation leaves the in-flight capture owned by stop(). */
  async observeRoot(signal?: AbortSignal): Promise<void> {
    if (!this.inspector || !this.child.pid) throw new Error('Antigravity native root observation unavailable');
    const capture = this.scan(false).then(() => {
      const root = this.identities.get(this.child.pid!);
      if (!root || root.zombie || root.group !== root.pid || !root.startMicros || root.realUid !== this.uid
        || this.rootInvalid || this.watchFailure || this.child.exitCode !== null || this.child.signalCode !== null) {
        throw new Error('Antigravity native root observation failed');
      }
    }).catch(() => {
      this.watchFailure = true;
      throw new Error('Antigravity native root observation failed');
    });
    let timer: NodeJS.Timeout | undefined;
    let cancel: (() => void) | undefined;
    try {
      await Promise.race([capture, new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          this.watchFailure = true;
          reject(new Error('Antigravity native root observation timed out'));
        }, 1_000);
        cancel = () => reject(new Error('Antigravity native root observation cancelled'));
        signal?.addEventListener('abort', cancel, { once: true });
        if (signal?.aborted) cancel();
      })]);
    } finally {
      clearTimeout(timer);
      if (cancel) signal?.removeEventListener('abort', cancel);
    }
  }

  /** One drain promise, including failures. A rejection must keep admission closed. */
  stop(force = false): Promise<void> {
    if (this.stopping) return this.stopping;
    clearInterval(this.timer);
    this.stopping = Promise.resolve().then(() => this.terminate(force));
    void this.stopping.catch(() => {});
    return this.stopping;
  }

  private async terminate(force: boolean): Promise<void> {
    if (!this.child.pid) return;
    // A pending ancestry poll cannot stand in for the required ownership snapshot.
    await this.scanning?.catch(() => {});
    let table: AntigravityProcessIdentity[];
    try { table = await this.scan(true); }
    catch {
      await this.emergencyRootStop();
      throw new Error('Antigravity process cleanup could not verify ownership');
    }
    if (force) table = await this.quiesce(table);
    const escalateAt = Date.now() + (force ? 0 : 2_000);
    const deadline = escalateAt + 1_000;
    while (true) {
      const live = this.owned(table).filter(item => !item.zombie);
      if (!live.length) {
        if (this.child.exitCode === null && this.child.signalCode === null) {
          const root = table.find(item => item.pid === this.child.pid);
          if (root && this.rootStarted && root.started !== this.rootStarted) {
            throw new Error('Antigravity process cleanup root identity changed');
          }
          await this.emergencyRootStop();
          throw new Error('Antigravity process cleanup lost its live root');
        }
        if (this.ownershipGap) throw new Error('Antigravity process cleanup ownership changed');
        if (this.watchFailure) throw new Error('Antigravity process cleanup has an unverified observation gap');
        return;
      }
      if (Date.now() >= deadline) throw new Error('Antigravity process cleanup has surviving owned processes');
      const signal: NodeJS.Signals = Date.now() >= escalateAt ? 'SIGKILL' : 'SIGTERM';
      // Repeat for newly discovered children, not only at the escalation boundary.
      try { await this.signal(table, signal, deadline); }
      catch {
        await this.signal(table, 'SIGKILL').catch(() => {});
        throw new Error('Antigravity owned-process termination failed');
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      try { table = await this.scan(true); }
      catch { await this.emergencyRootStop(); throw new Error('Antigravity process cleanup could not verify ownership'); }
    }
  }

  private async quiesce(table: AntigravityProcessIdentity[]): Promise<AntigravityProcessIdentity[]> {
    const deadline = Date.now() + 2_000;
    try {
      while (true) {
        const pending = new Map(this.owned(table).filter(item => !item.zombie).map(item => [item.pid, item]));
        const ordered: AntigravityProcessIdentity[] = [];
        while (pending.size) {
          const parents = [...pending.values()].filter(item => !pending.has(item.parent));
          if (!parents.length) throw new Error('Antigravity process ancestry is invalid');
          for (const identity of parents) { ordered.push(identity); pending.delete(identity.pid); }
        }
        // Freeze parents before interrupting their children or closing native PTYs.
        await this.signal(ordered.filter(item => !item.stopped), 'SIGSTOP', deadline);
        table = await this.scan(true);
        if (Date.now() >= deadline) throw new Error('Antigravity process quiescence timed out');
        if (this.owned(table).every(item => item.zombie || item.stopped === true)) return table;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    } catch {
      // Do not leave already-stopped owners behind, but never certify failed quiescence.
      await this.signal(table, 'SIGKILL').catch(() => {});
      throw new Error('Antigravity process cleanup could not verify quiescence');
    }
  }

  private async emergencyRootStop(): Promise<void> {
    // ChildProcess exit state still owns the live root; no remembered PID/group signal.
    if (this.rootInvalid || this.child.exitCode !== null || this.child.signalCode !== null) return;
    if (this.inspector) {
      const identity = this.identities.get(this.child.pid!);
      if (!identity) throw new Error('Antigravity native root identity unavailable');
      await this.inspector.signal(identity, 'SIGKILL');
      return;
    }
    try { process.kill(this.child.pid!, 'SIGKILL'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw new Error('Antigravity root termination failed');
    }
    // Killing only the root is best effort, never proof that descendants drained.
  }

  private owned(table: AntigravityProcessIdentity[]): AntigravityProcessIdentity[] {
    return table.filter(item => this.sameOwner(item) && this.identities.get(item.pid)?.started === item.started);
  }

  private sameOwner(item: AntigravityProcessIdentity): boolean {
    return item.uid === this.uid && (item.realUid === undefined || item.realUid === this.uid);
  }

  private async signal(table: AntigravityProcessIdentity[], signal: 'SIGSTOP' | 'SIGTERM' | 'SIGKILL', deadline?: number): Promise<void> {
    const live = this.owned(table).filter(item => !item.zombie);
    const send = async (identity: AntigravityProcessIdentity) => {
      if (deadline !== undefined && Date.now() >= deadline) throw new Error('Antigravity signal deadline exceeded');
      try { if (this.inspector) await this.inspector.signal(identity, signal); else process.kill(identity.pid, signal); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw new Error('Antigravity owned-process termination failed');
      }
      if (deadline !== undefined && Date.now() >= deadline) throw new Error('Antigravity signal deadline exceeded');
    };
    // STOP is ancestry ordered. KILL must attempt other identities even if one fails.
    if (signal !== 'SIGKILL') {
      for (const identity of live) await send(identity);
      return;
    }
    let next = 0, failed = false;
    await Promise.all(Array.from({ length: Math.min(4, live.length) }, async () => {
      while (next < live.length) {
        const identity = live[next++];
        try { await send(identity); } catch { failed = true; }
      }
    }));
    if (failed) throw new Error('Antigravity owned-process termination failed');
  }

  private scan(ownership: boolean): Promise<AntigravityProcessIdentity[]> {
    if (this.scanning) return this.scanning;
    const fields = 'pid=,ppid=,pgid=,uid=,stat=,lstart=' + (ownership ? ',command=' : '');
    const args = [...(ownership ? ['eww'] : []), '-U', String(this.uid), '-o', fields];
    const psSnapshot = this.inspector && !ownership ? Promise.resolve([] as AntigravityProcessIdentity[]) : exec('/bin/ps', args, { timeout: 750, maxBuffer: 32 * 1024 * 1024,
      env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC' } }).catch((error: unknown) => {
      const failure = error as { code?: unknown; killed?: unknown; signal?: unknown; stdout?: unknown };
      this.firstCommandFailure ||= { code: typeof failure.code === 'number' ? 'exit' : failure.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'buffer' : failure.code === 'ENOENT' ? 'spawn' : 'unknown',
        killed: failure.killed === true, signal: failure.signal === 'SIGTERM' || failure.signal === 'SIGKILL' ? failure.signal : null,
        stdoutBytes: typeof failure.stdout === 'string' ? Buffer.byteLength(failure.stdout) : Buffer.isBuffer(failure.stdout) ? failure.stdout.length : 0 };
      this.snapshotFailure = 'command'; throw new Error('Antigravity snapshot command failed');
    }).then(({ stdout }) => {
      this.snapshotFailure = 'invalid';
      return parseAntigravityProcessTable(stdout, this.uid, ownership ? this.token : undefined);
    });
    this.scanning = psSnapshot;
    if (this.inspector) {
      // Metadata snapshots avoid ps/environment work while watching; cleanup retains ambiguity detection.
      this.scanning = psSnapshot.then(async markers => {
        let table: AntigravityProcessIdentity[];
        try { table = await this.inspector!.snapshot([...new Set([this.child.pid!, ...this.identities.keys(), ...markers.filter(item => item.marked && !item.zombie).map(item => item.pid)])]); }
        catch (error) {
          if (error instanceof Error) this.nativeFailureCode = error.message.match(/^Antigravity native (?:(?:signal|snapshot) failed \(([2345])\)|metadata read failed \((\d+,\d+)\)(?: (tracked|untracked)-(zombie|live|unavailable))?)$/)?.slice(1).filter(Boolean).join(':') || 'unknown';
          this.nativeFailure = error instanceof Error && error.message === 'Antigravity native snapshot is invalid' ? 'validation'
            : error instanceof Error && error.message === 'Antigravity pinned executable changed' ? 'identity' : 'snapshot';
          throw error;
        }
        for (const marker of markers.filter(item => item.marked && !item.zombie)) {
          const current = table.find(item => item.pid === marker.pid);
          // Explicit helper lookup verifies ESRCH if a marked PID exited between snapshots.
          if (!current) continue;
          current.marked = true;
        }
        return table;
      });
    }
    this.scanning = this.scanning.then(table => {
      this.snapshotFailure = 'ownership';
      // Retire observed absences/mismatches, even if a PID is reused in one second.
      for (const [pid, identity] of this.identities) {
        const current = table.find(item => item.pid === pid && item.started === identity.started);
        if (current && !this.sameOwner(current)) this.ownershipGap = true;
        if (!current || !this.sameOwner(current)) this.identities.delete(pid);
      }
      const root = table.find(item => item.pid === this.child.pid);
      if (root && (!this.sameOwner(root) || this.rootStarted && root.started !== this.rootStarted)) this.rootInvalid = true;
      if (root && !this.rootInvalid && this.child.exitCode === null && this.child.signalCode === null && (!this.rootStarted || this.rootStarted === root.started)) {
        this.rootStarted = root.started;
        this.identities.set(root.pid, root);
        if (root.group !== root.pid) throw new Error('Antigravity root is not detached');
      }
      const owned = new Set(this.owned(table).map(item => item.pid));
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of table) {
          if (owned.has(item.pid)) continue;
          const parent = this.identities.get(item.parent);
          const descendant = owned.has(item.parent) && parent !== undefined && (item.startMicros && parent.startMicros
            ? BigInt(item.startMicros) >= BigInt(parent.startMicros) : Date.parse(`${item.started} UTC`) >= Date.parse(`${parent.started} UTC`));
          if (descendant && this.sameOwner(item) && item.pid > 1 && item.pid !== process.pid) {
            owned.add(item.pid); this.identities.set(item.pid, item); changed = true;
          }
        }
      }
      // ps combines argv/environment; a token match cannot authorize orphan kills.
      if (ownership && table.some(item => item.marked && !item.zombie && !owned.has(item.pid))) {
        throw new Error('Antigravity unverified marked process remains');
      }
      this.snapshotFailure = null;
      return table;
    }).catch(error => {
      if (this.inspector && error instanceof Error && /^Antigravity native (?:(?:signal|snapshot) failed \([2345]\)|metadata read failed \(\d+,\d+\))$/.test(error.message)) throw error;
      throw new Error('Antigravity process enumeration failed');
    }).finally(() => { this.scanning = null; });
    return this.scanning;
  }
}
