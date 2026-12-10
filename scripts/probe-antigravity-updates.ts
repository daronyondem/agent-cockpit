import assert from 'assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { CliUpdateService } from '../src/services/cliUpdateService';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { startAntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import {
  ANTIGRAVITY_REVIEWED_SHA256,
  ANTIGRAVITY_REVIEWED_VERSION,
  inspectAntigravityExecutable,
  resolveAntigravityRuntime,
  verifyAntigravityExecutable,
} from '../src/services/backends/antigravityRuntime';
import { antigravityPassiveEnv, parseAntigravityCliVersion } from '../src/services/antigravityInstallation';
import { isNewerAntigravityVersion } from '../src/services/antigravityUpdates';
import { BackendRegistry } from '../src/services/backends/registry';
import type { CliProfile, Settings } from '../src/types';

export function antigravityUpdatesReport(results: Record<string, unknown>, meta: {
  revision: string;
  dirty: boolean;
}) {
  return {
    schemaVersion: 1,
    scope: 'A43-disposable-cli-updates',
    cliVersion: typeof results.cliVersion === 'string' ? results.cliVersion : ANTIGRAVITY_REVIEWED_VERSION,
    executableSha256: typeof results.executableSha256 === 'string' ? results.executableSha256 : ANTIGRAVITY_REVIEWED_SHA256,
    updatedCliVersion: typeof results.updatedCliVersion === 'string' ? results.updatedCliVersion : null,
    updatedExecutableSha256: typeof results.updatedExecutableSha256 === 'string' ? results.updatedExecutableSha256 : null,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    revision: /^[a-f0-9]{40}$/.test(meta.revision) ? meta.revision : null,
    dirty: meta.dirty,
    passed: Boolean(results.passed),
    prompts: 0,
    promptRetried: false,
    upstreamManifestVersion: typeof results.upstreamManifestVersion === 'string' ? results.upstreamManifestVersion : null,
    passiveCheckPreservedBinaryAndHome: Boolean(results.passiveCheckPreservedBinaryAndHome),
    activeWorkBlockedUpdate: Boolean(results.activeWorkBlockedUpdate),
    failedUpdateDrainedRuntimeWithoutRetry: Boolean(results.failedUpdateDrainedRuntimeWithoutRetry),
    liveSelfUpdateAndAcpInitializeVerified: Boolean(results.liveSelfUpdateAndAcpInitializeVerified),
    hostBinaryUntouched: Boolean(results.hostBinaryUntouched),
    disposableInstallationRemoved: Boolean(results.disposableInstallationRemoved),
    cleanupVerified: Boolean(results.cleanupVerified),
  };
}

async function main(): Promise<void> {
  assert.equal(process.env.ANTIGRAVITY_UPDATE_PROBE, '1', 'Set ANTIGRAVITY_UPDATE_PROBE=1 to run the disposable CLI update probe');
  assert.equal(process.platform, 'darwin');
  assert.equal(process.arch, 'arm64');

  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim());

  if (process.argv[2] !== '--fixture') {
    const hostAgy = process.env.ANTIGRAVITY_PROBE_COMMAND || path.join(os.homedir(), '.local/bin/agy');
    const hostPin = await inspectAntigravityExecutable(hostAgy);
    const root = fs.realpathSync(fs.mkdtempSync('/tmp/ag-updates-'));
    fs.chmodSync(root, 0o700);
    const fixtureHome = path.join(root, 'user home');
    fs.mkdirSync(fixtureHome, { mode: 0o700 });
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: fixtureHome,
      ANTIGRAVITY_SOURCE_BINARY: hostPin.path,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    };
    delete childEnv.AUTO_UPDATER_TEST_MODE;
    const child = spawnSync(process.execPath, ['--import', 'tsx', __filename, '--fixture', root], {
      cwd: process.cwd(),
      env: childEnv,
      stdio: 'inherit',
      timeout: 8 * 60_000,
    });
    await verifyAntigravityExecutable(hostPin);
    const reportPath = path.join(root, 'compatibility-report.json');
    if (fs.existsSync(reportPath)) {
      const parsed = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
      parsed.hostBinaryUntouched = true;
      parsed.passed = Boolean(parsed.passed && child.status === 0);
      fs.writeFileSync(reportPath, JSON.stringify(parsed, null, 2), { mode: 0o600 });
    }
    process.stdout.write(`${child.status === 0 ? 'PASS' : 'FAIL'} Antigravity updates probe: ${reportPath}\n`);
    assert.equal(child.status, 0, 'Disposable Antigravity updates probe failed');
    return;
  }

  const root = process.argv[3];
  const fixtureHome = path.join(root, 'user home');
  assert.equal(process.env.HOME, fixtureHome);
  const sourceBinary = process.env.ANTIGRAVITY_SOURCE_BINARY!;
  const cwd = path.join(root, 'workspace');
  fs.mkdirSync(cwd, { recursive: true });
  const targetBin = path.join(fixtureHome, '.local/bin/agy');
  fs.mkdirSync(path.dirname(targetBin), { recursive: true });
  fs.copyFileSync(sourceBinary, targetBin);
  fs.chmodSync(targetBin, 0o755);

  const results: Record<string, unknown> = { passed: false };
  let runtimeClosed = false;
  const sessions = new AntigravitySessions(async candidate => ({
    client: { isClosed: false },
    close: async () => { runtimeClosed = true; },
    get isClosed() { return runtimeClosed; },
    fingerprint: candidate.fingerprint,
  }) as any);
  const adapter = new AntigravityAdapter({ workingDir: cwd, sessions });
  const registry = new BackendRegistry();
  registry.register(adapter);

  try {
    const initialPin = await inspectAntigravityExecutable(targetBin);
    const initialVersionOut = spawnSync(initialPin.path, ['--version'], {
      encoding: 'utf8',
      env: antigravityPassiveEnv(),
      timeout: 5_000,
    }).stdout;
    const initialVersion = parseAntigravityCliVersion(initialVersionOut || '');
    assert.ok(initialVersion, 'Initial disposable binary did not report a valid version');
    results.cliVersion = initialVersion;
    results.executableSha256 = initialPin.sha256;

    const profile: CliProfile = {
      id: 'ag-fixture',
      name: 'Antigravity Fixture',
      harness: 'antigravity',
      authMode: 'account',
      env: { PRIVATE_SECRET: 'fixture-secret' },
      createdAt: '',
      updatedAt: '',
    };
    const settings: Settings = { theme: 'light', sendBehavior: 'enter', systemPrompt: '', cliProfiles: [profile] };

    // 1. Passive check on disposable binary preserves binary and HOME without blocking updates.
    const service = new CliUpdateService(cwd);
    const liveCheck = await service.checkNow(async () => settings);
    assert.equal(liveCheck.items.length, 1);
    const liveItem = liveCheck.items[0];
    assert.equal(liveItem.currentVersion, initialVersion);
    assert.equal(liveItem.resolvedPath, initialPin.path);
    assert.equal(liveItem.installMethod, 'self-update');
    assert.equal(liveItem.updateSupported, true);
    assert.equal(liveItem.blocksAutoUpdate, false);
    assert.equal(liveItem.updateCaution, null);
    assert.ok(liveItem.latestVersion, 'Upstream manifest did not return a latest version');
    assert.equal(liveItem.updateAvailable, isNewerAntigravityVersion(liveItem.latestVersion, initialVersion));
    await verifyAntigravityExecutable(initialPin);
    assert.equal(fs.existsSync(path.join(fixtureHome, '.gemini')), false);
    results.passiveCheckPreservedBinaryAndHome = true;
    results.upstreamManifestVersion = liveItem.latestVersion;

    // 2. Active-work gate blocks update before running agy update.
    const originalExec = (service as any)._exec.bind(service);
    let updateInvocations = 0;
    let simulateNextUpdateFailure = true;
    (service as any)._exec = async (cmd: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number) => {
      if (args[0] === 'update') {
        updateInvocations++;
        assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, undefined);
        assert.equal(env.PRIVATE_SECRET, undefined);
        if (simulateNextUpdateFailure) {
          simulateNextUpdateFailure = false;
          throw new Error('simulated single-attempt updater failure');
        }
      }
      return originalExec(cmd, args, env, timeoutMs);
    };

    const activeBlocked = await service.triggerUpdate(liveItem.id, {
      loadSettings: async () => settings,
      hasActiveStreams: () => true,
      onUpdated: () => registry.shutdownAll(),
    });
    assert.equal(activeBlocked.success, false);
    assert.equal(updateInvocations, 0);
    results.activeWorkBlockedUpdate = true;

    // 3. Single-attempt failure drains cached runtimes and never retries automatically.
    runtimeClosed = false;
    const lease = await sessions.acquire('conv-before-update', {
      command: initialPin.path,
      args: ['acp'],
      cwd,
      env: { HOME: fixtureHome, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      executable: initialPin,
      fingerprint: 'before-update',
      launchPolicy: 'local-reviewed-chat',
    });
    lease.release();

    const failedAttempt = await service.triggerUpdate(liveItem.id, {
      loadSettings: async () => settings,
      hasActiveStreams: () => false,
      onUpdated: () => registry.shutdownAll(),
    });
    assert.equal(failedAttempt.success, false);
    assert.equal(updateInvocations, 1);
    assert.equal(runtimeClosed, true);
    results.failedUpdateDrainedRuntimeWithoutRetry = true;

    // 4. Real explicit update executes agy update to upstream latest, drains runtimes, and passes real ACP initialize.
    runtimeClosed = false;
    const secondLease = await sessions.acquire('conv-before-real-update', {
      command: initialPin.path,
      args: ['acp'],
      cwd,
      env: { HOME: fixtureHome, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      executable: initialPin,
      fingerprint: 'before-real-update',
      launchPolicy: 'local-reviewed-chat',
    });
    secondLease.release();

    const succeeded = await service.triggerUpdate(liveItem.id, {
      loadSettings: async () => settings,
      hasActiveStreams: () => false,
      onUpdated: () => registry.shutdownAll(),
    });
    assert.equal(succeeded.success, true, succeeded.error);
    assert.equal(updateInvocations, 2);
    assert.equal(runtimeClosed, true);
    assert.ok(succeeded.item?.currentVersion);
    assert.equal(isNewerAntigravityVersion(liveItem.latestVersion, succeeded.item.currentVersion), false);
    assert.equal(succeeded.item.updateAvailable, false);
    assert.equal(succeeded.item.updateSupported, true);

    const refreshedPin = await inspectAntigravityExecutable(targetBin);
    results.updatedCliVersion = succeeded.item.currentVersion;
    results.updatedExecutableSha256 = refreshedPin.sha256;

    // Boot real anonymous ACP runtime on the updated binary to prove protocol compatibility.
    const updatedCandidate = await resolveAntigravityRuntime({
      profile: {
        id: 'ag-updated-acp',
        name: 'Updated Antigravity',
        harness: 'antigravity',
        authMode: 'account',
        command: targetBin,
        createdAt: '',
        updatedAt: '',
      },
      cwd,
      workspaceId: 'ag-updated-acp',
      managedEnv: { HOME: fixtureHome, AUTO_UPDATER_TEST_MODE: undefined },
    });
    const acpRuntime = await startAntigravityNativeRuntime(updatedCandidate, new AbortController().signal, () => {});
    try {
      assert.equal(acpRuntime.version, succeeded.item.currentVersion);
      assert.equal(acpRuntime.nativeImage, true);
    } finally {
      await acpRuntime.close();
    }
    await verifyAntigravityExecutable(refreshedPin);
    results.liveSelfUpdateAndAcpInitializeVerified = true;

    await registry.shutdownAll({ permanent: true });
    fs.rmSync(path.join(fixtureHome, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(fixtureHome, '.gemini'), { recursive: true, force: true });
    fs.rmSync(path.join(fixtureHome, '.cache'), { recursive: true, force: true });
    results.disposableInstallationRemoved = !fs.existsSync(targetBin);
    results.cleanupVerified = Boolean(results.disposableInstallationRemoved);
    results.passed = Boolean(
      results.passiveCheckPreservedBinaryAndHome
      && results.activeWorkBlockedUpdate
      && results.failedUpdateDrainedRuntimeWithoutRetry
      && results.liveSelfUpdateAndAcpInitializeVerified
      && results.cleanupVerified,
    );
    fs.writeFileSync(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityUpdatesReport(results, { revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    await registry.shutdownAll({ permanent: true }).catch(() => {});
    fs.rmSync(path.join(fixtureHome, '.local'), { recursive: true, force: true });
    fs.rmSync(path.join(fixtureHome, '.gemini'), { recursive: true, force: true });
    fs.rmSync(path.join(fixtureHome, '.cache'), { recursive: true, force: true });
    results.disposableInstallationRemoved = !fs.existsSync(targetBin);
    results.cleanupVerified = Boolean(results.disposableInstallationRemoved);
    fs.writeFileSync(path.join(root, 'private-failure.log'), error instanceof Error ? error.stack || error.message : String(error), { mode: 0o600, flag: 'wx' });
    fs.writeFileSync(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityUpdatesReport(results, { revision, dirty }), null, 2), { mode: 0o600, flag: 'wx' });
    throw error;
  }
}

if (require.main === module) {
  void main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
