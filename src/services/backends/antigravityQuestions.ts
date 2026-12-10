import crypto from 'crypto';
import type { AntigravityAcpClient } from './antigravityProtocol';
import { antigravityRecord, isValidAntigravityVersion } from './antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage, StreamEvent } from '../../types';

/** Pinned single-select form only; multi-question/multiselect and URL forms stay denied. */
export class AntigravityQuestions {
  private retired = false;
  private pending?: { id: string; ready: boolean; reply: AntigravityReply; choices: Map<string, string> };
  constructor(private readonly client: AntigravityAcpClient, private readonly sessionId: string, private readonly generation: symbol,
    private readonly version: string, private readonly emit: (event: StreamEvent) => void, private readonly allowTools: boolean) {}

  get pendingId(): string | null { return this.retired || this.client.isClosed ? null : this.pending?.id || null; }

  handle(message: AntigravityRpcMessage, reply: AntigravityReply | undefined, generation: symbol): boolean {
    if (!reply || message.method !== 'elicitation/create') return false;
    const params = antigravityRecord(message.params), schema = antigravityRecord(params.requestedSchema), properties = antigravityRecord(schema.properties);
    const field = antigravityRecord(properties.q1), other = antigravityRecord(properties.q1_other);
    const deny = () => { reply.respond({ action: 'decline' }); return true; };
    if (this.retired || this.client.isClosed || generation !== this.generation || !isValidAntigravityVersion(this.version) || !this.allowTools || this.pending
      || params.sessionId !== this.sessionId || params.mode !== 'form' || params.message !== 'The agent has a question.'
      || typeof params.toolCallId !== 'string' || !params.toolCallId || params.toolCallId.length > 500 || Object.keys(params).some(key => !['sessionId', 'toolCallId', 'mode', 'message', 'requestedSchema'].includes(key))
      || schema.type !== 'object' || Object.keys(schema).some(key => !['type', 'properties'].includes(key))
      || Object.keys(properties).sort().join(',') !== 'q1,q1_other' || field.type !== 'string'
      || typeof field.title !== 'string' || !field.title.trim() || field.title.length > 4000
      || Object.keys(field).some(key => !['type', 'title', 'oneOf'].includes(key))
      || other.type !== 'string' || other.title !== 'Other' || other.description !== `Optional free-form answer to: ${field.title}`
      || Object.keys(other).some(key => !['type', 'title', 'description'].includes(key))
      || !Array.isArray(field.oneOf) || field.oneOf.length < 2 || field.oneOf.length > 10) return deny();
    const choices = new Map<string, string>(); const ids = new Set<string>();
    for (const item of field.oneOf) {
      const option = antigravityRecord(item);
      if (typeof option.const !== 'string' || !option.const || option.const.length > 100 || typeof option.title !== 'string'
        || !option.title.trim() || option.title.length > 1000 || choices.has(option.title) || ids.has(option.const)
        || Object.keys(option).some(key => !['const', 'title'].includes(key))) return deny();
      choices.set(option.title, option.const); ids.add(option.const);
    }
    const pending = { id: `antigravity-question:${crypto.randomUUID()}`, reply, choices, ready: false }; this.pending = pending;
    queueMicrotask(() => { if (this.pending === pending && !this.retired && !this.client.isClosed) pending.ready = true; });
    this.emit({ type: 'tool_activity', tool: 'AskUserQuestion', id: pending.id, description: 'Antigravity asks a question', isQuestion: true,
      decisionBound: true, questions: [{ question: field.title, options: [...choices.keys()].map(label => ({ label })), allowFreeform: false }] });
    return true;
  }

  input(text: string, id: string, generation: symbol): boolean {
    const pending = this.pending;
    if (!pending?.ready || this.retired || this.client.isClosed || generation !== this.generation || pending.id !== id || !pending.choices.has(text)) return false;
    this.pending = undefined;
    const accepted = pending.reply.respond({ action: 'accept', content: { q1: pending.choices.get(text) } });
    this.settle(id, accepted ? 'answered' : 'interrupted', !accepted); return accepted;
  }

  cancel(): void {
    if (this.retired) return; this.retired = true;
    const pending = this.pending; this.pending = undefined;
    if (pending) { pending.reply.respond({ action: 'cancel' }); this.settle(pending.id, 'cancelled', true); }
  }

  private settle(id: string, outcome: string, isError: boolean): void {
    this.emit({ type: 'tool_outcomes', outcomes: [{ toolUseId: id, outcome, isError, status: isError ? 'warning' : 'success' }] });
  }
}
