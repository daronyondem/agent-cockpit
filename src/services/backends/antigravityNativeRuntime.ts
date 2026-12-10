import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import path from 'path';
import type { AntigravityConfigOption, AntigravityConfigSession, AntigravityManagedRuntime, AntigravityReply, AntigravityRpcMessage,
  AntigravityRuntimeCandidate, EffortLevel, McpServerConfig } from '../../types';
import { configureAntigravitySession, openAntigravitySession, validateAntigravitySessionConfig } from './antigravityContinuity';
import { antigravityMacInspector } from './antigravityMacProcess';
import { resolveAntigravityNativeHelper } from './antigravityNativeHelper';
import { ANTIGRAVITY_PROCESS_SCOPE_ENV, AntigravityProcessScope } from './antigravityProcess';
import { AntigravityAcpClient, antigravityRecord, isValidAntigravityVersion } from './antigravityProtocol';
import { verifyAntigravityExecutable } from './antigravityRuntime';
import { logger } from '../../utils/logger';
import { antigravityReadinessError } from './antigravityErrors';

const METADATA = new Set(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update']);

/** Owns the native process and idle guard; session leases remain in AntigravitySessions. */
export class AntigravityNativeRuntime implements AntigravityManagedRuntime {
  readonly client: AntigravityAcpClient;
  nativeImage = false;
  session?: AntigravityConfigSession;
  private initializedVersion = '1.5.9';
  private removeGuard: () => void;
  private active?: symbol;
  private opening = false;
  private openingSessionId?: string;
  private configuring = false;
  private expectedConfig?: readonly AntigravityConfigOption[];
  private closedProcess = false;
  private readonly processClosed: Promise<void>;

  constructor(private readonly candidate: AntigravityRuntimeCandidate, child: ChildProcess, scope: AntigravityProcessScope) {
    this.processClosed = new Promise(resolve => child.once('close', () => { this.closedProcess = true; resolve(); }));
    this.client = new AntigravityAcpClient(child, async () => {
      // Snapshot lineage before allowing EOF to exit/reparent the native root.
      const scopeResult = await Promise.allSettled([scope.stop(true)]);
      const pipeResult = await Promise.allSettled([this.waitForProcessClose()]);
      const results = [...scopeResult, ...pipeResult];
      if (results.some(result => result.status === 'rejected')) {
        logger.warn('Antigravity native cleanup evidence unavailable', { ...scope.diagnostics,
          scopeFailed: results[0].status === 'rejected', pipeFailed: results[1].status === 'rejected' });
        throw new Error('Antigravity native runtime cleanup failed');
      }
    });
    this.removeGuard = this.guard();
  }

  get cwd(): string { return this.candidate.cwd; }
  get isClosed(): boolean { return this.client.isClosed; }
  get version(): string { return this.initializedVersion; }

  close(): Promise<void> { return this.client.close(); }

  async initialize(): Promise<void> {
    const init = antigravityRecord(await this.client.request('initialize', { protocolVersion: 1,
      clientInfo: { name: 'agent-cockpit', version: '1' },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } } }));
    const extensions = antigravityRecord(antigravityRecord(antigravityRecord(init.agentCapabilities)._meta).antigravity);
    const agentVersion = antigravityRecord(init.agentInfo).version;
    if (init.protocolVersion !== 1 || !isValidAntigravityVersion(agentVersion)
      || antigravityRecord(extensions.systemPrompt).append !== true || this.isClosed) {
      throw new Error('Antigravity native initialization is incompatible');
    }
    this.initializedVersion = agentVersion;
    this.nativeImage = antigravityRecord(antigravityRecord(init.agentCapabilities).promptCapabilities).image === true;
  }

  async prepare(options: { savedSessionId?: string; mcpServers?: readonly McpServerConfig[]; instructionAppend?: string }): Promise<void> {
    if (this.isClosed || this.active || this.opening || this.session) throw new Error('Antigravity session preparation is unavailable');
    this.opening = true;
    this.openingSessionId = options.savedSessionId;
    try {
      const session = await openAntigravitySession(this.client, { ...options, version: this.version, cwd: this.candidate.cwd,
        onConfirmed: confirmed => { this.session = confirmed; this.expectedConfig = confirmed.configOptions; } });
      if (this.openingSessionId !== undefined && this.openingSessionId !== session.sessionId) {
        throw new Error('Antigravity session preparation identity changed');
      }
      this.session = session;
      if (this.isClosed) throw new Error('Antigravity session preparation was interrupted');
    } catch (error) {
      this.session = undefined;
      await this.close();
      throw error;
    } finally { this.opening = false; this.openingSessionId = undefined; }
  }

  async configure(selection: { model?: string; effort?: EffortLevel }): Promise<string> {
    if (!this.session || this.isClosed || this.active || this.opening || this.configuring) {
      throw new Error('Antigravity configuration is unavailable');
    }
    this.configuring = true;
    try {
      const model = await configureAntigravitySession(this.client, this.session, selection,
        expected => { this.expectedConfig = expected; });
      if (this.isClosed) throw new Error('Antigravity configuration was interrupted');
      return model;
    } finally { this.configuring = false; }
  }

  /** Both handoffs are synchronous: no unguarded frame or stale deactivation. */
  activate(observer: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void): () => void {
    if (!this.session || this.isClosed || this.opening || this.configuring || this.active) throw new Error('Antigravity turn ownership is unavailable');
    const token = Symbol();
    this.active = token;
    const remove = this.client.subscribe(observer);
    this.removeGuard();
    return () => {
      if (this.active !== token) return;
      if (!this.isClosed) this.removeGuard = this.guard();
      this.active = undefined;
      remove();
    };
  }

  private guard(): () => void {
    let count = 0;
    return this.client.subscribe((message, reply) => {
      const sessionId = message.params?.sessionId;
      const expectedId = this.session?.sessionId ?? this.openingSessionId;
      const update = antigravityRecord(message.params?.update);
      if (++count > 1000 || reply || message.method !== 'session/update' || !this.session && !this.opening
        || typeof sessionId !== 'string' || !sessionId || sessionId.length > 500 || /[\x00-\x1f\x7f]/.test(sessionId)
        || expectedId !== undefined && sessionId !== expectedId || !METADATA.has(String(update.sessionUpdate))) {
        throw new Error('Unexpected Antigravity idle activity');
      }
      if (this.opening) this.openingSessionId ??= sessionId;
      if (!this.opening && update.sessionUpdate === 'current_mode_update' && update.currentModeId !== 'default') {
        throw new Error('Unexpected Antigravity idle activity');
      }
      if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, this.expectedConfig);
    });
  }

  private async waitForProcessClose(): Promise<void> {
    if (this.closedProcess) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([this.processClosed, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Antigravity native pipes did not close')), 5_000);
      })]);
    } finally { clearTimeout(timer); }
  }
}

export async function startAntigravityNativeRuntime(candidate: AntigravityRuntimeCandidate, signal: AbortSignal,
  own: (runtime: AntigravityNativeRuntime) => void): Promise<AntigravityNativeRuntime> {
  if (process.platform !== 'darwin' || process.arch !== 'arm64'
    || candidate.command !== candidate.executable.path) throw new Error('Antigravity native runtime is unavailable for this platform or build');
  if (signal.aborted) throw new Error('Antigravity startup cancelled');
  const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '../../..'));
  const inspector = antigravityMacInspector(helper);
  await verifyAntigravityExecutable(helper);
  await verifyAntigravityExecutable(candidate.executable);
  if (signal.aborted) throw new Error('Antigravity startup cancelled');
  const token = crypto.randomUUID();
  let child: ChildProcess;
  try {
    child = spawn(candidate.command, [...candidate.args], { cwd: candidate.cwd,
      env: { ...candidate.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true', [ANTIGRAVITY_PROCESS_SCOPE_ENV]: token },
      stdio: ['pipe', 'pipe', 'pipe'], detached: true, shell: false });
  } catch { throw new Error('Antigravity native startup failed'); }
  const scope = new AntigravityProcessScope(child, token, inspector);
  const runtime = new AntigravityNativeRuntime(candidate, child, scope);
  const cancel = () => { void runtime.close().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  scope.watch();
  const observed = scope.observeRoot(signal);
  void observed.catch(() => {});
  try {
    own(runtime);
    if (signal.aborted || runtime.isClosed) throw new Error('Antigravity startup cancelled');
    await observed;
    if (signal.aborted || runtime.isClosed) throw new Error('Antigravity startup cancelled');
    await runtime.initialize();
    if (signal.aborted || runtime.isClosed) throw new Error('Antigravity startup cancelled');
    return runtime;
  } catch (error) {
    await runtime.close();
    throw antigravityReadinessError(error, signal.aborted ? 'Antigravity startup cancelled' : 'Antigravity native startup failed');
  } finally { signal.removeEventListener('abort', cancel); }
}
