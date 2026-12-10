import crypto from 'crypto';
import fsp from 'fs/promises';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import type { CliProfile, Settings, CliAuthJobSnapshot, CliAuthCheckResult, CliAuthEventType } from '../types';
import { resolveClaudeCliRuntime } from './backends/claudeCode';
import { resolveCodexCliRuntime } from './backends/codex';
import { resolveOpenCodeCliRuntime } from './backends/opencode';
import { grokAuthenticationStatus, resolveGrokCliRuntime } from './backends/grokRuntime';
import { resolveCopilotCliRuntime } from './backends/copilot';
import { probeCopilotProfile } from './backends/copilotProfileStatus';
import { CopilotDeviceAuthJob } from './backends/copilotDeviceAuth';
import { checkAntigravityProfile } from './backends/antigravity';
import { buildCliCommandInvocation, type CliCommandResolution } from './cliCommandResolver';
import { CortexAuth } from './cortexAuth';
import { isSetupAccountCliProfile } from './cliProfiles';
import type { AntigravityAdmission } from './backends/antigravityAdmission';

export type { CliAuthJobStatus, CliAuthEventType, CliAuthEvent, CliAuthJobSnapshot, CliAuthCheckResult } from '../types';

type SpawnLike = typeof spawn;

interface CliAuthRuntime extends CliCommandResolution {
  command: string;
  env: NodeJS.ProcessEnv;
  configDir?: string;
}

const MAX_EVENTS = 120;
const MAX_EVENT_TEXT = 4_000;
const RECENT_JOBS_LIMIT = 40;
const DEFAULT_AUTH_TIMEOUT_MS = 15 * 60_000;
const DEFAULT_STATUS_POLL_TIMEOUT_MS = 60_000;
const DEFAULT_STATUS_POLL_INTERVAL_MS = 2_000;

export class CliProfileAuthService {
  readonly cortexAuth: CortexAuth;
  private readonly _baseDir: string;
  private readonly _spawn: SpawnLike;
  private readonly _authTimeoutMs: number;
  private readonly _statusPollTimeoutMs: number;
  private readonly _statusPollIntervalMs: number;
  private readonly _jobs = new Map<string, { snapshot: CliAuthJobSnapshot; child?: ChildProcess; timeout?: NodeJS.Timeout }>();
  private readonly _copilotChecks = new Map<AbortController, Promise<void>>();
  private readonly _antigravityChecks = new Map<AbortController, Promise<CliAuthCheckResult>>();
  private _antigravityCleanupFailed = false;
  private _copilotLogin?: CopilotDeviceAuthJob;
  private readonly _onCopilotAuthChanged?: () => Promise<void>;
  private _closed = false;
  private readonly _antigravityAdmission?: () => AntigravityAdmission | undefined;

  constructor(baseDir: string, opts: {
    cortexAuth?: CortexAuth;
    spawn?: SpawnLike;
    authTimeoutMs?: number;
    statusPollTimeoutMs?: number;
    statusPollIntervalMs?: number;
    onCopilotAuthChanged?: () => Promise<void>;
    antigravityAdmission?: () => AntigravityAdmission | undefined;
  } = {}) {
    this._baseDir = baseDir;
    this.cortexAuth = opts.cortexAuth || new CortexAuth();
    this._spawn = opts.spawn || spawn;
    this._authTimeoutMs = opts.authTimeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
    this._statusPollTimeoutMs = opts.statusPollTimeoutMs ?? DEFAULT_STATUS_POLL_TIMEOUT_MS;
    this._statusPollIntervalMs = opts.statusPollIntervalMs ?? DEFAULT_STATUS_POLL_INTERVAL_MS;
    this._onCopilotAuthChanged = opts.onCopilotAuthChanged;
    this._antigravityAdmission = opts.antigravityAdmission;
  }

  get hasActiveAntigravityChecks(): boolean {
    return this._antigravityChecks.size > 0;
  }

  defaultConfigDir(profile: Pick<CliProfile, 'id'>): string {
    const slug = String(profile.id || 'profile')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'profile';
    const hash = crypto.createHash('sha1').update(String(profile.id || '')).digest('hex').slice(0, 10);
    return path.join(this._baseDir, 'cli-profiles', `${slug}-${hash}`);
  }

  profileWithAuthDefaults(settings: Settings, profileId: string): { settings: Settings; profile: CliProfile; changed: boolean } {
    const profiles = Array.isArray(settings.cliProfiles) ? settings.cliProfiles : [];
    const profile = profiles.find(candidate => candidate.id === profileId);
    if (!profile) throw new Error(`CLI profile not found: ${profileId}`);
    if (profile.harness === 'antigravity') return { settings, profile, changed: false };
    this._assertCanAuth(profile);

    if (profile.harness === 'copilot') return { settings, profile, changed: false };

    if (isSetupAccountCliProfile(profile)) {
      const nextProfile = withoutSetupAuthHome(profile);
      if (nextProfile === profile) {
        return { settings, profile, changed: false };
      }
      const nextProfiles = profiles.map(candidate => candidate.id === profile.id ? nextProfile : candidate);
      return {
        settings: { ...settings, cliProfiles: nextProfiles },
        profile: nextProfile,
        changed: true,
      };
    }

    if (profile.harness === 'cortex-code' || profile.configDir) {
      return { settings, profile, changed: false };
    }

    const now = new Date().toISOString();
    const configDir = this.defaultConfigDir(profile);
    const nextProfile = { ...profile, configDir, updatedAt: now };
    const nextProfiles = profiles.map(candidate => candidate.id === profile.id ? nextProfile : candidate);
    return {
      settings: { ...settings, cliProfiles: nextProfiles },
      profile: nextProfile,
      changed: true,
    };
  }

  async checkProfile(profile: CliProfile): Promise<CliAuthCheckResult> {
    try {
      if (this._closed) throw new Error('CLI authentication service is shutting down.');
      if (profile.harness === 'antigravity') return await this._checkAntigravityAccess(profile);
      if (profile.harness === 'cortex-code') return this.cortexAuth.check(profile);
      this._assertSupported(profile);
      const runtime = await this._runtimeFor(profile);
      if (profile.harness === 'grok-build') {
        const status = await grokAuthenticationStatus(profile);
        const apiKeyConfigured = !!runtime.env.XAI_API_KEY && !status.authenticated;
        const authenticated = apiKeyConfigured ? null : status.authenticated;
        return { profileId: profile.id, harness: profile.harness, command: runtime.displayCommand || runtime.command,
          available: true, authenticated, status: status.error ? 'error' : authenticated || apiKeyConfigured ? 'ok' : 'not-authenticated',
          output: status.error ? redactCliAuthText(status.error) : authenticated ? 'Grok Build credentials and access verified.'
            : apiKeyConfigured ? 'An API key is configured. Authorization is verified when a real Grok request is made.' : 'Grok Build authentication is required.',
          ...(status.error ? { error: redactCliAuthText(status.error) } : {}) };
      }
      const { args } = this._statusCommand(profile);
      const invocation = buildCliCommandInvocation(runtime, args);
      const result = await this._runCommand(invocation.command, invocation.args, runtime.env, 15_000);
      const rawOutput = [result.stdout, result.stderr].filter(Boolean).join('\n');
      const output = redactCliAuthText(rawOutput);
      if (profile.harness === 'copilot' && result.code === 0) {
        return this._checkCopilotAccess(profile, { profileId: profile.id, harness: profile.harness,
          command: runtime.displayCommand || runtime.command, available: result.spawned,
          authenticated: null, status: 'ok', output, exitCode: result.code });
      }
      const status = interpretCliAuthStatus(profile, result.code, rawOutput);
      let onboardingOutput = '';
      if (status.authenticated === true) {
        try {
          onboardingOutput = await ensureClaudeCodeWindowsOnboarding(profile, runtime, rawOutput) || '';
        } catch (err: unknown) {
          return {
            profileId: profile.id,
            harness: profile.harness,
            command: runtime.displayCommand || runtime.command,
            available: result.spawned,
            authenticated: false,
            status: 'error',
            output,
            error: (err as Error).message || 'Failed to complete Claude Code terminal onboarding state.',
            exitCode: result.code,
          };
        }
      }
      const checkStatus = status.authenticated === false
        ? 'not-authenticated'
        : status.error ? 'error' : 'ok';
      return {
        profileId: profile.id,
        harness: profile.harness,
        command: runtime.displayCommand || runtime.command,
        available: result.spawned,
        authenticated: status.authenticated,
        status: checkStatus,
        output: [output, onboardingOutput].filter(Boolean).join('\n'),
        exitCode: result.code,
        ...(checkStatus === 'ok' ? {} : { error: output || status.error || 'CLI status check reported that this profile is not authenticated.' }),
      };
    } catch (err: unknown) {
      const rawMessage = (err as Error).message || String(err);
      const message = profile.harness === 'antigravity'
        ? this._closed ? 'CLI authentication service is shutting down.'
          : 'Antigravity saved-auth cleanup failed; restart the server before another check.'
        : rawMessage;
      const unsupported = profile.harness === 'kiro';
      return {
        profileId: profile.id,
        harness: profile.harness,
        command: profile.command || this._defaultCommand(profile),
        available: false,
        authenticated: null,
        status: unsupported ? 'unsupported' : message.includes('ENOENT') ? 'unavailable' : 'error',
        output: '',
        error: message,
        ...(profile.harness === 'antigravity' ? { antigravity: { reason: this._closed ? 'cancelled' as const : 'cleanup-failed' as const } } : {}),
      };
    }
  }

  async startAuth(profile: CliProfile): Promise<CliAuthJobSnapshot> {
    if (this._closed) throw new Error('CLI authentication service is shutting down.');
    this._assertCanAuth(profile);
    if (profile.harness === 'cortex-code') return this.cortexAuth.start(profile);
    if (profile.harness === 'copilot') {
      if (this._copilotLogin && this._copilotLogin.snapshot.status !== 'running') {
        await this._copilotLogin.completion;
        if (this._closed) throw new Error('CLI authentication service is shutting down.');
      }
      return this._startCopilotAuth(profile);
    }
    for (const { snapshot } of this._jobs.values()) {
      if (snapshot.profileId === profile.id && snapshot.status === 'running') {
        throw new Error(`Authentication is already running for ${profile.name}`);
      }
    }

    const runtime = await this._runtimeFor(profile);
    const { args } = this._loginCommand(profile);
    const statusArgs = this._statusCommand(profile).args;
    const now = new Date().toISOString();
    const snapshot: CliAuthJobSnapshot = {
      id: `auth-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
      profileId: profile.id,
      profileName: profile.name,
      harness: profile.harness,
      status: 'running',
      startedAt: now,
      updatedAt: now,
      command: runtime.displayCommand || runtime.command,
      args,
      events: [],
    };

    this._addEvent(snapshot, 'info', `Starting ${this._harnessLabel(profile)} authentication.`);
    const invocation = buildCliCommandInvocation(runtime, args);
    const child = this._spawn(invocation.command, invocation.args, {
      env: runtime.env,
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timeout = setTimeout(() => {
      const entry = this._jobs.get(snapshot.id);
      if (!entry || entry.snapshot.status !== 'running') return;
      entry.snapshot.status = 'failed';
      entry.snapshot.error = `${this._harnessLabel(profile)} authentication timed out. Start authentication again and complete the browser login before the code expires.`;
      entry.snapshot.updatedAt = new Date().toISOString();
      this._addEvent(entry.snapshot, 'error', entry.snapshot.error);
      entry.child?.kill('SIGTERM');
      this._jobs.set(snapshot.id, { snapshot: entry.snapshot });
    }, this._authTimeoutMs);
    this._jobs.set(snapshot.id, { snapshot, child, timeout });
    this._trimJobs();

    child.stdout?.on('data', chunk => this._addEvent(snapshot, 'stdout', chunk.toString()));
    child.stderr?.on('data', chunk => this._addEvent(snapshot, 'stderr', chunk.toString()));
    child.on('error', err => {
      this._clearJobTimeout(snapshot.id);
      snapshot.status = 'failed';
      snapshot.error = err.message;
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'error', err.message);
      this._jobs.set(snapshot.id, { snapshot });
    });
    child.on('close', (code, signal) => {
      void this._handleAuthClose(profile, runtime, statusArgs, snapshot, code, signal);
    });

    return this.getJob(snapshot.id)!;
  }

  getJob(jobId: string): CliAuthJobSnapshot | null {
    const cortex = this.cortexAuth.get(jobId);
    if (cortex) return cortex;
    const entry = this._jobs.get(jobId);
    return entry ? this._cloneSnapshot(entry.snapshot) : null;
  }

  cancelJob(jobId: string): CliAuthJobSnapshot {
    if (this.cortexAuth.get(jobId)) return this.cortexAuth.cancel(jobId);
    const entry = this._jobs.get(jobId);
    if (!entry) throw new Error(`Auth job not found: ${jobId}`);
    if (entry.snapshot.status !== 'running') return this._cloneSnapshot(entry.snapshot);
    if (entry.timeout) clearTimeout(entry.timeout);
    entry.snapshot.status = 'cancelled';
    entry.snapshot.updatedAt = new Date().toISOString();
    entry.snapshot.error = 'Authentication cancelled.';
    this._addEvent(entry.snapshot, 'info', 'Authentication cancelled.');
    if (this._copilotLogin?.snapshot === entry.snapshot) this._copilotLogin.controller.abort();
    entry.child?.kill('SIGTERM');
    return this._cloneSnapshot(entry.snapshot);
  }

  shutdown(): Promise<void> {
    this._closed = true;
    const login = this._copilotLogin;
    login?.controller.abort();
    this.cortexAuth.shutdown();
    for (const [jobId, entry] of this._jobs) {
      if (entry.snapshot.status !== 'running') continue;
      if (entry.timeout) clearTimeout(entry.timeout);
      entry.snapshot.status = 'cancelled';
      entry.snapshot.updatedAt = new Date().toISOString();
      entry.snapshot.error = 'Authentication cancelled because the server is shutting down.';
      entry.child?.kill('SIGTERM');
      this._jobs.set(jobId, { snapshot: entry.snapshot });
    }
    const checks = [...this._copilotChecks.values()];
    for (const controller of this._copilotChecks.keys()) controller.abort();
    const antigravityChecks = [...this._antigravityChecks.values()];
    for (const controller of this._antigravityChecks.keys()) controller.abort();
    return Promise.allSettled([...checks, ...antigravityChecks, ...(login ? [login.completion] : []), this.cortexAuth.drain()]).then(results => {
      const failure = results.find(result => result.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
    });
  }

  private _checkAntigravityAccess(profile: CliProfile): Promise<CliAuthCheckResult> {
    if (this._antigravityCleanupFailed) throw new Error('Antigravity saved-auth cleanup failed; restart the server before another check.');
    const admission = this._antigravityAdmission?.(); admission?.assert();
    const controller = new AbortController();
    const pending = Promise.resolve().then(() => {
      if (this._closed || controller.signal.aborted) return {
        profileId: profile.id, harness: profile.harness, command: profile.command || 'agy',
        available: false, authenticated: null, status: 'error' as const, output: '',
        error: 'CLI authentication service is shutting down.',
      };
      admission?.assert();
      return (admission ? checkAntigravityProfile(profile, controller.signal, admission) : checkAntigravityProfile(profile, controller.signal))
        .then(result => controller.signal.aborted
        ? { ...result, authenticated: null, status: 'error' as const, antigravity: { reason: 'cancelled' as const },
          output: 'Antigravity saved-auth check cancelled during shutdown.', error: 'Antigravity saved-auth check cancelled during shutdown.' }
        : result);
    });
    this._antigravityChecks.set(controller, pending);
    // Rejected cleanup remains visible to shutdown; never report a successful drain.
    void pending.then(() => { this._antigravityChecks.delete(controller); }, () => {
      this._antigravityCleanupFailed = true; admission?.fail();
    });
    return pending;
  }

  private _startCopilotAuth(profile: CliProfile): CliAuthJobSnapshot {
    if (this._copilotLogin) throw new Error('Copilot authentication is already running or cleaning up. All Copilot profiles share the terminal login.');
    const job = new CopilotDeviceAuthJob(profile, this._authTimeoutMs,
      (snapshot, type, text) => this._addEvent(snapshot, type, text), redactCliAuthText, this._onCopilotAuthChanged);
    this._copilotLogin = job;
    this._jobs.set(job.snapshot.id, { snapshot: job.snapshot });
    this._trimJobs();
    // Failed cleanup keeps the shared-login admission barrier until server restart.
    void job.completion.then(() => { this._copilotLogin = undefined; }, () => {});
    return this._cloneSnapshot(job.snapshot);
  }

  private async _checkCopilotAccess(profile: CliProfile, base: CliAuthCheckResult): Promise<CliAuthCheckResult> {
    if (this._closed) return { ...base, status: 'error', modelsAvailable: false, modelCount: 0, error: 'CLI authentication service is shutting down.' };
    const controller = new AbortController();
    let settled!: () => void;
    this._copilotChecks.set(controller, new Promise<void>(resolve => { settled = resolve; }));
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const status = await probeCopilotProfile(profile, controller.signal);
      const modelListError = status.modelListError ? redactCliAuthText(status.modelListError) : undefined;
      const output = !status.authenticated ? 'Copilot account authentication is required. Sign in with copilot login.'
        : status.modelsAvailable ? `Copilot credentials and model catalog access verified (${status.modelCount} models).`
          : 'Copilot credentials were found, but model catalog access could not be verified.';
      return { ...base, ...status, status: !status.authenticated ? 'not-authenticated' : status.modelsAvailable ? 'ok' : 'error',
        output: [base.output, output].filter(Boolean).join('\n'),
        ...(modelListError ? { modelListError, error: modelListError } : {}) };
    } catch (error) {
      const message = redactCliAuthText(error instanceof Error ? error.message : String(error));
      return { ...base, status: 'error', modelsAvailable: false, modelCount: 0, modelListError: message, error: message };
    } finally {
      clearTimeout(timer);
      this._copilotChecks.delete(controller);
      settled();
    }
  }

  private _assertSupported(profile: CliProfile): void {
    if (profile.harness === 'antigravity') throw new Error('Google Antigravity saved-auth checks require the dedicated local chat runtime.');
    if (profile.harness !== 'codex' && profile.harness !== 'claude-code' && profile.harness !== 'opencode' && profile.harness !== 'grok-build' && profile.harness !== 'copilot') {
      throw new Error('CLI status checks are not supported for Kiro profiles yet.');
    }
  }

  private _assertCanAuth(profile: CliProfile): void {
    if (profile.harness === 'antigravity') throw new Error('Use existing terminal agy login; guided login is not supported.');
    if (profile.harness !== 'codex' && profile.harness !== 'claude-code' && profile.harness !== 'grok-build' && profile.harness !== 'cortex-code' && profile.harness !== 'copilot') {
      throw new Error(profile.harness === 'opencode'
        ? 'Remote authentication is not supported for OpenCode profiles yet. Configure OpenCode with opencode auth login.'
        : 'Remote authentication is not supported for Kiro profiles yet.');
    }
    if (profile.disabled) {
      throw new Error(`CLI profile is disabled: ${profile.name}`);
    }
    if (profile.harness === 'copilot') {
      if (profile.authMode !== 'server-configured' || profile.configDir || profile.env) {
        throw new Error('Copilot guided authentication requires a self-configured profile using shared terminal credentials. Account isolation is not supported.');
      }
    } else if (profile.authMode !== 'account') {
      throw new Error('Remote authentication is only available for account profiles.');
    }
  }

  private async _runtimeFor(profile: CliProfile): Promise<CliAuthRuntime> {
    const runtime = profile.harness === 'codex'
      ? resolveCodexCliRuntime(profile)
      : profile.harness === 'opencode'
        ? resolveOpenCodeCliRuntime(profile)
        : profile.harness === 'grok-build'
          ? resolveGrokCliRuntime(profile)
          : profile.harness === 'copilot'
            ? resolveCopilotCliRuntime(profile)
            : resolveClaudeCliRuntime(profile);
    if (runtime.configDir) {
      await fsp.mkdir(runtime.configDir, { recursive: true });
    }
    return runtime;
  }

  private _loginCommand(profile: CliProfile): { args: string[] } {
    if (profile.harness === 'codex') return { args: ['login', '--device-auth'] };
    if (profile.harness === 'grok-build') return { args: ['--no-auto-update', 'login', '--device-auth'] };
    return { args: ['auth', 'login', '--claudeai'] };
  }

  private _statusCommand(profile: CliProfile): { args: string[] } {
    if (profile.harness === 'codex') return { args: ['login', 'status'] };
    if (profile.harness === 'opencode') return { args: ['--version'] };
    if (profile.harness === 'grok-build') return { args: [] }; // ACP verifies auth; there is no CLI auth-status command.
    if (profile.harness === 'copilot') return { args: ['--version'] };
    return { args: ['auth', 'status', '--json'] };
  }

  private _defaultCommand(profile: CliProfile): string {
    if (profile.harness === 'codex') return 'codex';
    if (profile.harness === 'claude-code') return 'claude';
    if (profile.harness === 'opencode') return 'opencode';
    if (profile.harness === 'grok-build') return 'grok';
    if (profile.harness === 'copilot') return 'copilot';
    if (profile.harness === 'cortex-code') return 'cortex';
    if (profile.harness === 'antigravity') return 'agy';
    return 'kiro-cli';
  }

  private _harnessLabel(profile: CliProfile): string {
    return profile.harness === 'codex' ? 'Codex' : profile.harness === 'claude-code' ? 'Claude Code' : profile.harness === 'opencode' ? 'OpenCode' : profile.harness === 'grok-build' ? 'Grok Build' : profile.harness === 'copilot' ? 'GitHub Copilot' : 'Kiro';
  }

  private _addEvent(snapshot: CliAuthJobSnapshot, type: CliAuthEventType, text: string): void {
    const cleaned = redactCliAuthText(text).trim();
    if (!cleaned) return;
    snapshot.events.push({
      at: new Date().toISOString(),
      type,
      text: cleaned.slice(0, MAX_EVENT_TEXT),
    });
    if (snapshot.events.length > MAX_EVENTS) {
      snapshot.events.splice(0, snapshot.events.length - MAX_EVENTS);
    }
    snapshot.updatedAt = new Date().toISOString();
  }

  private _clearJobTimeout(jobId: string): void {
    const entry = this._jobs.get(jobId);
    if (entry?.timeout) clearTimeout(entry.timeout);
  }

  private async _handleAuthClose(
    profile: CliProfile,
    runtime: CliAuthRuntime,
    statusArgs: string[],
    snapshot: CliAuthJobSnapshot,
    code: number | null,
    signal: NodeJS.Signals | null,
  ): Promise<void> {
    this._clearJobTimeout(snapshot.id);
    snapshot.exitCode = code;
    snapshot.signal = signal;

    if (snapshot.status === 'cancelled') {
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'exit', snapshot.error || 'Authentication cancelled.');
      this._jobs.set(snapshot.id, { snapshot });
      return;
    }

    if (snapshot.status === 'failed') {
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'exit', snapshot.error || 'Authentication failed.');
      this._jobs.set(snapshot.id, { snapshot });
      return;
    }

    if (code !== 0) {
      snapshot.status = 'failed';
      snapshot.error = `${this._harnessLabel(profile)} auth exited with code ${code ?? 'unknown'}.`;
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'exit', snapshot.error);
      this._jobs.set(snapshot.id, { snapshot });
      return;
    }

    this._addEvent(snapshot, 'info', `Verifying ${this._harnessLabel(profile)} authentication status.`);
    try {
      await this._pollAuthenticated(profile, runtime, statusArgs, snapshot);
      snapshot.status = 'succeeded';
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'exit', 'Authentication completed.');
    } catch (err: unknown) {
      snapshot.status = 'failed';
      snapshot.error = (err as Error).message || String(err);
      snapshot.updatedAt = new Date().toISOString();
      this._addEvent(snapshot, 'exit', snapshot.error);
    }
    this._jobs.set(snapshot.id, { snapshot });
  }

  private async _pollAuthenticated(
    profile: CliProfile,
    runtime: CliAuthRuntime,
    statusArgs: string[],
    snapshot: CliAuthJobSnapshot,
  ): Promise<void> {
    const startedAt = Date.now();
    let lastOutput = '';
    while (Date.now() - startedAt <= this._statusPollTimeoutMs) {
      if (profile.harness === 'grok-build') {
        const status = await grokAuthenticationStatus(profile);
        if (status.error) throw new Error(status.error);
        if (status.authenticated) return;
        await this._sleep(this._statusPollIntervalMs);
        continue;
      }
      const invocation = buildCliCommandInvocation(runtime, statusArgs);
      const result = await this._runCommand(
        invocation.command,
        invocation.args,
        runtime.env,
        Math.min(15_000, Math.max(1_000, this._statusPollTimeoutMs)),
      );
      const rawOutput = [result.stdout, result.stderr].filter(Boolean).join('\n');
      const output = redactCliAuthText(rawOutput).trim();
      const status = interpretCliAuthStatus(profile, result.code, rawOutput);
      if (status.authenticated) {
        if (output) this._addEvent(snapshot, 'info', output);
        const onboardingOutput = await ensureClaudeCodeWindowsOnboarding(profile, runtime, rawOutput);
        if (onboardingOutput) this._addEvent(snapshot, 'info', onboardingOutput);
        return;
      }
      lastOutput = output || status.error || `${this._harnessLabel(profile)} status exited with code ${result.code ?? 'unknown'}.`;
      await this._sleep(this._statusPollIntervalMs);
    }
    throw new Error(
      `${this._harnessLabel(profile)} authentication did not verify before timeout. ` +
      (lastOutput || 'Start authentication again or run Check CLI for details.'),
    );
  }

  private _sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private _trimJobs(): void {
    const entries = [...this._jobs.entries()];
    if (entries.length <= RECENT_JOBS_LIMIT) return;
    const removable = entries
      .filter(([, entry]) => entry.snapshot.status !== 'running')
      .sort((a, b) => a[1].snapshot.updatedAt.localeCompare(b[1].snapshot.updatedAt));
    for (const [jobId] of removable.slice(0, entries.length - RECENT_JOBS_LIMIT)) {
      this._jobs.delete(jobId);
    }
  }

  private _cloneSnapshot(snapshot: CliAuthJobSnapshot): CliAuthJobSnapshot {
    return {
      ...snapshot,
      args: [...snapshot.args],
      events: snapshot.events.map(event => ({ ...event })),
    };
  }

  private _runCommand(
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    timeoutMs: number,
  ): Promise<{ spawned: boolean; code: number | null; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const child = this._spawn(command, args, {
        env,
        cwd: process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => {
        if (settled) return;
        child.kill('SIGTERM');
        settled = true;
        reject(new Error(`${command} ${args.join(' ')} timed out`));
      }, timeoutMs);
      child.stdout?.on('data', chunk => { stdout += chunk.toString(); });
      child.stderr?.on('data', chunk => { stderr += chunk.toString(); });
      child.on('error', err => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', code => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ spawned: true, code, stdout, stderr });
      });
    });
  }
}

function withoutSetupAuthHome(profile: CliProfile): CliProfile {
  if (!isSetupAccountCliProfile(profile)) return profile;
  const { configDir: _configDir, env, ...rest } = profile;
  const nextEnv = stripSetupAuthHomeEnv(profile.harness, env);
  const changed = Boolean(configDirWasPresent(profile) || nextEnv !== env);
  if (!changed) return profile;
  return {
    ...rest,
    ...(nextEnv && Object.keys(nextEnv).length > 0 ? { env: nextEnv } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function configDirWasPresent(profile: CliProfile): boolean {
  return typeof profile.configDir === 'string' && profile.configDir.trim().length > 0;
}

function stripSetupAuthHomeEnv(harness: CliProfile['harness'], env: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!env) return env;
  const stripped: Record<string, string> = {};
  let changed = false;
  for (const [key, value] of Object.entries(env)) {
    const normalized = key.toUpperCase();
    const remove = (harness === 'claude-code' && normalized === 'CLAUDE_CONFIG_DIR')
      || (harness === 'codex' && normalized === 'CODEX_HOME')
      || (harness === 'grok-build' && normalized === 'GROK_HOME')
      || (harness === 'cortex-code' && normalized === 'SNOWFLAKE_HOME');
    if (remove) {
      changed = true;
      continue;
    }
    stripped[key] = value;
  }
  if (!changed) return env;
  return Object.keys(stripped).length > 0 ? stripped : undefined;
}

export function redactCliAuthText(input: string): string {
  return String(input || '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b[@-_]/g, '')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/(access[_-]?token["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/(refresh[_-]?token["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)[A-Za-z0-9._~+/-]+=*/gi, '$1[REDACTED]')
    .replace(/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, '[REDACTED]')
    .replace(/(sk-[A-Za-z0-9]{8})[A-Za-z0-9_-]+/g, '$1[REDACTED]')
    .replace(/\bxai-[A-Za-z0-9_-]{20,}/g, 'xai-[REDACTED]');
}

function interpretCliAuthStatus(
  profile: CliProfile,
  exitCode: number | null,
  rawOutput: string,
): { authenticated: boolean | null; error?: string } {
  if (profile.harness === 'opencode') {
    return exitCode === 0
      ? { authenticated: null }
      : { authenticated: null, error: `OpenCode version check exited with code ${exitCode ?? 'unknown'}.` };
  }
  if (profile.harness === 'copilot') {
    return exitCode === 0
      ? { authenticated: null }
      : { authenticated: null, error: `GitHub Copilot version check exited with code ${exitCode ?? 'unknown'}.` };
  }
  if (profile.harness !== 'claude-code') {
    return exitCode === 0
      ? { authenticated: true }
      : { authenticated: false, error: `CLI status exited with code ${exitCode ?? 'unknown'}.` };
  }
  if (exitCode !== 0) {
    return { authenticated: false, error: `Claude Code status exited with code ${exitCode ?? 'unknown'}.` };
  }
  const status = parseClaudeAuthStatusJson(rawOutput);
  if (status?.loggedIn === true) return { authenticated: true };
  if (status?.loggedIn === false) return { authenticated: false, error: 'Claude Code status reported loggedIn=false.' };
  return { authenticated: false, error: 'Claude Code status output did not include loggedIn=true.' };
}

interface ClaudeAuthStatusJson {
  loggedIn?: boolean;
}

function parseClaudeAuthStatusJson(rawOutput: string): ClaudeAuthStatusJson | null {
  const text = String(rawOutput || '').trim();
  if (!text) return null;
  const candidates = [text];
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) candidates.push(text.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as { loggedIn?: unknown };
      return typeof parsed?.loggedIn === 'boolean' ? { loggedIn: parsed.loggedIn } : {};
    } catch {}
  }
  return null;
}

async function ensureClaudeCodeWindowsOnboarding(
  profile: CliProfile,
  runtime: CliAuthRuntime,
  rawOutput: string,
): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  if (profile.harness !== 'claude-code') return null;
  if (runtime.configDir || envHasValue(runtime.env, 'CLAUDE_CONFIG_DIR')) return null;
  const status = parseClaudeAuthStatusJson(rawOutput);
  if (status?.loggedIn !== true) return null;
  const configPath = windowsClaudeCodeGlobalConfigPath(runtime.env);
  if (!configPath) return null;

  let existing: Record<string, unknown> = {};
  try {
    const raw = await fsp.readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      existing = parsed as Record<string, unknown>;
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`Claude Code authenticated, but ${configPath} could not be read: ${(err as Error).message}`);
    }
  }

  if (existing.hasCompletedOnboarding === true) return null;
  await fsp.mkdir(path.dirname(configPath), { recursive: true });
  await fsp.writeFile(configPath, `${JSON.stringify({ ...existing, hasCompletedOnboarding: true }, null, 2)}\n`, 'utf8');
  return `Updated ${configPath} so terminal Claude Code skips first-run onboarding.`;
}

function windowsClaudeCodeGlobalConfigPath(env: NodeJS.ProcessEnv): string | null {
  const userProfile = env.USERPROFILE || process.env.USERPROFILE;
  if (userProfile) return path.join(userProfile, '.claude.json');
  const homeDrive = env.HOMEDRIVE || process.env.HOMEDRIVE;
  const homePath = env.HOMEPATH || process.env.HOMEPATH;
  if (homeDrive && homePath) return path.join(`${homeDrive}${homePath}`, '.claude.json');
  return null;
}

function envHasValue(env: NodeJS.ProcessEnv, key: string): boolean {
  return Object.entries(env).some(([name, value]) =>
    name.toUpperCase() === key && String(value || '').trim().length > 0,
  );
}
