import crypto from 'crypto';
import os from 'os';
import path from 'path';
import type { BackendMetadata, CliProfile, Message, SendMessageOptions, SendMessageResult, StreamEvent } from '../../types';
import { BackendCleanupError, BaseBackendAdapter, type BackendCallOptions, type RunOneShotOptions } from './base';
import { AntigravitySessions } from './antigravitySessions';
import { resolveAntigravityChatRuntime } from './antigravityRuntime';
import { AntigravityNativeRuntime, startAntigravityNativeRuntime } from './antigravityNativeRuntime';
import { AntigravityTurn } from './antigravityTurn';
import { antigravityModels } from './antigravityModels';
import { antigravityAgentsDigest, antigravityMcpServers, antigravityMcpToolNames } from './antigravityMcp';
import { AntigravityShots } from './antigravityShots';
import { resolveAntigravityNativeHelper } from './antigravityNativeHelper';
import { logger } from '../../utils/logger';
import { antigravityImageVerified, antigravityReadImages } from './antigravityAttachments';
import { AntigravityAdmission } from './antigravityAdmission';

export { checkAntigravityProfile } from './antigravityReadiness';

interface ActiveTurn { aborted: boolean; controller: AbortController; turn?: AntigravityTurn; drain?: Promise<void> }
const log = logger.child({ module: 'antigravity' });

export async function preflightAntigravityChat(profile: CliProfile, cwd: string, workspaceId: string): Promise<void> {
  await resolveAntigravityChatRuntime({ profile, cwd, workspaceId });
  await resolveAntigravityNativeHelper(path.resolve(__dirname, '../../..'));
}

/** Installed local text chat, not a processor or universal process sandbox. */
export class AntigravityAdapter extends BaseBackendAdapter {
  readonly admission = new AntigravityAdmission();
  private readonly sessions: AntigravitySessions;
  private readonly shots: AntigravityShots;
  private readonly active = new Map<string, ActiveTurn>();
  private readonly drains = new Set<Promise<void>>();
  private readonly catalogDrains = new Set<Promise<void>>();
  private stopping?: Promise<void>;
  private shuttingDown = false;
  private permanent = false;
  private idleTimer?: NodeJS.Timeout;
  private catalogCleanupFailed = false;
  private readonly catalogControllers = new Set<AbortController>();

  constructor(options: { workingDir?: string; sessions?: AntigravitySessions } = {}) {
    super(options);
    this.sessions = options.sessions || new AntigravitySessions(startAntigravityNativeRuntime, this.admission);
    this.sessions.bindAdmission(this.admission);
    this.shots = new AntigravityShots(this.sessions, this.workingDir, this.admission);
    this.watchIdle();
  }
  private watchIdle(): void {
    if (this.idleTimer || this.permanent || this.admission.isFailed) return;
    this.idleTimer = setInterval(() => {
      void this.sessions.evictIdle(10 * 60_000).catch(() => {
        this.admission.fail();
        log.warn('Antigravity idle cleanup failed');
      });
    }, 10 * 60_000);
    this.idleTimer.unref();
  }
  get allowAutomaticOneShotRetry(): boolean { return false; }
  get oneShotImageFormat(): 'png' { return 'png'; }
  get decisionsRequireActiveTurn(): boolean { return true; }
  get metadata(): BackendMetadata {
    return { id: 'antigravity', label: 'Google Antigravity', icon: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><path fill="#4285f4" d="M14 2 2 25h7l5-11 5 11h7z"/></svg>', models: [],
      capabilities: { thinking: true, toolActivity: true, userQuestions: true, stdinInput: false, agents: false, planMode: false, goals: false,
        oneShot: { restrictedText: false, toolEnabled: true, sequential: true }, oneShotMediaInput: { image: ['explicit-attachment'] } },
      resumeCapabilities: { activeTurnResume: 'unsupported', activeTurnResumeReason: 'Interrupted Antigravity work is never replayed.',
        sessionResume: 'supported', sessionResumeReason: 'The next explicit turn resumes the saved native conversation.' } };
  }

  hasActiveWork(): boolean {
    return this.active.size > 0
      || this.drains.size > 0
      || this.catalogControllers.size > 0
      || this.catalogDrains.size > 0
      || Boolean(this.stopping)
      || this.shots.hasActiveWork;
  }

  assertSendAdmission(): void {
    if (this.catalogCleanupFailed) {
      throw new BackendCleanupError('Antigravity catalog cleanup failed; new native work remains blocked');
    }
    this.admission.assert();
    if (this.permanent) throw new Error('Antigravity runtime admission is closed');
  }

  private assertAdmission(): void {
    this.assertSendAdmission();
    if (this.shuttingDown) throw new Error('Antigravity runtime admission is closed');
    this.shots.assertAdmission();
  }

  private cancelOwner(id: string, owner: ActiveTurn): Promise<void> {
    if (!owner.aborted) {
      owner.aborted = true; owner.controller.abort();
      const drain = Promise.all([owner.drain, this.sessions.reset(id)]).then(() => {});
      owner.drain = drain; this.drains.add(drain);
      void drain.finally(() => { this.drains.delete(drain); }).catch(() => { this.admission.fail(); });
      if (owner.turn) void owner.turn.abort().catch(() => { this.admission.fail(); });
    }
    return owner.drain || Promise.resolve();
  }

  async getMetadata(options?: BackendCallOptions): Promise<BackendMetadata> {
    this.assertAdmission();
    if (!options?.cliProfile) return this.metadata;
    const id = `catalog:${crypto.randomUUID()}`;
    const controller = new AbortController(); this.catalogControllers.add(controller);
    let lease: Awaited<ReturnType<AntigravitySessions['acquire']>> | undefined;
    try {
      const candidate = await resolveAntigravityChatRuntime({ profile: options.cliProfile, cwd: this.workingDir || process.cwd(), workspaceId: id });
      if (controller.signal.aborted) throw new Error('Antigravity catalog discovery cancelled');
      this.assertAdmission();
      lease = await this.sessions.acquire(id, candidate, controller.signal);
      const runtime = lease.runtime;
      if (!(runtime instanceof AntigravityNativeRuntime)) throw new Error('Antigravity native runtime unavailable');
      await runtime.prepare({});
      if (controller.signal.aborted) throw new Error('Antigravity catalog discovery cancelled');
      if (options.model !== undefined) await runtime.configure({ model: options.model });
      if (controller.signal.aborted || runtime.isClosed) throw new Error('Antigravity catalog discovery cancelled');
      return { ...this.metadata, models: antigravityModels(runtime.session!.configOptions, runtime.nativeImage, runtime.session!.defaults.model, runtime.version) };
    } finally {
      lease?.release();
      const drain = this.sessions.reset(id);
      this.catalogDrains.add(drain);
      void drain.finally(() => { this.catalogDrains.delete(drain); }).catch(() => {});
      try { await drain; }
      catch {
        this.catalogCleanupFailed = true; this.admission.fail();
        throw new BackendCleanupError('Antigravity catalog cleanup failed; new native work remains blocked');
      } finally { this.catalogControllers.delete(controller); }
    }
  }

  sendMessage(message: string, options?: SendMessageOptions): SendMessageResult {
    this.assertSendAdmission();
    this.watchIdle();
    if (!options?.cliProfile || !options.workspaceId || !options.workingDir) throw new Error('Antigravity requires an explicit profile and workspace');
    if (options.attachments?.length && !antigravityImageVerified(options.model)) throw new Error('Antigravity chat image model is not verified');
    const id = options.conversationId || options.sessionId, previous = this.active.get(id);
    if (previous && !previous.aborted) throw new Error('Antigravity conversation is already active');
    const priorDrain = previous?.drain || (previous ? this.sessions.reset(id) : undefined);
    const owner: ActiveTurn = { aborted: false, controller: new AbortController(), drain: priorDrain };
    this.active.set(id, owner);
    const abort = () => {
      if (this.active.get(id) !== owner || owner.aborted) return;
      void this.cancelOwner(id, owner);
    };
    return { stream: this.stream(id, owner, message, options), abort,
      sendInput: (text, decisionId) => !owner.aborted && this.active.get(id) === owner
        && Boolean(decisionId && owner.turn?.input(text, decisionId)) };
  }

  private async *stream(id: string, owner: ActiveTurn, text: string, options: SendMessageOptions): AsyncGenerator<StreamEvent> {
    let lease: Awaited<ReturnType<AntigravitySessions['acquire']>> | undefined;
    let delegated = false;
    try {
      await this.stopping; await owner.drain;
      this.assertSendAdmission();
      if (owner.aborted || this.active.get(id) !== owner) return;
      const imageBytes = options.attachmentImageBytes ? options.attachmentImageBytes.map(bytes => Buffer.from(bytes))
        : await antigravityReadImages(options.attachments || [], options.attachmentRoot, owner.controller.signal);
      if (owner.aborted || this.active.get(id) !== owner) return;
      this.assertSendAdmission();
      const mcp = antigravityMcpServers(options.mcpServers);
      const agents = antigravityAgentsDigest(options.workingDir!);
      const candidate = await resolveAntigravityChatRuntime({ profile: options.cliProfile!, cwd: options.workingDir!, workspaceId: options.workspaceId!,
        contextKey: crypto.createHash('sha256').update(JSON.stringify({ instructions: options.systemPrompt, agents, mcp,
          sessionId: options.isNewSession ? null : options.externalSessionId || null })).digest('hex') });
      if (owner.aborted || this.active.get(id) !== owner) return;
      this.assertSendAdmission();
      lease = await this.sessions.acquire(id, candidate, owner.controller.signal);
      const runtime = lease.runtime;
      if (!(runtime instanceof AntigravityNativeRuntime)) throw new Error('Antigravity native runtime unavailable');
      if (!runtime.session) await runtime.prepare({ savedSessionId: options.isNewSession ? undefined : options.externalSessionId || undefined,
        mcpServers: mcp, instructionAppend: options.systemPrompt });
      if (owner.aborted || this.active.get(id) !== owner) return;
      yield { type: 'external_session', sessionId: runtime.session!.sessionId };
      yield { type: 'backend_runtime', externalSessionId: runtime.session!.sessionId, processId: runtime.client.process.pid };
      const names = antigravityMcpToolNames(mcp);
      const homeDir = candidate.env.HOME || os.homedir();
      const brainRoot = path.isAbsolute(homeDir)
        ? path.join(homeDir, '.gemini', 'antigravity-cli', 'brain')
        : undefined;
      owner.turn = new AntigravityTurn(runtime, { text, model: options.model, effort: options.effort, mcpToolNames: names,
        attachments: options.attachments, attachmentRoot: options.attachmentRoot, brainRoot, imageBytes });
      delegated = true; yield* owner.turn.stream();
    } catch {
      let cleanupFailed = this.admission.isFailed;
      try {
        if (lease) await lease.runtime.close();
        else if (this.active.get(id) === owner) await this.sessions.reset(id);
      } catch { cleanupFailed = true; this.admission.fail(); }
      yield cleanupFailed || this.admission.isFailed
        ? { type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' }
        : { type: 'error', error: owner.aborted ? 'Antigravity turn cancelled.' : 'Antigravity could not prepare this session. Check the installed build, terminal login and saved session.', source: owner.aborted ? 'abort' : 'backend' };
    } finally {
      lease?.release();
      if (!owner.aborted && lease?.runtime.isClosed && this.active.get(id) === owner) {
        try { await this.sessions.reset(id); } catch { this.admission.fail(); }
      }
      if (owner.aborted) {
        try { await owner.drain; }
        catch {
          this.admission.fail();
          if (!delegated) yield { type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' };
        }
      }
      if (this.active.get(id) === owner) this.active.delete(id);
      if (!delegated) yield { type: 'done' };
    }
  }

  async generateSummary(_messages: Pick<Message, 'role' | 'content'>[], fallback: string): Promise<string> { return fallback; }
  async runOneShot(prompt: string, options: RunOneShotOptions = {}): Promise<string> {
    this.assertAdmission();
    return (await this.shots.run([prompt], options))[0];
  }
  runSessionShot(prompts: string[], options: RunOneShotOptions = {}): Promise<string[]> {
    try { this.assertAdmission(); return this.shots.run(prompts, options); }
    catch (error) { return Promise.reject(error); }
  }
  async onSessionReset(id: string): Promise<void> {
    const owner = this.active.get(id);
    try {
      await Promise.all([owner ? this.cancelOwner(id, owner) : undefined, this.sessions.reset(id)]);
    } catch (error) {
      this.admission.fail();
      throw error;
    } finally {
      if (owner && this.active.get(id) === owner) this.active.delete(id);
    }
  }
  shutdown(options?: { permanent?: boolean }): Promise<void> {
    this.permanent ||= Boolean(options?.permanent);
    this.shuttingDown = true;
    clearInterval(this.idleTimer); this.idleTimer = undefined;
    for (const controller of this.catalogControllers) controller.abort();
    for (const [id, owner] of this.active) void this.cancelOwner(id, owner);
    const closing = Promise.allSettled([this.stopping, this.shots.shutdown(this.permanent),
      this.sessions.shutdown(this.permanent), ...this.drains, ...this.catalogDrains]).then(results => {
      if (this.admission.isFailed || results.some(result => result.status === 'rejected')) {
        this.admission.fail();
        throw new Error('Antigravity shutdown cleanup failed');
      }
    }).finally(() => {
      if (!this.permanent && !this.admission.isFailed) this.shuttingDown = false;
    });
    this.stopping = closing;
    void closing.catch(() => log.warn('Antigravity shutdown cleanup failed'));
    return closing;
  }
}
