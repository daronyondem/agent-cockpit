import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { InstallDoctorService } from '../src/services/installDoctorService';
import {
  ANTIGRAVITY_REVIEWED_SHA256,
  ANTIGRAVITY_REVIEWED_VERSION,
  inspectAntigravityExecutable,
  resolveAntigravityRuntime,
  verifyAntigravityExecutable,
} from '../src/services/backends/antigravityRuntime';
import type { CliProfile, InstallStatus } from '../src/types';

export function antigravityInstallReport(results: Record<string, unknown>, meta: {
  revision: string;
  dirty: boolean;
}) {
  return {
    schemaVersion: 1,
    scope: 'A42-disposable-standalone-install',
    cliVersion: typeof results.cliVersion === 'string' ? results.cliVersion : ANTIGRAVITY_REVIEWED_VERSION,
    executableSha256: typeof results.executableSha256 === 'string' ? results.executableSha256 : ANTIGRAVITY_REVIEWED_SHA256,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    revision: /^[a-f0-9]{40}$/.test(meta.revision) ? meta.revision : null,
    dirty: meta.dirty,
    passed: Boolean(results.passed),
    prompts: 0,
    promptRetried: false,
    initiallyMissing: Boolean(results.initiallyMissing),
    installAndImmediateDetection: Boolean(results.installAndImmediateDetection),
    verifiedBinarySha256: Boolean(results.verifiedBinarySha256),
    overwriteBlockedOnceInstalled: Boolean(results.overwriteBlockedOnceInstalled),
    spacedCommandOverrideVerified: Boolean(results.spacedCommandOverrideVerified),
    noShellProfileChanges: Boolean(results.noShellProfileChanges),
    noCredentialsCreated: Boolean(results.noCredentialsCreated),
    hostBinaryUntouched: Boolean(results.hostBinaryUntouched),
    disposableInstallationRemoved: Boolean(results.disposableInstallationRemoved),
    cleanupVerified: Boolean(results.cleanupVerified),
    authenticationCertified: false,
  };
}

async function main(): Promise<void> {
  assert.equal(process.env.ANTIGRAVITY_INSTALL_PROBE, '1', 'Set ANTIGRAVITY_INSTALL_PROBE=1 to run the disposable install probe');
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');

  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim());

  if (process.argv[2] !== '--fixture') {
    const hostAgy = path.join(os.homedir(), '.local/bin/agy');
    const hostPin = fs.existsSync(hostAgy) ? await inspectAntigravityExecutable(hostAgy) : null;
    const root = fs.realpathSync(fs.mkdtempSync('/tmp/ag-install-'));
    fs.chmodSync(root, 0o700);
    const fixtureHome = path.join(root, 'user home');
    fs.mkdirSync(fixtureHome, { mode: 0o700 });
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: fixtureHome,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    };
    delete childEnv.AUTO_UPDATER_TEST_MODE;
    const child = spawnSync(process.execPath, ['--import', 'tsx', __filename, '--fixture', root], {
      cwd: process.cwd(),
      env: childEnv,
      stdio: 'inherit',
      timeout: 12 * 60_000,
    });
    if (hostPin) await verifyAntigravityExecutable(hostPin);
    const reportPath = path.join(root, 'compatibility-report.json');
    if (fs.existsSync(reportPath)) {
      const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
      parsed.hostBinaryUntouched = true;
      parsed.passed = Boolean(parsed.passed && child.status === 0);
      fs.writeFileSync(reportPath, JSON.stringify(parsed, null, 2), { mode: 0o600 });
    }
    process.stdout.write(`${child.status === 0 ? 'PASS' : 'FAIL'} Antigravity install probe: ${reportPath}\n`);
    assert.equal(child.status, 0, 'Disposable Antigravity install probe failed');
    return;
  }

  const root = process.argv[3];
  const fixtureHome = path.join(root, 'user home');
  assert.equal(process.env.HOME, fixtureHome);
  const zshrc = path.join(fixtureHome, '.zshrc');
  const originalZshrc = '# Existing user shell configuration\n';
  fs.writeFileSync(zshrc, originalZshrc, { mode: 0o600 });
  const appRoot = path.join(root, 'app folder');
  const dataRoot = path.join(root, 'data');
  fs.mkdirSync(appRoot, { recursive: true });
  const now = new Date().toISOString();
  const results: Record<string, unknown> = { passed: false };

  const doctor = new InstallDoctorService({
    appRoot,
    dataRoot,
    installStateService: { getStatus: () => ({ channel: 'dev', appDir: appRoot, dataDir: dataRoot } as InstallStatus) } as any,
    detectHomebrew: async () => false,
    detectPandoc: async () => ({ available: false, binaryPath: null, version: null, checkedAt: now }),
    detectLibreOffice: async () => ({ available: false, binaryPath: null, checkedAt: now }),
  });

  try {
    const before = (await doctor.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    assert.equal(before.status, 'warning');
    assert.ok(before.installActions?.some(item => item.id === 'antigravity-cli:official-install'));
    results.initiallyMissing = true;

    const installed = await doctor.runInstallAction('antigravity-cli:official-install');
    fs.writeFileSync(path.join(root, 'private-installer-result.json'), JSON.stringify(installed, null, 2), { mode: 0o600, flag: 'wx' });
    assert.equal(installed.success, true, installed.error);
    const refreshed = installed.doctor?.checks.find(item => item.id === 'antigravity-cli');
    assert.equal(refreshed?.status, 'ok');
    assert.match(refreshed?.summary || '', /Login has not been checked/);
    assert.equal(process.env.PATH?.includes('.local/bin'), false);
    results.installAndImmediateDetection = true;

    const targetBin = path.join(fixtureHome, '.local/bin/agy');
    const pin = await inspectAntigravityExecutable(targetBin);
    assert.match(pin.sha256, /^[a-f0-9]{64}$/);
    const versionRun = spawnSync(pin.path, ['--version'], {
      encoding: 'utf8',
      env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      timeout: 5_000,
    });
    const installedVersion = (versionRun.stdout || '').trim().replace(/^v/, '');
    assert.match(installedVersion, /^\d+\.\d+\.\d+/);
    results.cliVersion = installedVersion;
    results.executableSha256 = pin.sha256;
    results.verifiedBinarySha256 = true;

    const overwriteAttempt = await doctor.runInstallAction('antigravity-cli:official-install');
    assert.equal(overwriteAttempt.success, false);
    assert.equal(overwriteAttempt.error, 'Install action not found.');
    results.overwriteBlockedOnceInstalled = true;

    const spacedOverride = path.join(root, 'custom tools', 'agy override');
    fs.mkdirSync(path.dirname(spacedOverride), { recursive: true });
    fs.symlinkSync(pin.path, spacedOverride);
    const profile: CliProfile = {
      id: 'fixture',
      name: 'fixture',
      harness: 'antigravity',
      authMode: 'account',
      command: spacedOverride,
      createdAt: now,
      updatedAt: now,
    };
    const runtime = await resolveAntigravityRuntime({ profile, cwd: appRoot, workspaceId: 'fixture' });
    assert.equal(runtime.executable.sha256, pin.sha256);
    assert.equal(runtime.command, pin.path);
    results.spacedCommandOverrideVerified = true;

    assert.equal(fs.readFileSync(zshrc, 'utf8'), originalZshrc);
    assert.equal(fs.existsSync(path.join(fixtureHome, '.bashrc')), false);
    assert.equal(fs.existsSync(path.join(fixtureHome, '.zprofile')), false);
    results.noShellProfileChanges = true;

    assert.equal(fs.existsSync(path.join(fixtureHome, '.gemini')), false);
    results.noCredentialsCreated = true;

    fs.rmSync(path.join(fixtureHome, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'custom tools'), { recursive: true, force: true });
    results.disposableInstallationRemoved = !fs.existsSync(targetBin);
    results.cleanupVerified = Boolean(results.disposableInstallationRemoved);
    results.passed = Boolean(
      results.initiallyMissing
      && results.installAndImmediateDetection
      && results.verifiedBinarySha256
      && results.overwriteBlockedOnceInstalled
      && results.spacedCommandOverrideVerified
      && results.noShellProfileChanges
      && results.noCredentialsCreated
      && results.cleanupVerified,
    );
    fs.writeFileSync(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityInstallReport(results, { revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    fs.rmSync(path.join(fixtureHome, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'custom tools'), { recursive: true, force: true });
    results.disposableInstallationRemoved = !fs.existsSync(path.join(fixtureHome, '.local/bin/agy'));
    results.cleanupVerified = Boolean(results.disposableInstallationRemoved);
    fs.writeFileSync(path.join(root, 'private-failure.log'), error instanceof Error ? error.stack || error.message : String(error), { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityInstallReport(results, { revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
    throw error;
  }
}

if (require.main === module) {
  void main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
