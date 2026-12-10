import { parseAntigravityMacProcesses } from '../src/services/backends/antigravityMacProcess';
import { AntigravityProcessScope } from '../src/services/backends/antigravityProcess';
import type { AntigravityProcessIdentity, AntigravityProcessInspector } from '../src/types';

const uid = process.getuid?.() ?? 501;
const row = (pid: number, start = '1794700000123456', parent = 1): AntigravityProcessIdentity => ({ pid, parent, group: pid,
  uid, realUid: uid, started: start, startMicros: start, zombie: false, marked: false });

test('native metadata preserves exact subsecond start/both UIDs and discards unknown private fields', () => {
  const parsed = parseAntigravityMacProcesses(JSON.stringify({ ...row(100), startMicros: '18446744073709551615', private: 'not-retained' }) + '\n');
  expect(parsed[0].started).toBe('18446744073709551615'); expect(parsed[0].realUid).toBe(uid); expect(JSON.stringify(parsed)).not.toContain('private');
});
test.each([true, false])('native stopped=%s is preserved independently of zombie state', stopped => {
  expect(parseAntigravityMacProcesses(JSON.stringify({ ...row(100), stopped }))[0]).toMatchObject({ stopped, zombie: false });
});
test('older native metadata without stopped remains parseable but does not prove quiescence', () => {
  expect(parseAntigravityMacProcesses(JSON.stringify(row(100)))[0].stopped).not.toBe(true);
});
test.each(['garbage', 'null', '[]', '{}', JSON.stringify({ ...row(100), pid: 0 }), JSON.stringify({ ...row(100), uid: -1 }),
  JSON.stringify({ ...row(100), realUid: undefined }), JSON.stringify({ ...row(100), startMicros: '1.5' }),
  ...[null, 0, 1, 'true', {}, []].map(stopped => JSON.stringify({ ...row(100), stopped })),
  JSON.stringify({ ...row(100), startMicros: '18446744073709551616' }), JSON.stringify(row(100)) + '\n' + JSON.stringify(row(100))])('invalid native metadata fails closed (%#)', text => {
  expect(() => parseAntigravityMacProcesses(text)).toThrow('invalid');
});

describe('injected high-resolution scope', () => {
  const flush = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };
  beforeEach(() => jest.useFakeTimers()); afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); jest.dontMock('child_process'); jest.resetModules(); });
  const token = '12345678-1234-4234-8234-123456789abc';
  function load(exec = jest.fn((_command, _args, _options, callback) => callback(null, { stdout: '' }))) {
    jest.doMock('child_process', () => ({ ...jest.requireActual('child_process'), execFile: exec }));
    let Scope!: typeof AntigravityProcessScope;
    jest.isolateModules(() => { Scope = require('../src/services/backends/antigravityProcess').AntigravityProcessScope; });
    return { Scope, exec };
  }
  test('subsecond root replacement cannot authorize fallback or numeric signalling', async () => {
    const snapshot = jest.fn().mockResolvedValueOnce([row(100)]).mockResolvedValue([row(100, '1794700000123457')]);
    const signal = jest.fn(); const kill = jest.spyOn(process, 'kill');
    const { Scope, exec } = load();
    const scope = new Scope({ pid: 100, exitCode: null, signalCode: null }, token, { snapshot, signal });
    scope.watch(); await flush();
    await jest.advanceTimersByTimeAsync(250);
    expect(scope.observedProcesses()).toEqual([]);
    expect(exec).not.toHaveBeenCalled();
    await expect(scope.stop()).rejects.toThrow('root identity changed');
    expect(signal).not.toHaveBeenCalled(); expect(kill).not.toHaveBeenCalled();
  });
  test.each(['effective', 'real', 'both'])('%s UID change retires tracked identity and retains failed-cleanup ownership barrier', async kind => {
    const changed = { ...row(101, '1794700000123457', 100), uid: kind === 'real' ? uid : uid + 1, realUid: kind === 'effective' ? uid : uid + 1 };
    const snapshot = jest.fn().mockResolvedValueOnce([row(100), row(101, '1794700000123457', 100)]).mockResolvedValue([changed]);
    const signal = jest.fn(); const child = { pid: 100, exitCode: null as number | null, signalCode: null };
    const { Scope } = load(); const scope = new Scope(child, token, { snapshot, signal }); scope.watch(); await flush(); child.exitCode = 1;
    await jest.advanceTimersByTimeAsync(250);
    expect(scope.hasObserved(101)).toBe(false); expect(snapshot.mock.calls.at(-1)[0]).toContain(101); expect(signal).not.toHaveBeenCalled();
    await expect(scope.stop()).rejects.toThrow('ownership changed');
  });
  test('watch metadata failure is latched and never invokes unchecked emergency root kill', async () => {
    const snapshot = jest.fn().mockRejectedValue(new Error('private native metadata'));
    const signal = jest.fn(); const kill = jest.spyOn(process, 'kill');
    const inspector: AntigravityProcessInspector = { snapshot, signal };
    const { Scope } = load(); const scope = new Scope({ pid: 100, exitCode: null, signalCode: null }, token, inspector);
    scope.watch(); await flush(); expect(scope.observedProcesses()).toEqual([]); expect(signal).not.toHaveBeenCalled(); expect(kill).not.toHaveBeenCalled();
    await expect(scope.stop()).rejects.toThrow('native root identity unavailable'); expect(kill).not.toHaveBeenCalled();
  });
  test('failed cleanup snapshot awaits captured-root checked signal and preserves rejection', async () => {
    const { Scope } = load(); const snapshot = jest.fn().mockResolvedValueOnce([row(100)]).mockRejectedValue(new Error('private'));
    const signal = jest.fn(async () => {}), kill = jest.spyOn(process, 'kill');
    const scope = new Scope({ pid: 100, exitCode: null, signalCode: null }, token, { snapshot, signal }); scope.watch(); await flush();
    await expect(scope.stop()).rejects.toThrow('could not verify ownership'); expect(signal).toHaveBeenCalledWith(row(100), 'SIGKILL'); expect(kill).not.toHaveBeenCalled();
  });
  test('checked signal rejection never retries numeric pid kill and stop promise stays rejected', async () => {
    const { Scope } = load(); const snapshot = jest.fn().mockResolvedValue([row(100)]);
    const signal = jest.fn().mockRejectedValue(new Error('private')), kill = jest.spyOn(process, 'kill');
    const scope = new Scope({ pid: 100, exitCode: null, signalCode: null }, token, { snapshot, signal });
    const stopped = scope.stop(); await expect(stopped).rejects.toThrow('owned-process termination failed'); expect(scope.stop()).toBe(stopped); expect(kill).not.toHaveBeenCalled();
  });
  test('marked orphan is checked metadata but never signal authority', async () => {
    const exec = jest.fn((_command, _args, _options, callback) => callback(null, { stdout: `101 1 101 ${uid} S Sun Nov 15 10:00:00 2026 ${'AGENT_COCKPIT_ANTIGRAVITY_SCOPE'}=${token}` }));
    const { Scope } = load(exec), snapshot = jest.fn().mockResolvedValue([row(101)]), signal = jest.fn();
    const scope = new Scope({ pid: 100, exitCode: 0, signalCode: null }, token, { snapshot, signal });
    await expect(scope.stop()).rejects.toThrow('could not verify ownership'); expect(signal).not.toHaveBeenCalled(); expect(snapshot).toHaveBeenCalledWith([100, 101]);
  });

  function mutableTree(order: number[], options: { lateChild?: boolean; stopFault?: number; snapshotFault?: boolean; neverStops?: number; killFault?: number; stopDelayMs?: number } = {}) {
    const state = new Map([row(100), row(101, '1794700000123457', 100), row(102, '1794700000123458', 101)]
      .map(identity => [identity.pid, { ...identity, stopped: false }]));
    const child = { pid: 100, exitCode: null as number | null, signalCode: null as NodeJS.Signals | null };
    const calls: Array<{ pid: number; signal: string }> = [], violations: string[] = [], markers: string[] = [];
    let addedLateChild = false, verifiedQuiescence = false;
    const snapshot = jest.fn(async () => {
      if (options.snapshotFault && calls.some(call => call.signal === 'SIGSTOP')) throw new Error('private native read fault');
      const live = [...state.values()];
      if (live.length && live.every(identity => identity.stopped)) verifiedQuiescence = true;
      return [...order, 103].flatMap(pid => state.has(pid) ? [{ ...state.get(pid)! }] : []);
    });
    const signal = jest.fn(async (identity: AntigravityProcessIdentity, kind: 'SIGTERM' | 'SIGSTOP' | 'SIGKILL') => {
      const current = state.get(identity.pid);
      if (!current || current.startMicros !== identity.startMicros || current.uid !== identity.uid || current.realUid !== identity.realUid) {
        throw new Error('fixture signal identity changed');
      }
      calls.push({ pid: identity.pid, signal: kind });
      if (kind === 'SIGSTOP') {
        if (options.stopDelayMs) await new Promise(resolve => setTimeout(resolve, options.stopDelayMs));
        if (options.stopFault === identity.pid) throw new Error('private checked STOP fault');
        const parent = state.get(current.parent);
        if (parent && !parent.stopped) violations.push(`STOP ${identity.pid} before parent ${parent.pid}`);
        if (options.neverStops !== identity.pid) current.stopped = true;
        if (options.lateChild && identity.pid === 101 && !addedLateChild) {
          state.set(103, { ...row(103, '1794700000123459', 101), stopped: false }); addedLateChild = true;
          verifiedQuiescence = false;
        }
      } else if (kind === 'SIGKILL') {
        if (options.killFault === identity.pid) throw new Error('private checked KILL fault');
        if (!verifiedQuiescence || [...state.values()].some(item => !item.stopped)) violations.push(`KILL ${identity.pid} before verified quiescence`);
        if ((identity.pid === 100 || identity.pid === 102) && state.has(101) && !state.get(101)!.stopped) markers.push('shell continued after interrupted wait');
        state.delete(identity.pid);
        for (const descendant of state.values()) if (descendant.parent === identity.pid) descendant.parent = 1;
        if (identity.pid === 100) child.signalCode = 'SIGKILL';
      } else violations.push(`unexpected ${kind}`);
      await Promise.resolve();
    });
    const { Scope, exec } = load();
    const scope = new Scope(child, token, { snapshot, signal });
    return { scope, state, snapshot, signal, calls, violations, markers, exec };
  }

  test.each([100, 102])('marker simulator exposes sequential KILL of %s while the waiting shell can execute', async pid => {
    const fixture = mutableTree([100, 102, 101]);
    await fixture.signal({ ...fixture.state.get(pid)! }, 'SIGKILL');
    expect(fixture.markers).toEqual(['shell continued after interrupted wait']);
    expect(fixture.violations).toEqual([`KILL ${pid} before verified quiescence`]);
  });

  test.each([[100, 101, 102], [100, 102, 101], [101, 100, 102], [101, 102, 100], [102, 100, 101], [102, 101, 100]])(
    'forced drain quiesces root-shell-sleep parent-first despite shuffled native table %j', async (...order) => {
      const fixture = mutableTree(order, { lateChild: true }), kill = jest.spyOn(process, 'kill');
      await fixture.scope.observeRoot();
      expect(fixture.exec).not.toHaveBeenCalled();
      const stopped = fixture.scope.stop(true);
      await jest.advanceTimersByTimeAsync(3_000);
      await expect(stopped).resolves.toBeUndefined();
      expect(fixture.calls.filter(call => call.signal === 'SIGSTOP').map(call => call.pid)).toEqual([100, 101, 102, 103]);
      expect(fixture.calls.filter(call => call.signal === 'SIGKILL').map(call => call.pid).sort()).toEqual([100, 101, 102, 103]);
      expect(fixture.snapshot.mock.calls.length).toBeGreaterThan(2);
      expect(fixture.violations).toEqual([]); expect(fixture.markers).toEqual([]); expect(fixture.state.size).toBe(0);
      expect(kill).not.toHaveBeenCalled();
    });

  test('stopped live metadata is not a drained process even after checked KILL', async () => {
    const { Scope } = load(), child = { pid: 100, exitCode: null, signalCode: null };
    const snapshot = jest.fn().mockResolvedValue([{ ...row(100), stopped: true }]);
    const signal = jest.fn(async () => {}), scope = new Scope(child, token, { snapshot, signal });
    await scope.observeRoot();
    const stopped = scope.stop(true), rejected = expect(scope.stop()).rejects.toThrow(/surviving|quiescence|drain/);
    await jest.advanceTimersByTimeAsync(4_000); await rejected;
    expect(scope.stop()).toBe(stopped); expect(signal).toHaveBeenCalledWith(expect.objectContaining({ pid: 100, stopped: true }), 'SIGKILL');
    expect(scope.hasObserved(100)).toBe(true);
  });

  test.each([{ stopFault: 101 }, { snapshotFault: true }, { neverStops: 101 }])(
    'quiescence fault stays rejected after best-effort checked termination (%j)', async options => {
      const fixture = mutableTree([102, 101, 100], options), kill = jest.spyOn(process, 'kill');
      await fixture.scope.observeRoot();
      const stopped = fixture.scope.stop(true), rejected = expect(stopped).rejects.toThrow(/quiescen|termination|ownership/);
      await jest.advanceTimersByTimeAsync(4_000); await rejected;
      expect(fixture.scope.stop()).toBe(stopped);
      expect(fixture.calls.some(call => call.signal === 'SIGSTOP')).toBe(true);
      expect(fixture.calls.some(call => call.signal === 'SIGKILL')).toBe(true);
      expect(fixture.calls.some(call => call.signal === 'SIGCONT')).toBe(false); expect(kill).not.toHaveBeenCalled();
      expect(fixture.state.size).toBe(0);
    });

  test.each([undefined, 101])('early checked KILL fault still attempts every other owner after STOP fault %s and never certifies drain', async stopFault => {
    const fixture = mutableTree([102, 101, 100], { stopFault, killFault: 102 });
    await fixture.scope.observeRoot();
    const stopped = fixture.scope.stop(true), rejected = expect(stopped).rejects.toThrow(/quiescen|termination/);
    await jest.advanceTimersByTimeAsync(4_000); await rejected;
    expect([...new Set(fixture.calls.filter(call => call.signal === 'SIGKILL').map(call => call.pid))].sort()).toEqual([100, 101, 102]);
    expect([...fixture.state.keys()]).toEqual([102]); expect(fixture.scope.stop()).toBe(stopped);
  });

  test('slow successful checked STOP batch cannot certify quiescence beyond the two-second deadline', async () => {
    const fixture = mutableTree([102, 101, 100], { stopDelayMs: 700 });
    await fixture.scope.observeRoot();
    const stopped = fixture.scope.stop(true), outcome = stopped.then(() => null, error => error);
    await jest.advanceTimersByTimeAsync(2_500);
    expect(await outcome).toEqual(expect.objectContaining({ message: expect.stringMatching(/quiescen/) }));
    expect([...new Set(fixture.calls.filter(call => call.signal === 'SIGKILL').map(call => call.pid))].sort()).toEqual([100, 101, 102]);
    expect(fixture.scope.stop()).toBe(stopped); expect(fixture.state.size).toBe(0);
  });
});
