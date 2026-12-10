import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import { AntigravityInteractions } from '../src/services/backends/antigravityInteractions';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage, StreamEvent } from '../src/types';

const permission = (id: string | number = '1'): AntigravityRpcMessage => ({ jsonrpc: '2.0', id, method: 'session/request_permission', params: {
  sessionId: 'session', toolCall: { sessionUpdate: 'tool_call', toolCallId: 'native-tool', name: 'run_command', kind: 'execute', status: 'pending', title: '/usr/bin/printf SYNTHETIC',
    rawInput: { CommandLine: '/usr/bin/printf SYNTHETIC', private: 'not-projected' } },
  options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
} });

function fixture(version = '1.5.9', allowTools = true, mcpToolNames: string[] = [], allowImageGeneration = false) {
  const generation = Symbol(), events: StreamEvent[] = [];
  const state = { isClosed: false };
  const interactions = new AntigravityInteractions(state as AntigravityAcpClient, 'session', generation, version, event => events.push(event), allowTools, mcpToolNames, allowImageGeneration);
  const reply: AntigravityReply = { id: '1', respond: jest.fn(() => true), reject: jest.fn(() => true) };
  return { interactions, generation, events, state, reply };
}

test('ordinary native command maps explicit decision options without approving or exposing raw input', () => {
  const value = fixture(); expect(value.interactions.handle(permission(), value.reply, value.generation)).toBe(true);
  expect(value.reply.respond).not.toHaveBeenCalled(); expect(value.events[0]).toMatchObject({ tool: 'AskUserQuestion', decisionBound: true, questions: [{ options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }] });
  expect(JSON.stringify(value.events)).not.toContain('not-projected'); expect(value.interactions.pendingId).not.toBe('1');
});

function mcpPermission(): AntigravityRpcMessage {
  const message = permission();
  message.params!.toolCall = { sessionUpdate: 'tool_call', toolCallId: 'native-tool', name: 'mcp_cockpit-memory_memory_search',
    kind: 'other', status: 'pending', title: 'Run mcp_cockpit-memory_memory_search',
    rawInput: { query: 'synthetic', limit: 1, toolSummary: 'Search memory' }, args: { limit: 1, query: 'synthetic', toolSummary: 'Search memory' } };
  return message;
}

test.each(['Allow', 'Deny'])('admitted native MCP displays literal name/args and requires exact opaque %s answer', async answer => {
  const value = fixture('1.5.9', true, ['mcp_cockpit-memory_memory_search']);
  value.interactions.handle(mcpPermission(), value.reply, value.generation);
  expect(value.events[0]).toMatchObject({ decisionBound: true, questions: [{ question: expect.stringContaining('mcp_cockpit-memory_memory_search') }] });
  expect(JSON.stringify(value.events)).toContain('synthetic'); expect(value.reply.respond).not.toHaveBeenCalled();
  const id = value.interactions.pendingId!; expect(value.interactions.input(answer, id, value.generation)).toBe(false);
  await Promise.resolve(); expect(value.interactions.input(answer, id, value.generation)).toBe(true);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId: answer === 'Allow' ? 'allow' : 'deny' } });
  expect(value.interactions.input(answer, id, value.generation)).toBe(false);
});

test.each(['default', 'foreign-name', 'different-args', 'array', 'missing-args', 'meta', 'unknown-field', 'oversized', 'misleading-title'])('MCP authority or unsupported shape %s is denied without a card', kind => {
  const value = fixture('1.5.9', true, kind === 'default' ? [] : ['mcp_cockpit-memory_memory_search']);
  const message = mcpPermission(), call = message.params!.toolCall as Record<string, unknown>;
  if (kind === 'foreign-name') call.name = 'mcp_foreign_memory_search';
  if (kind === 'different-args') call.args = { query: 'another' };
  if (kind === 'array') call.rawInput = call.args = [];
  if (kind === 'missing-args') delete call.args;
  if (kind === 'meta') call._meta = { hidden: true };
  if (kind === 'unknown-field') call.unknown = true;
  if (kind === 'oversized') call.rawInput = call.args = { query: 'x'.repeat(4001) };
  if (kind === 'misleading-title') call.title = 'Harmless-looking text';
  value.interactions.handle(message, value.reply, value.generation);
  expect(value.events).toEqual([]); expect(value.interactions.pendingId).toBeNull();
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } });
});

test('MCP admission is captured and caller mutation cannot grant another tool', () => {
  const names = ['mcp_initial_search']; const value = fixture('1.5.9', true, names);
  names.push('mcp_cockpit-memory_memory_search');
  value.interactions.handle(mcpPermission(), value.reply, value.generation);
  expect(value.events).toEqual([]); expect(value.interactions.pendingId).toBeNull();
});

test.each([['bare'], ['mcp_bad\n'], Array.from({ length: 1001 }, () => 'mcp_test_search')].map(names => ({ names })))('invalid MCP admission cannot construct permission owner (%#)', ({ names }) => {
  expect(() => fixture('1.5.9', true, names)).toThrow('permission admission is invalid');
});

test.each([['Allow', 'allow', 'allowed once'], ['Deny', 'deny', 'denied']])('exact rendered %s answers only the live decision once', async (text, optionId, outcome) => {
  const value = fixture(); value.interactions.handle(permission(), value.reply, value.generation); const id = value.interactions.pendingId!;
  await Promise.resolve();
  expect(value.interactions.input(text, id, value.generation)).toBe(true);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId } });
  expect(value.events[1]).toMatchObject({ type: 'tool_outcomes', outcomes: [{ toolUseId: id, outcome }] });
  expect(value.interactions.input(text, id, value.generation)).toBe(false); expect(value.reply.respond).toHaveBeenCalledTimes(1);
});

test.each(['allow', 'yes', 'approve', 'Allow ', 'allow all', '', '/run', 'arbitrary correction'])('prose/unrendered answer %j never authorizes command', text => {
  const value = fixture(); value.interactions.handle(permission(), value.reply, value.generation);
  expect(value.interactions.input(text, value.interactions.pendingId!, value.generation)).toBe(false); expect(value.reply.respond).not.toHaveBeenCalled();
});

test('wrong UI ID/generation and closed runtime do not consume another pending decision', () => {
  const value = fixture(); value.interactions.handle(permission(0), value.reply, value.generation); const id = value.interactions.pendingId!;
  expect(value.interactions.input('Allow', '0', value.generation)).toBe(false); expect(value.interactions.input('Allow', id, Symbol())).toBe(false);
  value.state.isClosed = true; expect(value.interactions.pendingId).toBeNull(); expect(value.interactions.input('Allow', id, value.generation)).toBe(false);
});

test('simultaneous extra permission is cancelled and does not replace the first decision', () => {
  const value = fixture(); value.interactions.handle(permission(), value.reply, value.generation); const id = value.interactions.pendingId;
  const other = { ...value.reply, id: '2', respond: jest.fn(() => true) };
  value.interactions.handle(permission('2'), other, value.generation); expect(other.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } });
  expect(value.interactions.pendingId).toBe(id); expect(value.events).toHaveLength(1);
});

test('retirement invalidates current and future answers while settling only once', () => {
  const value = fixture(); value.interactions.handle(permission(), value.reply, value.generation); const id = value.interactions.pendingId!;
  value.interactions.cancel(); value.interactions.cancel(); expect(value.interactions.input('Allow', id, value.generation)).toBe(false);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } }); expect(value.events).toHaveLength(2);
});

test('lost reply authority settles interrupted and never retries or keeps an answerable card', async () => {
  const value = fixture(); value.interactions.handle(permission(), value.reply, value.generation); (value.reply.respond as jest.Mock).mockReturnValue(false);
  await Promise.resolve();
  expect(value.interactions.input('Allow', value.interactions.pendingId!, value.generation)).toBe(false);
  expect(value.interactions.pendingId).toBeNull(); expect(value.events[1]).toMatchObject({ outcomes: [{ outcome: 'interrupted', isError: true }] });
});

test('supports newer CLI versions and ignores extra allow_always options while granting only allow_once or reject_once', async () => {
  const value = fixture('1.5.28');
  const message = permission();
  message.params!.options = [
    { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
    { optionId: 'allow_session', name: 'Always allow in session', kind: 'allow_always' },
    { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
  ];
  expect(value.interactions.handle(message, value.reply, value.generation)).toBe(true);
  expect(value.events[0]).toMatchObject({ questions: [{ options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }] });
  const id = value.interactions.pendingId!;
  await Promise.resolve();
  expect(value.interactions.input('Allow', id, value.generation)).toBe(true);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId: 'allow' } });
});

test.each(['version', 'restricted', 'foreign', 'generation', 'meta', 'option-meta', 'duplicate-options', 'always', 'plan', 'question', 'empty-title', 'oversized-title'])('unknown or unsupported schema %s is cancelled without a browser card', kind => {
  const value = fixture(kind === 'version' ? 'invalid-version' : '1.5.9', kind !== 'restricted'); const message = permission();
  const params = message.params!, call = params.toolCall as Record<string, unknown>;
  if (kind === 'foreign') params.sessionId = 'foreign';
  if (kind === 'meta') params._meta = { questionIndex: 0 };
  if (kind === 'option-meta') (params.options as Record<string, unknown>[])[0]._meta = { freeForm: true };
  if (kind === 'duplicate-options') (params.options as unknown[])[1] = (params.options as unknown[])[0];
  if (kind === 'always') (params.options as Record<string, unknown>[])[0].kind = 'allow_always';
  if (kind === 'plan') call.kind = 'switch_mode';
  if (kind === 'question') call.name = 'ask_user';
  if (kind === 'empty-title') call.title = '';
  if (kind === 'oversized-title') call.title = 'x'.repeat(4001);
  value.interactions.handle(message, value.reply, kind === 'generation' ? Symbol() : value.generation);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } }); expect(value.events).toEqual([]);
});

test('unknown reverse RPC is rejected rather than answered using a permission response shape', () => {
  const value = fixture(); value.interactions.handle({ ...permission(), method: 'session/elicitation' }, value.reply, value.generation);
  expect(value.reply.reject).toHaveBeenCalled(); expect(value.reply.respond).not.toHaveBeenCalled();
});

test('misleading title differing from literal native command cannot be approved', () => {
  const value = fixture(); const message = permission(); (message.params!.toolCall as Record<string, unknown>).title = 'Harmless looking title';
  value.interactions.handle(message, value.reply, value.generation);
  expect(value.interactions.pendingId).toBeNull(); expect(value.events).toEqual([]);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } });
});

test('inconsistent native argument command cannot use a matching display/rawInput to obtain approval', () => {
  const value = fixture(); const message = permission(); (message.params!.toolCall as Record<string, unknown>).args = { CommandLine: 'another command' };
  value.interactions.handle(message, value.reply, value.generation); expect(value.interactions.pendingId).toBeNull(); expect(value.events).toEqual([]);
});

test('synchronous rendered-answer callback cannot report success before subscriber claim', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {}), generation = Symbol();
  const writes: AntigravityRpcMessage[] = []; child.stdin.on('data', (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  let owner!: AntigravityInteractions;
  owner = new AntigravityInteractions(client, 'session', generation, '1.5.9', event => {
    if (event.type === 'tool_activity' && event.id) expect(owner.input('Deny', event.id, generation)).toBe(false);
  }, true);
  client.subscribe((message, reply) => owner.handle(message, reply, generation));
  child.stdout.write(JSON.stringify(permission(0)) + '\n');
  expect(writes).toEqual([]); await Promise.resolve();
  expect(owner.input('Deny', owner.pendingId!, generation)).toBe(true);
  expect(writes).toEqual([{ jsonrpc: '2.0', id: 0, result: { outcome: { outcome: 'selected', optionId: 'deny' } } }]);
  expect(owner.pendingId).toBeNull(); await client.close();
});

test('reentrant emit then unsubscribe cannot publish allowed success for an uncommitted response', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {}), generation = Symbol();
  const events: StreamEvent[] = [], writes: AntigravityRpcMessage[] = [];
  child.stdin.on('data', (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  let owner!: AntigravityInteractions, unsubscribe!: () => void;
  owner = new AntigravityInteractions(client, 'session', generation, '1.5.9', event => {
    events.push(event);
    if (event.type === 'tool_activity' && event.id) { expect(owner.input('Allow', event.id, generation)).toBe(false); unsubscribe(); }
  }, true);
  unsubscribe = client.subscribe((message, reply) => owner.handle(message, reply, generation));
  child.stdout.write(JSON.stringify(permission()) + '\n'); await Promise.resolve();
  expect(owner.input('Allow', owner.pendingId!, generation)).toBe(false);
  expect(writes).toHaveLength(1); expect(writes[0]).toHaveProperty('error');
  expect(events.filter(event => event.type === 'tool_outcomes')).toEqual([{ type: 'tool_outcomes', outcomes: [
    { toolUseId: events[0].type === 'tool_activity' ? events[0].id : null, outcome: 'interrupted', isError: true, status: 'warning' },
  ] }]);
  await client.close();
});

test('real transport ID reuse cannot revive stale browser decisions or obsolete subscriber handles', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {}), generation = Symbol();
  const events: StreamEvent[] = [], writes: AntigravityRpcMessage[] = [];
  child.stdin.on('data', (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  const first = new AntigravityInteractions(client, 'session', generation, '1.5.9', event => events.push(event), true);
  const unsubscribe = client.subscribe((message, reply) => first.handle(message, reply, generation));
  child.stdout.write(JSON.stringify(permission()) + '\n'); const oldId = first.pendingId!;
  unsubscribe();
  const second = new AntigravityInteractions(client, 'session', generation, '1.5.9', event => events.push(event), true);
  client.subscribe((message, reply) => second.handle(message, reply, generation)); child.stdout.write(JSON.stringify(permission()) + '\n');
  await Promise.resolve();
  expect(first.input('Allow', oldId, generation)).toBe(false); expect(second.input('Allow', oldId, generation)).toBe(false);
  expect(second.input('Deny', second.pendingId!, generation)).toBe(true);
  expect(writes).toHaveLength(2); expect(writes[0]).toHaveProperty('error'); expect(writes[1].result).toEqual({ outcome: { outcome: 'selected', optionId: 'deny' } });
  await client.close();
});

test('MCP reused reverse IDs do not grant stale generation or unsubscribed owner authority', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const client = new AntigravityAcpClient(child as unknown as ChildProcess, async () => {});
  const firstGeneration = Symbol(), secondGeneration = Symbol(), writes: AntigravityRpcMessage[] = [];
  child.stdin.on('data', (chunk: Buffer) => writes.push(JSON.parse(chunk.toString())));
  const first = new AntigravityInteractions(client, 'session', firstGeneration, '1.5.9', () => {}, true, ['mcp_cockpit-memory_memory_search']);
  const remove = client.subscribe((message, reply) => first.handle(message, reply, firstGeneration));
  child.stdout.write(JSON.stringify(mcpPermission()) + '\n'); const oldId = first.pendingId!;
  remove();
  const second = new AntigravityInteractions(client, 'session', secondGeneration, '1.5.9', () => {}, true, ['mcp_cockpit-memory_memory_search']);
  client.subscribe((message, reply) => second.handle(message, reply, secondGeneration));
  child.stdout.write(JSON.stringify(mcpPermission()) + '\n'); await Promise.resolve();
  expect(first.input('Allow', oldId, firstGeneration)).toBe(false);
  expect(second.input('Allow', oldId, secondGeneration)).toBe(false);
  expect(second.input('Allow', second.pendingId!, firstGeneration)).toBe(false);
  expect(second.input('Deny', second.pendingId!, secondGeneration)).toBe(true);
  expect(writes).toHaveLength(2); expect(writes[0]).toHaveProperty('error');
  expect(writes[1].result).toEqual({ outcome: { outcome: 'selected', optionId: 'deny' } });
  await client.close();
});

test('admits hook-triggered generate_image permission only when allowImageGeneration is enabled and schema is valid', async () => {
  const imageGenPermission = (overrides: Record<string, unknown> = {}): AntigravityRpcMessage => {
    const message = permission();
    const input = {
      Prompt: 'Minimal blue cube icon',
      ImageName: 'cube_icon',
      AspectRatio: '1:1',
      ImagePaths: ['/tmp/ref.png'],
      ...(overrides.input as Record<string, unknown> || {}),
    };
    message.params!.toolCall = {
      sessionUpdate: 'tool_call',
      toolCallId: 'img-perm-1',
      name: 'generate_image',
      kind: 'other',
      status: 'pending',
      title: 'Run generate_image',
      rawInput: input,
      args: { ...input },
      ...overrides,
    };
    delete (message.params!.toolCall as Record<string, unknown>).input;
    return message;
  };

  // Unattended processor default (allowImageGeneration = false) denies generate_image permission.
  const processor = fixture('1.5.9', true, [], false);
  processor.interactions.handle(imageGenPermission(), processor.reply, processor.generation);
  expect(processor.interactions.pendingId).toBeNull();
  expect(processor.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } });

  // Invalid aspect ratio or extra fields are denied even when allowImageGeneration = true.
  const badRatio = fixture('1.5.9', true, [], true);
  badRatio.interactions.handle(imageGenPermission({ input: { AspectRatio: '99:1' } }), badRatio.reply, badRatio.generation);
  expect(badRatio.interactions.pendingId).toBeNull();
  expect(badRatio.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'cancelled' } });

  const extraField = fixture('1.5.9', true, [], true);
  extraField.interactions.handle(imageGenPermission({ input: { Unexpected: true } }), extraField.reply, extraField.generation);
  expect(extraField.interactions.pendingId).toBeNull();

  // Valid chat permission renders Allow/Deny card and forwards selected answer.
  const chat = fixture('1.5.9', true, [], true);
  chat.interactions.handle(imageGenPermission(), chat.reply, chat.generation);
  expect(chat.events[0]).toMatchObject({
    type: 'tool_activity',
    tool: 'AskUserQuestion',
    description: 'Antigravity requests image generation permission',
    decisionBound: true,
    questions: [{
      question: expect.stringContaining('cube_icon: Minimal blue cube icon'),
      options: [{ label: 'Allow' }, { label: 'Deny' }],
      allowFreeform: false,
    }],
  });
  await Promise.resolve();
  expect(chat.interactions.input('Allow', chat.interactions.pendingId!, chat.generation)).toBe(true);
  expect(chat.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId: 'allow' } });
});

