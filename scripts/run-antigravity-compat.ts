import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { once } from 'events';
import {
  ANTIGRAVITY_COMPAT_SHA256,
  ANTIGRAVITY_PROBES,
  antigravityCompatibilityReport,
  antigravityProbePassed,
  antigravityProbeSelection,
  antigravityProbeSpec,
  extractAntigravityProbeReportPath,
  type AntigravityCompatGroup,
} from './antigravityCompatibility';
import { AntigravityProcessScope, ANTIGRAVITY_PROCESS_SCOPE_ENV } from '../src/services/backends/antigravityProcess';
import { awaitProbeExit } from './antigravityProbe';
import type { AntigravityExecutablePin, AntigravityProcessInspector } from '../src/types';

export interface AntigravityCompatHostPins {
  executable: AntigravityExecutablePin;
  cliVersion?: string | null;
  helper: AntigravityExecutablePin;
  inspector?: AntigravityProcessInspector;
  verifyPins(): Promise<{ executableUnchanged: boolean; helperUnchanged: boolean }>;
}

async function resolveDefaultHostPins(repo: string): Promise<AntigravityCompatHostPins> {
  const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
  const { antigravityPassiveEnv, parseAntigravityCliVersion } = require('../src/services/antigravityInstallation') as typeof import('../src/services/antigravityInstallation');
  const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
  const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');

  const candidate = await resolveAntigravityChatRuntime({
    profile: {
      id: 'antigravity-compat-host',
      name: 'Antigravity compat host',
      harness: 'antigravity',
      authMode: 'account',
      command: process.env.ANTIGRAVITY_PROBE_COMMAND || path.join(os.homedir(), '.local/bin/agy'),
      createdAt: '',
      updatedAt: '',
    },
    cwd: repo,
    workspaceId: 'antigravity-compat-host',
  });
  const helper = await resolveAntigravityNativeHelper(repo);
  await verifyAntigravityExecutable(candidate.executable);
  await verifyAntigravityExecutable(helper);
  const versionRun = spawnSync(candidate.executable.path, ['--version'], {
    encoding: 'utf8',
    env: antigravityPassiveEnv(),
    timeout: 5_000,
  });
  await verifyAntigravityExecutable(candidate.executable);
  const cliVersion = parseAntigravityCliVersion(versionRun.stdout || '');
  assert.ok(cliVersion, 'Failed to read Antigravity CLI version');
  return {
    executable: candidate.executable,
    cliVersion,
    helper,
    inspector: antigravityMacInspector(helper),
    async verifyPins() {
      const executableUnchanged = await verifyAntigravityExecutable(candidate.executable).then(() => true, () => false);
      const helperUnchanged = await verifyAntigravityExecutable(helper).then(() => true, () => false);
      return { executableUnchanged, helperUnchanged };
    },
  };
}

export function buildAntigravityCompatChildEnv(
  baseEnv: NodeJS.ProcessEnv,
  probeId: string,
  root: string,
  token: string,
  pins: Pick<AntigravityCompatHostPins, 'executable' | 'helper'>,
): NodeJS.ProcessEnv {
  const probe = antigravityProbeSpec(probeId);
  assert.ok(probe, `Unknown Antigravity compatibility probe: ${probeId}`);
  if (probe.requiresAssetsReady) {
    assert.equal(
      baseEnv.ANTIGRAVITY_COMPAT_ASSETS_READY,
      '1',
      `Set ANTIGRAVITY_COMPAT_ASSETS_READY=1 after frozen-source full Jest and client builds before running ${probeId}`,
    );
  }
  const childEnv: NodeJS.ProcessEnv = {
    HOME: os.homedir(),
    USER: baseEnv.USER,
    LOGNAME: baseEnv.LOGNAME,
    LANG: baseEnv.LANG || 'en_US.UTF-8',
    TMPDIR: root,
    PATH: baseEnv.PATH,
    ANTIGRAVITY_PROBE_COMMAND: pins.executable.path,
    ...(probe.savedAuthResearch
      ? { ANTIGRAVITY_SAVED_AUTH_PROBE: '1', ANTIGRAVITY_PROCESS_INSPECTOR: pins.helper.path }
      : {}),
    ...(probe.requiresAssetsReady && probe.group === 'browser' ? { ANTIGRAVITY_UI_ASSETS_READY: '1', ANTIGRAVITY_UI_COMMAND: pins.executable.path } : {}),
    ...(probe.requiresAssetsReady && probe.id === 'macos' ? { ANTIGRAVITY_MACOS_ASSETS_READY: '1', ANTIGRAVITY_MACOS_COMMAND: pins.executable.path } : {}),
    ...probe.env,
    [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token,
  };
  delete childEnv.AUTO_UPDATER_TEST_MODE;
  delete childEnv.PM2_HOME;
  delete childEnv.COCKPIT_CORTEX_MCP_0_0;
  delete childEnv.COCKPIT_CORTEX_MCP_0_1;
  delete childEnv.COCKPIT_CORTEX_MCP_0_2;
  return childEnv;
}

export async function runAntigravityCompatibility(
  args = process.argv.slice(2),
  resolvePins: (repo: string) => Promise<AntigravityCompatHostPins> = resolveDefaultHostPins,
) {
  if (!args.length || args.includes('--list')) {
    process.stdout.write(
      JSON.stringify(ANTIGRAVITY_PROBES.map(({ id, group, prompts }) => ({ id, group, prompts })), null, 2) + '\n',
    );
    return;
  }
  const selected = antigravityProbeSelection(args);
  assert.equal(process.env.ANTIGRAVITY_E2E, '1', 'Native compatibility requires explicit opt-in');
  assert.ok(process.platform === 'darwin' && process.arch === 'arm64', 'Antigravity compatibility requires macOS arm64');
  assert.match(process.version, /^v26\./, 'Use the installed Node 26 runtime');
  assert.equal(process.env.AUTO_UPDATER_TEST_MODE, undefined, 'Test updater policy is not native compatibility evidence');
  for (const id of selected) {
    if (antigravityProbeSpec(id)?.requiresAssetsReady) {
      assert.equal(
        process.env.ANTIGRAVITY_COMPAT_ASSETS_READY,
        '1',
        `Set ANTIGRAVITY_COMPAT_ASSETS_READY=1 after frozen-source full Jest and client builds before running ${id}`,
      );
    }
  }

  const repo = path.resolve(__dirname, '..');
  const pins = await resolvePins(repo);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/agy-compat-'));
  await fs.chmod(root, 0o700);
  const lockFile = '/tmp/agent-cockpit-antigravity-compat.lock';
  const lock = await fs.open(lockFile, 'wx', 0o600);
  await lock.writeFile(JSON.stringify({ pid: process.pid, root }));
  await lock.close();

  const revision = spawnSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const dirty = Boolean(spawnSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).stdout?.trim());
  const probes: Array<{ id: string; group: AntigravityCompatGroup; passed: boolean }> = [];

  let cleanupVerified = true;
  let executableUnchanged = false;
  let helperUnchanged = false;
  let passedAll = false;
  let interrupted = false;
  let active: AntigravityProcessScope | undefined;
  const interrupt = () => {
    interrupted = true;
    cleanupVerified = false;
    void active?.stop().catch(() => {});
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);

  try {
    for (const id of selected) {
      assert.equal(interrupted, false, 'Compatibility interrupted');
      const probe = antigravityProbeSpec(id)!;
      const token = crypto.randomUUID();
      const env = buildAntigravityCompatChildEnv(process.env, id, root, token, pins);
      const child = spawn(
        process.execPath,
        [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), path.join(repo, 'scripts', probe.script)],
        { cwd: repo, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env },
      );
      const scope = new AntigravityProcessScope(child, token, pins.inspector);
      scope.watch();
      let output = '';
      let overflow = false;
      active = scope;
      let timedOut = false;
      const close = once(child, 'close');
      const budget = probe.timeoutMs;
      const timeout = setTimeout(() => {
        timedOut = true;
        cleanupVerified = false;
        void scope.stop().catch(() => {});
      }, budget);
      child.stdout.on('data', (chunk: Buffer) => {
        if (Buffer.byteLength(output) + chunk.length > 64 * 1024) overflow = true;
        else output += chunk.toString('utf8');
      });
      child.stderr.on('data', () => {});
      let passed = false;
      try {
        await awaitProbeExit(child, budget + 5_000);
        await Promise.race([
          close,
          new Promise((_, reject) => {
            const timer = setTimeout(() => reject(new Error('Probe output drain failed')), 2_000);
            timer.unref();
          }),
        ]);
        if (child.exitCode !== 0 || timedOut || interrupted) cleanupVerified = false;
        assert.equal(child.exitCode, 0);
        assert.equal(overflow, false);
        assert.equal(timedOut, false);
        assert.equal(interrupted, false);
        const reportPath = extractAntigravityProbeReportPath(id, output);
        assert.ok(reportPath, 'Native report path absent');
        const metadata = JSON.parse(await fs.readFile(reportPath, 'utf8')) as unknown;
        if (!antigravityProbePassed(id, metadata)) cleanupVerified = false;
        assert.ok(antigravityProbePassed(id, metadata), 'Required native outcome missing');
        passed = true;
      } catch (error) {
        cleanupVerified = false;
        throw error;
      } finally {
        clearTimeout(timeout);
        try {
          await scope.stop();
        } catch {
          cleanupVerified = false;
          throw new Error('Compatibility supervisor cleanup failed');
        }
        probes.push({ id, group: probe.group, passed });
        active = undefined;
      }
      assert.equal(interrupted, false, 'Compatibility interrupted during report or cleanup');
      process.stdout.write(`${id}: passed\n`);
    }
    assert.equal(interrupted, false, 'Compatibility interrupted');
    const pinStatus = await pins.verifyPins();
    executableUnchanged = pinStatus.executableUnchanged;
    helperUnchanged = pinStatus.helperUnchanged;
    if (!executableUnchanged || !helperUnchanged) {
      cleanupVerified = false;
      throw new Error('Pinned executable or helper changed during compatibility run');
    }
    passedAll = true;
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
    if (!executableUnchanged || !helperUnchanged) {
      const pinStatus = await pins.verifyPins().catch(() => ({ executableUnchanged: false, helperUnchanged: false }));
      executableUnchanged = pinStatus.executableUnchanged;
      helperUnchanged = pinStatus.helperUnchanged;
      if (!executableUnchanged || !helperUnchanged) cleanupVerified = false;
    }
    const report = antigravityCompatibilityReport({
      platform: process.platform,
      arch: process.arch,
      os: os.release(),
      node: process.version,
      revision,
      dirty,
      cliVersion: pins.cliVersion,
      executableSha256: pins.executable.sha256,
      helperSha256: pins.helper.sha256,
      selected,
      probes,
      executableUnchanged,
      helperUnchanged,
      cleanupVerified,
      passed: passedAll && cleanupVerified && !interrupted,
    });
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
    if (cleanupVerified) {
      const owner = JSON.parse(await fs.readFile(lockFile, 'utf8')) as { pid: number; root: string };
      assert.equal(owner.pid, process.pid);
      assert.equal(owner.root, root);
      await fs.unlink(lockFile);
    }
    process.stdout.write(`Private compatibility evidence: ${root}\n`);
  }
}

if (require.main === module) {
  void runAntigravityCompatibility().catch(() => {
    process.stderr.write('Antigravity compatibility failed; no native attempt was retried.\n');
    process.exitCode = 1;
  });
}
