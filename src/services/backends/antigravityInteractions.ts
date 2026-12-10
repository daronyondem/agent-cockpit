import crypto from 'crypto';
import { isDeepStrictEqual } from 'util';
import type { AntigravityReply, AntigravityRpcMessage, StreamEvent } from '../../types';
import type { AntigravityAcpClient } from './antigravityProtocol';
import { antigravityRecord, isValidAntigravityVersion } from './antigravityProtocol';

const IMAGE_ASPECT_RATIOS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9']);

/** Explicitly admitted native MCP names only; titles never define tool authority. */
function mcpDescription(call: Record<string, unknown>, names: ReadonlySet<string>): string | undefined {
  if (call.kind !== 'other' || typeof call.name !== 'string' || !/^mcp_[A-Za-z0-9_-]{1,200}$/.test(call.name)
    || !names.has(call.name) || call.title !== `Run ${call.name}`
    || Object.keys(call).some(key => !['sessionUpdate', 'toolCallId', 'name', 'args', 'status', 'kind', 'title', 'rawInput'].includes(key))
    || !call.rawInput || typeof call.rawInput !== 'object' || Array.isArray(call.rawInput)
    || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)
    || !isDeepStrictEqual(call.rawInput, call.args)) return;
  const input = JSON.stringify(call.rawInput);
  if (!input || Buffer.byteLength(input) > 4000) return;
  return `Allow this MCP tool once?\n${call.name}\n${input}`;
}

function imageGenDescription(call: Record<string, unknown>): string | undefined {
  if (call.kind !== 'other'
    || Object.keys(call).some(key => !['sessionUpdate', 'toolCallId', 'name', 'args', 'status', 'kind', 'title', 'rawInput'].includes(key))
    || !call.rawInput || typeof call.rawInput !== 'object' || Array.isArray(call.rawInput)
    || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)
    || !isDeepStrictEqual(call.rawInput, call.args)) return;
  const input = call.rawInput as Record<string, unknown>;
  if (call.name === 'generate_image' && call.title === 'Run generate_image') {
    if (Object.keys(input).some(key => !['Prompt', 'ImageName', 'ImagePaths', 'AspectRatio'].includes(key))) return;
    if (typeof input.Prompt !== 'string' || !input.Prompt.trim() || input.Prompt.length > 4000) return;
    if (typeof input.ImageName !== 'string' || !input.ImageName.trim() || input.ImageName.length > 200) return;
    if (input.AspectRatio !== undefined && (typeof input.AspectRatio !== 'string' || !IMAGE_ASPECT_RATIOS.has(input.AspectRatio))) return;
    if (input.ImagePaths !== undefined && (!Array.isArray(input.ImagePaths) || input.ImagePaths.length > 3
      || input.ImagePaths.some(item => typeof item !== 'string' || !item.trim() || item.length > 1024))) return;
    return `Allow image generation once?\n${input.ImageName.trim()}: ${input.Prompt.trim().slice(0, 500)}`;
  }
  if (call.name === 'invoke_subagent' && call.title === 'Run invoke_subagent') {
    const subagents = Array.isArray(input.Subagents) ? input.Subagents.map(antigravityRecord) : null;
    if (subagents) {
      if (!subagents.length || subagents.length > 3 || subagents.some(item => item.TypeName !== 'image-generator' || typeof item.Prompt !== 'string' || !item.Prompt.trim())) return;
      return `Allow image generation once?\n${String(subagents[0].Prompt).trim().slice(0, 500)}`;
    }
    if (input.TypeName === 'image-generator' && typeof input.Prompt === 'string' && input.Prompt.trim()) {
      return `Allow image generation once?\n${input.Prompt.trim().slice(0, 500)}`;
    }
  }
  return;
}

/** Exact observed command/MCP/image-generation allow-deny schemas; other interactions remain gated. */
export class AntigravityInteractions {
  private readonly prefix = crypto.randomUUID();
  private ordinal = 0;
  private retired = false;
  private pending?: { id: string; reply: AntigravityReply; ready: boolean };
  private readonly mcpToolNames: ReadonlySet<string>;

  constructor(private readonly client: AntigravityAcpClient, private readonly sessionId: string,
    private readonly generation: symbol, private readonly version: string, private readonly emit: (event: StreamEvent) => void,
    private readonly allowTools: boolean, mcpToolNames: readonly string[] = [],
    private readonly allowImageGeneration = false) {
    if (!Array.isArray(mcpToolNames) || mcpToolNames.length > 1000
      || !mcpToolNames.every((name: unknown) => typeof name === 'string' && /^mcp_[A-Za-z0-9_-]{1,200}$/.test(name))) {
      throw new Error('Antigravity MCP permission admission is invalid');
    }
    this.mcpToolNames = new Set(mcpToolNames);
  }

  get pendingId(): string | null { return this.retired || this.client.isClosed ? null : this.pending?.id || null; }

  handle(message: AntigravityRpcMessage, reply: AntigravityReply | undefined, generation: symbol): boolean {
    if (!reply || message.id === undefined) return false;
    if (message.method !== 'session/request_permission') { reply.reject(); return true; }
    const params = antigravityRecord(message.params), call = antigravityRecord(params.toolCall);
    const denied = () => { reply.respond({ outcome: { outcome: 'cancelled' } }); return true; };
    if (this.retired || this.client.isClosed || generation !== this.generation || !isValidAntigravityVersion(this.version) || !this.allowTools
      || message.method !== 'session/request_permission' || params.sessionId !== this.sessionId || this.pending) return denied();
    if (Object.hasOwn(params, '_meta') || Object.hasOwn(call, '_meta')
      || call.status !== 'pending'
      || typeof call.toolCallId !== 'string' || !call.toolCallId.trim() || call.toolCallId.length > 500
      || typeof call.title !== 'string' || !call.title.trim() || call.title.length > 4000
      || !Array.isArray(params.options) || params.options.length < 2 || params.options.length > 6) return denied();
    const command = call.kind === 'execute' && call.name === 'run_command'
      && antigravityRecord(call.rawInput).CommandLine === call.title
      && (!Object.hasOwn(call, 'args') || antigravityRecord(call.args).CommandLine === call.title);
    const imageGen = !command && this.allowImageGeneration ? imageGenDescription(call) : undefined;
    const question = command ? `Allow this command once?\n${call.title}` : imageGen || mcpDescription(call, this.mcpToolNames);
    if (!question) return denied();
    const options = params.options.map(antigravityRecord);
    const optionIds = new Set(options.map(option => option.optionId));
    const ordinary = optionIds.size === options.length
      && options.some(option => option.optionId === 'allow' && option.name === 'Allow' && option.kind === 'allow_once')
      && options.some(option => option.optionId === 'deny' && option.name === 'Deny' && option.kind === 'reject_once')
      && options.every(option => typeof option.optionId === 'string' && option.optionId.length > 0
        && typeof option.name === 'string' && option.name.length > 0
        && ['allow_once', 'reject_once', 'allow_always', 'reject_always'].includes(String(option.kind))
        && Object.keys(option).every(key => ['optionId', 'name', 'kind'].includes(key)));
    if (!ordinary) return denied();
    const id = `antigravity-decision:${this.prefix}:${++this.ordinal}`;
    const pending = { id, reply, ready: false }; this.pending = pending;
    // A synchronous emit callback runs before the subscriber claims its reply.
    queueMicrotask(() => { if (this.pending === pending && !this.retired && !this.client.isClosed) pending.ready = true; });
    const description = command
      ? 'Antigravity requests command permission'
      : imageGen
        ? 'Antigravity requests image generation permission'
        : 'Antigravity requests MCP tool permission';
    this.emit({ type: 'tool_activity', tool: 'AskUserQuestion', id, description,
      isQuestion: true, decisionBound: true, questions: [{ question,
        options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }] });
    return true;
  }

  input(text: string, decisionId: string, generation: symbol): boolean {
    const pending = this.pending;
    if (generation !== this.generation || !pending?.ready || this.retired || this.client.isClosed || decisionId !== pending.id) return false;
    // No prose/freeform synonym can silently authorize a native action.
    const optionId = text === 'Allow' ? 'allow' : text === 'Deny' ? 'deny' : undefined;
    if (!optionId) return false;
    this.pending = undefined;
    const accepted = pending.reply.respond({ outcome: { outcome: 'selected', optionId } });
    this.settle(pending.id, accepted ? optionId === 'allow' ? 'allowed once' : 'denied' : 'interrupted', !accepted || optionId === 'deny');
    return accepted;
  }

  /** Terminal generation retirement; Stop must close native owner before this call. */
  cancel(): void {
    if (this.retired) return;
    this.retired = true;
    const pending = this.pending; this.pending = undefined;
    if (pending) {
      pending.reply.respond({ outcome: { outcome: 'cancelled' } });
      this.settle(pending.id, 'cancelled', true);
    }
  }

  private settle(id: string, outcome: string, isError: boolean): void {
    this.emit({ type: 'tool_outcomes', outcomes: [{ toolUseId: id, outcome, isError, status: isError ? 'warning' : 'success' }] });
  }
}
