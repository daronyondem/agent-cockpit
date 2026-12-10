import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { resolveClaudeCliRuntime } from './backends/claudeCode';
import {
  buildClaudeInteractiveCompatibilityStatus,
  CLAUDE_CODE_INTERACTIVE_TESTED_CLI_VERSION,
} from './backends/claudeInteractiveCompatibility';
import { resolveCodexCliRuntime } from './backends/codex';
import { resolveOpenCodeCliRuntime } from './backends/opencode';
import { resolveGrokCliRuntime } from './backends/grok';
import { resolveCopilotCliRuntime } from './backends/copilot';
import { buildCliCommandInvocation, windowsCmdCommandLine, type CliCommandResolution } from './cliCommandResolver';
import { serverConfiguredCliProfileId } from './cliProfiles';
import {
  antigravityExplicitUpdateEnv,
  antigravityPostUpdateVerified,
  probeAntigravityUpdateInstallation,
  resolveAntigravityUpdateRuntime,
} from './antigravityUpdates';
import { cortexInstalledUpdateVersion, probeCortexUpdateInstallation, resolveCortexUpdateRuntime } from './cortexUpdates';
import { ensureWindowsCliToolWrappers } from './windowsCliToolWrappers';
import type {
  CliInstallMethod,
  CliProfile,
  CliUpdateResult,
  CliUpdateStatus,
  CliUpdatesResponse,
  CliHarness,
  Settings,
  UpdateStep,
} from '../types';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const EXEC_TIMEOUT_MS = 15_000;
const UPDATE_TIMEOUT_MS = 120_000;
const MAX_BUFFER = 2 * 1024 * 1024;

const HARNESS_LABELS: Record<CliHarness, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  kiro: 'Kiro',
  opencode: 'OpenCode',
  'grok-build': 'Grok Build',
  'cortex-code': 'Cortex Code (CoCo)',
  copilot: 'GitHub Copilot',
  antigravity: 'Google Antigravity',
};

const HARNESS_DEFAULT_COMMANDS: Record<CliHarness, string> = {
  'claude-code': 'claude',
  codex: 'codex',
  kiro: 'kiro-cli',
  opencode: 'opencode',
  'grok-build': 'grok',
  'cortex-code': 'cortex',
  copilot: 'copilot',
  antigravity: 'agy',
};

const HARNESS_NPM_PACKAGES: Partial<Record<CliHarness, string>> = {
  'claude-code': '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  'grok-build': '@xai-official/grok',
  copilot: '@github/copilot',
};

interface CliRuntimeTarget extends CliCommandResolution {
  id: string;
  harness: CliHarness;
  command: string;
  env: NodeJS.ProcessEnv;
  profileIds: string[];
  profileNames: string[];
}

interface ProbeResult {
  installMethod: CliInstallMethod;
  resolvedPath: string | null;
  npmPrefix?: string | null;
}

export class CliUpdateService {
  private _items = new Map<string, CliUpdateStatus>();
  private _checkInterval: ReturnType<typeof setInterval> | null = null;
  private _lastCheckAt: string | null = null;
  private _updateInProgress = new Set<string>();
  private _checkInFlight: Promise<CliUpdatesResponse> | null = null;
  private _loadSettings: (() => Promise<Settings>) | null = null;

  constructor(private readonly _appRoot: string = process.cwd()) {}

  start(loadSettings: () => Promise<Settings>): void {
    this._loadSettings = loadSettings;
    this.checkNow(loadSettings).catch((err: unknown) => {
      console.warn('[cliUpdateService] Initial check failed:', (err as Error).message);
    });
    this._checkInterval = setInterval(() => {
      this.checkNow(loadSettings).catch((err: unknown) => {
        console.warn('[cliUpdateService] Scheduled check failed:', (err as Error).message);
      });
    }, CHECK_INTERVAL_MS);
    this._checkInterval.unref();
  }

  stop(): void {
    if (this._checkInterval) {
      clearInterval(this._checkInterval);
      this._checkInterval = null;
    }
  }

  getStatus(settings: Settings): CliUpdatesResponse {
    const targets = this._targetsFromSettings(settings);
    const items = targets.map((target) => {
      const existing = this._items.get(target.id);
      if (existing) {
        return {
          ...existing,
          profileIds: target.profileIds,
          profileNames: target.profileNames,
          updateInProgress: this._updateInProgress.has(target.id),
        };
      }
      return this._emptyStatus(target);
    });
    return {
      items,
      lastCheckAt: this._lastCheckAt,
      updateInProgress: this._updateInProgress.size > 0,
    };
  }

  async checkNow(loadSettings: () => Promise<Settings> = this._requireSettingsLoader()): Promise<CliUpdatesResponse> {
    if (this._checkInFlight) return this._checkInFlight;
    this._checkInFlight = (async () => {
      const settings = await loadSettings();
      const targets = this._targetsFromSettings(settings);
      const items = await Promise.all(targets.map((target) => this._probeTarget(target)));
      this._items = new Map(items.map((item) => [item.id, item]));
      this._lastCheckAt = new Date().toISOString();
      return this.getStatus(settings);
    })().finally(() => {
      this._checkInFlight = null;
    });
    return this._checkInFlight;
  }

  async triggerUpdate(
    itemId: string,
    opts: {
      loadSettings?: () => Promise<Settings>;
      hasActiveStreams?: () => boolean;
      onUpdated?: () => void | Promise<void>;
    } = {},
  ): Promise<CliUpdateResult> {
    const loadSettings = opts.loadSettings || this._loadSettings || this._requireSettingsLoader();
    const settings = await loadSettings();
    const target = this._targetsFromSettings(settings).find((candidate) => candidate.id === itemId);
    if (!target) {
      return { success: false, steps: [], error: 'CLI update target not found' };
    }
    if (this._updateInProgress.has(itemId)) {
      return { success: false, steps: [], error: 'CLI update already in progress' };
    }
    if (opts.hasActiveStreams && opts.hasActiveStreams()) {
      return {
        success: false,
        steps: [],
        error: 'Cannot update a CLI while conversations are actively running. Please wait for them to complete or abort them first.',
      };
    }

    // CoCo and Antigravity revalidate their activation path and target before mutation.
    const managedStandalone = target.harness === 'cortex-code' || target.harness === 'antigravity';
    this._updateInProgress.add(itemId);
    try {
      const current = managedStandalone ? await this._probeTarget(target)
        : this._items.get(itemId) || await this._probeTarget(target);
      if (managedStandalone) this._items.set(itemId, current);
      if (!current.updateSupported || !current.updateCommand || current.updateCommand.length === 0) {
        return {
          success: false,
          steps: [],
          error: current.lastError || current.updateCaution || 'This CLI installation cannot be updated safely from Agent Cockpit.',
          item: current,
        };
      }

      if (managedStandalone && opts.hasActiveStreams?.()) {
        return { success: false, steps: [], item: current, error: 'Cannot update a CLI while conversations are actively running.' };
      }
      const steps: UpdateStep[] = [];
      const [cmd, ...args] = current.updateCommand;
      try {
        const execEnv = target.harness === 'antigravity' ? antigravityExplicitUpdateEnv(target.env) : target.env;
        const out = await this._exec(cmd, args, execEnv, UPDATE_TIMEOUT_MS);
        steps.push({ name: current.updateCommand.join(' '), success: true, output: out.trim() });
      } catch (err: unknown) {
        steps.push({ name: current.updateCommand.join(' '), success: false, output: (err as Error).message });
        if (managedStandalone) {
          await opts.onUpdated?.();
          const refreshed = await this._probeTarget(target);
          this._items.set(itemId, refreshed);
          this._lastCheckAt = new Date().toISOString();
          return { success: false, steps, error: (err as Error).message, item: refreshed };
        }
        return { success: false, steps, error: (err as Error).message, item: current };
      }

      const wrapperStep = this._repairWindowsCliToolWrapper(target, current);
      if (wrapperStep) steps.push(wrapperStep);
      await opts.onUpdated?.();
      const refreshed = await this._probeTarget(target);
      this._items.set(itemId, refreshed);
      this._lastCheckAt = new Date().toISOString();
      if (target.harness === 'cortex-code' && (refreshed.currentVersion !== current.latestVersion || cortexInstalledUpdateVersion(refreshed.resolvedPath) !== current.latestVersion)) {
        return { success: false, steps, item: refreshed, error: 'Cortex updater finished, but fresh version detection did not verify the selected distribution. Refresh checks before retrying.' };
      }
      if (target.harness === 'antigravity' && !(await antigravityPostUpdateVerified(refreshed, current.latestVersion))) {
        return { success: false, steps, item: refreshed, error: 'Google Antigravity updater finished, but fresh binary and version verification did not confirm the updated standalone build. Refresh checks before retrying.' };
      }
      return { success: true, steps, item: refreshed };
    } finally {
      this._updateInProgress.delete(itemId);
    }
  }

  private _requireSettingsLoader(): () => Promise<Settings> {
    if (!this._loadSettings) {
      throw new Error('CliUpdateService settings loader is not configured');
    }
    return this._loadSettings;
  }

  private _targetsFromSettings(settings: Settings): CliRuntimeTarget[] {
    const now = new Date().toISOString();
    const profiles = Array.isArray(settings.cliProfiles) ? settings.cliProfiles : [];
    const defaultHarness = isCliHarnessValue(settings.defaultBackend) ? settings.defaultBackend : null;
    const withDefault = !defaultHarness || profiles.some((profile) => profile.id === serverConfiguredCliProfileId(defaultHarness))
      ? profiles
      : [
        ...profiles,
        {
          id: serverConfiguredCliProfileId(defaultHarness),
          name: `${HARNESS_LABELS[defaultHarness]} (Server Configured)`,
          harness: defaultHarness,
          authMode: 'server-configured' as const,
          createdAt: now,
          updatedAt: now,
        },
      ];

    const grouped = new Map<string, CliRuntimeTarget>();
    for (const profile of withDefault) {
      if (!profile || profile.disabled || !isCliHarnessValue(profile.harness)) continue;
      const runtime = this._runtimeForProfile(profile);
      const key = this._targetKey(profile.harness, runtime);
      let target = grouped.get(key);
      if (!target) {
        target = {
          id: key,
          harness: profile.harness,
          command: runtime.command,
          ...(runtime.argsPrefix ? { argsPrefix: runtime.argsPrefix } : {}),
          ...(runtime.windowsCmdShim ? { windowsCmdShim: runtime.windowsCmdShim } : {}),
          ...(runtime.displayCommand ? { displayCommand: runtime.displayCommand } : {}),
          env: runtime.env,
          profileIds: [],
          profileNames: [],
        };
        grouped.set(key, target);
      }
      target.profileIds.push(profile.id);
      target.profileNames.push(profile.name || profile.id);
    }
    return [...grouped.values()].sort((a, b) => {
      const harnessOrder = a.harness.localeCompare(b.harness);
      return harnessOrder || a.command.localeCompare(b.command);
    });
  }

  private _runtimeForProfile(profile: CliProfile): CliCommandResolution & { command: string; env: NodeJS.ProcessEnv } {
    if (profile.harness === 'antigravity') return resolveAntigravityUpdateRuntime(profile, this._appRoot);
    if (profile.harness === 'cortex-code') return resolveCortexUpdateRuntime(profile, this._appRoot);
    if (profile.harness === 'codex') return resolveCodexCliRuntime(profile);
    if (profile.harness === 'claude-code') return resolveClaudeCliRuntime(profile);
    if (profile.harness === 'opencode') return resolveOpenCodeCliRuntime(profile);
    if (profile.harness === 'grok-build') {
      const runtime = resolveGrokCliRuntime(profile);
      const env = { ...runtime.env };
      // The npm/native updater installs the shared executable, not account credentials.
      if (process.env.GROK_HOME) env.GROK_HOME = process.env.GROK_HOME;
      else delete env.GROK_HOME;
      return { ...runtime, env };
    }
    if (profile.harness === 'copilot') return resolveCopilotCliRuntime(profile);
    return {
      command: HARNESS_DEFAULT_COMMANDS.kiro,
      env: { ...process.env },
    };
  }

  private _targetKey(harness: CliHarness, runtime: CliCommandResolution & { command: string; env: NodeJS.ProcessEnv }): string {
    const hash = crypto.createHash('sha1').update(JSON.stringify({
      harness,
      command: runtime.command,
      argsPrefix: runtime.argsPrefix || [],
      windowsCmdShim: !!runtime.windowsCmdShim,
      PATH: harness === 'cortex-code' || harness === 'antigravity' ? '' : runtime.env.PATH || '',
    })).digest('hex').slice(0, 12);
    return `${harness}:${hash}`;
  }

  private async _probeTarget(target: CliRuntimeTarget): Promise<CliUpdateStatus> {
    const base = this._emptyStatus(target);
    try {
      if (target.harness === 'antigravity') {
        return {
          ...base,
          ...await probeAntigravityUpdateInstallation(
            target,
            (cmd, args) => this._exec(cmd, args, target.env, EXEC_TIMEOUT_MS),
          ),
        };
      }
      if (target.harness === 'cortex-code' && process.platform === 'win32' && !/\.exe$/i.test(target.command)) {
        throw new Error('Cortex Code on Windows requires a standalone .exe command');
      }
      const versionOut = await this._execTarget(target, this._versionArgs(target.harness), EXEC_TIMEOUT_MS);
      const currentVersion = parseVersion(versionOut);
      const resolvedPath = await this._resolveCommand(target);
      if (target.harness === 'cortex-code') return { ...base,
        ...await probeCortexUpdateInstallation(versionOut, resolvedPath, target.command) };
      const probe = await this._detectInstallMethod(target, resolvedPath);
      const updateCommand = this._updateCommand(target, probe);
      const latestVersion = await this._latestVersion(target, probe.installMethod);
      const interactiveCompatibility = target.harness === 'claude-code'
        ? [buildClaudeInteractiveCompatibilityStatus(target.displayCommand || target.command, currentVersion)]
        : undefined;
      const compatibilityMessage = interactiveCompatibility?.find((item) => item.severity === 'warning' || item.severity === 'error')?.message || null;
      const updateWouldExceedInteractiveTested = target.harness === 'claude-code'
        && isNewerVersion(latestVersion, CLAUDE_CODE_INTERACTIVE_TESTED_CLI_VERSION);
      const updateCaution = compatibilityMessage
        || (updateWouldExceedInteractiveTested
          ? 'Updating Claude Code may install a CLI version newer than the version Agent Cockpit currently supports for Claude Code Interactive. Interactive mode may still work, but you could run into compatibility issues. Standard mode is fully supported and ready to use. Standard mode uses your monthly credits, while Interactive mode uses your Claude usage limits. Agent Cockpit will add support for newer Claude Code CLI versions as soon as possible. Learn more: https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan'
          : null);
      return {
        ...base,
        resolvedPath: probe.resolvedPath,
        installMethod: probe.installMethod,
        currentVersion,
        latestVersion,
        updateAvailable: isNewerVersion(latestVersion, currentVersion),
        updateSupported: !!updateCommand,
        updateCommand,
        lastCheckAt: new Date().toISOString(),
        lastError: currentVersion ? null : 'Could not parse CLI version from output',
        ...(interactiveCompatibility ? { interactiveCompatibility, blocksAutoUpdate: false, updateCaution } : {}),
      };
    } catch (err: unknown) {
      const message = (err as Error).message || String(err);
      const interactiveCompatibility = target.harness === 'claude-code'
        ? [buildClaudeInteractiveCompatibilityStatus(target.displayCommand || target.command, null, message)]
        : undefined;
      const updateCaution = interactiveCompatibility?.find((item) => item.severity === 'warning' || item.severity === 'error')?.message || null;
      return {
        ...base,
        installMethod: message.includes('ENOENT') || message.includes('not found') ? 'missing' : 'unknown',
        lastCheckAt: new Date().toISOString(),
        lastError: message,
        ...(interactiveCompatibility ? { interactiveCompatibility, blocksAutoUpdate: false, updateCaution } : {}),
      };
    }
  }

  private _emptyStatus(target: CliRuntimeTarget): CliUpdateStatus {
    return {
      id: target.id,
      harness: target.harness,
      label: HARNESS_LABELS[target.harness],
      command: target.displayCommand || target.command,
      resolvedPath: null,
      profileIds: target.profileIds,
      profileNames: target.profileNames,
      installMethod: 'unknown',
      currentVersion: null,
      latestVersion: null,
      updateAvailable: false,
      updateSupported: false,
      updateInProgress: this._updateInProgress.has(target.id),
      lastCheckAt: null,
      lastError: null,
      updateCommand: null,
    };
  }

  private _versionArgs(harness: CliHarness): string[] {
    if (harness === 'cortex-code') return ['--no-auto-update', '--version'];
    return harness === 'kiro' ? ['version'] : ['--version'];
  }

  private async _detectInstallMethod(target: CliRuntimeTarget, resolvedPath: string | null): Promise<ProbeResult> {
    const npmPackage = HARNESS_NPM_PACKAGES[target.harness];
    if (target.harness === 'grok-build' && process.platform === 'win32') {
      const prefix = windowsCliToolsDirFromEnv(target.env);
      if (prefix && fs.existsSync(path.join(prefix, 'node_modules', '@xai-official', 'grok', 'bin', 'grok'))) {
        return { installMethod: 'npm-global', resolvedPath, npmPrefix: prefix };
      }
    }
    if (npmPackage && resolvedPath) {
      const realResolved = await safeRealpath(resolvedPath);
      const inferredPrefix = inferNpmPrefixFromPackagePath(realResolved || resolvedPath, npmPackage);
      if (inferredPrefix) {
        return { installMethod: 'npm-global', resolvedPath: realResolved || resolvedPath, npmPrefix: inferredPrefix };
      }
      const npmRoot = (await this._exec('npm', ['root', '-g'], target.env, EXEC_TIMEOUT_MS).catch(() => '')).trim();
      if (npmRoot) {
        const packageDir = path.join(npmRoot, npmPackage);
        const realPackageDir = await safeRealpath(packageDir);
        if (realResolved && realPackageDir && isSubpath(realResolved, realPackageDir)) {
          return { installMethod: 'npm-global', resolvedPath: realResolved, npmPrefix: path.dirname(npmRoot) };
        }
      }
    }
    if (target.harness === 'kiro' || target.harness === 'opencode' || target.harness === 'grok-build' || target.harness === 'copilot') {
      return { installMethod: 'self-update', resolvedPath };
    }
    return { installMethod: resolvedPath ? 'unknown' : 'missing', resolvedPath };
  }

  private async _latestVersion(target: CliRuntimeTarget, installMethod: CliInstallMethod): Promise<string | null> {
    if (target.harness === 'grok-build' && installMethod === 'self-update') {
      const out = await this._exec(target.command, [...(target.argsPrefix || []), '--no-auto-update', 'update', '--check', '--json'], target.env, EXEC_TIMEOUT_MS);
      const result = JSON.parse(out) as { latestVersion?: string; error?: string | null };
      if (result.error) throw new Error(result.error);
      return result.latestVersion ? parseVersion(result.latestVersion) : null;
    }
    if (installMethod !== 'npm-global') return null;
    const npmPackage = HARNESS_NPM_PACKAGES[target.harness];
    if (!npmPackage) return null;
    const npmCommand = process.platform === 'win32' ? windowsNpmCommand() : ['npm'];
    const out = await this._exec(npmCommand[0], [...npmCommand.slice(1), 'view', npmPackage, 'version'], target.env, EXEC_TIMEOUT_MS);
    return parseVersion(out);
  }

  private _updateCommand(target: CliRuntimeTarget, probe: ProbeResult): string[] | null {
    if (probe.installMethod === 'npm-global') {
      const npmPackage = HARNESS_NPM_PACKAGES[target.harness];
      if (!npmPackage) return null;
      if (process.platform === 'win32' && probe.npmPrefix) {
        return [...windowsNpmCommand(), '--prefix', probe.npmPrefix, 'i', '-g', `${npmPackage}@latest`];
      }
      return ['npm', 'i', '-g', `${npmPackage}@latest`];
    }
    if (target.harness === 'kiro' && probe.installMethod === 'self-update') {
      return [target.command, ...(target.argsPrefix || []), 'update', '--non-interactive'];
    }
    if (target.harness === 'opencode' && probe.installMethod === 'self-update') {
      return [target.command, ...(target.argsPrefix || []), 'upgrade'];
    }
    if ((target.harness === 'grok-build' || target.harness === 'copilot') && probe.installMethod === 'self-update') {
      return [target.command, ...(target.argsPrefix || []), 'update'];
    }
    return null;
  }

  private async _resolveCommand(target: CliRuntimeTarget): Promise<string | null> {
    if (target.argsPrefix?.[0] && (target.argsPrefix[0].includes('/') || target.argsPrefix[0].includes('\\'))) {
      try {
        await fsp.access(target.argsPrefix[0]);
        return target.argsPrefix[0];
      } catch {
        return null;
      }
    }
    if (target.command.includes('/') || target.command.includes('\\')) {
      const resolved = path.isAbsolute(target.command) ? target.command : path.resolve(this._appRoot, target.command);
      try {
        await fsp.access(resolved);
        return resolved;
      } catch {
        return null;
      }
    }
    const resolver = process.platform === 'win32' ? 'where' : 'which';
    const command = target.displayCommand || target.command;
    const out = await this._exec(resolver, [command], target.env, EXEC_TIMEOUT_MS).catch(() => '');
    const first = out.trim().split(/\r?\n/).find(Boolean);
    return first || null;
  }

  private _execTarget(target: CliRuntimeTarget, args: string[], timeout: number): Promise<string> {
    const invocation = buildCliCommandInvocation(target, args);
    return this._exec(invocation.command, invocation.args, target.env, timeout);
  }

  private _exec(cmd: string, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const invocation = process.platform === 'win32' && /[.](?:cmd|bat)$/i.test(cmd)
        ? { cmd: 'cmd.exe', args: ['/d', '/s', '/c', windowsCmdCommandLine(cmd, args)] }
        : { cmd, args };
      execFile(invocation.cmd, invocation.args, {
        cwd: this._appRoot,
        env,
        timeout,
        maxBuffer: MAX_BUFFER,
      }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || '').trim() || err.message));
        } else {
          resolve(String(stdout || '').trim());
        }
      });
    });
  }

  private _repairWindowsCliToolWrapper(target: CliRuntimeTarget, current: CliUpdateStatus): UpdateStep | null {
    if (process.platform !== 'win32') return null;
    if (target.harness !== 'codex' && target.harness !== 'claude-code' && target.harness !== 'grok-build') return null;
    const npmPackage = HARNESS_NPM_PACKAGES[target.harness];
    if (!npmPackage || !current.resolvedPath) return null;
    const expectedPrefix = windowsCliToolsDirFromEnv(target.env);
    const npmPrefix = target.harness === 'grok-build' && current.installMethod === 'npm-global'
      ? expectedPrefix : inferNpmPrefixFromPackagePath(current.resolvedPath, npmPackage);
    const expectedReal = expectedPrefix ? safeRealpathSync(expectedPrefix) || expectedPrefix : null;
    if (!npmPrefix || !expectedPrefix || !expectedReal || pathKey(npmPrefix) !== pathKey(expectedReal)) return null;
    const result = ensureWindowsCliToolWrappers({
      cliToolsDir: expectedPrefix,
      nodeExe: process.execPath,
      harnesses: [target.harness],
    });
    if (result.updated.length === 0 && result.skipped.length === 0 && result.ok) return null;
    return {
      name: 'repair Windows CLI wrapper',
      success: true,
      output: [
        result.updated.length > 0 ? `Updated: ${result.updated.join(', ')}` : '',
        result.skipped.length > 0 ? `Skipped: ${result.skipped.join(', ')}` : '',
        result.ok ? '' : `Warning: ${result.error || 'could not repair Windows CLI wrapper'}`,
      ].filter(Boolean).join('\n'),
    };
  }
}

function isCliHarnessValue(value: unknown): value is CliHarness {
  return value === 'codex' || value === 'claude-code' || value === 'kiro' || value === 'opencode' || value === 'grok-build' || value === 'cortex-code' || value === 'copilot' || value === 'antigravity';
}

function inferNpmPrefixFromPackagePath(resolvedPath: string, npmPackage: string): string | null {
  const normalized = resolvedPath.replace(/\\/g, '/');
  const packageParts = npmPackage.split('/');
  const packageMarker = `/node_modules/${packageParts.join('/')}/`;
  const markerIndex = normalized.toLowerCase().indexOf(packageMarker.toLowerCase());
  if (markerIndex < 0) return null;
  return resolvedPath.slice(0, markerIndex);
}

function windowsCliToolsDirFromEnv(env: NodeJS.ProcessEnv): string | null {
  const dataDir = env.AGENT_COCKPIT_DATA_DIR;
  if (!dataDir) return null;
  const normalized = dataDir.replace(/[\\/]+$/, '');
  const lastSep = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (lastSep <= 0 || normalized.slice(lastSep + 1).toLowerCase() !== 'data') return null;
  return path.join(normalized.slice(0, lastSep), 'cli-tools');
}

function pathKey(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function safeRealpathSync(value: string): string | null {
  try {
    return fs.realpathSync(value);
  } catch {
    return null;
  }
}

function windowsNpmCommand(): string[] {
  const nodeExe = process.execPath || 'node.exe';
  const runtimeDir = path.dirname(nodeExe);
  const npmCli = path.join(runtimeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (fsExists(nodeExe) && fsExists(npmCli)) return [nodeExe, npmCli];
  return ['npm.cmd'];
}

function fsExists(p: string): boolean {
  try {
    return !!p && fs.existsSync(p);
  } catch {
    return false;
  }
}

async function safeRealpath(p: string): Promise<string | null> {
  try {
    return await fsp.realpath(p);
  } catch {
    return null;
  }
}

function isSubpath(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

export function parseVersion(output: string | null | undefined): string | null {
  const match = String(output || '').match(/\b(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)\b/);
  return match ? match[1] : null;
}

export function isNewerVersion(remote: string | null, local: string | null): boolean {
  if (!remote || !local) return false;
  const pattern = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  const r = remote.match(pattern);
  const l = local.match(pattern);
  if (!r || !l) return false;
  for (let i = 1; i <= 3; i += 1) {
    if (BigInt(r[i]) !== BigInt(l[i])) return BigInt(r[i]) > BigInt(l[i]);
  }
  if (!r[4] || !l[4]) return !r[4] && Boolean(l[4]);
  const rp = r[4].split('.');
  const lp = l[4].split('.');
  for (let i = 0; i < Math.max(rp.length, lp.length); i += 1) {
    if (rp[i] === undefined || lp[i] === undefined) return lp[i] === undefined;
    if (rp[i] === lp[i]) continue;
    const rn = /^\d+$/.test(rp[i]);
    const ln = /^\d+$/.test(lp[i]);
    if (rn && ln) return BigInt(rp[i]) > BigInt(lp[i]);
    if (rn !== ln) return !rn;
    return rp[i] > lp[i];
  }
  return false;
}
