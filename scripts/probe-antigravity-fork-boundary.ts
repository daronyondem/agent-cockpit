import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';
import { nativeProbeSandbox, probeNativeVersion, runAnonymousProbeProcess } from './antigravityProbe';
import { antigravityNoForkSandbox } from './antigravityForkBoundary';

/** Explicit no-model research; no production/runtime profile switch is added. */
export async function probeAntigravityForkBoundary() {
  assert.equal(process.env.ANTIGRAVITY_FORK_BOUNDARY_PROBE, '1');
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64');
  const root = await fs.realpath(await fs.mkdtemp('/tmp/cockpit-antigravity-fork-boundary-'));
  await fs.chmod(root, 0o700);
  const home = path.join(root, 'home'), cwd = path.join(root, 'workspace');
  await fs.mkdir(home); await fs.mkdir(cwd);
  const report: Record<string, unknown> = { passed: false, platform: process.platform, arch: process.arch,
    os: os.release(), modelPrompts: 0, sharedAuthRead: false, productionLaunchEnabled: false,
    completeContainmentCertified: false, supportedProductionSandboxVerified: false };
  let stage = 'passive-resolution';
  try {
    const options = { profile: { id: 'fork-boundary', name: 'Fork boundary', harness: 'antigravity' as const,
      command: process.env.ANTIGRAVITY_PROBE_COMMAND || path.join(os.homedir(), '.local/bin/agy'),
      authMode: 'account' as const, createdAt: '', updatedAt: '' }, cwd, workspaceId: 'synthetic',
    baseEnv: { HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' } };
    const source = await resolveAntigravityRuntime(options);
    assert.equal(source.executable.sha256, 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a');
    const command = path.join(root, 'antigravity'); await fs.copyFile(source.command, command); await fs.chmod(command, 0o700);
    const candidate = await resolveAntigravityRuntime({ ...options, profile: { ...options.profile, command } });
    assert.equal(candidate.executable.sha256, source.executable.sha256, 'Copied research executable changed');
    await verifyAntigravityExecutable(source.executable);
    const sandbox = antigravityNoForkSandbox(nativeProbeSandbox(root, os.homedir(), path.resolve(__dirname, '..')));
    report.executableSha256 = candidate.executable.sha256;
    stage = 'restricted-version'; await probeNativeVersion(candidate.command, cwd, candidate.env, sandbox);
    await verifyAntigravityExecutable(candidate.executable);
    report.restrictedVersionVerified = true;
    const token = crypto.randomUUID(), log = path.join(root, 'native.log');
    await fs.writeFile(log, '', { mode: 0o600 });
    stage = 'restricted-anonymous-acp';
    report.anonymousAcp = await runAnonymousProbeProcess(candidate.command, [...candidate.args,
      `--gemini-dir=${path.join(home, '.gemini')}`, '--app-data-dir=antigravity-cli', `--log-file=${log}`], cwd,
    { ...candidate.env, [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token }, token, sandbox);
    report.anonymousAcpCompatible = true; report.cleanupVerified = true;
    await verifyAntigravityExecutable(source.executable); await verifyAntigravityExecutable(candidate.executable);
    report.executableUnchanged = true;
    report.passed = true;
  } catch {
    report.passed = false; report.failedStage = stage;
    report.failureCategory = stage === 'restricted-anonymous-acp' ? 'anonymous-acp-or-drain-unverified'
      : stage === 'restricted-version' ? 'version-or-pin-unverified' : 'preflight-unverified';
    process.exitCode = 1;
  }
  finally {
    await fs.writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    process.stdout.write(`Private fork boundary evidence: ${root}\n`);
  }
}
if (require.main === module) void probeAntigravityForkBoundary().catch(() => {
  process.stderr.write('Fork boundary preflight failed.\n'); process.exitCode = 1;
});
