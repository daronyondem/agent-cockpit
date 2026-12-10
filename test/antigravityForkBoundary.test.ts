import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { execFile, spawnSync } from 'child_process';
import { promisify } from 'util';
import { antigravityNoForkSandbox, validateAntigravityNoForkProbe } from '../scripts/antigravityForkBoundary';

test('no-fork research profile adds only process creation restriction, not launch authority', () => {
  expect(antigravityNoForkSandbox()).toBe('(version 1) (allow default)\n(deny process-fork)');
  expect(antigravityNoForkSandbox('BASE')).toBe('BASE\n(deny process-fork)');
});

test('no-fork saved-auth research requires only one fresh text inference', () => {
  expect(validateAntigravityNoForkProbe({})).toBe(false);
  expect(validateAntigravityNoForkProbe({ ANTIGRAVITY_NO_FORK_PROBE: '1', ANTIGRAVITY_INFERENCE_PROBE: '1', ANTIGRAVITY_SAVED_AUTH_PROBE: '1' })).toBe(true);
  expect(() => validateAntigravityNoForkProbe({ ANTIGRAVITY_NO_FORK_PROBE: '1' })).toThrow('only the fresh inference scope');
  expect(() => validateAntigravityNoForkProbe({ ANTIGRAVITY_NO_FORK_PROBE: '1', ANTIGRAVITY_INFERENCE_PROBE: '1', ANTIGRAVITY_MCP_PROBE: '1' })).toThrow('only the fresh inference scope');
});

const mac = process.platform === 'darwin' ? describe : describe.skip;
mac('native Seatbelt no-fork research, not complete containment acceptance', () => {
  const exec = promisify(execFile);
  let root: string, fixture: string, escape: string;
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-fork-boundary-'));
    fixture = path.join(root, 'fork-boundary'); escape = path.join(root, 'escape');
    for (const [source, output] of [['antigravityForkBoundary.c', fixture], ['antigravityEscape.c', escape]]) {
      await exec('/usr/bin/xcrun', ['clang', '-O2', '-Wall', '-Wextra', '-Werror', path.resolve('test/fixtures', source), '-o', output], { timeout: 30000 });
    }
  });
  afterAll(async () => { if (root) await fs.rm(root, { recursive: true, force: true }); });
  test.each(['fork', 'vfork', 'spawn', 'shell', 'exec-fork'])('native %s positive control creates work; no-fork rejects creation', async mode => {
    const options = { timeout: 10000, maxBuffer: 16384, env: { PATH: '/usr/bin:/bin', AGENT_COCKPIT_ANTIGRAVITY_SCOPE: 'synthetic' } };
    const control = await exec('/usr/bin/sandbox-exec', ['-p', '(version 1) (allow default)', fixture, mode], options);
    const positive = control.stdout.trim().split('\n').map(line => JSON.parse(line));
    expect(positive.some(receipt => receipt.created === true && receipt.errno === 0)).toBe(true);
    expect(positive.some(receipt => receipt.worker === true)).toBe(true);
    const restricted = await exec('/usr/bin/sandbox-exec', ['-p', antigravityNoForkSandbox(), fixture, mode], options);
    expect(restricted.stdout.trim().split('\n').map(line => JSON.parse(line)))
      .toEqual([{ created: false, denied: true, errno: 1 }]);
  });
  test.each(['marked', 'markerless'])('known %s escape cannot fork under restriction', async mode => {
    const result = spawnSync('/usr/bin/sandbox-exec', ['-p', antigravityNoForkSandbox(), escape, mode],
      { timeout: 10000, maxBuffer: 16384, input: 'G', encoding: 'utf8' });
    expect(result.error).toBeUndefined(); expect(result.status).toBe(3);
    expect(result.stdout).toBe('ready\n');
  });
  test.each(['fork', 'vfork', 'spawn', 'shell', 'exec-fork'])('public child-local RLIMIT_NPROC zero persists through exec and blocks %s', async mode => {
    expect(process.getuid!()).not.toBe(0);
    const result = await exec(fixture, ['limit', mode], { timeout: 10000, maxBuffer: 16384 });
    const receipts = result.stdout.trim().split('\n').map(line => JSON.parse(line));
    expect(receipts[0]).toEqual({ hardLimitZero: true, raiseDenied: true });
    expect(receipts[1]).toMatchObject({ created: false });
    expect([1, 35]).toContain(receipts[1].errno);
    expect(receipts).toHaveLength(2);
    // Resource limits are set in this fixture only, never in Jest/Cockpit.
    const parentControl = await exec(fixture, ['spawn'], { timeout: 10000, maxBuffer: 16384 });
    expect(parentControl.stdout).toContain('"created":true');
  });
});
