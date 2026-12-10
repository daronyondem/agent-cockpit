import crypto from 'crypto';
import { BackendCleanupError } from './base';
import { isDeepStrictEqual } from 'util';
import type { EffortLevel, RunOneShotAttachment, StreamEvent } from '../../types';
import type { AntigravityNativeRuntime } from './antigravityNativeRuntime';
import { AntigravityEventDecoder } from './antigravityEvents';
import { AntigravityInteractions } from './antigravityInteractions';
import { antigravityRecord } from './antigravityProtocol';
import { validateAntigravitySessionConfig } from './antigravityContinuity';
import { antigravityImageContent } from './antigravityAttachments';

const METADATA = new Set(['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update']);

/** Private tool-enabled processor turn; the caller owns admission and the global deadline. */
export async function runAntigravityProcessorTurn(runtime: AntigravityNativeRuntime,
  options: { text: string; model?: string; effort?: EffortLevel; mcpToolNames?: readonly string[]; signal: AbortSignal;
    attachments?: RunOneShotAttachment[]; imageBytes?: readonly Buffer[] }): Promise<string> {
  const generation = Symbol();
  let interactions: AntigravityInteractions | undefined;
  let remove: (() => void) | undefined;
  let drain: Promise<void> | undefined;
  let sealed = false;
  let nativeFrames = 0;
  let terminal: StreamEvent[] = [];
  const tools = new Map<string, { call: Record<string, unknown>; pending: boolean; granted: boolean; finished: boolean }>();
  let permissionTool: string | undefined;
  let permissionSnapshot: Record<string, unknown> | undefined;
  const close = () => {
    drain ??= runtime.close();
    void drain.catch(() => {});
    return drain;
  };
  const cancel = () => { void close(); };
  options.signal.addEventListener('abort', cancel, { once: true });
  try {
    const session = runtime.session;
    if (!session || options.signal.aborted || runtime.isClosed) throw new Error('unavailable');
    const model = await runtime.configure(options);
    const prompt = antigravityImageContent(options.text, options.imageBytes || [], model, runtime.version, runtime.nativeImage);
    if (options.signal.aborted || runtime.isClosed) throw new Error('cancelled');
    const decoder = new AntigravityEventDecoder(session.sessionId, generation, crypto.randomUUID(), {
      version: runtime.version,
      model,
      enableDeliveries: false,
    });
    interactions = new AntigravityInteractions(runtime.client, session.sessionId, generation, runtime.version, event => {
      if (event.type !== 'tool_activity' || !event.isQuestion || !event.id) return;
      const id = event.id;
      const nativeId = permissionTool;
      // The subscriber must claim the reply before its one-time grant is sent.
      queueMicrotask(() => {
        if (options.signal.aborted || runtime.isClosed || sealed) return;
        const tool = nativeId ? tools.get(nativeId) : undefined;
        if (!tool || !tool.pending || tool.finished || tool.granted) { void close(); return; }
        if (!permissionSnapshot || ['name', 'kind', 'title', 'rawInput', 'args'].some(key =>
          !isDeepStrictEqual(permissionSnapshot![key], tool.call[key]))) { void close(); return; }
        tool.granted = true;
        if (!interactions!.input('Allow', id, generation)) void close();
      });
    }, true, options.mcpToolNames);
    remove = runtime.activate((message, reply) => {
      if (++nativeFrames > 100000 || message.params?.sessionId !== session.sessionId) throw new Error('invalid owner');
      if (reply) {
        if (sealed || interactions!.pendingId) throw new Error('unexpected decision');
        const call = antigravityRecord(message.params?.toolCall);
        if (message.method !== 'session/request_permission' || typeof call.toolCallId !== 'string') throw new Error('unsupported interaction');
        const tool = tools.get(call.toolCallId);
        if (!tool || !tool.pending || tool.finished || tool.granted || call.status !== 'pending'
          || tool.call.name !== call.name || tool.call.kind !== call.kind || tool.call.title !== call.title
          || !isDeepStrictEqual(tool.call.rawInput, call.rawInput)
          || !isDeepStrictEqual(tool.call.args, call.args)) throw new Error('uncorrelated permission');
        permissionTool = call.toolCallId;
        permissionSnapshot = JSON.parse(JSON.stringify(call)) as Record<string, unknown>;
        const claimed = interactions!.handle(message, reply, generation);
        if (!claimed || !interactions!.pendingId) throw new Error('unsupported interaction');
        return claimed;
      }
      if (message.method !== 'session/update') throw new Error('unsupported update');
      const update = antigravityRecord(message.params.update);
      if (update.sessionUpdate === 'current_mode_update' && update.currentModeId !== 'default') throw new Error('unexpected mode');
      if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, session.configOptions);
      if (sealed) {
        if (!METADATA.has(String(update.sessionUpdate))) throw new Error('late activity');
        return;
      }
      if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
        if (typeof update.toolCallId !== 'string' || !update.toolCallId || typeof update.status !== 'string'
          || !['pending', 'in_progress', 'completed'].includes(update.status)) throw new Error('failed tool');
        const prior = tools.get(update.toolCallId);
        if (prior?.finished || prior && update.sessionUpdate === 'tool_call') throw new Error('reused tool');
        const state = prior || { call: {}, pending: false, granted: false, finished: false };
        if (state.pending && (update.status === 'in_progress' || update.status === 'completed') && !state.granted) throw new Error('ungranted tool progress');
        state.call = { ...state.call, ...update };
        if (update.status === 'completed' && state.call.name === 'run_command') {
          const code = antigravityRecord(update.rawOutput).exit_code;
          if (!Number.isSafeInteger(code) || code !== 0) throw new Error('command failed');
        }
        state.pending ||= update.status === 'pending';
        state.finished = update.status === 'completed';
        tools.set(update.toolCallId, state);
      }
      const events = decoder.decode(message, generation);
      if (events.some(event => event.type === 'error'
        || event.type === 'tool_outcomes' && event.outcomes.some(outcome => outcome.isError))) throw new Error('failed tool');
    });
    await runtime.client.request('session/prompt', { sessionId: session.sessionId,
      prompt }, 0, result => {
      sealed = true;
      if (interactions!.pendingId) throw new Error('pending decision');
      terminal = decoder.finish(result, generation);
    });
    if (options.signal.aborted || runtime.isClosed || terminal.some(event => event.type === 'error'
      || event.type === 'tool_outcomes' && event.outcomes.some(outcome => outcome.isError))) throw new Error('incomplete');
    const result = terminal.find((event): event is Extract<StreamEvent, { type: 'result' }> => event.type === 'result');
    if (!result?.content.trim()) throw new Error('empty result');
    if (/^\s*(?:\u26a0\s*)?Our servers are experiencing high traffic right now, please try again in a minute\. \(UNAVAILABLE \(code 503\): No capacity available for model [A-Za-z0-9_.-]+ on the server\)\s*$/.test(result.content)) {
      throw new Error('native capacity unavailable');
    }
    interactions.cancel();
    remove(); remove = undefined;
    return result.content.trim();
  } catch {
    try { await close(); }
    catch { throw new BackendCleanupError('Antigravity processor cleanup failed; new work remains blocked.'); }
    throw new Error(options.signal.aborted ? 'Antigravity processor cancelled.' : 'Antigravity could not complete the processor turn.');
  } finally {
    options.signal.removeEventListener('abort', cancel);
    interactions?.cancel();
    remove?.();
  }
}
