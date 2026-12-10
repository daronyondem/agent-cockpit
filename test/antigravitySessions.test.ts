import type { AntigravityManagedRuntime, AntigravityRuntimeCandidate, AntigravityRuntimeFactory } from '../src/types';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { AntigravityAdmission } from '../src/services/backends/antigravityAdmission';
import { BackendCleanupError } from '../src/services/backends/base';

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function runtime(close = async () => {}) {
  const value = { isClosed: false, close: jest.fn(async () => { await close(); value.isClosed = true; }) };
  return value;
}
const candidate = (fingerprint = 'first'): AntigravityRuntimeCandidate => ({ command: '/synthetic', args: [], cwd: '/synthetic', env: {},
  executable: { path: '/synthetic', sha256: 'synthetic', identity: 'synthetic' }, fingerprint, launchPolicy: 'blocked-unverified-update-policy' });
const flush = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };

test('default pool is unavailable with no native factory or automatic fallback', async () => {
  const sessions = new AntigravitySessions();
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('harness is unavailable');
  await sessions.shutdown();
});

test('synchronous reservation rejects duplicate acquisition before the factory starts', async () => {
  const pending = deferred<AntigravityManagedRuntime>(); const start = jest.fn(() => pending.promise);
  const sessions = new AntigravitySessions(start); const first = sessions.acquire('a', candidate());
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('already active');
  const native = runtime(); pending.resolve(native); const lease = await first;
  expect(start).toHaveBeenCalledTimes(1); lease.release(); await sessions.shutdown();
});

test('reuses matching idle runtime with generation-bound release handles', async () => {
  const native = runtime(); const start = jest.fn(async () => native); const sessions = new AntigravitySessions(start);
  const first = await sessions.acquire('a', candidate()); expect(first.release()).toBe(true); expect(first.release()).toBe(false);
  const second = await sessions.acquire('a', candidate()); expect(first.release()).toBe(false);
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('already active');
  expect(second.runtime).toBe(native); expect(second.release()).toBe(true); expect(start).toHaveBeenCalledTimes(1);
  await sessions.shutdown(); expect(native.close).toHaveBeenCalledTimes(1);
});

test('independent conversations/worktrees do not share cached runtimes', async () => {
  const start = jest.fn(async () => runtime()); const sessions = new AntigravitySessions(start);
  const [first, second] = await Promise.all([sessions.acquire('a', candidate()), sessions.acquire('b', { ...candidate(), cwd: '/worktree-b', fingerprint: 'worktree-b' })]);
  expect(first.runtime).not.toBe(second.runtime); first.release(); second.release(); await sessions.shutdown();
});

test('changed fingerprint reserves replacement and awaits previous close before starting it', async () => {
  const drain = deferred<void>(); const old = runtime(() => drain.promise); const next = runtime();
  const start = jest.fn().mockResolvedValueOnce(old).mockResolvedValueOnce(next); const sessions = new AntigravitySessions(start);
  const lease = await sessions.acquire('a', candidate()); lease.release();
  const replacement = sessions.acquire('a', candidate('new')); await flush(); expect(start).toHaveBeenCalledTimes(1);
  await expect(sessions.acquire('a', candidate('third'))).rejects.toThrow('already active');
  drain.resolve(); const second = await replacement; expect(second.runtime).toBe(next); expect(lease.release()).toBe(false);
  second.release(); await sessions.shutdown();
});

test('reset aborts a registered startup owner and waits for late factory completion and cleanup', async () => {
  const pending = deferred<AntigravityManagedRuntime>(); const drain = deferred<void>(); const native = runtime(() => drain.promise);
  let signal!: AbortSignal;
  const start: AntigravityRuntimeFactory = async (_candidate, selected, own) => { signal = selected; own(native); return pending.promise; };
  const sessions = new AntigravitySessions(start); const acquired = sessions.acquire('a', candidate());
  const rejected = expect(acquired).rejects.toThrow('startup cancelled'); await flush();
  const reset = sessions.reset('a'); expect(sessions.reset('a')).toBe(reset); await flush();
  expect(signal.aborted).toBe(true); expect(native.close).toHaveBeenCalledTimes(1);
  pending.resolve(native); drain.resolve(); await reset; await rejected; await sessions.shutdown();
});

test('late registration after cancellation closes the owner before exposing a lease', async () => {
  const pending = deferred<void>(); const native = runtime(); let signal!: AbortSignal;
  const sessions = new AntigravitySessions(async (_candidate, selected, own) => { signal = selected; await pending.promise; own(native); return native; });
  const acquired = sessions.acquire('a', candidate()); const rejected = expect(acquired).rejects.toThrow('startup cancelled'); await flush();
  const reset = sessions.reset('a'); expect(signal.aborted).toBe(true); pending.resolve(); await reset; await rejected;
  expect(native.close).toHaveBeenCalledTimes(1); await sessions.shutdown();
});

test('caller cancellation tears down active lease and stale release cannot clear a replacement', async () => {
  const start = jest.fn(async () => runtime()); const sessions = new AntigravitySessions(start); const abort = new AbortController();
  const first = await sessions.acquire('a', candidate(), abort.signal); abort.abort();
  await sessions.reset('a'); expect(first.release()).toBe(false);
  const next = await sessions.acquire('a', candidate()); expect(first.release()).toBe(false); next.release(); await sessions.shutdown();
});

test('release detaches caller cancellation from idle cached runtime', async () => {
  const native = runtime(); const sessions = new AntigravitySessions(async () => native); const abort = new AbortController();
  const lease = await sessions.acquire('a', candidate(), abort.signal); lease.release(); abort.abort(); await flush();
  expect(native.close).not.toHaveBeenCalled(); await sessions.shutdown();
});

test('pre-aborted caller starts nothing', async () => {
  const start = jest.fn(async () => runtime()); const sessions = new AntigravitySessions(start); const abort = new AbortController(); abort.abort();
  await expect(sessions.acquire('a', candidate(), abort.signal)).rejects.toThrow('startup cancelled'); expect(start).not.toHaveBeenCalled();
});

test('a replacement queued behind reset cannot start if reset again before drain finishes', async () => {
  const drain = deferred<void>(); const old = runtime(() => drain.promise); const start = jest.fn(async () => old);
  const sessions = new AntigravitySessions(start); const lease = await sessions.acquire('a', candidate()); lease.release();
  const first = sessions.reset('a'); const replacement = sessions.acquire('a', candidate('new')); const rejected = expect(replacement).rejects.toThrow('startup cancelled');
  const second = sessions.reset('a'); drain.resolve(); await Promise.all([first, second, rejected]); expect(start).toHaveBeenCalledTimes(1);
});

test('cleanup rejection keeps per-conversation admission blocked without retry, including later shutdown', async () => {
  const native = runtime(async () => { throw new Error('private cleanup details'); }); const start = jest.fn(async () => native);
  const sessions = new AntigravitySessions(start); const lease = await sessions.acquire('a', candidate()); lease.release();
  await expect(sessions.reset('a')).rejects.toThrow('runtime cleanup failed');
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('previous runtime cleanup failed'); expect(start).toHaveBeenCalledTimes(1);
  await expect(sessions.shutdown()).rejects.toThrow('shutdown cleanup failed');
  await expect(sessions.acquire('b', candidate())).rejects.toThrow('admission is closed'); expect(native.close).toHaveBeenCalledTimes(1);
});

test('ordinary startup failure permits explicit retry only after registered owner drains', async () => {
  const native = runtime(); let calls = 0;
  const sessions = new AntigravitySessions(async (_candidate, _signal, own) => { if (!calls++) { own(native); throw new Error('startup failed'); } return runtime(); });
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('startup failed'); expect(native.close).toHaveBeenCalledTimes(1);
  const next = await sessions.acquire('a', candidate()); next.release(); await sessions.shutdown();
});

test('shutdown waits for all owners even if one close rejects early', async () => {
  const drain = deferred<void>(); let count = 0;
  const sessions = new AntigravitySessions(async () => count++ ? runtime(() => drain.promise) : runtime(async () => { throw new Error('private'); }));
  await Promise.all([sessions.acquire('a', candidate()), sessions.acquire('b', candidate())]);
  let settled = false; const shutdown = sessions.shutdown(); const rejected = expect(shutdown).rejects.toThrow('shutdown cleanup failed');
  void shutdown.catch(() => { settled = true; }); await flush(); expect(settled).toBe(false); drain.resolve(); await rejected;
});

test('reusable shutdown rejects admission until draining finishes, then supports a fresh explicit acquisition', async () => {
  const drain = deferred<void>(); const native = runtime(() => drain.promise); const next = runtime();
  const start = jest.fn().mockResolvedValueOnce(native).mockResolvedValueOnce(next); const sessions = new AntigravitySessions(start);
  const lease = await sessions.acquire('a', candidate()); const shutdown = sessions.shutdown(); expect(sessions.shutdown()).toBe(shutdown);
  await expect(sessions.acquire('b', candidate())).rejects.toThrow('admission is closed'); drain.resolve(); await shutdown; expect(lease.release()).toBe(false);
  const fresh = await sessions.acquire('b', candidate()); expect(fresh.runtime).toBe(next);
  fresh.release(); await sessions.shutdown(); expect(start).toHaveBeenCalledTimes(2);
});

test('permanent shutdown can upgrade an in-flight reusable drain and never reopens', async () => {
  const drain = deferred<void>(); const sessions = new AntigravitySessions(async () => runtime(() => drain.promise));
  await sessions.acquire('a', candidate()); const shutdown = sessions.shutdown(); expect(sessions.shutdown(true)).toBe(shutdown);
  drain.resolve(); await shutdown; await expect(sessions.acquire('b', candidate())).rejects.toThrow('admission is closed');
});

test('idle eviction ignores active leases and drains idle owners before reuse', async () => {
  const first = runtime(), second = runtime(); const start = jest.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  const sessions = new AntigravitySessions(start); const lease = await sessions.acquire('a', candidate());
  await sessions.evictIdle(0, Date.now() + 10_000); expect(first.close).not.toHaveBeenCalled();
  lease.release(); await sessions.evictIdle(0, Date.now() + 10_000); expect(first.close).toHaveBeenCalledTimes(1);
  const replacement = await sessions.acquire('a', candidate()); expect(replacement.runtime).toBe(second); replacement.release(); await sessions.shutdown();
});

test.each([-1, NaN, Infinity])('invalid idle limits reject without disposal (%s)', async idle => {
  await expect(new AntigravitySessions().evictIdle(idle)).rejects.toThrow('idle deadline is invalid');
});

test('abort listener reentrant reset observes the same already-published drain', async () => {
  const native = runtime(); let nested: Promise<void> | undefined;
  const sessions = new AntigravitySessions(async (_candidate, signal, own) => {
    own(native); signal.addEventListener('abort', () => { nested = sessions.reset('a'); }); return native;
  });
  await sessions.acquire('a', candidate()); const outer = sessions.reset('a');
  expect(nested).toBe(outer); await outer; expect(native.close).toHaveBeenCalledTimes(1);
});

test('registered owner closes promptly to break startup waiting on native cleanup', async () => {
  const closed = deferred<void>(); const native = runtime(async () => closed.resolve());
  const sessions = new AntigravitySessions(async (_candidate, _signal, own) => { own(native); await closed.promise; return native; });
  const acquired = sessions.acquire('a', candidate()); const rejected = expect(acquired).rejects.toThrow('startup cancelled'); await flush();
  await sessions.reset('a'); await rejected; expect(native.close).toHaveBeenCalledTimes(1);
});

test('failed prior cleanup prevents replacement factory invocation and remains visible in shutdown', async () => {
  const native = runtime(async () => { throw new Error('private'); }); const start = jest.fn(async () => native);
  const sessions = new AntigravitySessions(start); (await sessions.acquire('a', candidate())).release();
  await expect(sessions.acquire('a', candidate('changed'))).rejects.toThrow('runtime cleanup failed');
  expect(start).toHaveBeenCalledTimes(1);
  await expect(sessions.acquire('a', candidate())).rejects.toThrow('previous runtime cleanup failed');
  await expect(sessions.shutdown()).rejects.toThrow('shutdown cleanup failed');
});

test('closed cached runtime is replaced only after its close is awaited', async () => {
  const old = runtime(); const fresh = runtime(); const start = jest.fn().mockResolvedValueOnce(old).mockResolvedValueOnce(fresh);
  const sessions = new AntigravitySessions(start); const first = await sessions.acquire('a', candidate()); first.release(); old.isClosed = true;
  const next = await sessions.acquire('a', candidate()); expect(next.runtime).toBe(fresh); expect(old.close).toHaveBeenCalledTimes(1);
  next.release(); await sessions.shutdown();
});

test('idle cleanup failure remains blocked and shutdown rejects without automatic cleanup retry', async () => {
  const native = runtime(async () => { throw new Error('private'); }); const sessions = new AntigravitySessions(async () => native);
  (await sessions.acquire('a', candidate())).release();
  await expect(sessions.evictIdle(0, Date.now() + 1000)).rejects.toThrow('idle cleanup failed');
  await expect(sessions.reset('a')).rejects.toThrow('runtime cleanup failed'); expect(native.close).toHaveBeenCalledTimes(1);
  await expect(sessions.shutdown()).rejects.toThrow('shutdown cleanup failed');
});

test('shutdown before deferred factory invocation cancels startup without launching', async () => {
  const start = jest.fn(async () => runtime()); const sessions = new AntigravitySessions(start);
  const acquired = sessions.acquire('a', candidate()); const rejected = expect(acquired).rejects.toThrow('startup cancelled');
  await sessions.shutdown(); await rejected; expect(start).not.toHaveBeenCalled();
});

test('shutdown generation drains late owner registration before returning and permits same-pool reuse', async () => {
  const pending = deferred<void>(); const drain = deferred<void>(); const native = runtime(() => drain.promise); let count = 0;
  const sessions = new AntigravitySessions(async (_candidate, _signal, own) => {
    if (count++) return runtime(); await pending.promise; own(native); return native;
  });
  const acquired = sessions.acquire('a', candidate()); const rejected = expect(acquired).rejects.toThrow('startup cancelled'); await flush();
  let finished = false; const shutdown = sessions.shutdown(); void shutdown.then(() => { finished = true; });
  pending.resolve(); await flush(); expect(native.close).toHaveBeenCalledTimes(1); expect(finished).toBe(false);
  drain.resolve(); await shutdown; await rejected;
  (await sessions.acquire('a', candidate())).release(); await sessions.shutdown();
});

test('shutdown cancels replacement awaiting reset drain without starting another factory', async () => {
  const drain = deferred<void>(); const native = runtime(() => drain.promise); const start = jest.fn(async () => native);
  const sessions = new AntigravitySessions(start); (await sessions.acquire('a', candidate())).release();
  const reset = sessions.reset('a'); const replacement = sessions.acquire('a', candidate('changed'));
  const rejected = expect(replacement).rejects.toThrow('startup cancelled'); const shutdown = sessions.shutdown();
  drain.resolve(); await Promise.all([reset, shutdown, rejected]); expect(start).toHaveBeenCalledTimes(1);
});

test('failed cleanup blocks other conversation IDs immediately and propagates to bound admission authorities', async () => {
  const native = runtime(async () => { throw new Error('private'); }); const start = jest.fn(async () => native);
  const sessions = new AntigravitySessions(start);
  (await sessions.acquire('a', candidate())).release();
  await expect(sessions.reset('a')).rejects.toThrow('runtime cleanup failed');
  await expect(sessions.acquire('b', candidate())).rejects.toThrow(BackendCleanupError);
  const lateBound = new AntigravityAdmission();
  sessions.bindAdmission(lateBound);
  expect(lateBound.isFailed).toBe(true);
  expect(start).toHaveBeenCalledTimes(1);
});

test.each(['clean', 'failed'] as const)('spontaneous client.closed on an idle runtime (%s) updates pool state immediately', async mode => {
  const closed = deferred<Error>();
  const native = {
    isClosed: false,
    client: { closed: closed.promise },
    close: jest.fn(async () => {
      native.isClosed = true;
      if (mode === 'failed') throw new Error('private spontaneous failure');
    }),
  };
  const fresh = runtime();
  const admission = new AntigravityAdmission();
  const start = jest.fn().mockResolvedValueOnce(native).mockResolvedValueOnce(fresh);
  const sessions = new AntigravitySessions(start, admission);
  (await sessions.acquire('a', candidate())).release();
  closed.resolve(new Error('idle close'));
  await flush();
  if (mode === 'clean') {
    expect(admission.isFailed).toBe(false);
    const next = await sessions.acquire('a', candidate());
    expect(next.runtime).toBe(fresh);
    next.release();
    await sessions.shutdown();
  } else {
    expect(admission.isFailed).toBe(true);
    await expect(sessions.acquire('b', candidate())).rejects.toThrow('native cleanup failed');
    await expect(sessions.shutdown()).rejects.toThrow('shutdown cleanup failed');
  }
});
