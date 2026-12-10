jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'),
  resolveAntigravityChatRuntime: jest.fn(),
}));

import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { AntigravityTurn } from '../src/services/backends/antigravityTurn';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import type { AntigravityRuntimeFactory, CliProfile, SendMessageOptions, StreamEvent } from '../src/types';
import { chatCandidate, chatRuntime, collect, deferred, nextTick, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const profile: CliProfile = { id: 'lifecycle-review', name: 'Synthetic lifecycle review', harness: 'antigravity',
  authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
const sendOptions = (overrides: Partial<SendMessageOptions> = {}): SendMessageOptions => ({
  sessionId: 'cockpit-session', conversationId: 'conversation', workspaceId: 'workspace', workingDir: '/synthetic',
  cliProfile: profile, isNewSession: true, model: 'native-model', systemPrompt: 'Synthetic lifecycle instructions',
  ...overrides,
});
const resolver = jest.mocked(resolveAntigravityChatRuntime);
let fixtures: ChatRuntimeFixture[];
let adapters: AntigravityAdapter[];
let releaseGates: Array<() => void>;

beforeEach(() => {
  fixtures = []; adapters = []; releaseGates = [];
  resolver.mockReset().mockImplementation(async options => chatCandidate(options));
});
afterEach(async () => {
  releaseGates.forEach(release => release());
  await Promise.allSettled(adapters.map(adapter => adapter.shutdown()));
  await Promise.allSettled(fixtures.map(fixture => fixture.runtime.close()));
});

function closeGate() {
  const gate = deferred(); releaseGates.push(() => gate.resolve()); return gate;
}
function fixture(options: Parameters<typeof chatRuntime>[1] = {}) {
  const value = chatRuntime(undefined, options); fixtures.push(value); return value;
}
function adapterFixture(options: Parameters<typeof chatRuntime>[1] = {}) {
  const start: jest.MockedFunction<AntigravityRuntimeFactory> = jest.fn(async (candidate, _signal, own) => {
    const value = chatRuntime(candidate, options); fixtures.push(value); own(value.runtime); return value.runtime;
  });
  const adapter = new AntigravityAdapter({ sessions: new AntigravitySessions(start), workingDir: '/synthetic' });
  adapters.push(adapter); return { adapter, start };
}

// All native frames use in-memory pipes; runtime resolution and process ownership are injected.
describe('Antigravity lifecycle review regressions', () => {
  test.each(['resolve', 'reject'])('a stopped old resolver that later %ss cannot retire a newer active lease', async outcome => {
    const gate = closeGate(), entered = deferred();
    resolver.mockImplementationOnce(async options => {
      entered.resolve(); await gate.promise;
      if (outcome === 'reject') throw new Error('Synthetic late resolver failure');
      return chatCandidate(options);
    });
    const { adapter, start } = adapterFixture({ hold: ['session/prompt'] });
    const old = adapter.sendMessage('old cancelled prompt', sendOptions());
    const oldEnded = collect(old.stream);
    await entered.promise;
    expect(start).not.toHaveBeenCalled();
    old.abort();

    const replacement = adapter.sendMessage('new explicit prompt', sendOptions());
    const replacementEnded = collect(replacement.stream);
    await nextTick();
    const native = fixtures[0];
    const prompt = await native.waitForRequest('session/prompt');
    expect(native.runtime.isClosed).toBe(false);

    gate.resolve();
    const oldEvents = await oldEnded;
    await nextTick();
    expect(oldEvents.filter(event => event.type === 'done')).toHaveLength(1);
    expect(oldEvents.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(native.runtime.isClosed).toBe(false);
    expect(native.stop).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
    expect(() => adapter.sendMessage('healthy overlap', sendOptions())).toThrow('already active');
    expect(old.sendInput('Allow', 'stale-decision')).toBe(false);

    native.text('replacement survives'); native.finish(prompt);
    const events = await replacementEnded;
    expect(events.find(event => event.type === 'result')).toEqual({ type: 'result', content: 'replacement survives' });
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(native.requests.filter(request => request.method === 'session/prompt').map(request => request.params?.prompt))
      .toEqual([[{ type: 'text', text: 'new explicit prompt' }]]);
  });

  test.each(['turn', 'adapter'])('Stop suppresses buffered success and holds unpublished done until %s ownership drains', async owner => {
    const gate = closeGate();
    let native: ChatRuntimeFixture;
    let stream: AsyncGenerator<StreamEvent>;
    let abort: () => void;
    if (owner === 'adapter') {
      const { adapter } = adapterFixture({ closeGate: gate.promise });
      const result = adapter.sendMessage('complete before delivery', sendOptions());
      stream = result.stream; abort = result.abort;
      expect((await stream.next()).value).toMatchObject({ type: 'external_session' });
      expect((await stream.next()).value).toMatchObject({ type: 'backend_runtime' });
      native = fixtures[0];
    } else {
      native = fixture({ closeGate: gate.promise }); await native.runtime.prepare({});
      const turn = new AntigravityTurn(native.runtime, { text: 'complete before delivery' });
      stream = turn.stream(); abort = () => { void turn.abort().catch(() => {}); };
    }
    expect((await stream.next()).value).toMatchObject({ type: 'text', content: 'SYNTHETIC_ANSWER' });
    await nextTick();
    expect(native.runtime.isClosed).toBe(false);
    abort(); await native.cleanupStarted;

    const events: StreamEvent[] = [];
    let settled = false;
    const ended = (async () => {
      for await (const event of stream) events.push(event);
      settled = true;
    })();
    await nextTick();
    expect(settled).toBe(false);
    expect(events).toEqual([]);
    expect(native.stop).toHaveBeenCalledTimes(1);

    gate.resolve(); await ended;
    expect(events.filter(event => event.type === 'error' && event.source === 'abort')).toHaveLength(1);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    expect(native.stop).toHaveBeenCalledTimes(1);
  });

  test.each([
    { stopReason: 'end_turn', status: 'error', outcome: 'interrupted' },
    { stopReason: 'cancelled', status: 'cancelled', outcome: 'cancelled' },
  ])('native $stopReason settles incomplete tools once after cleanup without positive terminal output', async terminal => {
    const gate = closeGate();
    const native = fixture({ closeGate: gate.promise, prompt: (request, value) => {
      value.tool(); value.respond(request, { stopReason: terminal.stopReason });
    } });
    await native.runtime.prepare({});
    const events: StreamEvent[] = [];
    const ended = (async () => {
      for await (const event of new AntigravityTurn(native.runtime, { text: 'one synthetic attempt' }).stream()) events.push(event);
    })();
    await native.cleanupStarted; await nextTick();
    expect(events.map(event => event.type)).toEqual(['tool_activity']);
    const activity = events.find(event => event.type === 'tool_activity')!;

    gate.resolve(); await ended;
    const outcomes = events.filter(event => event.type === 'tool_outcomes');
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toEqual({ type: 'tool_outcomes', outcomes: [{ toolUseId: activity.id, isError: true,
      status: terminal.status, outcome: terminal.outcome }] });
    expect(events.filter(event => event.type === 'error')).toHaveLength(1);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(native.runtime.isClosed).toBe(true);
    expect(native.stop).toHaveBeenCalledTimes(1);
    expect(native.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['reset', 'shutdown'] as const)('%s suppresses buffered success and holds unpublished done until native ownership drains', async action => {
    const gate = closeGate();
    const { adapter } = adapterFixture({ closeGate: gate.promise });
    const result = adapter.sendMessage('complete before delivery', sendOptions());
    const stream = result.stream;
    expect((await stream.next()).value).toMatchObject({ type: 'external_session' });
    expect((await stream.next()).value).toMatchObject({ type: 'backend_runtime' });
    expect((await stream.next()).value).toMatchObject({ type: 'text', content: 'SYNTHETIC_ANSWER' });
    await nextTick();
    const native = fixtures[0];
    expect(native.runtime.isClosed).toBe(false);
    const ending = action === 'reset' ? adapter.onSessionReset('conversation') : adapter.shutdown();
    await native.cleanupStarted;

    const events: StreamEvent[] = [];
    let settled = false;
    const ended = (async () => {
      for await (const event of stream) events.push(event);
      settled = true;
    })();
    await nextTick();
    expect(settled).toBe(false);
    expect(events).toEqual([]);
    expect(native.stop).toHaveBeenCalledTimes(1);

    gate.resolve();
    await Promise.all([ending, ended]);
    expect(events.filter(event => event.type === 'error' && event.source === 'abort')).toHaveLength(1);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(native.stop).toHaveBeenCalledTimes(1);
  });

  test.each(['stop', 'turn-error', 'idle-evict', 'idle-crash', 'processor'] as const)(
    'unproved %s cleanup latches shared admission across conversations, catalog, processors and shutdown',
    async trigger => {
      const gate = closeGate();
      let currentOptions: Parameters<typeof chatRuntime>[1] = {};
      const start: jest.MockedFunction<AntigravityRuntimeFactory> = jest.fn(async (candidate, _signal, own) => {
        const value = chatRuntime(candidate, currentOptions); fixtures.push(value); own(value.runtime); return value.runtime;
      });
      const sessions = new AntigravitySessions(start);
      const adapter = new AntigravityAdapter({ sessions, workingDir: '/synthetic' });
      adapters.push(adapter);

      if (trigger === 'stop') {
        currentOptions = { closeGate: gate.promise, hold: ['session/prompt'] };
        const turn = adapter.sendMessage('active stop', sendOptions());
        const ended = collect(turn.stream);
        await nextTick(); await fixtures[0].waitForRequest('session/prompt');
        turn.abort(); await fixtures[0].cleanupStarted;
        gate.reject(new Error('private stop failure'));
        const events = await ended;
        expect(events.some(event => event.type === 'error' && event.source === 'transport')).toBe(true);
      } else if (trigger === 'turn-error') {
        currentOptions = { closeGate: gate.promise, prompt: (request, native) => native.fail(request, 'private backend failure') };
        const ended = collect(adapter.sendMessage('failing turn', sendOptions()).stream);
        await nextTick(); await fixtures[0].cleanupStarted;
        gate.reject(new Error('private turn cleanup failure'));
        const events = await ended;
        expect(events.some(event => event.type === 'error' && event.source === 'transport' && /cleanup failed/.test(event.error))).toBe(true);
      } else if (trigger === 'idle-evict') {
        currentOptions = { closeGate: gate.promise };
        await collect(adapter.sendMessage('warm cache', sendOptions()).stream);
        const evicting = sessions.evictIdle(0, Date.now() + 1_000);
        void evicting.catch(() => {});
        await fixtures[0].cleanupStarted;
        gate.reject(new Error('private idle eviction failure'));
        await expect(evicting).rejects.toThrow('idle cleanup failed');
      } else if (trigger === 'idle-crash') {
        currentOptions = { closeGate: gate.promise };
        await collect(adapter.sendMessage('warm cache', sendOptions()).stream);
        void fixtures[0].runtime.close().catch(() => {});
        await fixtures[0].cleanupStarted;
        gate.reject(new Error('private spontaneous crash failure'));
        await nextTick();
      } else {
        currentOptions = { closeGate: gate.promise };
        const pending = adapter.runOneShot('processor job', { cliProfile: profile, allowTools: true });
        void pending.catch(() => {});
        await nextTick(); await fixtures[0].cleanupStarted;
        gate.reject(new Error('private processor cleanup failure'));
        await expect(pending).rejects.toThrow(/cleanup failed/);
      }

      expect(adapter.admission.isFailed).toBe(true);
      expect(() => adapter.admission.assert()).toThrow('native cleanup failed');
      expect(() => adapter.sendMessage('other conversation', sendOptions({ conversationId: 'conversation-b' }))).toThrow('native cleanup failed');
      await expect(adapter.getMetadata({ cliProfile: profile })).rejects.toThrow(/cleanup failed/);
      await expect(adapter.runOneShot('blocked processor', { cliProfile: profile, allowTools: true })).rejects.toThrow(/cleanup|admission/);
      await expect(adapter.shutdown()).rejects.toThrow('shutdown cleanup failed');
      expect(start).toHaveBeenCalledTimes(1);
    },
  );

  test('an in-flight chat preparation observes cross-owner cleanup failure as a transport error without launching', async () => {
    const resolving = deferred(), releaseResolver = closeGate();
    resolver.mockImplementationOnce(async options => {
      resolving.resolve(); await releaseResolver.promise; return chatCandidate(options);
    });
    const { adapter, start } = adapterFixture();
    const ended = collect(adapter.sendMessage('pending discovery', sendOptions()).stream);
    await resolving.promise;
    adapter.admission.fail();
    releaseResolver.resolve();
    const events = await ended;
    expect(start).not.toHaveBeenCalled();
    expect(events).toEqual([
      { type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' },
      { type: 'done' },
    ]);
  });

  test('reusable shutdown blocks catalog and processor starts until active drains settle, then reopens cleanly', async () => {
    const gate = closeGate();
    const { adapter, start } = adapterFixture({ closeGate: gate.promise });
    const catalog = adapter.getMetadata({ cliProfile: profile });
    await nextTick(); await fixtures[0].cleanupStarted;
    const shutdown = adapter.shutdown();
    let shutdownSettled = false;
    void shutdown.then(() => { shutdownSettled = true; });
    await nextTick();
    expect(shutdownSettled).toBe(false);
    await expect(adapter.getMetadata({ cliProfile: profile })).rejects.toThrow('admission is closed');
    await expect(adapter.runOneShot('blocked while draining', { cliProfile: profile, allowTools: true })).rejects.toThrow('admission is closed');

    gate.resolve();
    const [resolvedCatalog] = await Promise.all([catalog, shutdown]);
    expect(resolvedCatalog.models).toHaveLength(1);
    const freshGate = closeGate();
    fixtures.length = 0;
    start.mockImplementationOnce(async (candidate, _signal, own) => {
      const value = chatRuntime(candidate, { closeGate: freshGate.promise }); fixtures.push(value); own(value.runtime); return value.runtime;
    });
    const freshCatalog = adapter.getMetadata({ cliProfile: profile });
    await nextTick(); await fixtures[0].cleanupStarted;
    freshGate.resolve();
    expect((await freshCatalog).models).toHaveLength(1);
  });
});
