import type { AntigravityExecutablePin, AntigravityProcessInspector } from '../src/types';

describe('pinned native process inspector wrapper', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  let execute: jest.Mock, verify: jest.Mock;
  const pin: AntigravityExecutablePin = { path: '/private/helper', sha256: 'hash', identity: 'identity' };
  beforeEach(() => {
    jest.resetModules(); Object.defineProperty(process, 'platform', { value: 'darwin' });
    execute = jest.fn((_file, _args, _options, callback) => callback(null, { stdout: '' })); verify = jest.fn(async () => {});
    jest.doMock('child_process', () => ({ execFile: execute }));
    jest.doMock('../src/services/backends/antigravityRuntime', () => ({ verifyAntigravityExecutable: verify }));
  });
  afterEach(() => { Object.defineProperty(process, 'platform', platform); jest.dontMock('child_process'); jest.dontMock('../src/services/backends/antigravityRuntime'); jest.resetModules(); });
  const load = () => (require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess')).antigravityMacInspector(pin);
  test('pins every metadata and signal call with literal argv/minimal env/bounded execution', async () => {
    const inspector = load(); await inspector.snapshot([100]);
    expect(execute).toHaveBeenCalledWith('/private/helper', ['snapshot', '100'], expect.objectContaining({ timeout: 750, maxBuffer: 8 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } }), expect.any(Function));
    execute.mockImplementation((_file, _args, _options, callback) => callback(null, { stdout: 'checked\n' }));
    await inspector.signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1', startMicros: '1', zombie: false, marked: false }, 'SIGTERM');
    expect(verify).toHaveBeenCalledTimes(2);
  });
  test('SIGSTOP uses the same pinned identity-checked helper path and never synthesizes a numeric kill', async () => {
    const inspector = load(), kill = jest.spyOn(process, 'kill');
    try {
      execute.mockImplementation((_file, _args, _options, callback) => callback(null, { stdout: 'checked\n' }));
      await inspector.signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1234567', startMicros: '1234567', zombie: false, marked: false }, 'SIGSTOP');
      expect(execute).toHaveBeenCalledWith('/private/helper', ['signal', '100', '1234567', '501', '501', 'SIGSTOP'],
        expect.objectContaining({ timeout: 750, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } }), expect.any(Function));
      expect(verify).toHaveBeenCalledTimes(1); expect(kill).not.toHaveBeenCalled();
    } finally { kill.mockRestore(); }
  });
  test.each(['SIGCONT', 'SIGUSR1'])('unapproved signal %s never executes the helper', async signal => {
    await expect(load().signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1', startMicros: '1', zombie: false, marked: false }, signal as Parameters<AntigravityProcessInspector['signal']>[1])).rejects.toThrow('signal identity is invalid');
    expect(execute).not.toHaveBeenCalled(); expect(verify).not.toHaveBeenCalled();
  });
  test.each([4, 5])('checked SIGSTOP failure %s preserves sanitized rejection without fallback', async code => {
    execute.mockImplementation((_file, _args, _options, callback) => callback(Object.assign(new Error('private'), { code, stderr: 'private raw metadata' })));
    await expect(load().signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1', startMicros: '1', zombie: false, marked: false }, 'SIGSTOP')).rejects.toThrow(`Antigravity native signal failed (${code})`);
    expect(execute).toHaveBeenCalledTimes(1);
  });
  test.each([2, 3, 4, 5])('native exit%d becomes local bounded diagnostic without raw stderr', async code => {
    execute.mockImplementation((_file, _args, _options, callback) => callback(Object.assign(new Error('private raw text'), { code, stderr: 'private token' })));
    await expect(load().snapshot([100])).rejects.toThrow(`Antigravity native snapshot failed (${code})`);
  });
  test('only exact numeric metadata failure format is retained; raw diagnostic suffix never leaks', async () => {
    execute.mockImplementation((_file, _args, _options, callback) => callback(Object.assign(new Error(), { code: 3, stderr: 'metadata-read-failed:0:1\n' })));
    await expect(load().snapshot([100])).rejects.toThrow('Antigravity native metadata read failed (0,1)');
  });
  test('diagnostic classification exposes only known tracked/state categories not raw metadata', async () => {
    execute.mockImplementation((_file, _args, _options, callback) => callback(Object.assign(new Error('secret'), {
      code: 3, stderr: 'metadata-read-failed:0:1\nmetadata-denial:untracked:live\n',
    })));
    await expect(load().snapshot([100])).rejects.toThrow('Antigravity native metadata read failed (0,1) untracked-live');
    execute.mockImplementation((_file, _args, _options, callback) => callback(Object.assign(new Error(), {
      code: 3, stderr: 'metadata-read-failed:0:1\nmetadata-denial:untracked:live secret',
    })));
    await expect(load().snapshot([100])).rejects.toThrow('Antigravity native snapshot failed (3)');
  });
  test('pin failure never starts inspector and range-invalid PID never executes', async () => {
    verify.mockRejectedValue(new Error('Antigravity pinned executable changed'));
    await expect(load().snapshot([100])).rejects.toThrow('pinned executable changed'); expect(execute).not.toHaveBeenCalled();
    await expect(load().snapshot([2147483648])).rejects.toThrow('tracked process identity is invalid');
  });
  test('unknown signal reply rejects instead of claiming drain or falling back', async () => {
    execute.mockImplementation((_file, _args, _options, callback) => callback(null, { stdout: 'unknown\n' }));
    await expect(load().signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1', startMicros: '1', zombie: false, marked: false }, 'SIGKILL')).rejects.toThrow('signal outcome is invalid');
  });
  test.each([{ pid: 2147483648 }, { pid: 1 }, { uid: -1 }, { realUid: 4294967296 }, { startMicros: '18446744073709551616' }])('invalid signal identity sends no helper request (%j)', async change => {
    await expect(load().signal({ pid: 100, parent: 1, group: 100, uid: 501, realUid: 501, started: '1', startMicros: '1', zombie: false, marked: false, ...change }, 'SIGKILL')).rejects.toThrow('signal identity is invalid');
    expect(execute).not.toHaveBeenCalled(); expect(verify).not.toHaveBeenCalled();
  });
});
