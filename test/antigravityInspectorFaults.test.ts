import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const exec = promisify(execFile);
const mac = process.platform === 'darwin' ? describe : describe.skip;
mac('native inspector syscall fault controls', () => {
  let root: string, binary: string;
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-inspector-faults-')); binary = path.join(root, 'faults');
    await exec('/usr/bin/xcrun', ['clang', '-Wall', '-Wextra', '-Werror', '-O2', path.join(__dirname, 'fixtures/antigravityInspectorFaults.c'), '-lbsm', '-o', binary], { timeout: 30_000 });
  });
  afterAll(async () => { if (root) await fs.rm(root, { recursive: true, force: true }); });
  const run = async (scenario: string, method = 'snapshot', signalName?: 'SIGSTOP' | 'SIGKILL') => {
    const output = await exec(binary, [scenario, method, ...(signalName ? [signalName] : [])], { timeout: 1000, maxBuffer: 65536 }).catch(error => {
      if ((error as { code?: unknown }).code !== 3 || typeof error.stderr !== 'string' || !error.stderr.includes('fixture-result:')) throw error;
      return { stdout: String(error.stdout), stderr: String(error.stderr) };
    });
    const receipt = output.stderr.match(/fixture-result:(\d+):(\d+):(\d+):(\d+)/);
    if (!receipt) throw new Error('Native syscall fixture receipt absent');
    const tokens = output.stderr.match(/token-result:(\d+):(\d+)/);
    const signal = output.stderr.match(/signal-result:(\d+):(\d+)/);
    const delivered = output.stderr.match(/delivered-signal:(\d+)/);
    return { code: Number(receipt[1]), signals: Number(receipt[2]), reads: Number(receipt[3]), fallbacks: Number(receipt[4]),
      auditCalls: signal ? Number(signal[1]) : undefined, rawSignals: signal ? Number(signal[2]) : undefined,
      deliveredSignal: delivered ? Number(delivered[1]) : undefined,
      tokens: tokens ? Number(tokens[1]) : undefined, released: tokens ? Number(tokens[2]) : undefined, stdout: output.stdout, stderr: output.stderr };
  };
  test.each(['saturated', 'misaligned', 'list-error', 'short', 'live-denied', 'zombie-denied'])('%s never becomes a successful empty snapshot', async scenario => {
    const result = await run(scenario); expect(result.code).toBe(3); expect(result.signals).toBe(0);
  });
  test.each(['gone', 'zero-gone'])('%s only explicit disappearance produces empty snapshot', async scenario => {
    expect(await run(scenario)).toMatchObject({ code: 0, signals: 0, stdout: '' });
  });
  test.each(['short', 'live-denied', 'uid-changed', 'start-changed'])('signal rejects %s before delivering a terminating signal', async scenario => {
    const result = await run(scenario, 'signal'); expect(result.code).toBe(4); expect(result.signals).toBe(0);
  });
  test('matching identity requires two reads then exactly one terminating signal', async () => {
    expect(await run('valid', 'signal')).toMatchObject({ code: 0, signals: 1, auditCalls: 1, rawSignals: 0, reads: 2, tokens: 2, released: 2 });
  });
  test('native signal EPERM rejects and does not report checked success', async () => {
    expect(await run('signal-denied', 'signal')).toMatchObject({ code: 5, signals: 1 });
  });
  test('independent complete sysctl metadata can verify an EPERM libproc identity', async () => {
    expect(await run('sysctl-valid', 'signal')).toMatchObject({ code: 0, signals: 1, reads: 2 });
    const result = await run('sysctl-valid'); expect(result.code).toBe(0); expect(JSON.parse(result.stdout)).toMatchObject({ startMicros: '10000001', uid: 501, realUid: 501 });
  });
  test.each(['sysctl-pid', 'sysctl-parent', 'sysctl-group', 'sysctl-start', 'sysctl-uid', 'sysctl-zero', 'sysctl-short', 'sysctl-oversized', 'sysctl-negative-time', 'sysctl-zero-time', 'sysctl-negative-usec', 'sysctl-large-usec', 'sysctl-status', 'sysctl-error', 'sysctl-second-error'])('invalid independent metadata %s never grants a signal', async scenario => {
    const result = await run(scenario, 'signal'); expect(result.code).toBe(4); expect(result.signals).toBe(0);
  });
  test('overflowing fallback time rejects before signalling with verified fixture receipt', async () => {
    expect(await run('sysctl-overflow-time', 'signal')).toMatchObject({ code: 3, signals: 0 });
  });
  test('kill0 errno clobber cannot select the wrong fallback policy', async () => {
    expect(await run('sysctl-errno-clobber', 'signal')).toMatchObject({ code: 0, signals: 1, fallbacks: 2 });
  });
  test('non-EPERM metadata errors never enter the alternate metadata read', async () => {
    // diagnose_denial may independently query metadata, but it cannot convert failure into authority.
    expect(await run('eacces', 'signal')).toMatchObject({ code: 4, signals: 0, fallbacks: 0 });
  });
  test('second-read failure and mixed-source changed identity reject before kill', async () => {
    expect(await run('second-read-error', 'signal')).toMatchObject({ code: 4, signals: 0 });
    expect(await run('mixed-mismatch', 'signal')).toMatchObject({ code: 4, signals: 0 });
    expect(await run('mixed', 'signal')).toMatchObject({ code: 0, signals: 1, fallbacks: 1 });
  });
  test('stopped processes are live and only validated zombie metadata is nonexecuting', async () => {
    expect(JSON.parse((await run('stopped')).stdout)).toMatchObject({ zombie: false, stopped: true });
    expect(JSON.parse((await run('sysctl-stopped')).stdout)).toMatchObject({ zombie: false, stopped: true });
    expect(JSON.parse((await run('sysctl-zombie')).stdout)).toMatchObject({ zombie: true, stopped: false });
    expect(JSON.parse((await run('valid')).stdout)).toMatchObject({ zombie: false, stopped: false });
  });
  test.each(['token-denied', 'token-info-denied', 'token-short', 'token-pid', 'token-uid', 'token-ruid', 'token-changed', 'token-release-denied',
    'token-dead-port', 'token-second-denied', 'token-credentials-changed', 'token-session-changed'])('invalid public token %s never delivers a terminating signal', async scenario => {
    expect(await run(scenario, 'signal')).toMatchObject({ code: 4, signals: 0, rawSignals: 0 });
  });
  test.each(['signal-stale', 'signal-invalid'])('direct native errno %s is failure, not gone or checked', async scenario => {
    expect(await run(scenario, 'signal')).toMatchObject({ code: 5, signals: 1 });
  });
  test('ESRCH becomes gone only after independent explicit disappearance', async () => {
    expect(await run('signal-gone', 'signal')).toMatchObject({ code: 0, signals: 1, stdout: 'gone\n' });
  });
  test('failed token_info still releases acquired task-name right', async () => {
    expect(await run('token-info-denied', 'signal')).toMatchObject({ code: 4, tokens: 1, released: 1 });
  });
  test.each(['valid', 'sysctl-valid', 'mixed', 'sysctl-errno-clobber'])('SIGSTOP preserves checked audit identity across %s metadata sources', async scenario => {
    expect(await run(scenario, 'signal', 'SIGSTOP')).toMatchObject({ code: 0, signals: 1, auditCalls: 1, rawSignals: 0,
      reads: 2, tokens: 2, released: 2, deliveredSignal: os.constants.signals.SIGSTOP, stdout: 'checked\n' });
  });
  test.each(['short', 'live-denied', 'uid-changed', 'effective-uid-changed', 'second-uid-changed', 'second-real-uid-changed', 'start-changed', 'second-read-error', 'mixed-mismatch',
    'sysctl-pid', 'sysctl-start', 'sysctl-uid', 'sysctl-short', 'sysctl-error', 'sysctl-second-error',
    'token-denied', 'token-info-denied', 'token-short', 'token-pid', 'token-uid', 'token-ruid', 'token-changed', 'token-release-denied',
    'token-dead-port', 'token-second-denied', 'token-credentials-changed', 'token-session-changed'])('SIGSTOP identity fault %s never suspends any incarnation', async scenario => {
    expect(await run(scenario, 'signal', 'SIGSTOP')).toMatchObject({ code: 4, signals: 0, rawSignals: 0, deliveredSignal: 0 });
  });
  test.each(['signal-denied', 'signal-stale', 'signal-invalid'])('SIGSTOP native failure %s rejects and never reports stopped/gone success', async scenario => {
    expect(await run(scenario, 'signal', 'SIGSTOP')).toMatchObject({ code: 5, signals: 1, auditCalls: 1, rawSignals: 0,
      deliveredSignal: os.constants.signals.SIGSTOP, stdout: '' });
  });
  test('SIGSTOP stale audit token needs independent disappearance before reporting gone', async () => {
    expect(await run('signal-gone', 'signal', 'SIGSTOP')).toMatchObject({ code: 0, signals: 1, auditCalls: 1,
      deliveredSignal: os.constants.signals.SIGSTOP, stdout: 'gone\n' });
  });
});
