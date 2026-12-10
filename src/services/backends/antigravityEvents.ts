import path from 'path';
import { fileURLToPath } from 'url';
import type { AntigravityRpcMessage, StreamEvent } from '../../types';
import { antigravityRecord } from './antigravityProtocol';
import { antigravityRuntimeError } from './antigravityErrors';
import { AntigravityTurnUsage } from './antigravityUsage';
import { decodeAntigravityCanonicalBase64 } from './antigravityArtifacts';

const TOOL_NAMES: Record<string, string> = { read: 'Read', edit: 'Edit', delete: 'Delete', move: 'Move',
  search: 'Search', execute: 'Bash', fetch: 'WebFetch', other: 'Tool', think: 'Thinking', switch_mode: 'Mode' };
const METADATA = new Set(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update']);

function extractImageGenSubagentInput(input: Record<string, unknown>): Record<string, unknown> | null {
  if (input.TypeName === 'image-generator') return input;
  if (Array.isArray(input.Subagents)) {
    const match = input.Subagents.map(antigravityRecord).find(item => item.TypeName === 'image-generator');
    if (match) return match;
  }
  return null;
}

function isImageGenUpdate(update: Record<string, unknown>): boolean {
  if (update.name === 'generate_image' || update.title === 'Run generate_image') return true;
  if (update.name === 'invoke_subagent' || update.title === 'Run invoke_subagent') {
    const input = antigravityRecord(update.rawInput ?? update.args);
    return extractImageGenSubagentInput(input) !== null;
  }
  return false;
}

function imageGenToolDescription(update: Record<string, unknown>): string {
  const raw = antigravityRecord(update.rawInput ?? update.args);
  const sub = extractImageGenSubagentInput(raw);
  const input = sub || raw;
  const name = typeof input.ImageName === 'string'
    ? input.ImageName.trim().slice(0, 80)
    : typeof input.Role === 'string' && input.Role.trim() !== 'image-generator'
      ? input.Role.trim().slice(0, 80)
      : '';
  const prompt = typeof input.Prompt === 'string' ? input.Prompt.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
  if (name && prompt) return `${name} — ${prompt}`;
  if (prompt) return prompt;
  if (name) return name;
  if (typeof update.title === 'string' && update.title.trim()
    && update.title !== 'Run generate_image' && update.title !== 'Run invoke_subagent') {
    return update.title.slice(0, 1000);
  }
  return 'Generating image';
}

function fileResourceLinkLabel(block: Record<string, unknown>): string {
  if (typeof block.uri !== 'string') throw new Error('Antigravity tool content is unsupported');
  let localPath: string;
  try {
    const parsed = new URL(block.uri);
    if (parsed.protocol !== 'file:') throw new Error('Non-file URI');
    localPath = fileURLToPath(parsed);
  } catch {
    throw new Error('Antigravity tool content is unsupported');
  }
  const label = typeof block.name === 'string' && block.name.trim() ? block.name.trim() : path.basename(localPath);
  return label.slice(0, 200) || 'Linked file';
}

/** Text/diffs/validated local links are bounded outcomes; artifacts are projected separately. */
export function antigravityToolOutcomeText(value: unknown): string {
  if (value === undefined) return '';
  if (!Array.isArray(value)) throw new Error('Antigravity tool content is invalid');
  let text = '';
  for (const item of value) {
    const block = antigravityRecord(item), content = antigravityRecord(block.content);
    const inner = block.type === 'content' ? content : block;
    let chunk = '';
    if (block.type === 'content' && content.type === 'text' && typeof content.text === 'string') chunk = content.text;
    else if (block.type === 'diff' && typeof block.path === 'string' && typeof block.newText === 'string'
      && (!Object.hasOwn(block, 'oldText') || block.oldText === null || typeof block.oldText === 'string')) chunk = `Updated ${block.path}\n---\n${block.oldText || ''}\n+++\n${block.newText}`;
    else if (inner.type === 'resource') {
      const resource = antigravityRecord(inner.resource);
      if (typeof resource.text === 'string' && !Object.hasOwn(resource, 'blob')) chunk = resource.text;
      else if (typeof resource.blob === 'string' && decodeAntigravityCanonicalBase64(resource.blob)) {
        chunk = typeof resource.name === 'string' && resource.name.trim() ? resource.name.trim().slice(0, 200) : 'Embedded resource';
      } else throw new Error('Antigravity tool content is unsupported');
    } else if (inner.type === 'image' && typeof inner.data === 'string' && decodeAntigravityCanonicalBase64(inner.data)) {
      chunk = 'Embedded image';
    } else if (inner.type === 'resource_link') {
      chunk = fileResourceLinkLabel(inner);
    } else throw new Error('Antigravity tool content is unsupported');
    text += (text ? '\n' : '') + chunk;
    if (Buffer.byteLength(text) > 1024 * 1024) throw new Error('Antigravity tool content exceeds limits');
  }
  return text.slice(0, 1000);
}

/** One decoder per live turn; caller generation, not native session ID, owns delivery. */
export class AntigravityEventDecoder {
  readonly deliveries: string[] = [];
  private ended = false;
  private finalText = '';
  private textBuffer = '';
  private strippedDeliveries = false;
  private textBytes = 0;
  private invalid = false;
  private readonly enableDeliveries: boolean;
  private readonly usage?: AntigravityTurnUsage;
  private readonly tools = new Map<string, { id: string; tool: string; finished: boolean; outcome: string }>();

  constructor(
    readonly sessionId: string,
    private readonly generation: symbol,
    private readonly turnId: string,
    accounting?: { version: string; model?: string; enableDeliveries?: boolean },
  ) {
    if (!sessionId || !turnId || turnId.length > 200) throw new Error('Antigravity event ownership is invalid');
    this.enableDeliveries = accounting?.enableDeliveries ?? true;
    if (accounting?.version) this.usage = new AntigravityTurnUsage(generation, accounting.version, accounting.model);
  }

  decode(message: AntigravityRpcMessage, generation: symbol, history = false): StreamEvent[] {
    if (this.ended || generation !== this.generation || history || message.method !== 'session/update'
      || message.id !== undefined || message.params?.sessionId !== this.sessionId) return [];
    if (this.invalid) throw new Error('Antigravity event decoder is invalid');
    try { return this.decodeUpdate(message); }
    catch { this.invalid = true; throw new Error('Antigravity native update could not be decoded'); }
  }

  private visible(text: string, final = false): StreamEvent[] {
    if (!this.enableDeliveries) {
      this.finalText += text;
      return text ? [{ type: 'text', content: text, streaming: true }] : [];
    }
    this.textBuffer += text;
    let output = '';
    while (this.textBuffer) {
      const start = this.textBuffer.indexOf('<!--');
      if (start < 0) {
        let keep = 0;
        if (!final) {
          for (let n = 1; n <= 3; n++) {
            if (this.textBuffer.endsWith('<!--'.slice(0, n))) keep = n;
          }
        }
        output += this.textBuffer.slice(0, this.textBuffer.length - keep);
        this.textBuffer = keep ? this.textBuffer.slice(-keep) : '';
        break;
      }
      output += this.textBuffer.slice(0, start);
      this.textBuffer = this.textBuffer.slice(start);
      const end = this.textBuffer.indexOf('-->');
      if (end < 0) {
        if (final || this.textBuffer.length > 8192) {
          output += this.textBuffer;
          this.textBuffer = '';
        }
        break;
      }
      const comment = this.textBuffer.slice(0, end + 3);
      const match = comment.match(/^<!--\s*FILE_DELIVERY:([\s\S]*?)-->$/);
      if (match) {
        this.strippedDeliveries = true;
        const file = match[1].trim();
        if (file && file.length <= 4096 && this.deliveries.length < 10) this.deliveries.push(file);
      } else {
        output += comment;
      }
      this.textBuffer = this.textBuffer.slice(end + 3);
    }
    this.finalText += output;
    return output ? [{ type: 'text', content: output, streaming: true }] : [];
  }

  /** Appends post-subagent wake-up text written to transcript when 1.5.9 held back stdout chunks. */
  appendWakeUpText(text: string, generation: symbol): StreamEvent[] {
    if (this.ended || this.invalid || generation !== this.generation || !text.trim()) return [];
    if (this.finalText.includes(text.trim())) return [];
    const events: StreamEvent[] = [];
    events.push(...this.visible('', true));
    if (this.finalText) {
      events.push({ type: 'turn_boundary' });
      this.finalText = '';
      this.strippedDeliveries = false;
    }
    this.textBytes += Buffer.byteLength(text);
    if (this.textBytes > 4 * 1024 * 1024) {
      this.invalid = true;
      throw new Error('Antigravity turn text exceeds limits');
    }
    events.push(...this.visible(text));
    return events;
  }

  private decodeUpdate(message: AntigravityRpcMessage): StreamEvent[] {
    const update = antigravityRecord(message.params?.update);
    if (update.sessionUpdate === 'usage_update') { this.usage?.snapshot(update, this.generation); return []; }
    if (METADATA.has(String(update.sessionUpdate)) || update.sessionUpdate === 'user_message_chunk') return [];
    if (['agent_message_chunk', 'agent_thought_chunk'].includes(String(update.sessionUpdate))) {
      const content = antigravityRecord(update.content);
      if (content.type !== 'text' || typeof content.text !== 'string') throw new Error('Antigravity text content is unsupported');
      this.textBytes += Buffer.byteLength(content.text);
      if (this.textBytes > 4 * 1024 * 1024) throw new Error('Antigravity turn text exceeds limits');
      if (update.sessionUpdate === 'agent_thought_chunk') return [{ type: 'thinking', content: content.text, streaming: true }];
      return this.visible(content.text);
    }
    if (!['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))) throw new Error('Antigravity native update is unsupported');
    if (typeof update.toolCallId !== 'string' || !update.toolCallId || update.toolCallId.length > 500
      || !['pending', 'in_progress', 'completed', 'failed'].includes(String(update.status))) throw new Error('Antigravity tool identity/status is invalid');
    const nativeId = update.toolCallId;
    let tool = this.tools.get(nativeId);
    if (tool?.finished) return [];
    const events: StreamEvent[] = [];
    if (!tool) {
      if (this.tools.size >= 1000) throw new Error('Antigravity turn tool limit exceeded');
      const kind = typeof update.kind === 'string' ? update.kind : 'other';
      const isImageGen = isImageGenUpdate(update);
      tool = { id: `antigravity:${encodeURIComponent(this.turnId)}:${encodeURIComponent(nativeId)}`,
        tool: isImageGen ? 'ImageGen' : (Object.hasOwn(TOOL_NAMES, kind) ? TOOL_NAMES[kind] : 'Tool'),
        finished: false, outcome: '' };
      this.tools.set(nativeId, tool);
      events.push(...this.visible('', true));
      if (this.finalText) { events.push({ type: 'turn_boundary' }); this.finalText = ''; this.strippedDeliveries = false; }
      // Never echo rawInput/rawOutput, infer an agent card, or create a permission.
      events.push({ type: 'tool_activity', id: tool.id, tool: tool.tool,
        description: isImageGen
          ? imageGenToolDescription(update)
          : (typeof update.title === 'string' ? update.title.slice(0, 1000) : tool.tool) });
    }
    if (update.content !== undefined) tool.outcome = antigravityToolOutcomeText(update.content);
    if (update.status === 'completed' || update.status === 'failed') {
      tool.finished = true;
      events.push({ type: 'tool_outcomes', outcomes: [{ toolUseId: tool.id, isError: update.status === 'failed',
        status: update.status === 'failed' ? 'error' : 'success', outcome: tool.outcome || String(update.status) }] });
    }
    return events;
  }

  finish(result: unknown, generation: symbol): StreamEvent[] {
    if (this.ended || generation !== this.generation) return [];
    const reason = antigravityRecord(result).stopReason;
    if (reason === 'cancelled') return this.fail(new Error('cancelled'), generation, true);
    if (this.invalid || reason !== 'end_turn' || [...this.tools.values()].some(tool => !tool.finished)) {
      const events = this.fail(new Error('incomplete'), generation);
      return events.map(event => event.type === 'error' ? { type: 'error', error: 'Antigravity stopped before completing the turn.', source: 'backend' } : event);
    }
    const trailing = this.visible('', true);
    this.ended = true;
    const usage = this.usage?.complete(result, generation);
    const content = this.strippedDeliveries ? this.finalText.trim() : this.finalText;
    return [...trailing, { type: 'result', content }, ...(usage ? [usage] : []), { type: 'done' }];
  }

  fail(error: unknown, generation: symbol, cancelled = false): StreamEvent[] {
    if (this.ended || generation !== this.generation) return [];
    this.ended = true;
    const outcomes = [...this.tools.values()].filter(tool => !tool.finished).map(tool => ({ toolUseId: tool.id,
      isError: true, status: cancelled ? 'cancelled' : 'error', outcome: cancelled ? 'cancelled' : 'interrupted' }));
    return [...(outcomes.length ? [{ type: 'tool_outcomes' as const, outcomes }] : []),
      cancelled ? { type: 'error' as const, error: 'Antigravity turn cancelled.', source: 'abort' as const }
        : antigravityRuntimeError(error), { type: 'done' }];
  }
}
