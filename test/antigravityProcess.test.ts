import { spawn, execFileSync, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { setTimeout as delay } from 'timers/promises';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV, parseAntigravityProcessTable } from '../src/services/backends/antigravityProcess';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';

const posix = process.platform === 'win32' ? test.skip : test;
const uid = process.getuid?.() ?? 501;
const token = '12345678-1234-4234-8234-123456789abc';
const row = (pid: number, parent = 1, group = pid, started = 'Sat Nov 14 10:00:00 2026', suffix = '', state = 'S') =>
  `${pid} ${parent} ${group} ${uid} ${state} ${started}${suffix ? ' ' + suffix : ''}`;
const marked = `${ANTIGRAVITY_PROCESS_SCOPE_ENV}=${token}`;

test('parses normalized current-user identities and exact private ownership without retaining raw environment', () => {
  const values = parseAntigravityProcessTable([
    row(100, 1, 100, undefined, `native SECRET=private ${marked}`),
    row(101, 100, 100, undefined, `${marked}-other`), row(102, 1, 100, undefined, `X${marked}`, 'Z+'),
  ].join('\n'), uid, token);
  expect(values.map(value => [value.pid, value.marked, value.zombie])).toEqual([[100, true, false], [101, false, false], [102, false, true]]);
  expect(JSON.stringify(values)).not.toContain('SECRET'); expect(JSON.stringify(values)).not.toContain(token);
});

test.each(['garbage', row(0), row(100) + '\n' + row(100),
  row(100, 1, 100, 'invalid start'), row(Number.MAX_SAFE_INTEGER + 1)])('rejects malformed snapshots without echoing content (%#)', text => {
  expect(() => parseAntigravityProcessTable(text, uid)).toThrow('Antigravity process snapshot is invalid');
});

test('retains different effective UID metadata for failure detection without granting ownership', () => {
  expect(parseAntigravityProcessTable(row(100).replace(String(uid) + ' S', String(uid + 1) + ' S'), uid, token)[0].uid).toBe(uid + 1);
});

describe('Antigravity deterministic process ownership', () => {
  let kill: jest.SpyInstance;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const flush = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };
  beforeEach(() => { kill = jest.spyOn(process, 'kill').mockImplementation(() => true); jest.useFakeTimers(); });
  afterEach(() => {
    Object.defineProperty(process, 'platform', platform); jest.restoreAllMocks(); jest.useRealTimers();
    jest.dontMock('child_process'); jest.resetModules();
  });
  function load(execFile: jest.Mock): typeof AntigravityProcessScope {
    jest.doMock('child_process', () => ({ ...jest.requireActual('child_process'), execFile }));
    let loaded!: typeof import('../src/services/backends/antigravityProcess');
    jest.isolateModules(() => { loaded = require('../src/services/backends/antigravityProcess'); });
    return loaded.AntigravityProcessScope;
  }
  const table = (stdout: string) => (_command: string, _args: string[], _options: unknown, callback: (error: Error | null, result?: { stdout: string }) => void) => callback(null, { stdout });
  const root = (): { pid: number; exitCode: number | null; signalCode: NodeJS.Signals | null } => ({ pid: 100, exitCode: null, signalCode: null });
  async function finish(scope: AntigravityProcessScope) {
    const stopped = scope.stop(); await flush(); await jest.advanceTimersByTimeAsync(3_200); await stopped;
  }

  posix('retains detached tool identity after root exit and never signals reused root or unrelated sibling', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100), row(102, 100, 100)].join('\n')))
      .mockImplementationOnce(table([row(100, 1, 100, 'Sat Nov 14 10:00:01 2026'), row(101), row(102, 1, 102, 'Sat Nov 14 10:00:01 2026'), row(200)].join('\n')))
      .mockImplementation(table(row(200)));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush();
    child.exitCode = 1; await finish(scope);
    expect(kill.mock.calls).toEqual([[101, 'SIGTERM']]);
  });

  posix('rejects exact-marked orphan without signaling it or prefix/suffix lookalikes', async () => {
    const exec = jest.fn().mockImplementationOnce(table([
      row(101, 1, 99, undefined, marked), row(200, 1, 200, undefined, `${marked}-other`), row(201, 1, 201, undefined, `X${marked}`),
    ].join('\n'))).mockImplementation(table(row(200)));
    const child = root(); child.exitCode = 0;
    await expect(new (load(exec))(child, token).stop()).rejects.toThrow('could not verify ownership');
    expect(kill).not.toHaveBeenCalled();
    expect(exec.mock.calls[0][0]).toBe('/bin/ps'); expect(exec.mock.calls[0][1]).toContain('eww');
    expect(exec.mock.calls[0][2]).toMatchObject({ timeout: 750, maxBuffer: 32 * 1024 * 1024, env: { LC_ALL: 'C', TZ: 'UTC' } });
  });

  posix('never adopts a leaderless group member from its PGID alone', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementationOnce(table(row(102, 1, 101))).mockImplementation(table(''));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush();
    child.exitCode = 0; await finish(scope);
    expect(kill).not.toHaveBeenCalled();
  });

  posix('retires an empty group instead of claiming a later unrelated recycled group', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementationOnce(table('')).mockImplementation(table(row(200, 1, 101)));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush();
    child.exitCode = 0; await jest.advanceTimersByTimeAsync(250);
    await scope.stop(); expect(kill).not.toHaveBeenCalled();
  });

  posix('reused group leader invalidates leaderless-group ownership', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementation(table([row(101, 1, 101, 'Sat Nov 14 10:00:01 2026'), row(200, 1, 101)].join('\n')));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await scope.stop(); expect(kill).not.toHaveBeenCalled();
  });

  posix('observed descendant absence retires its identity even if the PID returns with same-second start', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100, 99)].join('\n')))
      .mockImplementationOnce(table('')).mockImplementation(table(row(101, 1, 99)));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await jest.advanceTimersByTimeAsync(250); await scope.stop(); expect(kill).not.toHaveBeenCalled();
  });

  posix('ancestry does not adopt a child whose snapshot start predates its current parent', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100, 99, 'Sat Nov 14 09:59:59 2026')].join('\n')))
      .mockImplementation(table(row(101, 1, 99, 'Sat Nov 14 09:59:59 2026')));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await scope.stop(); expect(kill).not.toHaveBeenCalled();
  });

  posix('known root PID reuse never authorizes the live-root fallback', async () => {
    const exec = jest.fn().mockImplementationOnce(table(row(100)))
      .mockImplementation(table(row(100, 1, 100, 'Sat Nov 14 10:00:01 2026')));
    const scope = new (load(exec))(root(), token); scope.watch(); await flush();
    await expect(scope.stop()).rejects.toThrow('root identity changed'); expect(kill).not.toHaveBeenCalled();
  });

  posix('known replaced root stays unsignalable after enumeration failure with surviving child', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementationOnce(table([row(100, 1, 100, 'Sat Nov 14 10:00:01 2026'), row(101)].join('\n')))
      .mockImplementation((_command, _args, _options, callback) => callback(new Error('private')));
    const scope = new (load(exec))(root(), token); scope.watch(); await flush();
    const stopped = scope.stop(); const rejected = expect(stopped).rejects.toThrow('could not verify ownership');
    await jest.advanceTimersByTimeAsync(200); await rejected;
    expect(kill.mock.calls).toEqual([[101, 'SIGTERM']]);
  });

  posix('previously tracked effective-UID transition rejects drain without signaling that process', async () => {
    const changed = row(101).replace(String(uid) + ' S', String(uid + 1) + ' S');
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n'))).mockImplementation(table(changed));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await expect(scope.stop()).rejects.toThrow('ownership changed'); expect(kill).not.toHaveBeenCalled();
  });

  posix.each(['argument', 'other-variable-value'])('ambiguous token in %s cannot authorize orphan signaling', async kind => {
    const suffix = kind === 'argument' ? `node --literal ${marked}` : `node OTHER=value ${marked}`;
    const exec = jest.fn(table(row(101, 1, 101, undefined, suffix)));
    const child = root(); child.exitCode = 0;
    await expect(new (load(exec))(child, token).stop()).rejects.toThrow('could not verify ownership');
    expect(kill).not.toHaveBeenCalled();
  });

  posix('discovers newly spawned descendants of a live tracked tool after the CLI root exits', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementationOnce(table([row(101), row(102, 101, 102)].join('\n'))).mockImplementation(table(''));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await finish(scope); expect(kill).toHaveBeenCalledWith(102, 'SIGTERM');
    expect(kill.mock.calls.every(([pid]) => pid > 0)).toBe(true);
  });

  posix('rejects cleanup enumeration failure after root exit without signaling stale identities', async () => {
    const exec = jest.fn().mockImplementationOnce(table([row(100), row(101, 100)].join('\n')))
      .mockImplementation((_command, _args, _options, callback) => callback(new Error('private diagnostics')));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    const first = scope.stop(); expect(scope.stop()).toBe(first);
    await expect(first).rejects.toThrow('could not verify ownership'); expect(kill).not.toHaveBeenCalled();
  });

  posix('enumeration failure can best-effort kill only the still-live child root and still rejects', async () => {
    const exec = jest.fn((_command, _args, _options, callback) => callback(new Error('private diagnostics')));
    await expect(new (load(exec))(root(), token).stop()).rejects.toThrow('could not verify ownership');
    expect(kill.mock.calls).toEqual([[100, 'SIGKILL']]);
  });

  posix('does not turn failed watch observation into successful cleanup after a later empty snapshot', async () => {
    const exec = jest.fn().mockImplementationOnce((_command, _args, _options, callback) => callback(new Error('private')))
      .mockImplementation(table(''));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch(); await flush(); child.exitCode = 0;
    await expect(scope.stop()).rejects.toThrow('unverified observation gap'); expect(kill).not.toHaveBeenCalled();
  });

  posix('escalates TERM-resistant owners and rejects survivors instead of reporting success', async () => {
    const exec = jest.fn(table(row(100, 1, 100, undefined, marked)));
    const scope = new (load(exec))(root(), token); const stopped = scope.stop();
    const rejected = expect(stopped).rejects.toThrow('surviving owned processes');
    await flush();
    await jest.advanceTimersByTimeAsync(3_100); await rejected;
    expect(kill).toHaveBeenCalledWith(100, 'SIGTERM'); expect(kill).toHaveBeenCalledWith(100, 'SIGKILL');
    expect(scope.stop()).toBe(stopped);
  });

  posix('does not mask owned process permission errors or echo native diagnostics', async () => {
    const exec = jest.fn(table(row(100))); kill.mockImplementation(() => { throw Object.assign(new Error('private'), { code: 'EPERM' }); });
    await expect(new (load(exec))(root(), token).stop()).rejects.toThrow('owned-process termination failed');
  });

  posix('exited zombies are nonexecuting, but a live missing root is not a successful drain', async () => {
    const child = root(); child.exitCode = 0;
    const exec = jest.fn(table(row(100, 1, 100, undefined, marked, 'Z')));
    await new (load(exec))(child, token).stop(); expect(kill).not.toHaveBeenCalled();
    await expect(new (load(jest.fn(table(''))))(root(), token).stop()).rejects.toThrow('lost its live root');
    expect(kill.mock.calls).toEqual([[100, 'SIGKILL']]);
  });

  posix('watch cadence remains 250ms through idle and duplicate watch, then stops completely', async () => {
    const exec = jest.fn(table(row(100))); const child = root(); const scope = new (load(exec))(child, token);
    scope.watch(); await flush(); exec.mockClear(); await jest.advanceTimersByTimeAsync(1_000);
    expect(exec).toHaveBeenCalledTimes(4); scope.watch(); await jest.advanceTimersByTimeAsync(1_000); expect(exec).toHaveBeenCalledTimes(8);
    exec.mockImplementation(table('')); child.exitCode = 0; await scope.stop(); exec.mockClear();
    await jest.advanceTimersByTimeAsync(1_000); expect(exec).not.toHaveBeenCalled();
  });

  posix('pending ancestry poll cannot replace the stop ownership snapshot', async () => {
    let initial!: (error: null, result: { stdout: string }) => void;
    const exec = jest.fn().mockImplementationOnce((_command, _args, _options, callback) => { initial = callback; })
      .mockImplementationOnce(table(row(101, 1, 101, undefined, marked))).mockImplementation(table(''));
    const child = root(); const scope = new (load(exec))(child, token); scope.watch();
    child.exitCode = 0; const stopped = scope.stop(); const rejected = expect(stopped).rejects.toThrow('could not verify ownership');
    initial(null, { stdout: '' }); await jest.advanceTimersByTimeAsync(200); await rejected;
    expect(exec.mock.calls[0][1]).not.toContain('eww'); expect(exec.mock.calls[1][1]).toContain('eww');
    expect(kill).not.toHaveBeenCalled();
  });

  test('Windows rejects before using POSIX signals or unchecked taskkill', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    expect(() => new AntigravityProcessScope(root(), token)).toThrow('POSIX support'); expect(kill).not.toHaveBeenCalled();
  });
  posix('failed spawn has no process to drain and invalid ownership/root inputs reject', async () => {
    await new AntigravityProcessScope({ pid: undefined, exitCode: null, signalCode: null }, token).stop();
    expect(() => new AntigravityProcessScope(root(), 'private-token')).toThrow('token is invalid');
    for (const pid of [0, 1, -1, process.pid, 1.5]) expect(() => new AntigravityProcessScope({ ...root(), pid }, token)).toThrow('root is invalid');
    expect(kill).not.toHaveBeenCalled();
  });
});

function alive(pid: number): boolean {
  try { process.kill(pid, 0); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; throw error; }
  let state: string;
  try { state = execFileSync('/bin/ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).trim(); }
  catch (error) {
    // A process may exit between kill(0) and ps; only confirmed disappearance is absence.
    try { process.kill(pid, 0); } catch (gone) { if ((gone as NodeJS.ErrnoException).code === 'ESRCH') return false; throw gone; }
    throw error;
  }
  if (!state) throw new Error('Fixture process liveness could not be verified');
  return !state.startsWith('Z');
}
async function waitFor<T>(read: () => Promise<T>, ready: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 5_000;
  while (true) { try { const value = await read(); if (ready(value)) return value; } catch { /* fixture not ready */ }
    if (Date.now() > deadline) throw new Error('Antigravity local fixture readiness deadline exceeded'); await delay(20);
  }
}

posix.each([false, true])('drains tracked child or rejects unobserved orphan (root gone before watch=%s)', async goneBeforeWatch => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity-scope-'));
  const file = path.join(dir, 'worker.pid'); const scopeToken = crypto.randomUUID();
  const worker = `process.on('SIGTERM',()=>{});require('fs').writeFileSync(${JSON.stringify(file)},String(process.pid));setInterval(()=>{},1000);`;
  const rootProgram = `const child=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(worker)}],{detached:true,stdio:'ignore'});${goneBeforeWatch ? 'child.unref();' : 'setInterval(()=>{},1000);'}`;
  const root = spawn(process.execPath, ['-e', rootProgram], { detached: true, stdio: 'ignore', env: { ...process.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: scopeToken } });
  const other = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { detached: true, stdio: 'ignore', env: { ...process.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: scopeToken + '-other' } });
  let scope: AntigravityProcessScope | undefined; let pid: number | undefined;
  try {
    if (!goneBeforeWatch) { scope = new AntigravityProcessScope(root, scopeToken); scope.watch(); }
    pid = await waitFor(async () => Number(await fs.readFile(file, 'utf8')), value => value > 1);
    if (goneBeforeWatch) await waitFor(async () => root.exitCode, value => value !== null);
    else { await waitFor(async () => scope!.hasObserved(pid!), value => value); root.kill('SIGKILL'); await waitFor(async () => root.signalCode, value => value !== null); }
    scope ||= new AntigravityProcessScope(root, scopeToken);
    const stopped = scope.stop(); expect(scope.stop()).toBe(stopped);
    if (goneBeforeWatch) { await expect(stopped).rejects.toThrow('could not verify ownership'); expect(alive(pid)).toBe(true); }
    else { await stopped; expect(alive(pid)).toBe(false); }
    expect(alive(other.pid!)).toBe(true);
  } finally {
    await scope?.stop().catch(() => {}); root.kill('SIGKILL'); other.kill('SIGKILL');
    if (pid && alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* fixture exited */ } }
    await waitFor(async () => root.exitCode !== null || root.signalCode !== null, value => value);
    await waitFor(async () => other.exitCode !== null || other.signalCode !== null, value => value);
    if (pid) await waitFor(async () => alive(pid!), value => !value);
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 15_000);

posix.each(['root-exit', 'malformed-frame'])('transport %s awaits drain despite inherited pipes held by a detached child', async failure => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity-transport-drain-'));
  const file = path.join(dir, 'worker.pid'); const scopeToken = crypto.randomUUID();
  const worker = `process.on('SIGTERM',()=>{});require('fs').writeFileSync(${JSON.stringify(file)},String(process.pid));setInterval(()=>{},1000);`;
  const program = `const child=require('child_process').spawn(process.execPath,['-e',${JSON.stringify(worker)}],{detached:true,stdio:['ignore','inherit','inherit']});child.unref();process.stdin.once('data',()=>{${failure === 'root-exit' ? 'process.exit(0)' : 'console.log("private invalid JSON")'}});setInterval(()=>{},1000);`;
  const root = spawn(process.execPath, ['-e', program], { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: scopeToken } });
  const scope = new AntigravityProcessScope(root, scopeToken); scope.watch();
  const client = new AntigravityAcpClient(root, () => scope.stop());
  let pid: number | undefined;
  try {
    pid = await waitFor(async () => Number(await fs.readFile(file, 'utf8')), value => value > 1);
    await waitFor(async () => scope.hasObserved(pid!), value => value);
    root.stdin.write('trigger');
    const reason = await client.closed;
    expect(reason.message).toBe(failure === 'root-exit' ? 'Antigravity ACP process exited' : 'Malformed Antigravity ACP frame');
    const drained = client.close(); expect(client.close()).toBe(drained);
    await drained.catch(() => { throw new Error(`Fixture cleanup failed (${scope.diagnostics.snapshotFailure || 'observation-gap'}, ${JSON.stringify(scope.diagnostics.firstCommandFailure)})`); });
    expect(alive(pid)).toBe(false); expect(root.exitCode !== null || root.signalCode !== null).toBe(true);
  } finally {
    await client.close().catch(() => {}); root.kill('SIGKILL');
    if (pid && alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* fixture exited */ } }
    await waitFor(async () => root.exitCode !== null || root.signalCode !== null, value => value);
    if (pid) await waitFor(async () => alive(pid!), value => !value);
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 15_000);
