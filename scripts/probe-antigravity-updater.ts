import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { once } from 'events';
import { nativeProbeSandbox, awaitProbeExit } from './antigravityProbe';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';

async function main() {
  assert.equal(process.env.ANTIGRAVITY_UPDATER_PROBE, '1'); assert.equal(process.platform, 'darwin');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/cockpit-antigravity-update-'));
  await fs.chmod(root, 0o700);
  const home = path.join(root, 'home'), app = path.join(home, '.gemini', 'antigravity-cli');
  await fs.mkdir(path.join(app, 'updater'), { recursive: true, mode: 0o700 });
  const candidate = await resolveAntigravityRuntime({ profile: { id: 'updater-proof', name: 'Updater proof', harness: 'antigravity',
    command: process.env.ANTIGRAVITY_PROBE_COMMAND || '/Users/daronyondem/.local/bin/agy', authMode: 'account', createdAt: '', updatedAt: '' },
  cwd: root, workspaceId: 'synthetic', baseEnv: { HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' } });
  assert.equal(candidate.executable.sha256, 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a');
  const command = path.join(root, 'antigravity'); await fs.copyFile(candidate.command, command); await fs.chmod(command, 0o700);
  const lockFile = path.join(app, 'updater', 'update.lock');
  const lock = spawn('/usr/bin/python3', ['-c', 'import sys,fcntl\nf=open(sys.argv[1],"w")\nfcntl.flock(f,fcntl.LOCK_EX)\nprint("LOCKED",flush=True)\nsys.stdin.read()\n', lockFile],
    { stdio: ['pipe', 'pipe', 'pipe'] });
  const report: Record<string, unknown> = { passed: false, cliVersion: '1.5.9', platform: process.platform, arch: process.arch,
    executableSha256: candidate.executable.sha256, modelPrompts: 0, sharedAuthRead: false, backgroundUpdaterSpawned: false,
    activationUpdateVerified: false, stableVendorContract: false };
  try {
    const lockReady = await Promise.race([once(lock.stdout, 'data').then(([chunk]) => chunk.toString()),
      new Promise<string>((_, reject) => { const timer = setTimeout(() => reject(new Error('Updater lock readiness failed')), 5000); timer.unref(); })]);
    assert.equal(lockReady.trim(), 'LOCKED');
    const controls: Array<{ env: string; branch: string }> = [];
    for (const value of ['absent', '1', 'TRUE', 'true']) {
      const token = crypto.randomUUID();
      const env: NodeJS.ProcessEnv = { HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8',
        AUTO_UPDATER_TEST_MODE: 'true', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token,
        ...(value === 'absent' ? {} : { AGY_CLI_DISABLE_AUTO_UPDATE: value }) };
      const child = spawn('/usr/bin/sandbox-exec', ['-p', nativeProbeSandbox(root, os.homedir(), path.resolve(__dirname, '..')),
        command, `--gemini_dir=${path.join(home, '.gemini')}`, '--app_data_dir=antigravity-cli'],
      { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const scope = new AntigravityProcessScope(child, token); scope.watch();
      let output = ''; let overflow = false;
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => {
        if (Buffer.byteLength(output) + chunk.length > 64 * 1024) overflow = true; else output += chunk.toString('utf8');
      });
      try {
        await awaitProbeExit(child, 10_000); await scope.stop(); assert.equal(child.exitCode, 0); assert.equal(overflow, false);
        const disabled = output.includes('Auto-update disabled via environment variable AGY_CLI_DISABLE_AUTO_UPDATE');
        const locked = output.includes('Another update process is already active, skipping');
        assert.equal(disabled, value === 'true'); assert.equal(locked, value !== 'true');
        controls.push({ env: value, branch: disabled ? 'disabled-before-lock' : 'active-lock-blocked' });
      } finally { await scope.stop(); }
    }
    assert.equal(crypto.createHash('sha256').update(await fs.readFile(command)).digest('hex'), candidate.executable.sha256);
    await verifyAntigravityExecutable(candidate.executable);
    assert.deepEqual(await fs.readdir(path.join(app, 'updater')), ['update.lock']);
    assert.deepEqual(await fs.readdir(app), ['updater']);
    Object.assign(report, { controls, dynamicSuppressionBranchVerified: true, executableUnchanged: true, updaterStateUnchanged: true, passed: true });
  } finally {
    try {
      lock.stdin.end();
      try { await awaitProbeExit(lock); }
      catch { lock.kill('SIGKILL'); await awaitProbeExit(lock); throw new Error('Updater lock helper did not exit normally'); }
      assert.equal(lock.exitCode, 0);
    } catch { report.passed = false; throw new Error('Updater lock cleanup failed'); }
    finally {
      await fs.writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
      process.stdout.write(`Private updater evidence: ${root}\n`);
    }
  }
}
main().catch(() => { process.stderr.write('Native updater positive-control failed.\n'); process.exitCode = 1; });
