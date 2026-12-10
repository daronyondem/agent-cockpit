jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'), resolveAntigravityChatRuntime: jest.fn(),
}));
jest.mock('../src/services/backends/antigravityNativeHelper', () => ({
  ...jest.requireActual('../src/services/backends/antigravityNativeHelper'), resolveAntigravityNativeHelper: jest.fn(),
}));

import type { AntigravityRuntimeFactory, CliProfile } from '../src/types';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';
import { createChatRouterEnv, destroyChatRouterEnv, type ChatRouterEnv } from './helpers/chatEnv';
import { chatCandidate, chatRuntime, deferred, nextTick, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const profile: CliProfile = { id: 'http-stop-review', name: 'Synthetic Stop review', harness: 'antigravity', authMode: 'account',
  command: '/synthetic/agy', createdAt: '', updatedAt: '' };
let env: ChatRouterEnv;
let adapter: AntigravityAdapter;
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let gate: ReturnType<typeof deferred<void>>;
let created: ReturnType<typeof deferred<ChatRuntimeFixture>>;

beforeEach(async () => {
  jest.mocked(resolveAntigravityChatRuntime).mockReset().mockImplementation(async options => chatCandidate(options));
  jest.mocked(resolveAntigravityNativeHelper).mockReset().mockResolvedValue({ path: '/synthetic/helper', identity: 'fixture', sha256: 'not-launchable' });
  gate = deferred(); created = deferred<ChatRuntimeFixture>();
  env = await createChatRouterEnv();
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, { closeGate: gate.promise, prompt: (_request, fixture) => fixture.tool() });
    own(native.runtime); created.resolve(native); return native.runtime;
  });
  adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: env.tmpDir });
  env.backendRegistry.register(adapter);
  const settings = await env.chatService.getSettings();
  await env.chatService.saveSettings({ ...settings, cliProfiles: [...(settings.cliProfiles || []), profile] });
});
afterEach(async () => {
  gate.resolve(); jest.restoreAllMocks();
  await adapter.shutdown().catch(() => {});
  await destroyChatRouterEnv(env);
});

async function activeTurn() {
  const conv = await env.chatService.createConversation('HTTP Stop review', env.tmpDir, 'antigravity', 'native-model', 'low', profile.id);
  const ws = await env.connectWs(conv.id);
  const observed: Array<{ type: string; error?: string; source?: string }> = [];
  ws.on('message', data => { observed.push(JSON.parse(String(data))); });
  const reading = env.readWsEvents(ws, 10_000);
  expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'single synthetic request' })).status).toBe(200);
  const native = await created.promise;
  await native.waitForRequest('session/prompt');
  await nextTick();
  const entry = env.activeStreams.get(conv.id)!;
  expect(entry).toBeDefined();
  return { conv, native, entry, observed, reading };
}

async function secondStop(id: string) {
  const entered = deferred();
  const getConversation = env.chatService.getConversation.bind(env.chatService);
  jest.spyOn(env.chatService, 'getConversation').mockImplementationOnce(async conversationId => {
    const result = await getConversation(conversationId); entered.resolve(); return result;
  });
  const response = env.request('POST', `/api/chat/conversations/${id}/abort`, {});
  await entered.promise; await nextTick();
  return { response };
}

// The runtime uses real ACP framing over memory-only pipes; no executable or model is launched.
describe('Antigravity HTTP Stop review regressions', () => {
  test('duplicate Stop shares native draining and cannot finalize or detach the active entry early', async () => {
    const { conv, native, entry, observed, reading } = await activeTurn();
    const reset = jest.spyOn(adapter, 'onSessionReset');
    let firstSettled = false, secondSettled = false, processClosed = false;
    native.child.once('close', () => { processClosed = true; });
    const first = env.request('POST', `/api/chat/conversations/${conv.id}/abort`, {});
    void first.then(() => { firstSettled = true; });
    await native.cleanupStarted;
    const { response: second } = await secondStop(conv.id);
    void second.then(() => { secondSettled = true; });
    await nextTick();

    expect(firstSettled).toBe(false); expect(secondSettled).toBe(false);
    expect(processClosed).toBe(false);
    expect(env.activeStreams.get(conv.id)).toBe(entry);
    expect(observed.some(event => event.type === 'done' || event.type === 'error')).toBe(false);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect((await env.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: 'must not replace' })).status).toBe(409);
    expect(start).toHaveBeenCalledTimes(1);

    gate.resolve();
    const responses = await Promise.all([first, second]);
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    expect(responses.map(response => response.body)).toEqual([{ ok: true, aborted: true }, { ok: true, aborted: true }]);
    const events = await reading;
    expect(processClosed).toBe(true);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.filter(event => event.type === 'error')).toEqual([
      expect.objectContaining({ source: 'abort', terminal: true }),
    ]);
    expect(events.some(event => event.type === 'usage')).toBe(false);
    expect(env.activeStreams.has(conv.id)).toBe(false);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test('failed Stop returns 500 while WS and durable history retain transport cleanup failure, not normal cancellation', async () => {
    const { conv, native, observed, reading } = await activeTurn();
    const first = env.request('POST', `/api/chat/conversations/${conv.id}/abort`, {});
    await native.cleanupStarted;
    const { response: second } = await secondStop(conv.id);
    expect(observed.some(event => event.type === 'done')).toBe(false);
    gate.reject(new Error('private synthetic cleanup detail'));

    const responses = await Promise.all([first, second]);
    expect(responses.map(response => response.status)).toEqual([500, 500]);
    for (const response of responses) {
      expect(response.body.error).toMatch(/cleanup failed/);
      expect(JSON.stringify(response.body)).not.toContain('private synthetic');
    }
    const events = await reading;
    const errors = events.filter(event => event.type === 'error');
    expect(errors).toEqual([expect.objectContaining({ source: 'transport', terminal: true, error: expect.stringMatching(/cleanup failed/) })]);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.some(event => event.type === 'usage')).toBe(false);
    expect(errors.some(event => event.source === 'abort' || event.error === 'Aborted by user')).toBe(false);

    const saved = (await env.chatService.getConversation(conv.id))!;
    const terminalMessages = saved.messages.filter(message => message.role === 'assistant' && message.streamError);
    expect(terminalMessages).toHaveLength(1);
    expect(terminalMessages[0].streamError).toEqual({ source: 'transport', message: errors[0].error });
    expect(JSON.stringify(saved.messages)).not.toContain('private synthetic');
    await expect(adapter.onSessionReset(conv.id)).rejects.toThrow('cleanup failed');
    expect(start).toHaveBeenCalledTimes(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });
});
