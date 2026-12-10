import { AntigravityTurn } from '../src/services/backends/antigravityTurn';
import type { StreamEvent } from '../src/types';
import { chatRuntime, collect, deferred, nextTick, permission, question, type ChatRuntimeFixture } from './fixtures/antigravity/chatRuntime';

const fixtures: ChatRuntimeFixture[] = [];
const fixture = (options: Parameters<typeof chatRuntime>[1] = {}) => {
  const value = chatRuntime(undefined, options); fixtures.push(value); return value;
};
afterEach(async () => {
  await Promise.allSettled(fixtures.splice(0).map(value => value.runtime.close()));
  jest.useRealTimers();
});

async function prepared(options: Parameters<typeof chatRuntime>[1] = {}) {
  const value = fixture(options); await value.runtime.prepare({}); return value;
}

function start(value: ChatRuntimeFixture, options: ConstructorParameters<typeof AntigravityTurn>[1] = { text: 'synthetic prompt' }) {
  const turn = new AntigravityTurn(value.runtime, options), events: StreamEvent[] = [];
  const ended = (async () => { for await (const event of turn.stream()) events.push(event); return events; })();
  return { turn, events, ended };
}

describe('Antigravity owned turn over the actual ACP transport', () => {
  test('text, thinking, native read output and turn-local usage remain distinct', async () => {
    const value = await prepared({ prompt: (request, native) => {
      native.text('synthetic thought', true); native.text('before tool'); native.tool(); native.tool('completed');
      native.text('after tool'); native.update({ sessionUpdate: 'usage_update', used: 20, size: 100 }); native.finish(request);
    } });
    const turn = new AntigravityTurn(value.runtime, { text: 'literal /not-a-command', model: 'native-model', effort: 'low' });
    const events = await collect(turn.stream());
    expect(events.map(event => event.type)).toEqual(['thinking', 'text', 'turn_boundary', 'tool_activity', 'tool_outcomes', 'text', 'result', 'usage', 'done']);
    expect(events.find(event => event.type === 'result')).toEqual({ type: 'result', content: 'after tool' });
    const activity = events.find(event => event.type === 'tool_activity')!;
    expect(events.find(event => event.type === 'tool_outcomes')).toMatchObject({ outcomes: [{ toolUseId: activity.id, isError: false }] });
    expect(events.find(event => event.type === 'usage')).toMatchObject({ model: 'native-model', usage: {
      inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2, costUsd: 0, costSource: 'none', contextUsagePercentage: 20,
    } });
    expect(value.requests.map(request => request.method)).toEqual(['session/new', 'session/set_config_option', 'session/prompt']);
    expect(value.requests.at(-1)?.params).toEqual({ sessionId: 'native-session', prompt: [{ type: 'text', text: 'literal /not-a-command' }] });
    expect(value.runtime.isClosed).toBe(false);
    expect(events.some(event => ['artifact', 'goal', 'agent_activity'].includes(event.type))).toBe(false);
  });

  test('successful completion returns ownership to an idle guard, not an unobserved native client', async () => {
    const value = await prepared();
    await collect(new AntigravityTurn(value.runtime, { text: 'first' }).stream());
    value.update({ sessionUpdate: 'usage_update', used: 1, size: 10 }); expect(value.runtime.isClosed).toBe(false);
    value.text('unsolicited late native prose');
    await value.runtime.close();
    expect(value.runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test('explicit effort changes and omission restore native defaults on the same session', async () => {
    const value = await prepared();
    await collect(new AntigravityTurn(value.runtime, { text: 'low', effort: 'low' }).stream());
    await collect(new AntigravityTurn(value.runtime, { text: 'default' }).stream());
    expect(value.requests.filter(request => request.method === 'session/set_config_option').map(request => request.params?.value)).toEqual(['low', 'high']);
    expect(value.requests.filter(request => request.method === 'session/new')).toHaveLength(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(2);
  });

  test.each([{ model: 'missing-model' }, { effort: 'max' as const }])('unavailable selection %j fails before any prompt and retires ownership', async selection => {
    const value = await prepared();
    const events = await collect(new AntigravityTurn(value.runtime, { text: 'must not submit', ...selection }).stream());
    expect(events.map(event => event.type)).toEqual(['error', 'done']);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toEqual([]);
    expect(value.runtime.isClosed).toBe(true); expect(value.stop).toHaveBeenCalledTimes(1);
  });

  test.each(['before-config', 'during-config'])('Stop %s waits for owned cleanup and cannot submit a prompt', async when => {
    const gate = deferred();
    const value = await prepared({ closeGate: gate.promise, hold: ['session/set_config_option'] });
    const turn = new AntigravityTurn(value.runtime, { text: 'must not start', effort: 'low' });
    let reading: Promise<StreamEvent[]> | undefined;
    try {
      if (when === 'during-config') { reading = collect(turn.stream()); await value.waitForRequest('session/set_config_option'); }
      const abort = turn.abort();
      await value.cleanupStarted;
      reading ||= collect(turn.stream());
      let ended = false; void reading.then(() => { ended = true; });
      await nextTick(); expect(ended).toBe(false);
      expect(value.requests.filter(request => request.method === 'session/prompt')).toEqual([]);
      gate.resolve(); await abort;
      expect((await reading).map(event => event.type)).toEqual(['error', 'done']);
      expect(value.stop).toHaveBeenCalledTimes(1);
    } finally { gate.resolve(); await reading; }
  });

  test('Stop during native tool work settles cancelled tools only after cleanup, without positive usage or result', async () => {
    const gate = deferred();
    const value = await prepared({ closeGate: gate.promise, prompt: (_request, native) => { native.tool(); } });
    const running = start(value);
    try {
      await value.waitForRequest('session/prompt'); await nextTick();
      expect(running.events.some(event => event.type === 'tool_activity')).toBe(true);
      const abort = running.turn.abort(); await value.cleanupStarted; await nextTick();
      expect(running.events.some(event => event.type === 'done')).toBe(false);
      gate.resolve(); await abort;
      const events = await running.ended;
      expect(events.find(event => event.type === 'tool_outcomes')).toMatchObject({ outcomes: [{ status: 'cancelled', outcome: 'cancelled' }] });
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
      expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    } finally { gate.resolve(); await running.ended; }
  });

  test('Stop while successful native terminals are buffered waits for cleanup and suppresses undelivered success', async () => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise });
    const turn = new AntigravityTurn(value.runtime, { text: 'buffered response' }), stream = turn.stream();
    expect((await stream.next()).value).toMatchObject({ type: 'text' });
    await nextTick();
    const abort = turn.abort(); await value.cleanupStarted;
    const rest = collect(stream); let ended = false; void rest.then(() => { ended = true; });
    try {
      await nextTick(); expect(ended).toBe(false);
      gate.resolve(); await abort;
      const events = await rest;
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
      expect(events.some(event => event.type === 'error' && event.source === 'abort')).toBe(true);
      expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
    } finally { gate.resolve(); await rest; await abort; }
  });

  test.each(['end_turn', 'cancelled'])('pending tool at native %s settles only after cleanup without dropping its terminal outcome', async stopReason => {
    const gate = deferred(), value = await prepared({ closeGate: gate.promise, prompt: (request, native) => {
      native.tool(); native.respond(request, { stopReason });
    } });
    const running = start(value);
    try {
      await value.cleanupStarted; await nextTick();
      expect(running.events.some(event => event.type === 'tool_activity')).toBe(true);
      expect(running.events.some(event => event.type === 'tool_outcomes' || event.type === 'done')).toBe(false);
      gate.resolve(); const events = await running.ended;
      const activity = events.find(event => event.type === 'tool_activity')!;
      expect(events.filter(event => event.type === 'tool_outcomes')).toEqual([{ type: 'tool_outcomes', outcomes: [
        expect.objectContaining({ toolUseId: activity.id, isError: true, outcome: stopReason === 'cancelled' ? 'cancelled' : 'interrupted' }),
      ] }]);
      expect(events.filter(event => event.type === 'done')).toHaveLength(1);
      expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    } finally { gate.resolve(); await running.ended; }
  });

  test.each(['foreign-session', 'unknown-update', 'malformed-frame', 'config-drift', 'late-text', 'pending-tool', 'bad-stop'])('native %s cannot publish successful terminal output or trigger retry', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      if (kind === 'foreign-session') native.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'private foreign' } }, 'foreign');
      if (kind === 'unknown-update') native.update({ sessionUpdate: 'unverified' });
      if (kind === 'malformed-frame') native.child.stdout.write('{invalid native JSON}\n');
      if (kind === 'config-drift') native.update({ sessionUpdate: 'config_option_update', configOptions: native.config().map(option =>
        option.id === 'thought_level' ? { ...option, currentValue: 'low' } : option) });
      if (kind === 'late-text') native.write({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn' } },
        { jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late private text' },
        } } });
      if (kind === 'pending-tool') { native.tool(); native.finish(request); }
      if (kind === 'bad-stop') native.respond(request, { stopReason: 'max_tokens' });
    } });
    const events = await collect(new AntigravityTurn(value.runtime, { text: 'once' }).stream());
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(events.some(event => event.type === 'error')).toBe(true);
    expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(JSON.stringify(events)).not.toContain('private');
    expect(value.stop).toHaveBeenCalledTimes(1);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test.each(['question', 'permission'])('rendered %s requires its opaque generation, exact choice and one reply', async kind => {
    const value = await prepared({ prompt: (_request, native) => native.write(kind === 'question' ? question() : permission()) });
    const running = start(value);
    await value.waitForRequest('session/prompt'); await nextTick();
    const card = running.events.find((event): event is Extract<StreamEvent, { type: 'tool_activity' }> => event.type === 'tool_activity' && Boolean(event.isQuestion))!;
    expect(card).toMatchObject({ decisionBound: true });
    const answer = kind === 'question' ? 'Square' : 'Deny';
    expect(card.id).not.toBe(kind === 'question' ? 'native-question' : 'native-permission');
    expect(running.turn.input(answer, 'native-question')).toBe(false);
    expect(running.turn.input(answer.toLowerCase(), card.id!)).toBe(false);
    expect(running.turn.input(answer, card.id!)).toBe(true);
    expect(running.turn.input(answer, card.id!)).toBe(false);
    expect(value.replies).toHaveLength(1);
    expect(value.replies[0].result).toEqual(kind === 'question'
      ? { action: 'accept', content: { q1: '1' } } : { outcome: { outcome: 'selected', optionId: 'deny' } });
    value.text('after explicit answer'); value.finish(await value.waitForRequest('session/prompt'));
    expect((await running.ended).filter(event => event.type === 'done')).toHaveLength(1);
    expect(running.turn.input(answer, card.id!)).toBe(false);
  });

  test.each(['unknown-rpc', 'url-question', 'unadmitted-mcp', 'overlapping-decisions'])('unsupported %s retires the turn without granting or replaying', async kind => {
    const value = await prepared({ prompt: (request, native) => {
      const message = question();
      if (kind === 'unknown-rpc') message.method = 'session/unverified_question';
      if (kind === 'url-question') message.params!.mode = 'url';
      if (kind === 'unadmitted-mcp') {
        Object.assign(message, permission());
        message.params!.toolCall = { sessionUpdate: 'tool_call', toolCallId: 'foreign-mcp', name: 'mcp_foreign_memory_search',
          kind: 'other', status: 'pending', title: 'Run mcp_foreign_memory_search', args: { query: 'synthetic' }, rawInput: { query: 'synthetic' } };
      }
      native.write(message);
      if (kind === 'overlapping-decisions') native.write(permission());
      native.finish(request);
    } });
    const events = await collect(new AntigravityTurn(value.runtime, { text: 'one attempt only' }).stream());
    expect(value.runtime.isClosed).toBe(true);
    expect(events.some(event => event.type === 'error')).toBe(true);
    expect(events.some(event => event.type === 'result' || event.type === 'usage')).toBe(false);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(JSON.stringify(value.replies)).not.toMatch(/"action":"accept"|"optionId":"allow"/);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test('native terminal with an unanswered decision retires the runtime rather than inventing approval', async () => {
    const value = await prepared({ prompt: (request, native) => { native.write(permission()); native.finish(request); } });
    const events = await collect(new AntigravityTurn(value.runtime, { text: 'no default approval' }).stream());
    expect(value.replies).toEqual([]);
    expect(events.some(event => event.type === 'result')).toBe(false);
    expect(events.filter(event => event.type === 'done')).toHaveLength(1);
    expect(value.runtime.isClosed).toBe(true);
  });

  test('cleanup rejection is visible and never converted into successful cancellation', async () => {
    const gate = deferred();
    const value = await prepared({ closeGate: gate.promise, prompt: (request, native) => native.fail(request, 'private native account token') });
    const running = start(value);
    await value.cleanupStarted; gate.reject(new Error('private cleanup failure'));
    const events = await running.ended;
    expect(events).toEqual([{ type: 'error', error: 'Antigravity cleanup failed; new work remains blocked.', source: 'transport' }, { type: 'done' }]);
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });

  test('an hour without native activity closes work, but a pending human decision suspends inactivity', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const value = await prepared({ prompt: (_request, native) => native.write(question()) });
    const running = start(value);
    await value.waitForRequest('session/prompt'); await nextTick();
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(value.runtime.isClosed).toBe(false);
    const card = running.events.find((event): event is Extract<StreamEvent, { type: 'tool_activity' }> => event.type === 'tool_activity' && Boolean(event.isQuestion))!;
    expect(running.turn.input('Circle', card.id!)).toBe(true);
    await jest.advanceTimersByTimeAsync(60 * 60_000);
    expect(value.runtime.isClosed).toBe(true);
    expect((await running.ended).filter(event => event.type === 'done')).toHaveLength(1);
  });

  test('a turn cannot be consumed twice and abandoned consumers retire the native owner', async () => {
    const value = await prepared({ prompt: (_request, native) => native.text('first chunk') });
    const turn = new AntigravityTurn(value.runtime, { text: 'single consumer' });
    const stream = turn.stream(); expect((await stream.next()).value).toMatchObject({ type: 'text' });
    await stream.return(undefined);
    expect(value.runtime.isClosed).toBe(true);
    await expect(turn.stream().next()).rejects.toThrow('already consumed');
    expect(value.requests.filter(request => request.method === 'session/prompt')).toHaveLength(1);
  });
});
