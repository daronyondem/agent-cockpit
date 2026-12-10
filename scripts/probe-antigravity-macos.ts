import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import net from 'net';
import os from 'os';
import path from 'path';
import { execFile, spawnSync } from 'child_process';
import { promisify } from 'util';
import { setTimeout as delay } from 'timers/promises';
import type { Browser, Page } from '@playwright/test';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { Conversation } from '../src/contracts/responses';
import type { AntigravityExecutablePin, AntigravityProcessIdentity, CliProfile, EffortLevel, ModelOption } from '../src/types';
import { antigravityUiCommandFixture, antigravityUiDecision, antigravityUiDecisionInput, type AntigravityUiDecisionPolicy } from './antigravityUiScenarios';

const exec = promisify(execFile);
const { buildAntigravityNative } = require('./build-antigravity-native') as {
  buildAntigravityNative(options: { root: string; outDir: string }): { sha256: string; sourceSha256: string };
};

export const ANTIGRAVITY_MACOS_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256 = 'b566d14b813fc21e802c65d5dbb306bc5572b319c6903c3c862a267d04663eba';
const PROFILE_ID = 'antigravity-macos-fixture';
const PROFILE_NAME = 'Antigravity macOS packaged';
const LOCK_PATH = '/tmp/agent-cockpit-antigravity-macos-compat.lock';

export interface AntigravityMacosResults {
  stage: string;
  passed: boolean;
  inferenceAttempts: number;
  localReleasePackageVerified: boolean;
  packagedHelperVerified: boolean;
  sourceCompilationAtInstallOrStartup: boolean;
  packagedInstallWithRealDependenciesAndSymlink: boolean;
  currentUserLaunchAgentStartedPrivatePm2: boolean;
  exactPackageVersionHealth: boolean;
  packagedMobileAssetsServed: boolean;
  remoteAuthWallRetained: boolean;
  sharedTerminalAuthCheckLoginVerified: boolean;
  modelScopedMetadataVerified: boolean;
  desktopPermissionAllowAndWriteVerified: boolean;
  observedPinnedAgyDescendants: number;
  pm2RestartDrainedObservedProcesses: boolean;
  coldSessionResumeAfterPm2RestartVerified: boolean;
  desktopStopDrainedLiveCommandWithoutReplay: boolean;
  postStopTurnRecovered: boolean;
  cleanupVerified: boolean;
  launchAgentRemoved: boolean;
  observedProcessesGone: boolean;
  normalExecutableUnchanged: boolean;
  normalServiceUntouched: boolean;
  disposableInstallationAndPm2StateRemoved: boolean;
}

export function emptyAntigravityMacosResults(): AntigravityMacosResults {
  return {
    stage: 'preflight',
    passed: false,
    inferenceAttempts: 0,
    localReleasePackageVerified: false,
    packagedHelperVerified: false,
    sourceCompilationAtInstallOrStartup: false,
    packagedInstallWithRealDependenciesAndSymlink: false,
    currentUserLaunchAgentStartedPrivatePm2: false,
    exactPackageVersionHealth: false,
    packagedMobileAssetsServed: false,
    remoteAuthWallRetained: false,
    sharedTerminalAuthCheckLoginVerified: false,
    modelScopedMetadataVerified: false,
    desktopPermissionAllowAndWriteVerified: false,
    observedPinnedAgyDescendants: 0,
    pm2RestartDrainedObservedProcesses: false,
    coldSessionResumeAfterPm2RestartVerified: false,
    desktopStopDrainedLiveCommandWithoutReplay: false,
    postStopTurnRecovered: false,
    cleanupVerified: false,
    launchAgentRemoved: false,
    observedProcessesGone: false,
    normalExecutableUnchanged: false,
    normalServiceUntouched: false,
    disposableInstallationAndPm2StateRemoved: false,
  };
}

export function validateAntigravityMacosProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_MACOS_PROBE, '1', 'Set ANTIGRAVITY_MACOS_PROBE=1 for native packaged macOS acceptance');
  assert.equal(env.ANTIGRAVITY_MACOS_ASSETS_READY, '1', 'Set ANTIGRAVITY_MACOS_ASSETS_READY=1 after frozen-source full Jest and client builds');
  assert.equal(platform, 'darwin', 'Packaged macOS acceptance requires darwin');
  assert.equal(arch, 'arm64', 'Packaged Antigravity acceptance requires arm64');
  assert.match(node, /^v26\./, 'Use the installed Node 26 runtime');
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined, 'Test updater policy is not native evidence');
}

/** Retain shared terminal HOME/Keychain while isolating PM2_HOME inside /private/tmp/ag-macos-*. */
export function antigravityMacosLaunchEnv(home: string, pm2Home: string): Record<string, string> {
  assert.ok(path.isAbsolute(home) && home.length > 1, 'Shared terminal HOME must be absolute');
  assert.ok(
    path.isAbsolute(pm2Home) && /^\/(?:private\/)?tmp\/ag-macos-[a-zA-Z0-9]{6}\/pm2$/.test(pm2Home),
    'Private PM2_HOME must live inside a short /tmp/ag-macos-* scratch root',
  );
  assert.notEqual(home, pm2Home);
  return { PM2_HOME: pm2Home, HOME: home, LANG: 'en_US.UTF-8' };
}

/** Fixed sanitized projection: no native prose, secrets, session IDs, or private filesystem paths. */
export function antigravityMacosReport(results: AntigravityMacosResults, meta: {
  packageVersion: string;
  helperSha256?: string;
  macOS?: string;
  revision?: string | null;
  dirty?: boolean;
}) {
  assert.ok(Number.isSafeInteger(results.inferenceAttempts) && results.inferenceAttempts >= 0);
  assert.ok(Number.isSafeInteger(results.observedPinnedAgyDescendants) && results.observedPinnedAgyDescendants >= 0);
  if (results.passed) {
    assert.equal(results.stage, 'complete');
    assert.equal(results.inferenceAttempts, 5, 'Expected Check login + 4 single-attempt Desktop turns');
    assert.equal(results.sourceCompilationAtInstallOrStartup, false);
    assert.ok(results.localReleasePackageVerified && results.packagedHelperVerified);
    assert.ok(results.packagedInstallWithRealDependenciesAndSymlink && results.currentUserLaunchAgentStartedPrivatePm2);
    assert.ok(results.exactPackageVersionHealth && results.packagedMobileAssetsServed && results.remoteAuthWallRetained);
    assert.ok(results.sharedTerminalAuthCheckLoginVerified && results.modelScopedMetadataVerified);
    assert.ok(results.desktopPermissionAllowAndWriteVerified && results.observedPinnedAgyDescendants >= 1);
    assert.ok(results.pm2RestartDrainedObservedProcesses && results.coldSessionResumeAfterPm2RestartVerified);
    assert.ok(results.desktopStopDrainedLiveCommandWithoutReplay && results.postStopTurnRecovered);
    assert.ok(results.cleanupVerified && results.launchAgentRemoved && results.observedProcessesGone);
    assert.ok(results.normalExecutableUnchanged && results.normalServiceUntouched && results.disposableInstallationAndPm2StateRemoved);
    assert.match(meta.helperSha256 || '', /^[a-f0-9]{64}$/);
  }
  const allowedStage = /^(preflight|packaging|installer-helpers|launch-agent|service-auth|desktop-turn-1|pm2-restart|desktop-resume|desktop-stop|desktop-recovery|cleanup|complete)$/;
  return {
    schemaVersion: 1,
    scope: 'packaged-macos-launchagent-private-pm2-shared-auth',
    cliVersion: '1.5.9',
    packageVersion: meta.packageVersion,
    executableSha256: ANTIGRAVITY_MACOS_SHA256,
    helperSha256: meta.helperSha256 || null,
    helperSourceSha256: ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256,
    platform: process.platform,
    arch: process.arch,
    macOS: meta.macOS || null,
    node: process.version,
    revision: meta.revision && /^[a-f0-9]{40}$/.test(meta.revision) ? meta.revision : null,
    dirty: Boolean(meta.dirty),
    stage: allowedStage.test(results.stage) ? results.stage : 'unknown',
    passed: results.passed,
    inferenceAttempts: results.inferenceAttempts,
    promptRetried: false,
    realAdapter: true,
    sharedTerminalAuth: true,
    startupTrigger: 'explicit-kickstart-run-at-load-plist',
    localReleasePackageVerified: results.localReleasePackageVerified,
    packagedHelperVerified: results.packagedHelperVerified,
    sourceCompilationAtInstallOrStartup: results.sourceCompilationAtInstallOrStartup,
    packagedInstallWithRealDependenciesAndSymlink: results.packagedInstallWithRealDependenciesAndSymlink,
    currentUserLaunchAgentStartedPrivatePm2: results.currentUserLaunchAgentStartedPrivatePm2,
    exactPackageVersionHealth: results.exactPackageVersionHealth,
    packagedMobileAssetsServed: results.packagedMobileAssetsServed,
    remoteAuthWallRetained: results.remoteAuthWallRetained,
    sharedTerminalAuthCheckLoginVerified: results.sharedTerminalAuthCheckLoginVerified,
    modelScopedMetadataVerified: results.modelScopedMetadataVerified,
    desktopPermissionAllowAndWriteVerified: results.desktopPermissionAllowAndWriteVerified,
    observedPinnedAgyDescendants: results.observedPinnedAgyDescendants,
    pm2RestartDrainedObservedProcesses: results.pm2RestartDrainedObservedProcesses,
    coldSessionResumeAfterPm2RestartVerified: results.coldSessionResumeAfterPm2RestartVerified,
    desktopStopDrainedLiveCommandWithoutReplay: results.desktopStopDrainedLiveCommandWithoutReplay,
    postStopTurnRecovered: results.postStopTurnRecovered,
    cleanupVerified: results.cleanupVerified,
    launchAgentRemoved: results.launchAgentRemoved,
    observedProcessesGone: results.observedProcessesGone,
    normalExecutableUnchanged: results.normalExecutableUnchanged,
    normalServiceUntouched: results.normalServiceUntouched,
    disposableInstallationAndPm2StateRemoved: results.disposableInstallationAndPm2StateRemoved,
    publicReleaseDownloadCertified: false,
    privateNodeBootstrapCertified: false,
    newUserLoginTriggerCertified: false,
    macosX64Certified: false,
    linuxCertified: false,
    windowsCertified: false,
    accountIsolationCertified: false,
    escapedChildContainmentCertified: false,
  };
}

async function readNormalLaunchAgentPid(uid: number): Promise<string> {
  try {
    const { stdout } = await exec('/bin/launchctl', ['print', `gui/${uid}/com.agent-cockpit.server`], { timeout: 5_000 });
    return stdout.match(/\bpid = (\d+)/)?.[1] || 'loaded-no-pid';
  } catch {
    return 'absent';
  }
}

async function allocateLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as net.AddressInfo).port;
      server.close(err => err ? reject(err) : resolve(port));
    });
  });
}

function selectCatalogModel(body: unknown, targetModelId?: string): { model: ModelOption; effort: EffortLevel } {
  const payload = body as { profileId?: string; backend?: { id?: string; models?: ModelOption[]; modelCatalog?: { source?: string } } };
  assert.equal(payload.profileId, PROFILE_ID);
  assert.equal(payload.backend?.id, 'antigravity');
  assert.notEqual(payload.backend?.modelCatalog?.source, 'fallback');
  const models = payload.backend?.models || [];
  const model = targetModelId
    ? models.find(item => item.id === targetModelId && item.supportedEffortLevels?.length)
    : models.find(item => item.default && item.supportedEffortLevels?.length);
  assert.ok(model && typeof model.id === 'string' && model.id, 'Expected native Antigravity model with effort metadata');
  const effort: EffortLevel = model.supportedEffortLevels!.includes('low') ? 'low' : model.supportedEffortLevels![0];
  return { model, effort };
}

async function main(): Promise<void> {
  validateAntigravityMacosProbe(process.env, process.platform, process.arch, process.version);
  const repo = await fs.realpath(path.resolve(__dirname, '..'));
  for (const client of ['v2-built', 'mobile-built']) {
    const html = await fs.readFile(path.join(repo, 'public', client, 'index.html'), 'utf8');
    assert.match(html, /assets\/[^"']+\.js/, 'Production client assets are missing; build before running probe');
  }
  const { chromium, expect: baseExpect } = await import('@playwright/test');
  await fs.access(chromium.executablePath());
  const expect = baseExpect.configure({ timeout: 120_000 });

  const uid = process.getuid!();
  const normalServiceBefore = await readNormalLaunchAgentPid(uid);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-macos-'));
  await fs.chmod(root, 0o700);
  const lock = await fs.open(LOCK_PATH, 'wx', 0o600);
  await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
  await lock.close();

  const install = path.join(root, 'app');
  const current = path.join(install, 'current');
  const data = path.join(install, 'data');
  const home = path.join(root, 'home');
  const pm2Home = path.join(root, 'pm2');
  const workspace = path.join(root, 'ws');
  const assets = path.join(root, 'assets');
  const helperBuild = path.join(root, 'helper-build');
  const label = `com.agent-cockpit.antigravity-probe.${crypto.randomBytes(8).toString('hex')}`;
  const plist = path.join(home, 'Library/LaunchAgents', `${label}.plist`);

  const packageVersion = (JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8')) as { version: string }).version;
  const macOS = (await exec('/usr/bin/sw_vers', ['-productVersion'])).stdout.trim();
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout.trim());

  const results = emptyAntigravityMacosResults();
  const setStage = (name: string) => { results.stage = name; process.stdout.write(`Antigravity macOS: ${name}\n`); };

  const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
  const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
  const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');

  let browser: Browser | undefined;
  let loaded = false;
  let interrupted = false;
  let observationFailed = false;
  let failureMessage: string | undefined;
  let helperSha256: string | undefined;
  let packagedHelper: AntigravityExecutablePin | undefined;
  let packagedHelperMtimeBefore: number | undefined;
  let executableBefore = '';
  let executableMtimeBefore = 0;
  let inspector: ReturnType<typeof antigravityMacInspector> | undefined;
  let daemonIdentity: AntigravityProcessIdentity | undefined;
  let activeServerPid: number | undefined;
  const allObserved = new Map<number, AntigravityProcessIdentity>();
  const generationObserved = new Map<number, AntigravityProcessIdentity>();
  let watcher: NodeJS.Timeout | undefined;
  let inspection: Promise<void> = Promise.resolve();

  const interrupt = () => { interrupted = true; void browser?.close().catch(() => {}); };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  const deadline = setTimeout(interrupt, 20 * 60_000);

  const cleanEnv = (): NodeJS.ProcessEnv => {
    const next = { ...process.env };
    delete next.COCKPIT_CORTEX_MCP_0_0;
    delete next.COCKPIT_CORTEX_MCP_0_1;
    delete next.COCKPIT_CORTEX_MCP_0_2;
    delete next.PM2_HOME;
    return next;
  };
  const run = async (command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number } = {}) =>
    exec(command, args, { cwd: repo, timeout: 90_000, maxBuffer: 8 * 1024 * 1024, env: cleanEnv(), ...options });

  const pm2 = async (args: string[]) => (await run(
    process.execPath,
    [path.join(current, 'node_modules/pm2/bin/pm2'), ...args],
    { cwd: current, env: { ...cleanEnv(), PM2_HOME: pm2Home, HOME: os.homedir() }, timeout: 45_000 },
  )).stdout;
  const pm2List = async () => JSON.parse(await pm2(['jlist', '--silent'])) as Array<{
    name: string;
    pid: number;
    pm2_env: { status: string; exit_code?: number };
  }>;

  async function observeGeneration(): Promise<void> {
    if (!inspector || !activeServerPid) return;
    const snapshot = await inspector.snapshot([activeServerPid, ...generationObserved.keys()]);
    const owned = new Set([activeServerPid, ...generationObserved.keys()]);
    let prev: number;
    do {
      prev = owned.size;
      for (const item of snapshot) if (owned.has(item.parent)) owned.add(item.pid);
    } while (prev !== owned.size);
    for (const item of snapshot) {
      if (!owned.has(item.pid) || item.zombie) continue;
      const prior = generationObserved.get(item.pid);
      assert.ok(!prior || (prior.started === item.started && prior.uid === item.uid && prior.realUid === item.realUid), 'Observed PID identity changed unexpectedly');
      generationObserved.set(item.pid, prior || item);
      allObserved.set(item.pid, prior || item);
    }
  }

  try {
    await fs.mkdir(workspace, { mode: 0o700 });
    await fs.mkdir(home, { mode: 0o700 });
    await fs.mkdir(path.join(data, 'chat'), { recursive: true, mode: 0o700 });
    await fs.writeFile(
      path.join(workspace, 'AGENTS.md'),
      '# Packaged macOS fixture\nOnly perform the exact requested prompt action inside this directory. Never modify a requested command, call unrelated tools, use web/MCP/Memory/KB/Context/Routines, read outside this directory, delegate, or retry.\n',
      { mode: 0o600 },
    );

    const startedAt = new Date().toISOString();
    const profile: CliProfile = {
      id: PROFILE_ID,
      name: PROFILE_NAME,
      harness: 'antigravity',
      authMode: 'account',
      command: process.env.ANTIGRAVITY_MACOS_COMMAND,
      createdAt: startedAt,
      updatedAt: startedAt,
    };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'macos-packaged-probe' });
    assert.equal(candidate.executable.sha256, ANTIGRAVITY_MACOS_SHA256);
    await verifyAntigravityExecutable(candidate.executable);
    executableBefore = candidate.executable.path;
    executableMtimeBefore = (await fs.stat(executableBefore)).mtimeMs;
    profile.command = executableBefore;

    setStage('packaging');
    const builtHelper = buildAntigravityNative({ root: repo, outDir: helperBuild });
    assert.equal(builtHelper.sourceSha256, ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256);
    await run(process.execPath, [
      'scripts/package-release.js',
      '--version', packageVersion,
      '--out-dir', assets,
      '--native-helper-dir', helperBuild,
    ], { timeout: 180_000 });
    await run('/usr/bin/shasum', ['-a', '256', '-c', 'SHA256SUMS'], { cwd: assets });
    const manifest = JSON.parse(await fs.readFile(path.join(assets, 'release-manifest.json'), 'utf8')) as {
      packageRoot: string;
      artifacts: Array<{ role: string; name: string }>;
      nativeHelpers: Array<{ sha256: string; sourceSha256: string }>;
    };
    assert.equal(manifest.nativeHelpers.length, 1);
    assert.equal(manifest.nativeHelpers[0].sha256, builtHelper.sha256);
    assert.equal(manifest.nativeHelpers[0].sourceSha256, ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256);
    results.localReleasePackageVerified = true;

    const archive = manifest.artifacts.find(item => item.role === 'app-tarball')?.name;
    assert.ok(archive, 'Release manifest missing app-tarball');
    const releases = path.join(install, 'releases');
    await fs.mkdir(releases, { recursive: true, mode: 0o700 });
    await run('/usr/bin/tar', ['-xzf', path.join(assets, archive), '-C', releases]);
    await fs.symlink(path.join(releases, manifest.packageRoot), current);
    assert.equal((await fs.lstat(current)).isSymbolicLink(), true);

    packagedHelper = await resolveAntigravityNativeHelper(current);
    assert.equal(packagedHelper.sha256, manifest.nativeHelpers[0].sha256);
    helperSha256 = packagedHelper.sha256;
    packagedHelperMtimeBefore = (await fs.stat(packagedHelper.path)).mtimeMs;
    inspector = antigravityMacInspector(packagedHelper);
    await verifyAntigravityExecutable(packagedHelper);
    results.packagedHelperVerified = true;

    const port = await allocateLoopbackPort();
    const base = `http://127.0.0.1:${port}`;
    setStage('installer-helpers');
    const installerSource = await fs.readFile(path.join(repo, 'scripts/install-macos.sh'), 'utf8');
    const boundary = installerSource.lastIndexOf('\nrequire_macos\n');
    assert.ok(boundary > 0, 'Unexpected scripts/install-macos.sh entrypoint boundary');
    const prepare = path.join(root, 'prepare.sh');
    await fs.writeFile(prepare, `${installerSource.slice(0, boundary)}
INSTALL_DIR="$A45_INSTALL_DIR"
PORT="$A45_PORT"
LAUNCH_AGENT_LABEL="$A45_LABEL"
NODE_RUNTIME_PATH="$(runtime_path_with_user_cli_bins "$PATH")"
install_dependencies "$INSTALL_DIR/current"
ensure_built_assets "$INSTALL_DIR/current" false
write_env_file "$INSTALL_DIR/current" "$INSTALL_DIR/data" "$A45_SECRET" "$A45_TOKEN" "$NODE_RUNTIME_PATH"
write_ecosystem_config "$INSTALL_DIR/current" "$INSTALL_DIR/data" "$A45_SECRET" "$A45_TOKEN" "$NODE_RUNTIME_PATH"
write_install_manifest "$INSTALL_DIR/data" production github-release "$A45_VERSION" "" "$INSTALL_DIR" "$INSTALL_DIR/current" "" "" "" "" "" "$(startup_kind)" "$(startup_name)"
write_helper_scripts "$INSTALL_DIR/current" "$NODE_RUNTIME_PATH"
HOME="$A45_HOME"
launchctl() { return 0; }
register_login_startup
`, { mode: 0o700 });

    await run('/bin/bash', [prepare], {
      timeout: 8 * 60_000,
      env: {
        ...cleanEnv(),
        PATH: [path.dirname(process.execPath), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
        A45_INSTALL_DIR: install,
        A45_PORT: String(port),
        A45_LABEL: label,
        A45_HOME: home,
        A45_VERSION: packageVersion,
        A45_SECRET: crypto.randomBytes(32).toString('hex'),
        A45_TOKEN: crypto.randomBytes(32).toString('hex'),
      },
    });

    const installManifest = JSON.parse(await fs.readFile(path.join(data, 'install.json'), 'utf8')) as {
      startup: { kind: string; name: string; scope: string };
      appDir: string;
      version: string;
    };
    assert.deepEqual(installManifest.startup, { kind: 'launch-agent', name: label, scope: 'current-user' });
    assert.equal(installManifest.appDir, current);
    assert.equal(installManifest.version, packageVersion);
    results.packagedInstallWithRealDependenciesAndSymlink = true;

    await fs.appendFile(path.join(current, '.env'), `\nDEFAULT_WORKSPACE=${JSON.stringify(workspace)}\n`);
    await fs.writeFile(
      path.join(data, 'chat/settings.json'),
      JSON.stringify({
        theme: 'light',
        sendBehavior: 'enter',
        systemPrompt: '',
        cliProfiles: [profile],
        defaultCliProfileId: profile.id,
        defaultBackend: 'antigravity',
      }),
      { mode: 0o600 },
    );

    const launchEnv = antigravityMacosLaunchEnv(os.homedir(), pm2Home);
    await run('/usr/bin/plutil', ['-insert', 'EnvironmentVariables', '-json', JSON.stringify(launchEnv), plist]);
    await run('/usr/bin/plutil', ['-lint', plist]);

    setStage('launch-agent');
    await run('/bin/launchctl', ['bootstrap', `gui/${uid}`, plist]);
    loaded = true;
    await run('/bin/launchctl', ['kickstart', `gui/${uid}/${label}`]);

    const waitReady = async () => {
      for (let i = 0; i < 120; i++) {
        assert.equal(interrupted || observationFailed, false);
        try {
          const res = await fetch(`${base}/api/chat/version`, { signal: AbortSignal.timeout(1_000) });
          if (res.ok && ((await res.json()) as { version?: string }).version === packageVersion) return;
        } catch { /* booting */ }
        await delay(500);
      }
      throw new Error('Packaged macOS server failed health check');
    };
    await waitReady();
    await run('/bin/launchctl', ['print', `gui/${uid}/${label}`]);

    const daemonPid = Number((await fs.readFile(path.join(pm2Home, 'pm2.pid'), 'utf8')).trim());
    daemonIdentity = (await inspector.snapshot([daemonPid])).find(item => item.pid === daemonPid && !item.zombie);
    assert.ok(daemonIdentity, 'Private PM2 daemon was not observed via packaged helper');
    const apps = await pm2List();
    const appRow = apps.find(item => item.name === 'agent-cockpit');
    assert.equal(appRow?.pm2_env.status, 'online');
    assert.ok(appRow && appRow.pid > 1);
    const firstServerPid = appRow.pid;
    activeServerPid = firstServerPid;
    await observeGeneration();
    assert.ok(generationObserved.has(firstServerPid));
    watcher = setInterval(() => {
      inspection = inspection.then(observeGeneration).catch(() => { observationFailed = true; interrupt(); });
    }, 250);
    results.currentUserLaunchAgentStartedPrivatePm2 = true;
    results.exactPackageVersionHealth = true;

    browser = await chromium.launch({ headless: true });
    const page: Page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(120_000);

    assert.ok((await page.request.get(`${base}/mobile/`)).ok(), 'Packaged mobile assets unavailable');
    results.packagedMobileAssetsServed = true;

    const remoteCheck = await page.request.get(`${base}/api/chat/settings`, { headers: { 'X-Forwarded-Host': 'remote.fixture.invalid' } });
    assert.equal(remoteCheck.status(), 401);
    results.remoteAuthWallRetained = true;

    const csrf = ((await (await page.request.get(`${base}/api/csrf-token`)).json()) as { csrfToken?: string }).csrfToken;
    assert.ok(typeof csrf === 'string' && csrf);
    const headers = { 'x-csrf-token': csrf };
    assert.ok((await page.request.post(`${base}/api/chat/install/welcome-complete`, { headers, data: {} })).ok());

    setStage('service-auth');
    assert.equal(results.inferenceAttempts, 0);
    results.inferenceAttempts++;
    const checkLogin = await page.request.post(`${base}/api/chat/cli-profiles/${profile.id}/test`, { headers, data: {}, timeout: 120_000 });
    assert.equal(checkLogin.status(), 200);
    const checkBody = await checkLogin.json() as {
      result?: { authenticated?: boolean; modelsAvailable?: boolean; modelCount?: number; antigravity?: { reason?: string } };
    };
    assert.equal(checkBody.result?.authenticated, true);
    assert.equal(checkBody.result?.antigravity?.reason, 'verified');
    assert.equal(checkBody.result?.modelsAvailable, true);
    assert.ok((checkBody.result?.modelCount || 0) >= 1);
    results.sharedTerminalAuthCheckLoginVerified = true;

    const baselineRes = await page.request.get(`${base}/api/chat/cli-profiles/${profile.id}/metadata`);
    assert.equal(baselineRes.status(), 200);
    const { model, effort } = selectCatalogModel(await baselineRes.json());
    const metadataRes = await page.request.get(`${base}/api/chat/cli-profiles/${profile.id}/metadata?model=${encodeURIComponent(model.id)}`);
    assert.equal(metadataRes.status(), 200);
    const scoped = selectCatalogModel(await metadataRes.json(), model.id);
    assert.equal(scoped.model.id, model.id);
    assert.equal(scoped.effort, effort);
    results.modelScopedMetadataVerified = true;

    const createdRes = await page.request.post(`${base}/api/chat/conversations`, {
      headers,
      data: { title: 'Antigravity packaged macOS acceptance', workingDir: workspace, backend: 'antigravity', cliProfileId: profile.id, model: model.id, effort },
    });
    assert.equal(createdRes.status(), 200);
    const conversation = await createdRes.json() as Conversation;
    for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
      const disabled = await page.request.put(`${base}/api/chat/workspaces/${conversation.workspaceId}/${feature}/enabled`, { headers, data: { enabled: false } });
      assert.equal(disabled.status(), 200);
    }

    const frames: BrowserStreamFrame[] = [];
    const decisionIds = new Set<string>();
    let activePolicy: AntigravityUiDecisionPolicy | undefined;
    let streamViolation: string | undefined;
    page.on('websocket', socket => {
      if (!socket.url().includes(conversation.id)) return;
      socket.on('framereceived', raw => {
        try {
          const frame = JSON.parse(String(raw.payload)) as BrowserStreamFrame;
          frames.push(frame);
          const id = antigravityUiDecision(frame, activePolicy);
          if (id) decisionIds.add(id);
        } catch (err) {
          streamViolation = err instanceof Error ? err.message : 'invalid stream frame';
        }
      });
    });
    const assertHealthy = () => {
      assert.equal(interrupted || observationFailed, false, 'Packaged macOS probe interrupted or observation failed');
      if (streamViolation) throw new Error(streamViolation);
    };
    const readConv = async (): Promise<Conversation> => {
      const res = await page.request.get(`${base}/api/chat/conversations/${conversation.id}`);
      assert.equal(res.status(), 200);
      return res.json();
    };
    const waitIdle = async () => {
      await expect.poll(async () => {
        assertHealthy();
        const res = await page.request.get(`${base}/api/chat/active-streams`);
        assert.equal(res.status(), 200);
        return ((await res.json()) as { ids: string[] }).ids.includes(conversation.id);
      }).toBe(false);
    };
    const openDesktop = async () => {
      await page.goto(`${base}/v2/`);
      await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId);
      await page.locator(`.sb-row[data-conv-id="${conversation.id}"]`).click();
      await expect(page.locator('.composer').getByLabel(/^(CLI Profile|CLI profile locked for this session)$/)).toHaveValue(profile.id);
      await expect(page.getByLabel('Model', { exact: true })).toHaveValue(model.id);
      await expect(page.getByLabel('Adaptive reasoning effort', { exact: true })).toHaveValue(effort);
    };
    const sendDesktop = async (prompt: string) => {
      assertHealthy();
      const composer = page.locator('footer.composer,div.composer').first();
      await composer.locator('textarea').fill(prompt);
      const posted = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === `/api/chat/conversations/${conversation.id}/message`);
      results.inferenceAttempts++;
      await composer.getByRole('button', { name: 'Send', exact: true }).click();
      const admitted = await posted;
      assert.equal(admitted.status(), 200);
      assert.equal(((await admitted.json()) as { streamReady?: boolean }).streamReady, true);
    };
    const approveRenderedCommand = async (policy: Extract<AntigravityUiDecisionPolicy, { kind: 'command' }>) => {
      const panel = page.getByRole('group', { name: 'Clarifying question' });
      await expect.poll(() => { assertHealthy(); return decisionIds.size; }).toBe(1);
      await expect(panel).toContainText(`Allow this command once?\n${policy.command}`, { useInnerText: true });
      const id = [...decisionIds][0];
      const expected = antigravityUiDecisionInput(id, 'Allow', policy);
      const answered = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === `/api/chat/conversations/${conversation.id}/input`);
      await panel.getByRole('button', { name: 'Allow', exact: true }).click();
      const reply = await answered;
      assert.equal(reply.status(), 200);
      assert.deepEqual(reply.request().postDataJSON(), expected);
      await expect(panel).toHaveCount(0);
    };

    setStage('desktop-turn-1');
    await openDesktop();
    const startupMarker = `AGY_MACOS_${crypto.randomBytes(12).toString('hex')}`;
    const startupCmd = antigravityUiCommandFixture('startup-proof', startupMarker);
    const startupPolicy: AntigravityUiDecisionPolicy = { kind: 'command', command: startupCmd.command };
    frames.length = 0;
    decisionIds.clear();
    activePolicy = startupPolicy;
    const turn1Prompt = `Remember ${startupMarker}. Use run_command exactly once with exactly this CommandLine: ${startupCmd.command}. Wait for explicit permission. After execution reply with ${startupMarker} only. Do not run other tools, reads, external I/O, delegation or retry.`;
    await sendDesktop(turn1Prompt);
    await approveRenderedCommand(startupPolicy);
    await expect.poll(async () => {
      assertHealthy();
      return (await readConv()).messages.filter(m => m.role === 'assistant' && m.turn === 'final').at(-1)?.content.trim();
    }).toBe(startupMarker);
    await waitIdle();
    await expect(page.locator('.msg-agent').filter({ hasText: startupMarker }).last()).toBeVisible();
    assert.equal(await fs.readFile(path.join(workspace, startupCmd.files.target), 'utf8'), startupMarker);

    const afterTurn1 = await readConv();
    assert.ok(afterTurn1.externalSessionId);
    assert.ok((afterTurn1.sessionUsage?.inputTokens || 0) + (afterTurn1.sessionUsage?.outputTokens || 0) > 0);
    inspection = inspection.then(observeGeneration);
    await inspection;
    const descendants = [...generationObserved.values()].filter(item => item.pid !== firstServerPid);
    const agyPids: number[] = [];
    for (const child of descendants) {
      const comm = (await exec('/bin/ps', ['-p', String(child.pid), '-o', 'comm=']).catch(() => ({ stdout: '' }))).stdout.trim();
      if (path.basename(comm) === 'agy') {
        assert.equal(await fs.realpath(comm), executableBefore, 'Unexpected agy binary executed');
        agyPids.push(child.pid);
      }
    }
    assert.ok(agyPids.length >= 1, 'Expected at least one observed live agy process');
    results.observedPinnedAgyDescendants = agyPids.length;
    results.desktopPermissionAllowAndWriteVerified = true;

    setStage('pm2-restart');
    const priorGeneration = new Map(generationObserved);
    clearInterval(watcher);
    await inspection;
    await pm2(['restart', 'agent-cockpit']);
    await waitReady();
    const restartedApps = await pm2List();
    const restartedRow = restartedApps.find(item => item.name === 'agent-cockpit');
    assert.equal(restartedRow?.pm2_env.status, 'online');
    assert.ok(restartedRow && restartedRow.pid > 1 && restartedRow.pid !== firstServerPid);
    const secondServerPid = restartedRow.pid;
    const postRestartSnapshot = await inspector.snapshot([...priorGeneration.keys()]);
    assert.equal(
      postRestartSnapshot.some(item => !item.zombie && priorGeneration.get(item.pid)?.started === item.started),
      false,
      'Old server or native agy process survived pm2 restart',
    );
    generationObserved.clear();
    activeServerPid = secondServerPid;
    await observeGeneration();
    watcher = setInterval(() => {
      inspection = inspection.then(observeGeneration).catch(() => { observationFailed = true; interrupt(); });
    }, 250);
    results.pm2RestartDrainedObservedProcesses = true;

    setStage('desktop-resume');
    activePolicy = undefined;
    frames.length = 0;
    decisionIds.clear();
    await openDesktop();
    await sendDesktop('Return only the exact marker I asked you to remember in the previous turn. Do not call tools.');
    await expect.poll(async () => {
      assertHealthy();
      const conv = await readConv();
      const finals = conv.messages.filter(m => m.role === 'assistant' && m.turn === 'final');
      return finals.length === 2 ? finals[1].content.trim() : '';
    }).toBe(startupMarker);
    await waitIdle();
    const afterResume = await readConv();
    assert.equal(afterResume.externalSessionId, afterTurn1.externalSessionId);
    assert.equal(afterResume.messages.filter(m => m.role === 'user').length, 2);
    results.coldSessionResumeAfterPm2RestartVerified = true;

    setStage('desktop-stop');
    const stopMarker = `AGY_STOP_${crypto.randomBytes(12).toString('hex')}`;
    const stopCmd = antigravityUiCommandFixture('macos-stop', stopMarker, true);
    const stopPolicy: AntigravityUiDecisionPolicy = { kind: 'command', command: stopCmd.command };
    frames.length = 0;
    decisionIds.clear();
    activePolicy = stopPolicy;
    const stopPrompt = `Use run_command exactly once with WaitMsBeforeAsync=30000 and exactly this CommandLine: ${stopCmd.command}. Calling run_command opens the native permission card; do not ask for permission in prose. Wait for command completion. After completion reply ORIGINAL_DONE. Do not change the command, call command_status, run any other tool, access external I/O, delegate or retry.`;
    await sendDesktop(stopPrompt);
    await approveRenderedCommand(stopPolicy);
    await expect.poll(async () => {
      assertHealthy();
      return fs.readFile(path.join(workspace, stopCmd.files.started), 'utf8').catch(() => '');
    }).toBe(stopMarker);

    let ownedDuringStop: AntigravityProcessIdentity[] = [];
    await expect.poll(async () => {
      assertHealthy();
      inspection = inspection.then(observeGeneration);
      await inspection;
      const activeRes = await page.request.get(`${base}/api/chat/active-streams`);
      const runtimePid = ((await activeRes.json()) as { streams: Array<{ id: string; runtime?: { processId?: number } }> })
        .streams.find(row => row.id === conversation.id)?.runtime?.processId;
      if (!runtimePid || runtimePid <= 1) return 0;
      const snap = await inspector!.snapshot([runtimePid, ...generationObserved.keys()]);
      const tree = new Set([runtimePid]);
      let prev: number;
      do {
        prev = tree.size;
        for (const row of [...generationObserved.values(), ...snap]) if (tree.has(row.parent)) tree.add(row.pid);
      } while (prev !== tree.size);
      ownedDuringStop = snap.filter(item => tree.has(item.pid) && !item.zombie);
      return ownedDuringStop.length;
    }, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);

    const abortDone = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === `/api/chat/conversations/${conversation.id}/abort`);
    await page.getByLabel('Stop agent', { exact: true }).click();
    assert.equal((await abortDone).status(), 200);
    await waitIdle();

    const afterStopSnap = await inspector.snapshot(ownedDuringStop.map(item => item.pid));
    assert.equal(
      afterStopSnap.some(cur => !cur.zombie && ownedDuringStop.some(prev => prev.pid === cur.pid && prev.started === cur.started)),
      false,
      'Observed native agy/shell process survived Desktop Stop',
    );
    await assert.rejects(fs.lstat(path.join(workspace, stopCmd.files.finished)), (err: NodeJS.ErrnoException) => err.code === 'ENOENT');
    assert.equal((await readConv()).messages.filter(m => m.role === 'user').length, 3);
    results.desktopStopDrainedLiveCommandWithoutReplay = true;

    setStage('desktop-recovery');
    activePolicy = undefined;
    frames.length = 0;
    decisionIds.clear();
    const recoveryNonce = `AGY_RECOVER_${crypto.randomBytes(12).toString('hex')}`;
    await sendDesktop(`Reply with ${recoveryNonce} only. Do not call tools or repeat earlier work.`);
    await expect.poll(async () => {
      assertHealthy();
      return (await readConv()).messages.filter(m => m.role === 'assistant' && m.turn === 'final').at(-1)?.content.trim();
    }).toBe(recoveryNonce);
    await waitIdle();
    await assert.rejects(fs.lstat(path.join(workspace, stopCmd.files.finished)), (err: NodeJS.ErrnoException) => err.code === 'ENOENT');
    results.postStopTurnRecovered = true;

    const currentHelperPin = await resolveAntigravityNativeHelper(current);
    const currentHelperStat = await fs.stat(currentHelperPin.path);
    assert.equal(currentHelperPin.sha256, helperSha256);
    assert.equal(currentHelperStat.mtimeMs, packagedHelperMtimeBefore);
    results.sourceCompilationAtInstallOrStartup = false;
    await verifyAntigravityExecutable(candidate.executable);
    await verifyAntigravityExecutable(currentHelperPin);
    results.passed = true;
  } catch (err) {
    results.passed = false;
    failureMessage = err instanceof Error ? err.stack || err.message : 'unknown packaged macOS failure';
  } finally {
    clearTimeout(deadline);
    clearInterval(watcher);
    await inspection.catch(() => {});
    if (results.passed) setStage('cleanup');
    let unloadFailed = false;
    let pm2Failed = false;
    try {
      await browser?.close().catch(() => { results.passed = false; });
      if (loaded) {
        await exec('/bin/launchctl', ['bootout', `gui/${uid}/${label}`], { timeout: 30_000 }).catch(() => { unloadFailed = true; });
        const stillLoaded = await exec('/bin/launchctl', ['print', `gui/${uid}/${label}`], { timeout: 5_000 }).then(() => true, () => false);
        results.launchAgentRemoved = !unloadFailed && !stillLoaded;
      } else {
        results.launchAgentRemoved = true;
      }

      if (await fs.stat(path.join(pm2Home, 'pm2.pid')).catch(() => null)) {
        try {
          const apps = await pm2List().catch(() => []);
          const online = apps.find(item => item.name === 'agent-cockpit' && item.pm2_env.status === 'online');
          if (online) {
            await pm2(['sendSignal', 'SIGINT', 'agent-cockpit']);
            for (let i = 0; i < 60; i++) {
              const cur = (await pm2List()).find(item => item.name === 'agent-cockpit');
              if (!cur || (cur.pid === 0 && cur.pm2_env.status !== 'online')) {
                assert.equal(cur?.pm2_env.exit_code, 0, 'Packaged server did not exit cleanly on SIGINT');
                break;
              }
              await observeGeneration().catch(() => {});
              await delay(250);
            }
          }
          await pm2(['delete', 'agent-cockpit']).catch(() => {});
          await pm2(['kill']);
          if (daemonIdentity && inspector) {
            for (let i = 0; i < 25; i++) {
              const snap = await inspector.snapshot([daemonIdentity.pid]);
              if (!snap.some(item => !item.zombie && item.pid === daemonIdentity!.pid && item.started === daemonIdentity!.started)) break;
              await delay(100);
            }
          }
        } catch {
          pm2Failed = true;
        }
      }

      if (inspector && allObserved.size > 0) {
        const checkPids = [...allObserved.keys(), ...(daemonIdentity ? [daemonIdentity.pid] : [])];
        const remaining = await inspector.snapshot([...new Set(checkPids)]);
        const daemonAlive = daemonIdentity
          ? remaining.some(item => !item.zombie && item.pid === daemonIdentity!.pid && item.started === daemonIdentity!.started)
          : false;
        const appAlive = remaining.some(item => !item.zombie && allObserved.get(item.pid)?.started === item.started);
        results.observedProcessesGone = !daemonAlive && !appAlive && !observationFailed;
      } else {
        results.observedProcessesGone = !observationFailed;
      }

      if (executableBefore) {
        const afterStat = await fs.stat(executableBefore).catch(() => null);
        results.normalExecutableUnchanged = Boolean(
          afterStat && afterStat.mtimeMs === executableMtimeBefore && (await fs.realpath(executableBefore)) === executableBefore,
        );
      }
      results.normalServiceUntouched = (await readNormalLaunchAgentPid(uid)) === normalServiceBefore;
      await fs.rm(plist, { force: true }).catch(() => {});

      results.cleanupVerified = results.launchAgentRemoved && !pm2Failed && results.observedProcessesGone
        && results.normalExecutableUnchanged && results.normalServiceUntouched;

      if (results.passed && results.cleanupVerified && !interrupted) {
        await fs.rm(install, { recursive: true, force: true });
        await fs.rm(pm2Home, { recursive: true, force: true });
        await fs.rm(assets, { recursive: true, force: true });
        await fs.rm(helperBuild, { recursive: true, force: true });
        await fs.rm(home, { recursive: true, force: true });
        await fs.rm(workspace, { recursive: true, force: true });
        await fs.rm(path.join(root, 'prepare.sh'), { force: true });
        results.disposableInstallationAndPm2StateRemoved = true;
        results.stage = 'complete';
      } else {
        results.passed = false;
      }
    } catch (cleanupErr) {
      results.passed = false;
      results.cleanupVerified = false;
      failureMessage = failureMessage || (cleanupErr instanceof Error ? cleanupErr.stack || cleanupErr.message : 'cleanup failure');
    }

    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);

    if (failureMessage) {
      await fs.writeFile(path.join(root, 'private-failure.log'), failureMessage, { mode: 0o600 });
    }
    const sanitized = antigravityMacosReport(results, { packageVersion, helperSha256, macOS, revision, dirty });
    const reportPath = path.join(root, 'compatibility-report.json');
    await fs.writeFile(reportPath, JSON.stringify(sanitized, null, 2), { mode: 0o600 });

    if (results.cleanupVerified) {
      const owner = JSON.parse(await fs.readFile(LOCK_PATH, 'utf8')) as { pid: number; root: string };
      if (owner.pid === process.pid && owner.root === root) await fs.unlink(LOCK_PATH);
    }
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity macOS packaged acceptance: ${reportPath}\n`);
    if (!results.cleanupVerified) {
      process.stderr.write('Cleanup is unproved; retain private scratch and inspect before removing owners.\n');
    }
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) {
  void main().catch(() => {
    process.stderr.write('Antigravity macOS probe preflight failed; no native prompt retried.\n');
    process.exitCode = 1;
  });
}
