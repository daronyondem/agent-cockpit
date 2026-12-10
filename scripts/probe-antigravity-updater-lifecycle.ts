import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { antigravityMacInspector } from '../src/services/backends/antigravityMacProcess';
import { nativeProbeSandbox, awaitProbeExit } from './antigravityProbe';
import { antigravityUpdaterState, inspectAntigravityUpdaterLifecycle } from './antigravityUpdaterLifecycle';

async function main() {
  assert.equal(process.env.ANTIGRAVITY_UPDATER_LIFECYCLE_PROBE, '1');
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/cockpit-antigravity-update-lifecycle-')); await fs.chmod(root, 0o700);
  const home = path.join(root, 'home'), cwd = path.join(root, 'workspace');
  await fs.mkdir(home); await fs.mkdir(cwd);
  const report: Record<string, unknown> = { passed: false, cliVersion: '1.5.9', platform: process.platform, arch: process.arch,
    modelPrompts: 0, sharedAuthRead: false, testModeUsed: false, activationUpdateVerified: false,
    stableVendorContract: false, productionLaunchEnabled: false, suppressionBranchReachedVerified: false,
    arbitraryDurationVerified: false, completeUpdaterAcceptanceCertified: false };
  let stage = 'passive-resolution';
  try {
    const options = { profile: { id: 'updater-lifecycle', name: 'Updater lifecycle', harness: 'antigravity' as const,
      command: process.env.ANTIGRAVITY_PROBE_COMMAND || path.join(os.homedir(), '.local/bin/agy'), authMode: 'account' as const, createdAt: '', updatedAt: '' },
    cwd, workspaceId: 'synthetic', baseEnv: { HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' } };
    const source = await resolveAntigravityRuntime(options);
    assert.equal(source.executable.sha256, 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a');
    const command = path.join(root, 'antigravity'); await fs.copyFile(source.command, command); await fs.chmod(command, 0o700);
    const candidate = await resolveAntigravityRuntime({ ...options, profile: { ...options.profile, command } });
    report.executableSha256 = candidate.executable.sha256;
    const helper = process.env.ANTIGRAVITY_PROCESS_INSPECTOR;
    const helperCandidate = helper ? await resolveAntigravityRuntime({ ...options, profile: { ...options.profile, command: helper } }) : undefined;
    const inspector = helperCandidate ? antigravityMacInspector(helperCandidate.executable) : undefined;
    const updater = path.join(home, '.gemini', 'antigravity-cli', 'updater');
    const baseline = await antigravityUpdaterState(updater);
    const timestamp = path.join(home, '.gemini', 'antigravity-cli', 'last_check.timestamp');
    const timestampBaseline = await antigravityUpdaterState(timestamp);
    const check = async () => {
      await verifyAntigravityExecutable(candidate.executable);
      assert.equal(await antigravityUpdaterState(updater), baseline, 'Updater state changed');
      assert.equal(await antigravityUpdaterState(timestamp), timestampBaseline, 'Updater launch timestamp changed');
    };
    const token = crypto.randomUUID(), log = path.join(root, 'native.log');
    await fs.writeFile(log, '', { mode: 0o600 });
    const child = spawn('/usr/bin/sandbox-exec', ['-p', nativeProbeSandbox(root, os.homedir(), path.resolve(__dirname, '..')),
      candidate.command, ...candidate.args, `--gemini-dir=${path.join(home, '.gemini')}`, '--app-data-dir=antigravity-cli', `--log-file=${log}`],
    { cwd, detached: true, env: { ...candidate.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, stdio: ['pipe', 'pipe', 'pipe'] });
    const scope = new AntigravityProcessScope(child, token, inspector); scope.watch();
    let forced = false;
    const client = new AntigravityAcpClient(child, async () => {
      if (child.stdin?.writable) child.stdin.end();
      try { await awaitProbeExit(child, 2000); } catch { forced = true; }
      try { await scope.stop(); } finally { report.processDiagnostics = scope.diagnostics; }
    });
    const remove = client.subscribe(() => { throw new Error('Unexpected updater lifecycle activity'); });
    try {
      stage = 'normal-acp-idle';
      const started = Date.now();
      report.lifecycle = await inspectAntigravityUpdaterLifecycle(client, cwd, check);
      report.observedDurationMs = Date.now() - started;
      assert.ok(Number(report.observedDurationMs) >= 60000);
      stage = 'eof-drain'; client.endInput(); await awaitProbeExit(child);
      const closing = await client.closed; await client.close();
      assert.ok(['Antigravity ACP stdout ended', 'Antigravity ACP stdout closed', 'Antigravity ACP process exited', 'Antigravity ACP process closed'].includes(closing.message));
      assert.equal(forced, false); assert.equal(child.exitCode, 0);
      await check(); await verifyAntigravityExecutable(source.executable);
      Object.assign(report, { executableUnchanged: true, updaterStateUnchanged: true, cleanupVerified: true, passed: true });
    } finally { await client.close(); remove(); }
  } catch { report.passed = false; report.failedStage = stage; process.exitCode = 1; }
  finally {
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    process.stdout.write(`Private updater lifecycle evidence: ${root}\n`);
  }
}
main().catch(() => { process.stderr.write('Updater lifecycle preflight failed.\n'); process.exitCode = 1; });
