jest.mock('../src/services/backends/antigravityRuntime', () => ({
  ...jest.requireActual('../src/services/backends/antigravityRuntime'),
  resolveAntigravityChatRuntime: jest.fn(),
}));

import { AntigravityShots } from '../src/services/backends/antigravityShots';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { AntigravityAdmission } from '../src/services/backends/antigravityAdmission';
import { AntigravityNativeRuntime } from '../src/services/backends/antigravityNativeRuntime';
import { resolveAntigravityChatRuntime } from '../src/services/backends/antigravityRuntime';
import { BackendCleanupError, type RunOneShotOptions } from '../src/services/backends/base';
import type { AntigravityRpcMessage, AntigravityRuntimeFactory, CliProfile } from '../src/types';
import { chatCandidate, chatRuntime, deferred, nextTick, permission, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const profile: CliProfile = { id: 'antigravity-processor-fixture', name: 'Synthetic processor', harness: 'antigravity',
  authMode: 'account', command: '/synthetic/agy', createdAt: '', updatedAt: '' };
const options = (overrides: Partial<RunOneShotOptions> = {}): RunOneShotOptions => ({
  allowTools: true, cliProfile: profile, model: 'native-model', effort: 'low', ...overrides,
});
const resolver = jest.mocked(resolveAntigravityChatRuntime);
const prompts = (native: ChatRuntimeFixture) => native.requests.filter(request => request.method === 'session/prompt');
const flush = async () => { for (let index = 0; index < 50; index++) await Promise.resolve(); };
function outcome(pending: Promise<string[]>) {
  const state: { settled: boolean; outputs?: string[]; error?: Error } = { settled: false };
  const done = pending.then(outputs => { state.outputs = outputs; state.settled = true; }, error => {
    state.error = error; state.settled = true;
  });
  return { state, done };
}
function mcpPermission(name = 'mcp_agent-cockpit-kb-search_search_topics'): AntigravityRpcMessage {
  return { jsonrpc: '2.0', id: 'native-mcp-permission', method: 'session/request_permission', params: {
    sessionId: 'native-session', toolCall: { sessionUpdate: 'tool_call', toolCallId: 'native-mcp-tool', name,
      kind: 'other', status: 'pending', title: `Run ${name}`, args: { query: 'synthetic' }, rawInput: { query: 'synthetic' } },
    options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
  } };
}
const mcp = [{ name: 'agent-cockpit-kb-search', command: 'node', args: ['/synthetic/kb.cjs'],
  env: [{ name: 'TOKEN', value: 'synthetic-private-token' }] }];

let shots: AntigravityShots;
let sessions: AntigravitySessions;
let start: jest.MockedFunction<AntigravityRuntimeFactory>;
let fixtures: ChatRuntimeFixture[];
let nextRuntime: Parameters<typeof chatRuntime>[1];
beforeEach(() => {
  fixtures = []; nextRuntime = {};
  resolver.mockReset().mockImplementation(async input => chatCandidate(input));
  start = jest.fn(async (candidate, _signal, own) => {
    const native = chatRuntime(candidate, nextRuntime); fixtures.push(native); own(native.runtime); return native.runtime;
  });
  sessions = new AntigravitySessions(start);
  shots = new AntigravityShots(sessions, '/synthetic');
});
afterEach(async () => {
  await shots.shutdown().catch(() => {});
  await sessions.shutdown().catch(() => {});
  await Promise.allSettled(fixtures.map(native => native.runtime.close()));
  jest.useRealTimers(); jest.restoreAllMocks();
});

describe('Antigravity processor admission without native work', () => {
  test.each([
    ['implicit tools', { allowTools: undefined }], ['restricted tools', { allowTools: false }],
    ['truthy nonboolean tools', { allowTools: 1 as unknown as boolean }], ['missing profile', { cliProfile: undefined }],
    ['attachments', { attachments: [{ path: '/synthetic/image.png', kind: 'image' as const }] }],
    ['zero timeout', { timeoutMs: 0 }], ['negative timeout', { timeoutMs: -1 }], ['fractional timeout', { timeoutMs: 1.5 }],
    ['NaN timeout', { timeoutMs: NaN }], ['infinite timeout', { timeoutMs: Infinity }],
    ['overflow timeout', { timeoutMs: 2_147_483_648 }], ['pre-aborted signal', { abortSignal: AbortSignal.abort() }],
    ['invalid MCP', { mcpServers: [{ name: 'invalid', command: 'relative-command', args: [] }] }],
  ] satisfies Array<[string, Partial<RunOneShotOptions>]>)('%s rejects even an empty sequence before discovery', async (_label, overrides) => {
    await expect(shots.run([], options(overrides))).rejects.toThrow();
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test.each([
    ['not an array', 'prompt' as unknown as readonly string[]], ['null sequence', null as unknown as readonly string[]],
    ['too many prompts', Array(33).fill('prompt') as string[]], ['sparse sequence', Array<string>(1)],
    ['empty prompt', ['']], ['whitespace prompt', [' \n\t']],
    ['NUL prompt', ['first\0second']], ['nonstring prompt', [123] as unknown as readonly string[]],
    ['oversized prompt', ['x'.repeat(4 * 1024 * 1024 + 1)]],
    ['UTF-8 byte overflow', ['\u00e9'.repeat(2 * 1024 * 1024 + 1)]],
  ])('%s rejects before native discovery or launch', async (_label, sequence) => {
    await expect(shots.run(sequence, options())).rejects.toThrow(/prompt/i);
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test('empty valid sequence and maximum valid timer return without discovery', async () => {
    expect(await shots.run([], options())).toEqual([]);
    expect(await shots.run([], options({ timeoutMs: 2_147_483_647, attachments: [] }))).toEqual([]);
    expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });

  test('pre-aborted work cannot acquire a lease or register native ownership', async () => {
    const acquire = jest.spyOn(sessions, 'acquire');
    await expect(shots.run(['never'], options({ abortSignal: AbortSignal.abort() }))).rejects.toThrow(/cancel/i);
    expect(acquire).not.toHaveBeenCalled(); expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
  });
});

describe('Antigravity processors over real in-memory native ownership', () => {
  test('accepts the exact prompt-count and UTF-8 byte limits', async () => {
    expect(await shots.run(Array(32).fill('valid prompt') as string[], options())).toHaveLength(32);
    expect(await shots.run(['x'.repeat(4 * 1024 * 1024)], options())).toEqual(['SYNTHETIC_ANSWER']);
    expect(start).toHaveBeenCalledTimes(2);
    expect(prompts(fixtures[0])).toHaveLength(32); expect(prompts(fixtures[1])).toHaveLength(1);
  });

  test('one new session preserves prompt order and bytes without transcript replay, and configures every prompt', async () => {
    let configure: jest.SpyInstance | undefined;
    nextRuntime = { prompt: (request, native) => {
      const text = (request.params!.prompt as Array<{ text: string }>)[0].text;
      native.text(`answer:${text}`); native.finish(request);
    } };
    start.mockImplementationOnce(async (candidate, _signal, own) => {
      const native = chatRuntime(candidate, nextRuntime); fixtures.push(native); own(native.runtime);
      configure = jest.spyOn(native.runtime, 'configure'); return native.runtime;
    });
    const sequence = ['  original first prompt  ', 'second prompt', 'final prompt'];
    expect(await shots.run(sequence, options({ workingDir: '/synthetic/processor-cwd', mcpServers: mcp })))
      .toEqual(sequence.map(text => `answer:${text}`.trim()));
    const native = fixtures[0];
    expect(native.runtime).toBeInstanceOf(AntigravityNativeRuntime);
    expect(resolver).toHaveBeenCalledWith(expect.objectContaining({ profile, cwd: '/synthetic/processor-cwd' }));
    expect(start).toHaveBeenCalledTimes(1); expect(configure).toHaveBeenCalledTimes(3);
    expect(configure!.mock.calls.every(([selection]) => selection.model === 'native-model' && selection.effort === 'low')).toBe(true);
    expect(native.requests[0]).toMatchObject({ method: 'session/new', params: { cwd: '/synthetic/processor-cwd', mcpServers: [
      { ...mcp[0], command: process.execPath },
    ] } });
    expect(native.requests.filter(request => request.method === 'session/new')).toHaveLength(1);
    expect(native.requests.some(request => ['session/load', 'session/resume'].includes(request.method || ''))).toBe(false);
    expect(prompts(native).map(request => request.params)).toEqual(sequence.map(text => ({
      sessionId: 'native-session', prompt: [{ type: 'text', text }],
    })));
    expect(native.stop).toHaveBeenCalledTimes(1); expect(native.runtime.isClosed).toBe(true);
  });

  test('concurrent and subsequent jobs use unique processor leases with independent native sessions', async () => {
    const acquire = jest.spyOn(sessions, 'acquire');
    expect(await Promise.all([shots.run(['alpha', 'alpha follow-up'], options()), shots.run(['beta'], options())]))
      .toEqual([['SYNTHETIC_ANSWER', 'SYNTHETIC_ANSWER'], ['SYNTHETIC_ANSWER']]);
    expect(await shots.run(['fresh'], options())).toEqual(['SYNTHETIC_ANSWER']);
    const ids = acquire.mock.calls.map(([id]) => id);
    expect(new Set(ids).size).toBe(3); expect(ids.every(id => id.startsWith('antigravity-processor:'))).toBe(true);
    expect(start).toHaveBeenCalledTimes(3);
    expect(fixtures.map(native => prompts(native).length)).toEqual([2, 1, 1]);
    expect(fixtures.every(native => native.stop.mock.calls.length === 1 && native.runtime.isClosed)).toBe(true);
  });

  test.each(['command', 'MCP'])('auto-grants only the exact %s one-time schema after its reply is claimed', async kind => {
    nextRuntime = { prompt: (request, native) => {
      const decision = kind === 'command' ? permission() : mcpPermission();
      const call = decision.params!.toolCall as Record<string, unknown>;
      native.observed.once('reply', () => {
        queueMicrotask(() => {
          native.update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'in_progress' });
      native.update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: 'completed',
        ...(kind === 'command' ? { rawOutput: { exit_code: 0 } } : {}) });
          native.text('authorized result'); native.finish(request);
        });
      });
      native.update(call); native.write(decision);
    } };
    expect(await shots.run(['tool-enabled work'], options({ mcpServers: mcp }))).toEqual(['authorized result']);
    expect(fixtures[0].replies).toHaveLength(1);
    expect(fixtures[0].replies[0].result).toEqual({ outcome: { outcome: 'selected', optionId: 'allow' } });
    expect(prompts(fixtures[0])).toHaveLength(1); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test.each(['question', 'unknown MCP', 'mismatched command', 'persistent grant', 'unknown RPC'])('%s fails closed without a fabricated answer, second prompt or retry', async kind => {
    nextRuntime = { prompt: (_request, native) => {
      const request = kind === 'question' ? question() : kind === 'unknown MCP' ? mcpPermission('mcp_unconfigured_search') : permission();
      if (kind === 'mismatched command') (request.params!.toolCall as Record<string, unknown>).title = 'different command';
      if (kind === 'persistent grant') request.params!.options = [
        { optionId: 'allow', name: 'Allow', kind: 'allow_always' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
      ];
      if (kind === 'unknown RPC') request.method = 'unsupported/interaction';
      if (request.params!.toolCall) native.update(request.params!.toolCall as Record<string, unknown>);
      native.write(request);
    } };
    await expect(shots.run(['unsupported', 'never'], options({ mcpServers: mcp }))).rejects.toThrow();
    expect(start).toHaveBeenCalledTimes(1); expect(prompts(fixtures[0])).toHaveLength(1);
    expect(fixtures[0].replies.some(reply => JSON.stringify(reply.result).includes('"selected"'))).toBe(false);
    expect(fixtures[0].runtime.isClosed).toBe(true); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test.each(['failed tool', 'empty output', 'whitespace output', 'native error', 'incomplete terminal'])('%s rejects the whole sequence, including earlier successful output', async kind => {
    let ordinal = 0;
    nextRuntime = { prompt: (request, native) => {
      if (++ordinal === 1) { native.text('first private output'); native.finish(request); return; }
      if (kind === 'failed tool') native.tool('failed');
      else if (kind === 'native error') { native.fail(request, 'PRIVATE account failure'); return; }
      else if (kind === 'whitespace output') native.text(' \n\t');
      else if (kind === 'incomplete terminal') { native.text('partial'); native.respond(request, { stopReason: 'max_tokens' }); return; }
      native.finish(request);
    } };
    const result = outcome(shots.run(['first', 'failing second', 'never'], options())); await result.done;
    expect(result.state.error).toBeInstanceOf(Error); expect(result.state.outputs).toBeUndefined();
    expect(result.state.error!.message).not.toContain('PRIVATE');
    expect(start).toHaveBeenCalledTimes(1); expect(prompts(fixtures[0])).toHaveLength(2);
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    nextRuntime = {};
    expect(await shots.run(['explicit new job'], options())).toEqual(['SYNTHETIC_ANSWER']);
    expect(start).toHaveBeenCalledTimes(2);
  });

  test('ordinary registered startup failure drains without globally poisoning an explicit later job', async () => {
    start.mockImplementationOnce(async (candidate, _signal, own) => {
      const native = chatRuntime(candidate); fixtures.push(native); own(native.runtime); throw new Error('PRIVATE startup error');
    });
    await expect(shots.run(['failed startup'], options())).rejects.toThrow();
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1); expect(fixtures[0].requests).toEqual([]);
    expect(await shots.run(['fresh'], options())).toEqual(['SYNTHETIC_ANSWER']);
    expect(start).toHaveBeenCalledTimes(2);
  });
});

describe('Antigravity processor cancellation and one job deadline', () => {
  test('cancels pending resolution without launching, and its late result cannot cancel a replacement', async () => {
    const resolving = deferred(), candidate = deferred<ReturnType<typeof chatCandidate>>();
    resolver.mockImplementationOnce(async () => { resolving.resolve(); return candidate.promise; });
    const old = new AbortController(); const previous = outcome(shots.run(['old'], options({ abortSignal: old.signal })));
    await resolving.promise; old.abort(); await previous.done;
    expect(previous.state.error!.message).toMatch(/cancel/i); expect(start).not.toHaveBeenCalled();
    nextRuntime = { hold: ['session/prompt'] };
    const current = outcome(shots.run(['current'], options())); await nextTick();
    const native = fixtures[0]; const request = await native.waitForRequest('session/prompt');
    candidate.resolve(chatCandidate()); await nextTick();
    expect(native.runtime.isClosed).toBe(false); expect(native.stop).not.toHaveBeenCalled();
    native.text('current output'); native.finish(request); await current.done;
    expect(current.state.outputs).toEqual(['current output']); expect(start).toHaveBeenCalledTimes(1);
  });

  test.each(['early', 'late'])('cancellation owns %s startup registration until factory completion and checked close', async registration => {
    const started = deferred(), ready = deferred(), closeGate = deferred(); let native!: ChatRuntimeFixture; let signal!: AbortSignal;
    start.mockImplementationOnce(async (candidate, selected, own) => {
      signal = selected; native = chatRuntime(candidate, { closeGate: closeGate.promise }); fixtures.push(native);
      if (registration === 'early') own(native.runtime);
      started.resolve(); await ready.promise;
      if (registration === 'late') own(native.runtime);
      return native.runtime;
    });
    const controller = new AbortController(); const result = outcome(shots.run(['never'], options({ abortSignal: controller.signal })));
    try {
      await started.promise; controller.abort(); await nextTick();
      expect(signal.aborted).toBe(true); expect(result.state.settled).toBe(false);
      if (registration === 'early') { await native.cleanupStarted; expect(native.stop).toHaveBeenCalledTimes(1); }
      ready.resolve(); await native.cleanupStarted; await nextTick();
      expect(result.state.settled).toBe(false); expect(native.requests).toEqual([]);
      closeGate.resolve(); await result.done;
      expect(result.state.error!.message).toMatch(/cancel/i); expect(native.stop).toHaveBeenCalledTimes(1);
    } finally { ready.resolve(); closeGate.resolve(); await result.done; }
  });

  test.each(['preparation', 'configuration', 'active tool'])('cancellation during %s closes immediately and awaits cleanup before rejecting', async phase => {
    const closeGate = deferred(), controller = new AbortController();
    const method = phase === 'preparation' ? 'session/new' : phase === 'configuration' ? 'session/set_config_option' : 'session/prompt';
    nextRuntime = { closeGate: closeGate.promise, hold: phase === 'active tool' ? [] : [method],
      ...(phase === 'active tool' ? { prompt: (_request: AntigravityRpcMessage, native: ChatRuntimeFixture) => native.tool() } : {}) };
    const result = outcome(shots.run(['cancelled', 'never'], options({ abortSignal: controller.signal })));
    try {
      await nextTick(); const native = fixtures[0]; await native.waitForRequest(method); await nextTick();
      controller.abort(); await native.cleanupStarted; await nextTick();
      expect(native.runtime.isClosed).toBe(true); expect(result.state.settled).toBe(false);
      expect(prompts(native)).toHaveLength(phase === 'active tool' ? 1 : 0);
      closeGate.resolve(); await result.done;
      expect(result.state.error!.message).toMatch(/cancel/i); expect(result.state.outputs).toBeUndefined();
      expect(native.stop).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(1);
    } finally { closeGate.resolve(); await result.done; }
  });

  test('cancellation after final output still owns the job until its final reset drains', async () => {
    const closeGate = deferred(), controller = new AbortController(); nextRuntime = { closeGate: closeGate.promise };
    const result = outcome(shots.run(['completed native output'], options({ abortSignal: controller.signal })));
    try {
      await nextTick(); const native = fixtures[0]; await native.cleanupStarted;
      expect(prompts(native)).toHaveLength(1); expect(result.state.settled).toBe(false);
      controller.abort(); closeGate.resolve(); await result.done;
      expect(result.state.error).toBeInstanceOf(Error);
      expect(result.state.error?.message || '').toMatch(/cancel/i); expect(result.state.outputs).toBeUndefined();
      expect(native.stop).toHaveBeenCalledTimes(1);
    } finally { closeGate.resolve(); await result.done; }
  });

  test('cancellation at the synchronous turn handoff sends no next prompt or partial outputs', async () => {
    const controller = new AbortController();
    start.mockImplementationOnce(async (candidate, _signal, own) => {
      const native = chatRuntime(candidate); fixtures.push(native); own(native.runtime);
      const activate = native.runtime.activate.bind(native.runtime);
      jest.spyOn(native.runtime, 'activate').mockImplementation(observer => {
        const remove = activate(observer); return () => { remove(); controller.abort(); };
      });
      return native.runtime;
    });
    const result = outcome(shots.run(['first', 'never'], options({ abortSignal: controller.signal }))); await result.done;
    expect(result.state.error!.message).toMatch(/cancel/i); expect(result.state.outputs).toBeUndefined();
    expect(prompts(fixtures[0])).toHaveLength(1); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test('removes a finished job signal listener so stale cancellation cannot touch new native ownership', async () => {
    const controller = new AbortController(); const add = jest.spyOn(controller.signal, 'addEventListener');
    const remove = jest.spyOn(controller.signal, 'removeEventListener');
    expect(await shots.run(['old'], options({ abortSignal: controller.signal }))).toEqual(['SYNTHETIC_ANSWER']);
    const handler = add.mock.calls.find(([type]) => type === 'abort')![1];
    expect(remove).toHaveBeenCalledWith('abort', handler);
    nextRuntime = { hold: ['session/prompt'] };
    const result = outcome(shots.run(['new'], options())); await nextTick();
    const native = fixtures[1]; const request = await native.waitForRequest('session/prompt');
    controller.abort(); await nextTick();
    expect(native.stop).not.toHaveBeenCalled(); expect(native.runtime.isClosed).toBe(false);
    native.text('new output'); native.finish(request); await result.done;
    expect(result.state.outputs).toEqual(['new output']); expect(start).toHaveBeenCalledTimes(2);
  });

  test('the admission deadline includes unresolved passive runtime resolution', async () => {
    jest.useFakeTimers(); const candidate = deferred<ReturnType<typeof chatCandidate>>();
    resolver.mockReturnValueOnce(candidate.promise);
    const result = outcome(shots.run(['never'], options({ timeoutMs: 20 })));
    await flush(); await jest.advanceTimersByTimeAsync(20); await result.done;
    expect(result.state.error!.message).toMatch(/timed out/i); expect(start).not.toHaveBeenCalled();
    candidate.resolve(chatCandidate()); await flush(); expect(start).not.toHaveBeenCalled();
  });

  test('startup, preparation, configuration and all sequential prompts share a single admission deadline', async () => {
    jest.useFakeTimers(); const ready = deferred(); let native!: ChatRuntimeFixture;
    start.mockImplementationOnce(async (candidate, _signal, own) => {
      native = chatRuntime(candidate, { hold: ['session/new', 'session/set_config_option', 'session/prompt'] });
      fixtures.push(native); own(native.runtime); await ready.promise; return native.runtime;
    });
    const result = outcome(shots.run(['first', 'second', 'never'], options({ timeoutMs: 100 })));
    try {
      await flush(); await jest.advanceTimersByTimeAsync(30); ready.resolve(); await flush();
      const prepare = await native.waitForRequest('session/new');
      await jest.advanceTimersByTimeAsync(20); native.respond(prepare, { sessionId: 'native-session', configOptions: native.config() }); await flush();
      const configure = await native.waitForRequest('session/set_config_option');
      await jest.advanceTimersByTimeAsync(20);
      native.respond(configure, { configOptions: native.config().map(option => option.id === 'thought_level' ? { ...option, currentValue: 'low' } : option) });
      await flush(); const first = await native.waitForRequest('session/prompt');
      await jest.advanceTimersByTimeAsync(20); native.text('first output'); native.finish(first); await flush();
      await native.waitForRequest('session/prompt', 2);
      await jest.advanceTimersByTimeAsync(9); expect(result.state.settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1); await result.done;
      expect(result.state.error!.message).toMatch(/timed out/i); expect(result.state.outputs).toBeUndefined();
      expect(prompts(native)).toHaveLength(2); expect(native.stop).toHaveBeenCalledTimes(1); expect(start).toHaveBeenCalledTimes(1);
    } finally { ready.resolve(); await shots.shutdown().catch(() => {}); await result.done; }
  });
});

describe('Antigravity processor shutdown and global cleanup admission', () => {
  test('shutdown during final cleanup cannot publish already-buffered successful output', async () => {
    const closeGate = deferred(); nextRuntime = { closeGate: closeGate.promise };
    const result = outcome(shots.run(['completed native output'], options())); await nextTick();
    await fixtures[0].cleanupStarted; const shutdown = shots.shutdown();
    try {
      await nextTick(); expect(result.state.settled).toBe(false);
      await expect(shots.run(['blocked during final drain'], options())).rejects.toThrow(/admission|closed|shutdown/i);
      closeGate.resolve(); await shutdown; await result.done;
      expect(result.state.error).toBeInstanceOf(Error);
      expect(result.state.error?.message || '').toMatch(/shutdown/i); expect(result.state.outputs).toBeUndefined();
      expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    } finally { closeGate.resolve(); await shutdown; await result.done; }
  });

  test('successful output stays pending until the native close gate drains', async () => {
    const closeGate = deferred(); nextRuntime = { closeGate: closeGate.promise };
    const result = outcome(shots.run(['success'], options()));
    try {
      await nextTick(); const native = fixtures[0]; await native.cleanupStarted; await nextTick();
      expect(result.state.settled).toBe(false); expect(native.stop).toHaveBeenCalledTimes(1);
      closeGate.resolve(); await result.done; expect(result.state.outputs).toEqual(['SYNTHETIC_ANSWER']);
    } finally { closeGate.resolve(); await result.done; }
  });

  test('shutdown before the startup microtask cancels without any discovery or launch', async () => {
    const result = outcome(shots.run(['never'], options())); await shots.shutdown(); await result.done;
    expect(result.state.error!.message).toMatch(/shutdown/i); expect(resolver).not.toHaveBeenCalled(); expect(start).not.toHaveBeenCalled();
    expect(await shots.run(['fresh'], options())).toEqual(['SYNTHETIC_ANSWER']);
  });

  test('shutdown during unresolved discovery cancels its job and ignores late discovery after reusable reopening', async () => {
    const resolving = deferred(), candidate = deferred<ReturnType<typeof chatCandidate>>();
    resolver.mockImplementationOnce(async () => { resolving.resolve(); return candidate.promise; });
    const result = outcome(shots.run(['never'], options())); await resolving.promise;
    await shots.shutdown(); await result.done; expect(result.state.error!.message).toMatch(/shutdown/i);
    expect(await shots.run(['new'], options())).toEqual(['SYNTHETIC_ANSWER']);
    candidate.resolve(chatCandidate()); await nextTick(); expect(start).toHaveBeenCalledTimes(1);
  });

  test.each(['early', 'late'])('shutdown drains %s startup ownership and blocks new jobs until the whole drain completes', async registration => {
    const started = deferred(), ready = deferred(), closeGate = deferred(); let native!: ChatRuntimeFixture; let signal!: AbortSignal;
    start.mockImplementationOnce(async (candidate, selected, own) => {
      signal = selected; native = chatRuntime(candidate, { closeGate: closeGate.promise }); fixtures.push(native);
      if (registration === 'early') own(native.runtime);
      started.resolve(); await ready.promise;
      if (registration === 'late') own(native.runtime);
      return native.runtime;
    });
    const result = outcome(shots.run(['never'], options())); await started.promise;
    const shutdown = shots.shutdown(); let drained = false; void shutdown.then(() => { drained = true; });
    try {
      expect(shots.shutdown()).toBe(shutdown);
      await expect(shots.run(['blocked'], options())).rejects.toThrow(/admission|closed|shutdown/i);
      expect(signal.aborted).toBe(true); ready.resolve(); await native.cleanupStarted; await nextTick();
      expect(drained).toBe(false); expect(result.state.settled).toBe(false); expect(native.requests).toEqual([]);
      expect(start).toHaveBeenCalledTimes(1);
      closeGate.resolve(); await shutdown; await result.done;
      expect(result.state.error!.message).toMatch(/shutdown/i);
      expect(await shots.run(['fresh'], options())).toEqual(['SYNTHETIC_ANSWER']);
      expect(start).toHaveBeenCalledTimes(2);
    } finally { ready.resolve(); closeGate.resolve(); await shutdown; await result.done; }
  });

  test('permanent shutdown upgrades an active reusable drain and never reopens, including empty runs', async () => {
    const closeGate = deferred(); nextRuntime = { closeGate: closeGate.promise, hold: ['session/prompt'] };
    const result = outcome(shots.run(['active'], options())); await nextTick();
    await fixtures[0].waitForRequest('session/prompt'); const shutdown = shots.shutdown();
    try {
      expect(shots.shutdown(true)).toBe(shutdown); await fixtures[0].cleanupStarted;
      closeGate.resolve(); await shutdown; await result.done;
      await expect(shots.run(['never'], options())).rejects.toThrow(/admission|closed/i);
      await expect(shots.run([], options())).rejects.toThrow(/admission|closed/i);
      expect(start).toHaveBeenCalledTimes(1); expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
    } finally { closeGate.resolve(); await shutdown; await result.done; }
  });

  test('cleanup rejection globally blocks unique processor IDs and shutdown rather than retrying failed cleanup', async () => {
    const closeGate = deferred(); nextRuntime = { closeGate: closeGate.promise };
    const result = outcome(shots.run(['native success with failed cleanup'], options())); await nextTick();
    await fixtures[0].cleanupStarted; closeGate.reject(new Error('PRIVATE cleanup diagnostic')); await result.done;
    expect(result.state.error!.message).toMatch(/cleanup failed/i); expect(result.state.outputs).toBeUndefined();
    expect(result.state.error!.message).not.toContain('PRIVATE');
    const resolved = resolver.mock.calls.length;
    for (const sequence of [['different unique job'], []]) {
      await expect(shots.run(sequence, options())).rejects.toThrow(/admission|closed|cleanup/i);
    }
    await expect(shots.shutdown()).rejects.toThrow(/cleanup/i);
    await expect(shots.run(['still blocked'], options())).rejects.toThrow(/admission|closed|cleanup/i);
    expect(start).toHaveBeenCalledTimes(1); expect(resolver).toHaveBeenCalledTimes(resolved);
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });

  test('one failed cleanup cannot make shutdown return before another active processor has drained', async () => {
    const failedGate = deferred(), heldGate = deferred();
    nextRuntime = { closeGate: failedGate.promise, hold: ['session/prompt'] };
    const first = outcome(shots.run(['first active'], options())); await nextTick(); await fixtures[0].waitForRequest('session/prompt');
    nextRuntime = { closeGate: heldGate.promise, hold: ['session/prompt'] };
    const second = outcome(shots.run(['second active'], options())); await nextTick(); await fixtures[1].waitForRequest('session/prompt');
    const shutdown = shots.shutdown(); let ended = false; const observed = shutdown.then(() => { ended = true; }, () => { ended = true; });
    try {
      await Promise.all(fixtures.map(native => native.cleanupStarted)); failedGate.reject(new Error('PRIVATE cleanup failure'));
      await first.done; await nextTick();
      expect(first.state.error!.message).toMatch(/cleanup/i); expect(ended).toBe(false); expect(second.state.settled).toBe(false);
      await expect(shots.run(['cannot evade failed owner'], options())).rejects.toThrow(/admission|closed|cleanup/i);
      heldGate.resolve(); await observed; await second.done;
      await expect(shutdown).rejects.toThrow(/cleanup/i);
      expect(second.state.error!.message).toMatch(/shutdown/i); expect(start).toHaveBeenCalledTimes(2);
      expect(fixtures.every(native => native.stop.mock.calls.length === 1)).toBe(true);
    } finally { failedGate.resolve(); heldGate.resolve(); await observed; await Promise.all([first.done, second.done]); }
  });

  test('processor cleanup failure latches shared admission and mid-discovery or sequential jobs stop on external admission failure', async () => {
    const shared = new AntigravityAdmission();
    const sharedSessions = new AntigravitySessions(start, shared);
    const sharedShots = new AntigravityShots(sharedSessions, '/synthetic', shared);
    const resolving = deferred(), releaseCandidate = deferred<ReturnType<typeof chatCandidate>>();
    resolver.mockImplementationOnce(async () => { resolving.resolve(); return releaseCandidate.promise; });
    const pending = outcome(sharedShots.run(['blocked mid-discovery'], options()));
    await resolving.promise;
    shared.fail();
    releaseCandidate.resolve(chatCandidate());
    await pending.done;
    expect(pending.state.error).toBeInstanceOf(BackendCleanupError);
    expect(start).not.toHaveBeenCalled();
    await expect(sharedShots.shutdown()).rejects.toThrow(/cleanup/i);

    const seqAdmission = new AntigravityAdmission();
    const seqSessions = new AntigravitySessions(start, seqAdmission);
    const seqShots = new AntigravityShots(seqSessions, '/synthetic', seqAdmission);
    nextRuntime = { prompt: (request, native) => {
      native.text('first-ok'); native.finish(request); seqAdmission.fail();
    } };
    const seq = outcome(seqShots.run(['first prompt', 'second blocked prompt'], options()));
    await seq.done;
    expect(seq.state.error).toBeInstanceOf(BackendCleanupError);
    expect(prompts(fixtures[0])).toHaveLength(1);
    expect(fixtures[0].stop).toHaveBeenCalledTimes(1);
  });
});
