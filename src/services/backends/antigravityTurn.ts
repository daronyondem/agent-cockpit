import crypto from 'crypto';
import type { AttachmentMeta, EffortLevel, StreamEvent } from '../../types';
import type { AntigravityNativeRuntime } from './antigravityNativeRuntime';
import { AntigravityEventDecoder } from './antigravityEvents';
import { AntigravityArtifacts } from './antigravityArtifacts';
import { AntigravityInteractions } from './antigravityInteractions';
import { AntigravityQuestions } from './antigravityQuestions';
import { antigravityRecord } from './antigravityProtocol';
import { validateAntigravitySessionConfig } from './antigravityContinuity';
import { antigravityImageContent } from './antigravityAttachments';

const METADATA = new Set(['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update', 'current_mode_update']);
const INACTIVITY_MS = 60 * 60_000;

/** One owned text turn. Runtime cleanup precedes cancelled/error terminal frames. */
export class AntigravityTurn {
  private readonly generation = Symbol();
  private readonly events: StreamEvent[] = [];
  private wake?: () => void;
  private ended = false;
  private aborted = false;
  private started = false;
  private sealed = false;
  private nativeFrames = 0;
  private deliveredDone = false;
  private deliveredAbort = false;
  private abortDrain?: Promise<void>;
  private watcher?: NodeJS.Timeout;
  private interactions?: AntigravityInteractions;
  private questions?: AntigravityQuestions;

  constructor(private readonly runtime: AntigravityNativeRuntime,
    private readonly options: { text: string; model?: string; effort?: EffortLevel; mcpToolNames?: readonly string[];
      attachments?: AttachmentMeta[]; attachmentRoot?: string; brainRoot?: string; imageBytes?: readonly Buffer[] }) {}

  input(text: string, id: string): boolean {
    if (this.ended || this.aborted || this.sealed) return false;
    const accepted = this.questions?.input(text, id, this.generation)
      || this.interactions?.input(text, id, this.generation) || false;
    if (accepted) this.watch();
    return accepted;
  }

  abort(): Promise<void> {
    this.aborted = true;
    if (!this.abortDrain) this.abortDrain = this.runtime.close().finally(() => {
      this.interactions?.cancel(); this.questions?.cancel();
    });
    return this.abortDrain;
  }

  async *stream(): AsyncGenerator<StreamEvent> {
    if (this.started) throw new Error('Antigravity turn already consumed');
    this.started = true;
    const running = this.run();
    try {
      while (!this.ended || this.events.length) {
        if (this.events.length) {
          const event = this.events.shift()!;
          if (this.aborted) {
            if (event.type === 'result' || event.type === 'usage' || event.type === 'artifact') continue;
            if (event.type === 'error' && event.source === 'abort') this.deliveredAbort = true;
            if (event.type === 'done') {
              try { await this.abort(); }
              catch { yield { type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' }; }
              if (!this.deliveredAbort) { this.deliveredAbort = true; yield { type: 'error', error: 'Antigravity turn cancelled.', source: 'abort' }; }
            }
          }
          if (event.type === 'done') { if (this.deliveredDone) continue; this.deliveredDone = true; }
          yield event;
        }
        else await new Promise<void>(resolve => { this.wake = resolve; });
      }
    } finally { if (!this.ended) await this.abort(); await running; }
  }

  private emit(event: StreamEvent): void {
    if (this.events.length >= 10000) throw new Error('Antigravity consumer exceeded event limits');
    this.events.push(event); this.wake?.();
  }

  private watch(): void {
    clearTimeout(this.watcher);
    this.watcher = setTimeout(() => {
      if (this.interactions?.pendingId || this.questions?.pendingId) { this.watch(); return; }
      void this.runtime.close().catch(() => {});
    }, INACTIVITY_MS);
    this.watcher.unref();
  }

  private async run(): Promise<void> {
    const session = this.runtime.session;
    let decoder: AntigravityEventDecoder | undefined;
    let remove: (() => void) | undefined;
    let terminal: StreamEvent[] = [];
    try {
      if (!session) throw new Error('Antigravity session unavailable');
      if (this.aborted) throw new Error('Antigravity turn cancelled');
      const model = await this.runtime.configure(this.options);
      const prompt = antigravityImageContent(this.options.text, this.options.imageBytes || [], model, this.runtime.version, this.runtime.nativeImage);
      if (this.aborted || this.runtime.isClosed) throw new Error('Antigravity turn cancelled');
      const turnId = crypto.randomUUID();
      decoder = new AntigravityEventDecoder(session.sessionId, this.generation, turnId, { version: this.runtime.version, model });
      const artifacts = new AntigravityArtifacts(
        session.sessionId,
        this.generation,
        turnId,
        this.runtime.cwd || process.cwd(),
        this.options.attachmentRoot,
        this.options.brainRoot,
      );
      await artifacts.prepareTurn();
      if (this.aborted || this.runtime.isClosed) throw new Error('Antigravity turn cancelled');
      let artifactQueue = Promise.resolve();
      this.interactions = new AntigravityInteractions(this.runtime.client, session.sessionId, this.generation, this.runtime.version,
        event => this.emit(event), true, this.options.mcpToolNames, true);
      this.questions = new AntigravityQuestions(this.runtime.client, session.sessionId, this.generation, this.runtime.version,
        event => this.emit(event), true);
      remove = this.runtime.activate((message, reply) => {
        if (++this.nativeFrames > 100000) throw new Error('Antigravity turn update limit exceeded');
        this.watch();
        if (message.params?.sessionId !== session.sessionId) throw new Error('Antigravity turn owner changed');
        if (reply) {
          if (this.sealed) throw new Error('Antigravity late decision');
          if (this.questions!.pendingId || this.interactions!.pendingId) throw new Error('Antigravity overlapping decision');
          const claimed = this.questions!.handle(message, reply, this.generation) || this.interactions!.handle(message, reply, this.generation);
          if (!this.questions!.pendingId && !this.interactions!.pendingId) throw new Error('Antigravity requested an unsupported interaction');
          return claimed;
        }
        if (message.method !== 'session/update') throw new Error('Antigravity update unavailable');
        const update = antigravityRecord(message.params.update);
        if (update.sessionUpdate === 'current_mode_update' && update.currentModeId !== 'default') throw new Error('Antigravity mode changed');
        if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, session.configOptions);
        if (this.sealed) {
          if (!METADATA.has(String(update.sessionUpdate))) throw new Error('Antigravity late turn activity');
          return;
        }
        for (const event of decoder!.decode(message, this.generation)) this.emit(event);
        artifactQueue = artifactQueue.then(async () => {
          if (this.aborted || this.runtime.isClosed) return;
          for (const event of await artifacts.collect(message, this.generation)) {
            if (!this.aborted && !this.runtime.isClosed) this.emit(event);
          }
        });
      });
      this.watch();
      let promptResult: unknown;
      await this.runtime.client.request('session/prompt', { sessionId: session.sessionId,
        prompt }, 0, result => {
        if (this.interactions?.pendingId || this.questions?.pendingId) throw new Error('Antigravity ended with a pending decision');
        promptResult = result;
        if (!artifacts.hasPendingSubagentImageGen) {
          this.sealed = true;
          terminal = decoder!.finish(result, this.generation);
        }
      });
      await artifactQueue;
      if (this.runtime.isClosed || this.aborted) throw new Error('Antigravity turn interrupted');
      if (artifacts.hasPendingSubagentImageGen && antigravityRecord(promptResult).stopReason === 'end_turn') {
        const wakeUpText = await artifacts.awaitPendingSubagents(
          () => this.aborted || this.runtime.isClosed,
          () => this.watch(),
        );
        await artifactQueue;
        if (this.runtime.isClosed || this.aborted) throw new Error('Antigravity turn interrupted');
        if (wakeUpText) {
          for (const event of decoder.appendWakeUpText(wakeUpText, this.generation)) {
            this.emit(event);
          }
        }
      }
      if (!this.sealed) {
        this.sealed = true;
        terminal = decoder.finish(promptResult, this.generation);
      }
      if (this.runtime.isClosed || terminal.some(event => event.type === 'error') || this.aborted) throw new Error('Antigravity turn interrupted');
      for (const event of await artifacts.deliver(decoder.deliveries, this.generation)) {
        if (!this.aborted && !this.runtime.isClosed) this.emit(event);
      }
      this.interactions.cancel(); this.questions.cancel();
      // Restore the owner's metadata-only guard synchronously before yielding success.
      remove(); remove = undefined;
      for (const event of terminal) this.emit(event);
    } catch {
      let cleanupFailed = false;
      try { await this.runtime.close(); } catch { cleanupFailed = true; }
      this.interactions?.cancel(); this.questions?.cancel();
      if (cleanupFailed) this.emit({ type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' });
      else {
        const failures = terminal.some(event => event.type === 'error') ? terminal : decoder?.fail(new Error('interrupted'), this.generation, this.aborted) || [];
        for (const event of failures) {
          if (event.type === 'tool_outcomes') this.emit(event);
        }
        this.emit({ type: 'error', error: this.aborted ? 'Antigravity turn cancelled.' : 'Antigravity could not complete the native turn.', source: this.aborted ? 'abort' : 'backend' });
      }
      this.emit({ type: 'done' });
    } finally {
      clearTimeout(this.watcher); remove?.();
      this.ended = true; this.wake?.();
    }
  }
}
