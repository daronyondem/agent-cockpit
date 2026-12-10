import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type { AntigravityExecutablePin, InstallDoctorAction, InstallDoctorActionResult, InstallDoctorCheck, InstallDoctorCheckStatus, InstallDoctorStatus, InstallStatus, UpdateStatus } from '../types';
import type { InstallStateService } from './installStateService';
import type { UpdateService } from './updateService';
import {
  ANTIGRAVITY_INSTALL_DOCS,
  antigravityInstallCommand,
  antigravityInstallSupported,
  antigravityPassiveEnv,
  discoverAntigravityCommand,
  parseAntigravityCliVersion,
} from './antigravityInstallation';
import { inspectAntigravityExecutable } from './backends/antigravityRuntime';
import { resolveCliCommandForRuntime, windowsCliCommandCandidates, windowsCmdCommandLine } from './cliCommandResolver';
import { cortexInstallCommand, CORTEX_INSTALL_DOCS } from './cortexInstallation';
import { ensureWindowsCliToolWrappersForInstall } from './windowsCliToolWrappers';
import { nodeRuntimeMeetsRequirement } from './nodeRuntimeRequirement';
import { persistWindowsUserPathEntry, prependProcessPathEntry } from './windowsUserPath';
import { detectLibreOffice, resetLibreOfficeDetection, type LibreOfficeStatus } from './knowledgeBase/libreOffice';
import { detectPandoc, resetPandocDetection, type PandocStatus } from './knowledgeBase/pandoc';
import { resolveGrokCliRuntime } from './backends/grokRuntime';

const execFileAsync = promisify(execFile);
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const WINDOWS_CLI_TOOLS_DIR = 'cli-tools';
const NODE_REMEDIATION = 'Install Node.js 22.12.0+ from nodejs.org, or rerun the platform installer without the no-install-node option so it can install a private runtime.';
const CLAUDE_CLI_REMEDIATION = 'Install Claude Code only if you want to use that backend. Run `npm i -g @anthropic-ai/claude-code` when npm is available, then run `claude` and finish browser sign-in. Restart Agent Cockpit if the command is still not detected.';
const CODEX_CLI_REMEDIATION = 'Install Codex only if you want to use that backend. Run `npm i -g @openai/codex`, then run `codex` and sign in with ChatGPT or an API key. Restart Agent Cockpit if the command is still not detected.';
function kiroCliRemediation(): string {
  return process.platform === 'win32'
    ? 'Install Kiro only if you want to use that backend. Follow the official Windows guidance, then run `kiro-cli login` and finish browser sign-in. Restart Agent Cockpit if the command is still not detected.'
    : 'Install Kiro only if you want to use that backend. macOS/Linux: run `curl -fsSL https://cli.kiro.dev/install | bash`, then run `kiro-cli login` and finish browser sign-in. Restart Agent Cockpit if the command is still not detected.';
}

function pandocRemediation(): string {
  return process.platform === 'win32'
    ? 'Install Pandoc for DOCX knowledge-base ingestion with the official Windows installer from https://pandoc.org/installing.html, then refresh checks.'
    : 'Install Pandoc for DOCX knowledge-base ingestion. If Homebrew is already installed, macOS can run `brew install pandoc`; otherwise use the official installer from https://pandoc.org/installing.html. Refresh checks after installing.';
}

function libreOfficeRemediation(): string {
  return process.platform === 'win32'
    ? 'Install LibreOffice for PPTX slide-image conversion with the official Windows download from https://www.libreoffice.org/download/download-libreoffice/, then refresh checks.'
    : 'Install LibreOffice for PPTX slide-image conversion. If Homebrew is already installed, macOS can run `brew install --cask libreoffice`; otherwise download LibreOffice from https://www.libreoffice.org/download/download-libreoffice/. Refresh checks after installing.';
}

function platformCommand(command: 'npm' | 'npx', install?: InstallStatus): string[] {
  const runtimeBinDir = install?.nodeRuntime?.binDir;
  if (process.platform === 'win32' && runtimeBinDir) {
    const runtimeDir = install.nodeRuntime?.runtimeDir || runtimeBinDir;
    const nodeExe = path.join(runtimeBinDir, 'node.exe');
    const npmCli = path.join(runtimeDir, 'node_modules', 'npm', 'bin', command === 'npm' ? 'npm-cli.js' : 'npx-cli.js');
    if (fs.existsSync(nodeExe) && fs.existsSync(npmCli)) {
      return [nodeExe, npmCli];
    }
  }
  const executable = process.platform === 'win32' ? `${command}.cmd` : command;
  return [runtimeBinDir ? path.join(runtimeBinDir, executable) : executable];
}

function windowsCliToolsDir(install?: InstallStatus): string | null {
  return process.platform === 'win32' && install?.installDir
    ? path.join(install.installDir, WINDOWS_CLI_TOOLS_DIR)
    : null;
}

function windowsUserNpmDir(): string | null {
  return process.platform === 'win32' && process.env.APPDATA
    ? path.join(process.env.APPDATA, 'npm')
    : null;
}

function uniqueWindowsDirs(dirs: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const dir of dirs) {
    if (!dir) continue;
    const key = dir.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(dir);
  }
  return result;
}

function windowsCliCommandDirs(install?: InstallStatus): string[] {
  if (process.platform !== 'win32') return [];
  return uniqueWindowsDirs([
    windowsCliToolsDir(install),
    install?.nodeRuntime?.binDir,
    windowsUserNpmDir(),
  ]);
}

function npmInstallCommand(pkg: string, install?: InstallStatus): string[] {
  const npmCommand = platformCommand('npm', install);
  const cliToolsDir = windowsCliToolsDir(install);
  return cliToolsDir
    ? [...npmCommand, '--prefix', cliToolsDir, 'i', '-g', pkg]
    : [...npmCommand, 'i', '-g', pkg];
}

function platformCliCommands(command: 'claude' | 'codex', install?: InstallStatus): string[][] {
  if (process.platform !== 'win32') return [[command]];
  const harness = command === 'claude' ? 'claude-code' : 'codex';
  return windowsCliCommandCandidates(harness, command, process.env, windowsCliCommandDirs(install))
    .map(candidate => candidate.argsPrefix?.length
      ? [candidate.command, ...candidate.argsPrefix]
      : [candidate.command]);
}

function platformPm2Command(appRoot: string, install?: InstallStatus): { command: string[]; summary: string } {
  if (process.platform === 'win32') {
    const pm2Root = install?.appDir && fs.existsSync(install.appDir) ? install.appDir : appRoot;
    const runtimeBinDir = install?.nodeRuntime?.binDir;
    const nodeExe = runtimeBinDir && fs.existsSync(path.join(runtimeBinDir, 'node.exe'))
      ? path.join(runtimeBinDir, 'node.exe')
      : 'node.exe';
    return {
      command: [nodeExe, path.join(pm2Root, 'node_modules', 'pm2', 'bin', 'pm2'), '--version'],
      summary: 'Local PM2 command is available.',
    };
  }
  return {
    command: [...platformCommand('npx', install), '--no-install', 'pm2', '--version'],
    summary: 'Local PM2 is available through npx.',
  };
}

interface CommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  error?: string;
}

type CommandRunner = (command: string, args: string[], options?: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }) => Promise<CommandResult>;

interface InstallActionDefinition {
  action: InstallDoctorAction;
  command?: string[];
  name?: string;
  handler?: () => Promise<CommandResult>;
}

interface InstallDoctorServiceOptions {
  appRoot: string;
  dataRoot: string;
  installStateService: InstallStateService;
  updateService?: UpdateService | null;
  commandRunner?: CommandRunner;
  installRunner?: CommandRunner;
  discoverAntigravity?: () => string | null;
  inspectAntigravity?: (command: string) => Promise<AntigravityExecutablePin>;
  detectHomebrew?: () => Promise<boolean>;
  detectPandoc?: (options?: { refresh?: boolean }) => Promise<PandocStatus>;
  detectLibreOffice?: (options?: { refresh?: boolean }) => Promise<LibreOfficeStatus>;
  resetPandocDetection?: () => void;
  resetLibreOfficeDetection?: () => void;
}

async function defaultCommandRunner(command: string, args: string[], options: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): Promise<CommandResult> {
  try {
    const resolved = resolveExecCommand(command, args);
    const result = await execFileAsync(resolved.command, resolved.args, {
      cwd: options.cwd,
      timeout: options.timeoutMs ?? 5_000,
      maxBuffer: 256 * 1024,
      env: options.env ? { ...options.env } : { ...process.env },
    });
    return {
      ok: true,
      stdout: result.stdout.trim(),
      stderr: result.stderr.trim(),
    };
  } catch (err: unknown) {
    const e = err as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
    return {
      ok: false,
      stdout: (e.stdout || '').trim(),
      stderr: (e.stderr || '').trim(),
      error: e.code === 'ENOENT' ? 'not found' : (e.message || 'command failed'),
    };
  }
}

function resolveExecCommand(command: string, args: string[]): { command: string; args: string[] } {
  if (process.platform !== 'win32' || !/[.](?:cmd|bat)$/i.test(command)) {
    return { command, args };
  }
  return {
    command: 'cmd.exe',
    args: ['/d', '/s', '/c', windowsCmdCommandLine(command, args)],
  };
}

function firstLine(value: string | undefined): string | undefined {
  return value ? value.split(/\r?\n/).find(Boolean) : undefined;
}

function check(id: string, label: string, status: InstallDoctorCheckStatus, required: boolean, summary: string, detail?: string, remediation?: string, installActions?: InstallDoctorAction[]): InstallDoctorCheck {
  const result: InstallDoctorCheck = { id, label, status, required, summary };
  if (detail) result.detail = detail;
  if (remediation) result.remediation = remediation;
  if (installActions && installActions.length > 0) result.installActions = installActions;
  return result;
}

export class InstallDoctorService {
  private readonly appRoot: string;
  private readonly dataRoot: string;
  private readonly installStateService: InstallStateService;
  private readonly updateService: UpdateService | null;
  private readonly commandRunner: CommandRunner;
  private readonly installRunner: CommandRunner;
  private readonly antigravityDiscoverer: () => string | null;
  private readonly antigravityInspector: (command: string) => Promise<AntigravityExecutablePin>;
  private readonly homebrewDetector: () => Promise<boolean>;
  private readonly pandocDetector: (options?: { refresh?: boolean }) => Promise<PandocStatus>;
  private readonly libreOfficeDetector: (options?: { refresh?: boolean }) => Promise<LibreOfficeStatus>;
  private readonly resetPandocDetector: () => void;
  private readonly resetLibreOfficeDetector: () => void;
  private readonly installInProgress = new Set<string>();

  constructor(options: InstallDoctorServiceOptions) {
    this.appRoot = options.appRoot;
    this.dataRoot = options.dataRoot;
    this.installStateService = options.installStateService;
    this.updateService = options.updateService ?? null;
    this.commandRunner = options.commandRunner ?? defaultCommandRunner;
    this.installRunner = options.installRunner ?? this.commandRunner;
    this.antigravityDiscoverer = options.discoverAntigravity ?? (() => discoverAntigravityCommand());
    this.antigravityInspector = options.inspectAntigravity ?? inspectAntigravityExecutable;
    this.homebrewDetector = options.detectHomebrew ?? (() => this.defaultHasHomebrew());
    this.pandocDetector = options.detectPandoc ?? detectPandoc;
    this.libreOfficeDetector = options.detectLibreOffice ?? detectLibreOffice;
    this.resetPandocDetector = options.resetPandocDetection ?? resetPandocDetection;
    this.resetLibreOfficeDetector = options.resetLibreOfficeDetection ?? resetLibreOfficeDetection;
  }

  async getStatus(): Promise<InstallDoctorStatus> {
    const install = this.installStateService.getStatus();
    const checks: InstallDoctorCheck[] = [];
    const npmCommand = platformCommand('npm', install);
    const pm2Command = platformPm2Command(this.appRoot, install);

    checks.push(this.checkNode());
    checks.push(await this.checkCommand('npm', 'npm', [...npmCommand, '--version'], true, 'npm is available.', NODE_REMEDIATION));
    checks.push(await this.checkCommand('pm2', 'PM2', pm2Command.command, true, pm2Command.summary, 'Run npm ci in the app directory, then retry.'));
    checks.push(await this.checkDataDir());
    checks.push(this.checkAppDir());
    const startupCheck = await this.checkStartup(install);
    if (startupCheck) checks.push(startupCheck);
    checks.push(this.checkBuildAsset('web-build', 'Desktop web build', 'public/v2-built/index.html', true));
    checks.push(this.checkBuildAsset('mobile-build', 'Mobile PWA build', 'public/mobile-built/index.html', false));
    const homebrewAvailable = await this.homebrewDetector();
    checks.push(await this.checkCommandCandidates('claude-cli', 'Claude Code CLI', platformCliCommands('claude', install).map(command => [...command, '--version']), false, 'Claude Code CLI responded.', CLAUDE_CLI_REMEDIATION, this.actionsForCheck('claude-cli', homebrewAvailable, install)));
    checks.push(await this.checkCommandCandidates('codex-cli', 'Codex CLI', platformCliCommands('codex', install).map(command => [...command, '--version']), false, 'Codex CLI responded.', CODEX_CLI_REMEDIATION, this.actionsForCheck('codex-cli', homebrewAvailable, install)));
    checks.push(await this.checkCommand('kiro-cli', 'Kiro CLI', ['kiro-cli', '--version'], false, 'Kiro CLI responded.', kiroCliRemediation(), this.actionsForCheck('kiro-cli', homebrewAvailable, install)));
    const grok = resolveGrokCliRuntime();
    checks.push(await this.checkCommand('grok-cli', 'Grok Build CLI', [grok.command, ...(grok.argsPrefix || []), '--no-auto-update', '--version'], false,
      'Grok Build CLI responded.', 'Install Grok Build with npm i -g @xai-official/grok, then run grok login --device-auth. Refresh checks after installation.', this.actionsForCheck('grok-cli', homebrewAvailable, install)));
    checks.push(await this.checkCortex());
    checks.push(await this.checkAntigravity());
    checks.push(await this.checkPandoc(homebrewAvailable));
    checks.push(await this.checkLibreOffice(homebrewAvailable));
    checks.push(this.checkUpdateChannel(install));

    return {
      generatedAt: new Date().toISOString(),
      overallStatus: this.overallStatus(checks),
      install,
      checks,
    };
  }

  async runInstallAction(actionId: string, opts: { hasActiveStreams?: () => boolean } = {}): Promise<InstallDoctorActionResult> {
    if (this.installInProgress.size > 0) {
      return { success: false, steps: [], error: 'Install action already in progress.' };
    }
    if (opts.hasActiveStreams && opts.hasActiveStreams()) {
      return {
        success: false,
        steps: [],
        error: 'Cannot install a dependency while conversations are actively running. Please wait for them to complete or abort them first.',
      };
    }

    const definition = await this.installActionDefinition(actionId);
    if (!definition) {
      return { success: false, steps: [], error: 'Install action not found.' };
    }
    if (definition.action.kind !== 'command' || ((!definition.command || definition.command.length === 0) && !definition.handler)) {
      return { success: false, action: definition.action, steps: [], error: 'This install action opens a download page instead of running on the server.' };
    }

    this.installInProgress.add(actionId);
    const steps = [];
    try {
      const [command, ...args] = definition.command || [];
      const result = definition.handler
        ? await definition.handler()
        : await this.installRunner(command, args, { cwd: this.appRoot, timeoutMs: INSTALL_TIMEOUT_MS });
      const output = commandOutput(result);
      steps.push({ name: definition.name || definition.command?.join(' ') || definition.action.label, success: result.ok, output });
      if (!result.ok) {
        return {
          success: false,
          action: definition.action,
          steps,
          error: result.error || firstLine(result.stderr) || firstLine(result.stdout) || 'Install command failed.',
        };
      }

      const pathResult = await this.persistWindowsCliToolsPath(actionId);
      if (pathResult) {
        const pathOutput = commandOutput(pathResult);
        steps.push({ name: 'Add Agent Cockpit CLI tools to user PATH', success: pathResult.ok, output: pathOutput });
      }

      const wrapperResult = this.repairWindowsCliToolWrappers(actionId);
      if (wrapperResult) {
        const output = [
          wrapperResult.updated.length > 0 ? `Updated: ${wrapperResult.updated.join(', ')}` : '',
          wrapperResult.skipped.length > 0 ? `Skipped: ${wrapperResult.skipped.join(', ')}` : '',
          wrapperResult.error || '',
        ].filter(Boolean).join('\n');
        steps.push({ name: 'Repair Agent Cockpit CLI wrappers', success: wrapperResult.ok, output });
        if (!wrapperResult.ok) {
          return {
            success: false,
            action: definition.action,
            steps,
            error: wrapperResult.error || 'Failed to repair Agent Cockpit CLI wrappers.',
          };
        }
      }

      this.invalidateDetectionForAction(actionId);
      const doctor = await this.getStatus();
      if (actionId === 'cortex-cli:official-install' && doctor.checks.find(item => item.id === 'cortex-cli')?.status !== 'ok') {
        return { success: false, action: definition.action, steps, doctor,
          error: 'The Cortex Code installer finished, but the CLI did not pass refreshed version detection. Review the install output and refresh checks.' };
      }
      if (actionId === 'antigravity-cli:official-install' && doctor.checks.find(item => item.id === 'antigravity-cli')?.status !== 'ok') {
        return { success: false, action: definition.action, steps, doctor,
          error: 'The Google Antigravity installer finished, but the CLI did not pass refreshed standalone binary and version verification.' };
      }
      return {
        success: true,
        action: definition.action,
        steps,
        doctor,
      };
    } finally {
      this.installInProgress.delete(actionId);
    }
  }

  private checkNode(): InstallDoctorCheck {
    const version = process.versions.node;
    if (nodeRuntimeMeetsRequirement(version)) {
      return check('node', 'Node.js', 'ok', true, `Node.js ${version} is running.`);
    }
    return check('node', 'Node.js', 'error', true, `Node.js ${version} is too old.`, undefined, NODE_REMEDIATION);
  }

  private async checkCortex(): Promise<InstallDoctorCheck> {
    const actions = this.actionsForCheck('cortex-cli', false);
    if (!cortexInstallCommand() && !(process.platform === 'win32' && process.arch === 'x64')) return check('cortex-cli', 'Cortex Code (CoCo) CLI', 'warning', false,
      'Cortex Code runtime is not certified on this platform.', undefined, 'See the official installation guidance. Native platform acceptance is pending.', actions);
    const runtime = resolveCliCommandForRuntime('cortex-code', 'cortex');
    const result = await this.commandRunner(runtime.command, ['--no-auto-update', '--version'], { cwd: this.appRoot, timeoutMs: 5_000 });
    if (result.ok && /\bCortex Code v\d+\.\d+\.\d+/.test(result.stdout)) {
      return check('cortex-cli', 'Cortex Code (CoCo) CLI', 'ok', false, 'Cortex Code CLI responded. Login has not been checked.', firstLine(result.stdout));
    }
    return check('cortex-cli', 'Cortex Code (CoCo) CLI', 'warning', false, 'Cortex Code CLI is not ready.',
      result.error || firstLine(result.stderr) || firstLine(result.stdout),
      'Install Cortex Code only if you want to use CoCo. Use the official standalone installer, then refresh checks and use Cortex Code setup to check or authenticate your terminal login.', actions);
  }

  private async checkAntigravity(): Promise<InstallDoctorCheck> {
    const docsOnly = this.actionsForCheck('antigravity-cli', false).filter(action => action.kind === 'link');
    if (!antigravityInstallSupported()) {
      return check('antigravity-cli', 'Google Antigravity CLI', 'warning', false,
        'Google Antigravity runtime is not certified on this platform.', undefined,
        'Agent Cockpit currently supports Google Antigravity only on macOS arm64. Native Linux and Windows acceptance are pending.', docsOnly);
    }
    const discovered = this.antigravityDiscoverer();
    if (!discovered) {
      return check('antigravity-cli', 'Google Antigravity CLI', 'warning', false,
        'Google Antigravity CLI is not ready.', 'not found',
        'Install Google Antigravity only if you want to use it. Install the standalone binary into ~/.local/bin/agy (never npm), sign in from your terminal, then configure a profile and run Check login in Settings.',
        this.actionsForCheck('antigravity-cli', false));
    }
    let pin: AntigravityExecutablePin;
    try {
      pin = await this.antigravityInspector(discovered);
    } catch {
      return check('antigravity-cli', 'Google Antigravity CLI', 'warning', false,
        'Google Antigravity CLI executable is not a standalone macOS arm64 binary.', discovered,
        'Replace scripts or wrappers with the official standalone macOS arm64 binary at ~/.local/bin/agy. Never install an npm package.', docsOnly);
    }
    const result = await this.commandRunner(pin.path, ['--version'], {
      cwd: this.appRoot,
      timeoutMs: 5_000,
      env: antigravityPassiveEnv(),
    });
    const version = result.ok ? parseAntigravityCliVersion(result.stdout) : null;
    if (version) {
      return check('antigravity-cli', 'Google Antigravity CLI', 'ok', false,
        `Google Antigravity CLI ${version} responded. Login has not been checked.`,
        `${firstLine(result.stdout)} (${pin.path})`);
    }
    return check('antigravity-cli', 'Google Antigravity CLI', 'warning', false,
      'Google Antigravity CLI did not report a valid version.',
      result.error || firstLine(result.stderr) || firstLine(result.stdout) || pin.path,
      'Verify the standalone binary at ~/.local/bin/agy, then refresh checks and use Check login in Settings.', docsOnly);
  }

  private async checkCommand(id: string, label: string, commandAndArgs: string[], required: boolean, okSummary: string, remediation: string, installActions?: InstallDoctorAction[]): Promise<InstallDoctorCheck> {
    return this.checkCommandCandidates(id, label, [commandAndArgs], required, okSummary, remediation, installActions);
  }

  private async checkCommandCandidates(id: string, label: string, commandCandidates: string[][], required: boolean, okSummary: string, remediation: string, installActions?: InstallDoctorAction[]): Promise<InstallDoctorCheck> {
    let lastResult: CommandResult | null = null;
    for (const commandAndArgs of commandCandidates) {
      const [command, ...args] = commandAndArgs;
      const result = await this.commandRunner(command, args, { cwd: this.appRoot, timeoutMs: 5_000 });
      if (result.ok) {
        return check(id, label, 'ok', required, okSummary, firstLine(result.stdout) || firstLine(result.stderr));
      }
      lastResult = result;
    }
    const result = lastResult || { ok: false, stdout: '', stderr: '', error: 'not found' };
    return check(
      id,
      label,
      required ? 'error' : 'warning',
      required,
      `${label} is not ready.`,
      result.error || firstLine(result.stderr) || firstLine(result.stdout),
      remediation,
      installActions,
    );
  }

  private async checkDataDir(): Promise<InstallDoctorCheck> {
    const probe = path.join(this.dataRoot, `.doctor-${process.pid}-${Date.now()}`);
    try {
      fs.mkdirSync(this.dataRoot, { recursive: true });
      fs.writeFileSync(probe, 'ok');
      fs.rmSync(probe, { force: true });
      return check('data-dir', 'Data directory', 'ok', true, 'Runtime data directory is writable.', this.dataRoot);
    } catch (err: unknown) {
      return check('data-dir', 'Data directory', 'error', true, 'Runtime data directory is not writable.', (err as Error).message, 'Choose a writable AGENT_COCKPIT_DATA_DIR and restart.');
    }
  }

  private checkAppDir(): InstallDoctorCheck {
    try {
      fs.accessSync(this.appRoot, fs.constants.W_OK);
      return check('app-dir', 'App directory', 'ok', false, 'App directory is writable.', this.appRoot);
    } catch (err: unknown) {
      return check('app-dir', 'App directory', 'warning', false, 'App directory is not writable by the server process.', (err as Error).message, 'Production updates need a writable release directory or installer-managed replacement.');
    }
  }

  private async checkStartup(install: InstallStatus): Promise<InstallDoctorCheck | null> {
    if (process.platform === 'win32') return this.checkWindowsStartup(install);
    if (process.platform === 'darwin') return this.checkMacOSStartup(install);
    if (process.platform === 'linux') return this.checkLinuxStartup(install);
    return null;
  }

  private startupManualCheck(id: string, label: string, remediation: string): InstallDoctorCheck {
    return check(id, label, 'ok', false, 'User startup is disabled for this install.', undefined, remediation);
  }

  private async checkWindowsStartup(install: InstallStatus): Promise<InstallDoctorCheck> {
    if (install.startup?.kind === 'manual') {
      return check('windows-logon-startup', 'Windows logon startup', 'ok', false, 'Logon startup is disabled for this install.', undefined, 'Rerun the Windows installer without -NoAutoStart to enable startup on login.');
    }
    const taskName = install.startup?.name || 'AgentCockpit';
    const result = await this.commandRunner('schtasks.exe', ['/Query', '/TN', taskName], { cwd: this.appRoot, timeoutMs: 5_000 });
    if (result.ok) {
      return check('windows-logon-startup', 'Windows logon startup', 'ok', false, 'Agent Cockpit is registered to start when this Windows user logs in.', firstLine(result.stdout) || taskName);
    }
    return check('windows-logon-startup', 'Windows logon startup', 'warning', false, 'Agent Cockpit is not registered to start on Windows login.', result.error || firstLine(result.stderr) || firstLine(result.stdout), 'Rerun the Windows installer to repair the current-user ONLOGON scheduled task.');
  }

  private async checkMacOSStartup(install: InstallStatus): Promise<InstallDoctorCheck> {
    if (install.startup?.kind === 'manual') {
      return this.startupManualCheck('macos-login-startup', 'macOS login startup', 'Rerun the macOS installer without --no-auto-start to enable startup on login.');
    }
    const label = install.startup?.name || 'com.agent-cockpit.server';
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    const args = uid === null ? ['list', label] : ['print', `gui/${uid}/${label}`];
    const result = await this.commandRunner('launchctl', args, { cwd: this.appRoot, timeoutMs: 5_000 });
    if (result.ok) {
      return check('macos-login-startup', 'macOS login startup', 'ok', false, 'Agent Cockpit is registered to start when this macOS user logs in.', firstLine(result.stdout) || label);
    }
    return check('macos-login-startup', 'macOS login startup', 'warning', false, 'Agent Cockpit is not registered to start on macOS login.', result.error || firstLine(result.stderr) || firstLine(result.stdout), 'Rerun the macOS installer to repair the LaunchAgent.');
  }

  private async checkLinuxStartup(install: InstallStatus): Promise<InstallDoctorCheck> {
    if (install.startup?.kind === 'manual') {
      return this.startupManualCheck('linux-user-startup', 'Linux user startup', 'Rerun the Linux installer without --no-auto-start to enable startup on login.');
    }
    const serviceName = install.startup?.name || 'agent-cockpit.service';
    const result = await this.commandRunner('systemctl', ['--user', 'is-enabled', serviceName], { cwd: this.appRoot, timeoutMs: 5_000 });
    if (result.ok) {
      return check('linux-user-startup', 'Linux user startup', 'ok', false, 'Agent Cockpit is registered to start when this Linux user session starts.', firstLine(result.stdout) || serviceName);
    }
    return check('linux-user-startup', 'Linux user startup', 'warning', false, 'Agent Cockpit is not registered to start with the Linux user session.', result.error || firstLine(result.stderr) || firstLine(result.stdout), 'Rerun the Linux installer to repair the systemd user unit.');
  }

  private checkBuildAsset(id: string, label: string, relPath: string, required: boolean): InstallDoctorCheck {
    const assetPath = path.join(this.appRoot, relPath);
    if (fs.existsSync(assetPath)) {
      const markerPath = path.join(path.dirname(assetPath), '.agent-cockpit-build.json');
      const markerDetail = fs.existsSync(markerPath) ? `marker: ${markerPath}` : 'release asset present';
      return check(id, label, 'ok', required, `${label} is present.`, markerDetail);
    }
    return check(id, label, required ? 'error' : 'warning', required, `${label} is missing.`, relPath, `Run ${id === 'web-build' ? 'npm run web:build' : 'npm run mobile:build'}.`);
  }

  private async checkPandoc(homebrewAvailable: boolean): Promise<InstallDoctorCheck> {
    const status = await this.pandocDetector({ refresh: true });
    if (status.available) {
      return check('pandoc', 'Pandoc', 'ok', false, status.version ? `Pandoc ${status.version} is available.` : 'Pandoc is available.', status.binaryPath || undefined);
    }
    return check('pandoc', 'Pandoc', 'warning', false, 'Pandoc is not installed.', undefined, pandocRemediation(), this.actionsForCheck('pandoc', homebrewAvailable));
  }

  private async checkLibreOffice(homebrewAvailable: boolean): Promise<InstallDoctorCheck> {
    const status = await this.libreOfficeDetector({ refresh: true });
    if (status.available) {
      return check('libreoffice', 'LibreOffice', 'ok', false, 'LibreOffice is available.', status.binaryPath || undefined, undefined, this.libreOfficePathActions(status));
    }
    return check('libreoffice', 'LibreOffice', 'warning', false, 'LibreOffice is not installed.', undefined, libreOfficeRemediation(), this.actionsForCheck('libreoffice', homebrewAvailable));
  }

  private checkUpdateChannel(install: InstallStatus): InstallDoctorCheck {
    const updateStatus = this.updateService?.getStatus();
    const detail = updateStatus
      ? `local=${updateStatus.localVersion}; remote=${updateStatus.remoteVersion || 'unknown'}; available=${updateStatus.updateAvailable ? 'yes' : 'no'}`
      : undefined;

    if (install.stateSource === 'corrupt') {
      return check('update-channel', 'Update channel', 'warning', false, 'Install manifest is corrupt; update channel is inferred.', install.stateError || detail, 'Repair or rewrite install.json.');
    }
    return check('update-channel', 'Update channel', 'ok', false, `${install.channel} channel via ${install.source}.`, detail);
  }

  private overallStatus(checks: InstallDoctorCheck[]): InstallDoctorCheckStatus {
    if (checks.some(item => item.required && item.status === 'error')) return 'error';
    if (checks.some(item => item.status === 'warning' || item.status === 'error')) return 'warning';
    return 'ok';
  }

  private async defaultHasHomebrew(): Promise<boolean> {
    if (process.platform !== 'darwin') return false;
    const result = await this.commandRunner('brew', ['--version'], { cwd: this.appRoot, timeoutMs: 5_000 });
    return result.ok;
  }

  private async installActionDefinition(actionId: string): Promise<InstallActionDefinition | null> {
    const homebrewAvailable = await this.homebrewDetector();
    return this.actionDefinitions(homebrewAvailable, this.installStateService.getStatus()).get(actionId) || null;
  }

  private actionsForCheck(checkId: string, homebrewAvailable: boolean, install?: InstallStatus): InstallDoctorAction[] {
    return [...this.actionDefinitions(homebrewAvailable, install).values()]
      .filter((definition) => definition.action.id.startsWith(`${checkId}:`))
      .filter((definition) => definition.action.id !== 'libreoffice:add-to-path')
      .map((definition) => definition.action)
      .sort((a, b) => {
        if (a.kind === b.kind) return 0;
        return a.kind === 'command' ? -1 : 1;
      });
  }

  private actionDefinitions(homebrewAvailable: boolean, install?: InstallStatus): Map<string, InstallActionDefinition> {
    const claudeNpmInstall = npmInstallCommand('@anthropic-ai/claude-code@latest', install);
    const codexNpmInstall = npmInstallCommand('@openai/codex@latest', install);
    const grokNpmInstall = npmInstallCommand('@xai-official/grok@latest', install);
    const definitions: InstallActionDefinition[] = [
      {
        action: { id: 'claude-cli:npm-install', kind: 'command', label: 'Install Claude Code', description: 'Installs the Claude Code CLI with npm.', command: claudeNpmInstall },
        command: claudeNpmInstall,
      },
      { action: { id: 'claude-cli:docs', kind: 'link', label: 'Open docs', href: 'https://code.claude.com/docs/en/setup' } },
      {
        action: { id: 'codex-cli:npm-install', kind: 'command', label: 'Install Codex', description: 'Installs the Codex CLI with npm.', command: codexNpmInstall },
        command: codexNpmInstall,
      },
      { action: { id: 'codex-cli:docs', kind: 'link', label: 'Open docs', href: 'https://github.com/openai/codex' } },
      { action: { id: 'kiro-cli:docs', kind: 'link', label: 'Open docs', href: 'https://kiro.dev/docs/cli/installation/' } },
      { action: { id: 'grok-cli:npm-install', kind: 'command', label: 'Install Grok Build', description: 'Installs the official Grok Build CLI.', command: grokNpmInstall }, command: grokNpmInstall },
      { action: { id: 'grok-cli:docs', kind: 'link', label: 'Open docs', href: 'https://docs.x.ai/build/overview' } },
      { action: { id: 'cortex-cli:docs', kind: 'link', label: 'Open docs', href: CORTEX_INSTALL_DOCS } },
      { action: { id: 'antigravity-cli:docs', kind: 'link', label: 'Open docs', href: ANTIGRAVITY_INSTALL_DOCS } },
      { action: { id: 'pandoc:official-download', kind: 'link', label: 'Open installer', href: 'https://pandoc.org/installing.html' } },
      { action: { id: 'libreoffice:official-download', kind: 'link', label: 'Open download', href: 'https://www.libreoffice.org/download/download-libreoffice/' } },
      {
        action: { id: 'libreoffice:add-to-path', kind: 'command', label: 'Add to PATH', description: 'Adds the detected LibreOffice soffice directory to Agent Cockpit runtime PATH.' },
        name: 'Add LibreOffice to PATH',
        handler: () => this.addLibreOfficeToPath(),
      },
    ];

    const cortexCommand = cortexInstallCommand();
    if (cortexCommand) definitions.push({
      action: { id: 'cortex-cli:official-install', kind: 'command', label: 'Install Cortex Code',
        description: 'Installs the latest stable standalone CoCo CLI in ~/.local/bin using the official Snowflake installer. CoCo may add shell completions. Login is checked separately.', command: cortexCommand },
      command: cortexCommand,
    });

    const antigravityCommand = antigravityInstallCommand();
    if (antigravityCommand && !this.antigravityDiscoverer()) definitions.push({
      action: { id: 'antigravity-cli:official-install', kind: 'command', label: 'Install Google Antigravity',
        description: 'Downloads and verifies the standalone macOS arm64 Antigravity CLI into ~/.local/bin/agy without npm or shell-profile changes. Login is checked separately in Settings.', command: antigravityCommand },
      command: antigravityCommand,
    });

    if (process.platform !== 'win32') {
      definitions.push({
        action: { id: 'kiro-cli:official-install', kind: 'command', label: 'Install Kiro', description: 'Runs the official Kiro CLI installer.', command: ['sh', '-c', 'curl -fsSL https://cli.kiro.dev/install | bash'] },
        command: ['sh', '-c', 'curl -fsSL https://cli.kiro.dev/install | bash'],
      });
    }

    if (homebrewAvailable) {
      definitions.push({
        action: { id: 'pandoc:brew-install', kind: 'command', label: 'Install with Homebrew', description: 'Installs Pandoc using the existing Homebrew installation.', command: ['brew', 'install', 'pandoc'] },
        command: ['brew', 'install', 'pandoc'],
      });
      definitions.push({
        action: { id: 'libreoffice:brew-install', kind: 'command', label: 'Install with Homebrew', description: 'Installs LibreOffice using the existing Homebrew installation.', command: ['brew', 'install', '--cask', 'libreoffice'] },
        command: ['brew', 'install', '--cask', 'libreoffice'],
      });
    }

    return new Map(definitions.map((definition) => [definition.action.id, definition]));
  }

  private invalidateDetectionForAction(actionId: string): void {
    if (actionId.startsWith('pandoc:')) this.resetPandocDetector();
    if (actionId.startsWith('libreoffice:')) this.resetLibreOfficeDetector();
  }

  private libreOfficePathActions(status: LibreOfficeStatus): InstallDoctorAction[] {
    if (!status.binaryPath) return [];
    const dir = path.dirname(status.binaryPath);
    if (pathIncludesDir(dir)) return [];
    const definition = this.actionDefinitions(false, this.installStateService.getStatus()).get('libreoffice:add-to-path');
    return definition ? [definition.action] : [];
  }

  private async addLibreOfficeToPath(): Promise<CommandResult> {
    const status = await this.libreOfficeDetector({ refresh: true });
    if (!status.available || !status.binaryPath) {
      return { ok: false, stdout: '', stderr: '', error: 'LibreOffice is not currently detected.' };
    }
    const dir = path.dirname(status.binaryPath);
    const output = [`Detected LibreOffice at ${status.binaryPath}.`];
    prependProcessPathEntry(dir);
    output.push(`Added ${dir} to the current Agent Cockpit PATH.`);

    try {
      const runtimeOutput = this.persistRuntimePathEntry(dir);
      if (runtimeOutput) output.push(runtimeOutput);
    } catch (err: unknown) {
      return { ok: false, stdout: output.filter(Boolean).join('\n'), stderr: '', error: (err as Error).message || 'Failed to persist Agent Cockpit runtime PATH.' };
    }

    if (process.platform === 'win32') {
      const userPath = await persistWindowsUserPathEntry(dir, this.commandRunner);
      output.push(commandOutput(userPath));
      if (!userPath.ok) {
        return { ok: false, stdout: output.filter(Boolean).join('\n'), stderr: userPath.stderr, error: userPath.error || 'Failed to update current user PATH.' };
      }
    }

    return { ok: true, stdout: output.filter(Boolean).join('\n'), stderr: '' };
  }

  private persistRuntimePathEntry(dir: string): string {
    const outputs: string[] = [];
    const envPath = path.join(this.appRoot, '.env');
    if (fs.existsSync(envPath)) {
      const raw = fs.readFileSync(envPath, 'utf8');
      const current = readEnvValue(raw, 'PATH') || process.env.PATH || '';
      const nextPath = prependPathValue(current, dir);
      const line = `PATH=${dotenvQuote(nextPath)}`;
      const next = /^PATH=.*$/m.test(raw)
        ? raw.replace(/^PATH=.*$/m, line)
        : `${raw.replace(/\s*$/, '')}\n${line}\n`;
      fs.writeFileSync(envPath, next);
      outputs.push('Updated .env PATH.');
    }

    const ecosystemPath = path.join(this.appRoot, 'ecosystem.config.js');
    if (fs.existsSync(ecosystemPath)) {
      const source = fs.readFileSync(ecosystemPath, 'utf8');
      const mod: { exports: unknown } = { exports: {} };
      new Function('module', 'exports', '__dirname', source)(mod, mod.exports, this.appRoot);
      const config = mod.exports as { apps?: Array<{ env?: Record<string, unknown> }> };
      if (!config || !Array.isArray(config.apps) || !config.apps[0]) {
        throw new Error('Current ecosystem.config.js does not export an app config.');
      }
      const env = config.apps[0].env || {};
      config.apps[0].env = { ...env, PATH: prependPathValue(typeof env.PATH === 'string' ? env.PATH : process.env.PATH || '', dir) };
      fs.writeFileSync(ecosystemPath, `module.exports = ${JSON.stringify(config, null, 2)};\n`);
      outputs.push('Updated ecosystem.config.js PATH.');
    }

    return outputs.length > 0 ? outputs.join('\n') : 'No runtime config files were present; live PATH was updated for this server process.';
  }

  private async persistWindowsCliToolsPath(actionId: string): Promise<CommandResult | null> {
    if (process.platform !== 'win32') return null;
    if (!actionId.startsWith('claude-cli:') && !actionId.startsWith('codex-cli:') && !actionId.startsWith('grok-cli:')) return null;
    const install = this.installStateService.getStatus();
    const dir = windowsCliToolsDir(install);
    if (!dir) return null;
    fs.mkdirSync(dir, { recursive: true });
    return persistWindowsUserPathEntry(dir, this.commandRunner);
  }

  private repairWindowsCliToolWrappers(actionId: string) {
    if (process.platform !== 'win32') return null;
    const harness = actionId.startsWith('claude-cli:')
      ? 'claude-code'
      : actionId.startsWith('codex-cli:')
        ? 'codex'
        : actionId.startsWith('grok-cli:') ? 'grok-build' : null;
    if (!harness) return null;
    return ensureWindowsCliToolWrappersForInstall(
      this.installStateService.getStatus(),
      [harness],
      true,
    );
  }
}

function commandOutput(result: CommandResult): string {
  const parts = [result.stdout, result.stderr, result.error].filter(Boolean);
  const output = parts.join('\n').trim();
  return output.length > 12_000 ? `${output.slice(0, 12_000)}\n...` : output;
}

function pathIncludesDir(dir: string): boolean {
  const key = pathPartKey(dir);
  return (process.env.PATH || '')
    .split(runtimePathDelimiter())
    .some(part => pathPartKey(part) === key);
}

function prependPathValue(current: string, dir: string): string {
  const delimiter = runtimePathDelimiter();
  const key = pathPartKey(dir);
  const parts = current.split(delimiter).filter(Boolean);
  return [dir, ...parts.filter(part => pathPartKey(part) !== key)].join(delimiter);
}

function runtimePathDelimiter(): string {
  return process.platform === 'win32' ? ';' : ':';
}

function pathPartKey(value: string): string {
  return value.trim().replace(/[\\/]+$/, '').toLowerCase();
}

function readEnvValue(raw: string, name: string): string | null {
  const match = raw.match(new RegExp(`^${name}=(.*)$`, 'm'));
  return match?.[1]?.trim().replace(/^[`'"]|[`'"]$/g, '') || null;
}

function dotenvQuote(value: string): string {
  return JSON.stringify(value);
}
