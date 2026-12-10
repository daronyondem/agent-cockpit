import { probeAntigravityUsage, validateAntigravityProbeScopes } from '../scripts/antigravityUsageProbe';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage } from '../src/types';
import { AntigravityAcpClient as NativeClient } from '../src/services/backends/antigravityProtocol';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';

function fixture(kind = 'success') {
  let listener!: (message: AntigravityRpcMessage) => void; let turns = 0;
  const unsubscribe = jest.fn();
  const request = jest.fn(async () => {
    const turn = turns++;
    const update = (value: object) => listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'synthetic', update: value } });
    update({ sessionUpdate: 'usage_update', used: turn ? 8996 : 8917, size: 1048576 });
    update({ sessionUpdate: 'session_info_update' });
    if (kind === 'invalid-context') update({ sessionUpdate: 'usage_update', used: 1.5 });
    if (kind === 'oversized-thought') update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'x'.repeat(65537) } });
    if (kind === 'invalid-thought') update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'image' } });
    if (kind === 'invalid-answer') update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 42 } });
    if (kind === 'flood') for (let index = 0; index < 1001; index++) update({ sessionUpdate: 'usage_update', used: 1, size: 10 });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: kind === 'wrong-answer' ? 'wrong' : turn ? 'OK' : 'synthetic '.repeat(40) } });
    const usage = turn ? { inputTokens: 2340, outputTokens: kind === 'cumulative' ? 223 : 1, cachedReadTokens: 6655, cachedWriteTokens: 0,
      thoughtTokens: 0, totalTokens: kind === 'cumulative' ? 9218 : 8996 }
      : { inputTokens: 8695, outputTokens: 222, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 8917 };
    if (kind === 'partial') delete (usage as Partial<typeof usage>).cachedReadTokens;
    if (kind === 'equation') usage.totalTokens = 1;
    return { stopReason: kind === 'cancelled' ? 'cancelled' : 'end_turn', usage: { ...usage, private: 'secret sentinel' } };
  });
  const native = { request, isClosed: kind === 'closed', subscribe: (value: typeof listener) => { listener = value; return unsubscribe; } } as unknown as AntigravityAcpClient;
  return { native, request, unsubscribe };
}

test('native probe verifies two ACP-local contributions without exporting native prose or extras', async () => {
  const value = fixture(); const report = await probeAntigravityUsage(value.native, 'synthetic');
  expect(report.contributionVerified).toBe(true); expect(report.contributions.map(item => item.total)).toEqual([8917, 8996]);
  expect(report.resumedSessionVerified).toBe(false); expect(report.headlessVerified).toBe(false);
  expect(JSON.stringify(report)).not.toContain('secret sentinel'); expect(value.request).toHaveBeenCalledTimes(2);
  expect(value.unsubscribe).toHaveBeenCalledTimes(1);
});

test.each(['wrong-answer', 'partial', 'equation', 'cancelled', 'closed', 'cumulative', 'oversized-thought', 'invalid-thought', 'invalid-answer', 'flood'])('inconclusive or invalid native usage never becomes verified (%s)', async kind => {
  const value = fixture(kind); await expect(probeAntigravityUsage(value.native, 'synthetic')).rejects.toThrow();
  expect(value.request.mock.calls.length).toBeLessThanOrEqual(2);
});

test('event and usage scopes cannot accidentally share completed-turn observers', () => {
  expect(() => validateAntigravityProbeScopes({ ANTIGRAVITY_EVENT_PROBE: '1', ANTIGRAVITY_USAGE_PROBE: '1' })).toThrow('separate native scopes');
  expect(() => validateAntigravityProbeScopes({ ANTIGRAVITY_CONTINUITY_PROBE: '1', ANTIGRAVITY_USAGE_PROBE: '1' })).toThrow('separate native scopes');
  expect(() => validateAntigravityProbeScopes({ ANTIGRAVITY_MCP_PROBE: '1', ANTIGRAVITY_CONTINUITY_PROBE: '1' })).toThrow('separate native scopes');
});

test('invalid context clears occupancy in both probe report and production contribution', async () => {
  const value = fixture('invalid-context'); const report = await probeAntigravityUsage(value.native, 'synthetic');
  expect(report.turns.every(turn => turn.context === null)).toBe(true); expect(report.contributions.every(value => value.contextPercentage === undefined)).toBe(true);
});

test.each(['late-context', 'late-text'])('real transport synchronous response boundary seals usage (%s)', async kind => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const native = new NativeClient(child as unknown as ChildProcess, async () => {}); let turn = 0;
  const update = (value: object) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'synthetic', update: value } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); const second = turn++ > 0;
    const usage = second ? { inputTokens: 2340, outputTokens: 1, cachedReadTokens: 6655, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 8996 }
      : { inputTokens: 8695, outputTokens: 222, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 0, totalTokens: 8917 };
    queueMicrotask(() => child.stdout.write(update({ sessionUpdate: 'usage_update', used: 1, size: 10 })
      + update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: second ? 'OK' : 'synthetic '.repeat(40) } })
      + JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn', usage } }) + '\n'
      + update(kind === 'late-context' ? { sessionUpdate: 'usage_update', used: 9, size: 10 } : { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late' } })));
  });
  try {
    const pending = probeAntigravityUsage(native, 'synthetic');
    if (kind === 'late-text') await expect(pending).rejects.toThrow();
    else { const report = await pending; expect(report.contributions.every(value => value.contextPercentage === 10)).toBe(true); }
  } finally { await native.close(); }
});
