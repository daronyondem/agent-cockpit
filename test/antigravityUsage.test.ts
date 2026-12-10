import { antigravityUsageCounters, AntigravityTurnUsage } from '../src/services/backends/antigravityUsage';
import { AntigravityEventDecoder } from '../src/services/backends/antigravityEvents';

const counts = () => ({ inputTokens: 2340, outputTokens: 1, cachedReadTokens: 6655, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 8996 });
const result = (usage: unknown = counts()) => ({ stopReason: 'end_turn', usage });

test('native ACP cache equation preserves reported separate buckets without subtraction or thought addition', () => {
  expect(antigravityUsageCounters(counts())).toEqual(counts());
  expect(antigravityUsageCounters({ ...counts(), inputTokens: 100, outputTokens: 30, thoughtTokens: 20,
    cachedReadTokens: 50, cachedWriteTokens: 5, totalTokens: 185 })).toMatchObject({ outputTokens: 30, thoughtTokens: 20 });
});

test('observed high-thinking native output already contains thinking tokens', () => {
  const native = { inputTokens: 17465, outputTokens: 1887, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 1842, totalTokens: 19352 };
  const generation = Symbol(); const event = new AntigravityTurnUsage(generation, '1.5.9').complete(result(native), generation)!;
  expect(event.usage.inputTokens + event.usage.outputTokens).toBe(19352); expect(event.usage.outputTokens).toBe(1887);
});

test.each(['invalid', 'cancelled', 'transport'])('usage-enabled decoder %s termination cannot charge a successful contribution', kind => {
  const generation = Symbol(); const decoder = new AntigravityEventDecoder('session', generation, 'turn', { version: '1.5.9' });
  if (kind === 'invalid') expect(() => decoder.decode({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'unknown' } } }, generation)).toThrow();
  const events = kind === 'transport' ? decoder.fail(new Error('private'), generation) : decoder.finish({ ...result(), stopReason: kind === 'cancelled' ? 'cancelled' : 'end_turn' }, generation);
  expect(events.some(event => event.type === 'usage')).toBe(false);
});

test.each([undefined, {}, { ...counts(), inputTokens: undefined }, { ...counts(), inputTokens: -1 },
  { ...counts(), outputTokens: 1.5 }, { ...counts(), thoughtTokens: NaN }, { ...counts(), totalTokens: Infinity },
  { ...counts(), inputTokens: '2340' }, { ...counts(), thoughtTokens: 2 }, { ...counts(), totalTokens: 2341 },
  { ...counts(), inputTokens: Number.MAX_SAFE_INTEGER, totalTokens: Number.MAX_SAFE_INTEGER }])('partial/invalid/overlap-unknown counters stay unavailable (%#)', value => {
  expect(antigravityUsageCounters(value)).toBeNull();
});

test('one generation-owned turn contributes once with context snapshot but no invented cost/credits', () => {
  const generation = Symbol(), usage = new AntigravityTurnUsage(generation, '1.5.9', 'native-model');
  usage.snapshot({ used: 8996, size: 1048576 }, generation);
  const event = usage.complete(result(), generation)!;
  expect(event).toEqual({ type: 'usage', model: 'native-model', usage: { inputTokens: 2340, outputTokens: 1, cacheReadTokens: 6655,
    cacheWriteTokens: 0, costUsd: 0, costSource: 'none', contextUsagePercentage: 8996 / 1048576 * 100 } });
  expect(usage.complete(result(), generation)).toBeNull();
});

test('foreign generation cannot consume finalization or replace latest context', () => {
  const generation = Symbol(), usage = new AntigravityTurnUsage(generation, '1.5.9');
  usage.snapshot({ used: 1, size: 10 }, generation); usage.snapshot({ used: 9, size: 10 }, Symbol());
  expect(usage.complete(result(), Symbol())).toBeNull();
  expect(usage.complete(result(), generation)?.usage.contextUsagePercentage).toBe(10);
});

test.each([{ used: -1, size: 10 }, { used: 20, size: 10 }, { used: 1, size: 0 }, { used: 1.1, size: 10 }, {}])('invalid current context clears stale occupancy, never token totals (%#)', snapshot => {
  const generation = Symbol(), usage = new AntigravityTurnUsage(generation, '1.5.9');
  usage.snapshot({ used: 1, size: 10 }, generation); usage.snapshot(snapshot, generation);
  expect(usage.complete(result(), generation)?.usage.contextUsagePercentage).toBeUndefined();
});

test.each(['1.5.9', '1.5.28', '2.0.0'])('valid semver version %s emits verified turn-local usage', version => {
  const generation = Symbol();
  expect(new AntigravityTurnUsage(generation, version).complete(result(), generation)).not.toBeNull();
});

test.each(['', 'unknown', 'not-semver!'])('malformed version %j never emits usage', version => {
  const generation = Symbol(); expect(new AntigravityTurnUsage(generation, version).complete(result(), generation)).toBeNull();
});

test.each(['cancelled', 'refusal', undefined])('incomplete native stop %s has no success usage contribution', stopReason => {
  const generation = Symbol(), usage = new AntigravityTurnUsage(generation, '1.5.9');
  expect(usage.complete({ stopReason, usage: counts() }, generation)).toBeNull(); expect(usage.complete(result(), generation)).toBeNull();
});

test('two ACP turns are additive contributions, not differences of per-turn counters', () => {
  const first = Symbol(), second = Symbol();
  const a = new AntigravityTurnUsage(first, '1.5.9').complete(result({ inputTokens: 8695, outputTokens: 222,
    cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 8917 }), first)!;
  const b = new AntigravityTurnUsage(second, '1.5.9').complete(result(), second)!;
  expect(a.usage.outputTokens + b.usage.outputTokens).toBe(223);
  expect(a.usage.inputTokens + b.usage.inputTokens + b.usage.cacheReadTokens).toBe(17690);
});

test('decoder charges final usage once, ignores live context as billing and blocks stale history', () => {
  const generation = Symbol(); const decoder = new AntigravityEventDecoder('session', generation, 'turn', { version: '1.5.9', model: 'native' });
  const frame = { jsonrpc: '2.0' as const, method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'usage_update', used: 5, size: 10 } } };
  expect(decoder.decode(frame, generation)).toEqual([]);
  expect(decoder.decode({ ...frame, params: { ...frame.params, update: { ...frame.params.update, used: 9 } } }, generation, true)).toEqual([]);
  const events = decoder.finish(result(), generation); expect(events.map(event => event.type)).toEqual(['result', 'usage', 'done']);
  expect(events[1]).toMatchObject({ usage: { contextUsagePercentage: 50, cacheReadTokens: 6655 } });
  expect(decoder.finish(result(), generation)).toEqual([]);
});

test('decoder failure or pending native tool never finalizes success usage', () => {
  const generation = Symbol(); const decoder = new AntigravityEventDecoder('session', generation, 'turn', { version: '1.5.9' });
  decoder.decode({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call', toolCallId: 'id', status: 'pending' } } }, generation);
  expect(decoder.finish(result(), generation).some(event => event.type === 'usage')).toBe(false);
});

test('genuine zero counters are known zero; unavailable data is not fabricated into zero', () => {
  const generation = Symbol(); expect(new AntigravityTurnUsage(generation, '1.5.9').complete(result({ inputTokens: 0, outputTokens: 0,
    cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 0 }), generation)?.usage.inputTokens).toBe(0);
  expect(new AntigravityTurnUsage(generation, '1.5.9').complete({ stopReason: 'end_turn' }, generation)).toBeNull();
});
