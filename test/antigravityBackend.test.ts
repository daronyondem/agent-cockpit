jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'),
  resolveAntigravityChatRuntime: jest.fn(),
}));

import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { AntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import type { AntigravityRuntimeFactory, CliProfile, SendMessageOptions, StreamEvent } from '../src/types';
import { chatCandidate, chatCatalog, chatRuntime, collect, deferred, nextTick, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const profile: CliProfile = { id: 'antigravity-fixture', name: 'Synthetic local chat', harness: 'antigravity',
  authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
const sendOptions = (overrides: Partial<SendMessageOptions> = {}): SendMessageOptions => ({
  sessionId: 'cockpit-session', conversationId: 'conversation', workspaceId: 'workspace', workingDir: '/synthetic',
  cliProfile: profile, isNewSession: true, systemPrompt: 'synthetic instructions', model: 'native-model', ...overrides,
});
const resolver = jest.mocked(resolveAntigravityChatRuntime);
let adapter: AntigravityAdapter;
let sessions: AntigravitySessions;
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let fixtures: ChatRuntimeFixture[];
let nextRuntime: Parameters<typeof chatRuntime>[1];

beforeEach(() => {
  fixtures = []; nextRuntime = {};
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
  start = jest.fn(async (candidate, _signal, own) => {
    const value = chatRuntime(candidate, nextRuntime); fixtures.push(value); own(value.runtime); return value.runtime;
  });
  sessions = new AntigravitySessions(start); adapter = new AntigravityAdapter({ sessions, workingDir: '/synthetic' });
});
afterEach(async () => {
  await adapter.shutdown().catch(() => {});
  await Promise.allSettled(fixtures.map(value => value.runtime.close()));
});

function running(options = sendOptions(), text = 'synthetic turn') {
  const result = adapter.sendMessage(text, options), events: StreamEvent[] = [];
  const ended = (async () => { for await (const event of result.stream) events.push(event); return events; })();
  return { result, events, ended };
}

describe('Antigravity durable adapter with injected native ownership', () => {
  test('static capabilities expose only local text chat and preserve fallbacks without native work', async () => {
    expect(adapter.metadata).toMatchObject({ id: 'antigravity', models: [], capabilities: {
      thinking: true, toolActivity: true, userQuestions: true, stdinInput: false, agents: false, planMode: false, goals: false,
      oneShot: { restrictedText: false, toolEnabled: true, sequential: true },
    }, resumeCapabilities: { activeTurnResume: 'unsupported', sessionResume: 'supported' } });
    expect(adapter.decisionsRequireActiveTurn).toBe(true); expect(adapter.allowAutomaticOneShotRetry).toBe(false);
    expect(await adapter.getMetadata()).toEqual(adapter.metadata);
    expect(await adapter.generateSummary([{ role: 'user', content: 'private history' }], 'fallback')).toBe('fallback');
    expect(await adapter.generateTitle('private first prompt', 'saved title')).toBe('saved title');
    await expect(adapter.runOneShot('not a processor')).rejects.toThrow('allowTools:true');
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });

  test.each(['missing-profile', 'missing-workspace', 'missing-cwd', 'attachment'])('invalid admission %s does no native discovery or work', kind => {
    const options = sendOptions();
    if (kind === 'missing-profile') options.cliProfile = undefined;
    if (kind === 'missing-workspace') options.workspaceId = undefined;
    if (kind === 'missing-cwd') options.workingDir = null;
    if (kind === 'attachment') options.attachments = [{ name: 'image.png' } as NonNullable<SendMessageOptions['attachments']>[number]];
    expect(() => adapter.sendMessage('blocked', options)).toThrow(/requires|image model/);
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });

  test('catalog requests prepare and dispose their own native session without prompting or claiming authentication', async () => {
    const metadata = await adapter.getMetadata({ cliProfile: profile });
    expect(metadata.models).toEqual([{ id: 'native-model', label: 'Native model', family: 'antigravity', default: true,
      supportedEffortLevels: ['low', 'high'], capabilities: { input: { text: true }, output: { text: true } } }]);
    expect(fixtures[0].runtime).toBeInstanceOf(AntigravityNativeRuntime);
    expect(fixtures[0].requests.map(request => request.method)).toEqual(['session/new']);
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    expect(metadata).not.toHaveProperty('authenticated');
  });

  test('catalog preparation failures drain before surfacing and do not leak native account text', async () => {
    nextRuntime = { hold: ['session/new'] };
    const metadata = adapter.getMetadata({ cliProfile: profile });
    await nextTick(); const value = fixtures[0];
    value.fail(await value.waitForRequest('session/new'), 'private account token');
    await expect(metadata).rejects.toThrow('session preparation failed');
    expect(value.stop).toHaveBeenCalledTimes(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toEqual([]);
  });

  test('selected-model discovery confirms native efforts without inference or changing the original default', async () => {
    const catalog = chatCatalog(); catalog[0].options.push({ value: 'other/native model', name: 'Other model' });
    nextRuntime = { catalog, config: (request, native) => native.respond(request, { configOptions: catalog.map(option =>
      option.id === 'model' ? { ...option, currentValue: 'other/native model' }
        : option.id === 'thought_level' ? { ...option, currentValue: 'low', options: [{ value: 'low', name: 'Low' }] } : option) }) };
    const metadata = await adapter.getMetadata({ cliProfile: profile, model: 'other/native model' });
    expect(metadata.models).toEqual([
      expect.objectContaining({ id: 'native-model', default: true }),
      expect.objectContaining({ id: 'other/native model', default: false, supportedEffortLevels: ['low'] }),
    ]);
    expect(metadata.models![0].supportedEffortLevels).toBeUndefined();
    expect(fixtures[0].requests.map(request => request.method)).toEqual(['session/new', 'session/set_config_option']);
    expect(fixtures[0].requests[1].params).toMatchObject({ configId: 'model', value: 'other/native model' });
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test('an unavailable selected model fails closed and drains without prompt or fallback', async () => {
    await expect(adapter.getMetadata({ cliProfile: profile, model: 'missing' })).rejects.toThrow('configuration failed');
    expect(fixtures[0].requests.map(request => request.method)).toEqual(['session/new']);
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test('unproved disposable catalog cleanup blocks fresh catalog IDs, chat and processors', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    const pending = adapter.getMetadata({ cliProfile: profile }); void pending.catch(() => {});
    await nextTick(); await fixtures[0].cleanupStarted; gate.reject(new Error('private catalog drain'));
    await expect(pending).rejects.toThrow('catalog cleanup failed');
    await expect(adapter.getMetadata({ cliProfile: profile, model: 'native-model' })).rejects.toThrow('catalog cleanup failed');
    expect(() => adapter.sendMessage('blocked', sendOptions())).toThrow('catalog cleanup failed');
    await expect(adapter.runSessionShot(['blocked'], { cliProfile: profile, allowTools: true })).rejects.toThrow('catalog cleanup failed');
    expect(start).toHaveBeenCalledTimes(1);
  });

  test('shutdown retires a late passive catalog resolver without launching after reusable drain', async () => {
    const resolved = deferred<ReturnType<typeof chatCandidate>>(), started = deferred();
    resolver.mockImplementationOnce(async () => { started.resolve(); return resolved.promise; });
    const pending = adapter.getMetadata({ cliProfile: profile }); void pending.catch(() => {});
    await started.promise; await adapter.shutdown(); resolved.resolve(chatCandidate());
    await expect(pending).rejects.toThrow('catalog discovery cancelled'); expect(start).not.toHaveBeenCalled();
    await expect(adapter.getMetadata({ cliProfile: profile })).resolves.toMatchObject({ id: 'antigravity' });
    expect(start).toHaveBeenCalledTimes(1);
  });

  test('shared Check-login cleanup authority rejects catalog, chat and processors before starting', async () => {
    adapter.admission.fail();
    await expect(adapter.getMetadata({ cliProfile: profile })).rejects.toThrow('native cleanup failed');
    expect(() => adapter.sendMessage('blocked', sendOptions())).toThrow('native cleanup failed');
    await expect(adapter.runOneShot('blocked', { cliProfile: profile, allowTools: true })).rejects.toThrow('native cleanup failed');
    expect(start).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled();
  });

  test('success publishes persisted native identity and resumes only the next explicit prompt after eviction', async () => {
    const first = await collect(adapter.sendMessage('remember synthetic nonce', sendOptions()).stream);
    expect(first.slice(0, 2)).toEqual([{ type: 'external_session', sessionId: 'native-session' },
      { type: 'backend_runtime', externalSessionId: 'native-session', processId: 41234 }]);
    await sessions.evictIdle(0);
    const second = await collect(adapter.sendMessage('recall current request', sendOptions({ isNewSession: false, externalSessionId: 'native-session' })).stream);
    expect(second.filter(event => event.type === 'done')).toHaveLength(1);
    expect(start).toHaveBeenCalledTimes(2);
    const methods = fixtures.flatMap(value => value.requests.map(request => request.method));
    expect(methods).toEqual(['session/new', 'session/prompt', 'session/resume', 'session/prompt']);
    expect(fixtures[1].requests[0].params).toMatchObject({ sessionId: 'native-session', mcpServers: [], cwd: '/synthetic',
      _meta: { antigravity: { systemPrompt: { append: 'synthetic instructions' } } } });
    expect(fixtures[1].requests.at(-1)?.params?.prompt).toEqual([{ type: 'text', text: 'recall current request' }]);
    expect(JSON.stringify(fixtures[1].requests)).not.toContain('remember synthetic nonce');
  });

  test('same fingerprint reuses native session, changed instructions refresh at the next turn boundary', async () => {
    const options = sendOptions({ isNewSession: false, externalSessionId: 'native-session' });
    await collect(adapter.sendMessage('first', options).stream);
    await collect(adapter.sendMessage('second', options).stream);
    expect(start).toHaveBeenCalledTimes(1); expect(fixtures[0].requests.filter(request => request.method === 'session/resume')).toHaveLength(1);
    await collect(adapter.sendMessage('third', { ...options, systemPrompt: 'changed instructions' }).stream);
    expect(start).toHaveBeenCalledTimes(2); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    expect(fixtures[1].requests[0].params).toMatchObject({ _meta: { antigravity: { systemPrompt: { append: 'changed instructions' } } } });
  });

  test('healthy overlap rejects and an aborted owner cannot answer or erase the next explicit owner', async () => {
    nextRuntime = { hold: ['session/prompt'] };
    const first = running(); await nextTick(); await fixtures[0].waitForRequest('session/prompt');
    expect(() => adapter.sendMessage('overlap', sendOptions())).toThrow('already active');
    first.result.abort();
    const second = running(sendOptions({ isNewSession: false, externalSessionId: 'native-session' }), 'explicit replacement');
    await first.ended; await nextTick(); await fixtures[1].waitForRequest('session/prompt');
    expect(first.result.sendInput('Square', 'stale-id')).toBe(false);
    expect(() => adapter.sendMessage('third overlap', sendOptions())).toThrow('already active');
    fixtures[1].text('fresh owner'); fixtures[1].finish(await fixtures[1].waitForRequest('session/prompt'));
    expect((await second.ended).find(event => event.type === 'result')).toEqual({ type: 'result', content: 'fresh owner' });
    expect(fixtures.flatMap(value => value.requests).filter(request => request.method === 'session/prompt')).toHaveLength(2);
  });

  test('Stop after native success but before consuming terminals waits for the adapter drain', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    const result = adapter.sendMessage('buffered native success', sendOptions());
    expect((await result.stream.next()).value).toMatchObject({ type: 'external_session' });
    expect((await result.stream.next()).value).toMatchObject({ type: 'backend_runtime' });
    expect((await result.stream.next()).value).toMatchObject({ type: 'text' });
    await nextTick(); result.abort(); await fixtures[0].cleanupStarted;
    const remaining = collect(result.stream); let ended = false; void remaining.then(() => { ended = true; });
    try {
      await nextTick(); expect(ended).toBe(false);
      gate.resolve(); const events = await remaining;
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
      expect(fixtures[0].requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    } finally { gate.resolve(); await remaining; }
  });

  test('Stop while native session preparation is pending cannot configure or prompt after the drain', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise, hold: ['session/new'] };
    const current = running(); await nextTick(); const native = fixtures[0]; await native.waitForRequest('session/new');
    try {
      current.result.abort(); await native.cleanupStarted; await nextTick();
      expect(current.events.some(event => event.type === 'done')).toBe(false);
      expect(native.requests.map(request => request.method)).toEqual(['session/new']);
      gate.resolve(); const events = await current.ended;
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'external_session')).toBe(false);
      expect(start).toHaveBeenCalledTimes(1);
    } finally { gate.resolve(); await current.ended; }
  });

  test('a cancelled passive resolver cannot drain the native runtime acquired by a newer owner', async () => {
    const lateCandidate = deferred<ReturnType<typeof chatCandidate>>();
    const resolving = deferred();
    resolver.mockImplementationOnce(async () => { resolving.resolve(); return lateCandidate.promise; });
    const previous = running(); await resolving.promise;
    previous.result.abort();
    nextRuntime = { hold: ['session/prompt'] };
    const replacement = running(sendOptions({ isNewSession: false, externalSessionId: 'native-session' }), 'new current prompt');
    await nextTick(); const native = fixtures[0]; await native.waitForRequest('session/prompt');
    lateCandidate.resolve(chatCandidate()); await previous.ended;
    expect(native.runtime.isClosed).toBe(false);
    native.text('new owner answer'); native.finish(await native.waitForRequest('session/prompt'));
    expect((await replacement.ended).find(event => event.type === 'result')).toEqual({ type: 'result', content: 'new owner answer' });
    expect(start).toHaveBeenCalledTimes(1); expect(native.stop).not.toHaveBeenCalled();
    expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test('an aborted waiting replacement cannot start behind a still-draining native owner', async () => {
    const gate = deferred(); nextRuntime = { hold: ['session/prompt'], closeGate: gate.promise };
    const first = running(); await nextTick(); await fixtures[0].waitForRequest('session/prompt');
    try {
      first.result.abort(); await fixtures[0].cleanupStarted;
      const second = running(sendOptions({ isNewSession: false, externalSessionId: 'native-session' }), 'cancelled waiting prompt');
      second.result.abort(); await nextTick();
      expect(start).toHaveBeenCalledTimes(1);
      gate.resolve(); await Promise.all([first.ended, second.ended]);
      expect(start).toHaveBeenCalledTimes(1);
      expect(fixtures[0].requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    } finally { gate.resolve(); await first.ended; }
  });

  test('rendered question inputs never accept native RPC IDs, stale generations or unsolicited prose', async () => {
    nextRuntime = { prompt: (_request, native) => native.write(question()) };
    const first = running(); await nextTick(); await fixtures[0].waitForRequest('session/prompt'); await nextTick();
    const card = first.events.find((event): event is Extract<StreamEvent, { type: 'tool_activity' }> => event.type === 'tool_activity' && Boolean(event.isQuestion))!;
    const cardId = card.id!;
    expect(first.result.sendInput('Square')).toBe(false);
    expect(first.result.sendInput('Square', 'native-question')).toBe(false);
    expect(first.result.sendInput('freeform steering', cardId)).toBe(false);
    expect(first.result.sendInput('Square', cardId)).toBe(true);
    fixtures[0].finish(await fixtures[0].waitForRequest('session/prompt')); await first.ended;
    const second = running(); await nextTick(); await fixtures[0].waitForRequest('session/prompt', 2); await nextTick();
    const newer = second.events.find((event): event is Extract<StreamEvent, { type: 'tool_activity' }> => event.type === 'tool_activity' && Boolean(event.isQuestion))!;
    const newerId = newer.id!;
    expect(newerId).not.toBe(cardId); expect(second.result.sendInput('Square', cardId)).toBe(false);
    expect(first.result.sendInput('Circle', newerId)).toBe(false);
    expect(second.result.sendInput('Circle', newerId)).toBe(true);
    fixtures[0].finish(await fixtures[0].waitForRequest('session/prompt', 2)); await second.ended;
    expect(fixtures[0].replies.map(reply => reply.result)).toEqual([{ action: 'accept', content: { q1: '1' } }, { action: 'accept', content: { q1: '2' } }]);
  });

  test.each(['agent-cockpit-memory', 'agent-cockpit-kb-search'])('explicit %s MCP configuration carries the real app Node and requires rendered permission', async name => {
    const nativeName = `mcp_${name}_${name === 'agent-cockpit-memory' ? 'memory_search' : 'search_topics'}`;
    nextRuntime = { prompt: (_request, native) => native.write({ jsonrpc: '2.0', id: 'native-mcp', method: 'session/request_permission',
      params: { sessionId: 'native-session', toolCall: { sessionUpdate: 'tool_call', toolCallId: 'native-mcp-tool', name: nativeName,
        kind: 'other', status: 'pending', title: `Run ${nativeName}`, args: { query: 'synthetic' }, rawInput: { query: 'synthetic' } },
      options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] } }) };
    const result = running(sendOptions({ mcpServers: [{ name, command: 'node', args: ['/synthetic/shim.cjs'],
      env: [{ name: 'TOKEN', value: 'synthetic-token' }] }] }));
    await nextTick(); const native = fixtures[0]; await native.waitForRequest('session/prompt'); await nextTick();
    expect(native.requests[0].params?.mcpServers).toEqual([{ name, command: process.execPath, args: ['/synthetic/shim.cjs'],
      env: [{ name: 'TOKEN', value: 'synthetic-token' }] }]);
    const card = result.events.find((event): event is Extract<StreamEvent, { type: 'tool_activity' }> => event.type === 'tool_activity' && Boolean(event.isQuestion))!;
    expect(card).toMatchObject({ decisionBound: true }); expect(JSON.stringify(card)).toContain(nativeName);
    expect(JSON.stringify(card)).not.toContain('synthetic-token'); expect(native.replies).toEqual([]);
    expect(result.result.sendInput('Allow', 'native-mcp')).toBe(false);
    expect(result.result.sendInput('Deny', card.id!)).toBe(true);
    expect(native.replies[0].result).toEqual({ outcome: { outcome: 'selected', optionId: 'deny' } });
    native.finish(await native.waitForRequest('session/prompt')); await result.ended;
  });

  test('invalid MCP definitions fail before resolving or acquiring a native runtime', async () => {
    const events = await collect(adapter.sendMessage('no MCP authority', sendOptions({ mcpServers: [
      { name: 'invalid', command: 'relative', args: [] },
    ] })).stream);
    expect(events.map(event => event.type)).toEqual(['error', 'done']);
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test('missing saved native session fails closed with no automatic new, recovery or prompt replay', async () => {
    nextRuntime = { hold: ['session/resume'] };
    const recovery = jest.fn(async () => null);
    const result = running(sendOptions({ isNewSession: false, externalSessionId: 'missing-native', sessionRecovery: { createSnapshot: recovery } }));
    await nextTick(); const value = fixtures[0]; value.fail(await value.waitForRequest('session/resume'), 'Session not found');
    const events = await result.ended;
    expect(value.requests.map(request => request.method)).toEqual(['session/resume']);
    expect(events.map(event => event.type)).toEqual(['error', 'done']);
    expect(recovery).not.toHaveBeenCalled(); expect(start).toHaveBeenCalledTimes(1);
  });

  test('reset and reusable shutdown await cleanup before a fresh explicit turn can start', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    await collect(adapter.sendMessage('first', sendOptions()).stream);
    try {
      const reset = adapter.onSessionReset('conversation'); await fixtures[0].cleanupStarted;
      let resetEnded = false; void reset.then(() => { resetEnded = true; });
      const shutdown = adapter.shutdown(); await nextTick(); expect(resetEnded).toBe(false);
      nextRuntime = {};
      const replacement = running(sendOptions({ isNewSession: false, externalSessionId: 'native-session' }));
      await nextTick(); expect(start).toHaveBeenCalledTimes(1);
      gate.resolve(); await Promise.all([reset, shutdown, replacement.ended]);
      expect(start).toHaveBeenCalledTimes(2);
      expect(fixtures[1].requests[0].method).toBe('session/resume');
    } finally { gate.resolve(); }
  });

  test('cleanup rejection retains the conversation and cross-owner admission barrier across reset and replacement attempts', async () => {
    const gate = deferred(); nextRuntime = { closeGate: gate.promise };
    await collect(adapter.sendMessage('first', sendOptions()).stream);
    const reset = adapter.onSessionReset('conversation'); void reset.catch(() => {});
    await fixtures[0].cleanupStarted; gate.reject(new Error('private cleanup failure'));
    await expect(reset).rejects.toThrow('runtime cleanup failed');
    expect(() => adapter.sendMessage('must remain blocked', sendOptions({ isNewSession: false, externalSessionId: 'native-session' })))
      .toThrow('native cleanup failed');
    expect(() => adapter.sendMessage('other conversation blocked', sendOptions({ conversationId: 'other-conversation' })))
      .toThrow('native cleanup failed');
    await expect(adapter.getMetadata({ cliProfile: profile })).rejects.toThrow('native cleanup failed');
    await expect(adapter.runOneShot('processor blocked', { cliProfile: profile, allowTools: true })).rejects.toThrow('native cleanup failed');
    expect(start).toHaveBeenCalledTimes(1);
    await expect(adapter.onSessionReset('conversation')).rejects.toThrow('cleanup failed');
    await expect(adapter.shutdown()).rejects.toThrow('cleanup failed');
  });

  test('permanent shutdown never admits replacement runtimes', async () => {
    await collect(adapter.sendMessage('first', sendOptions()).stream); await adapter.shutdown({ permanent: true });
    expect(() => adapter.sendMessage('blocked', sendOptions())).toThrow('admission is closed');
    expect(start).toHaveBeenCalledTimes(1);
  });
});
