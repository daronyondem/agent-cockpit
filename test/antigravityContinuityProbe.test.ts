import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';
import { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityContinuityPrompts, probeAntigravityContinuityTurn } from '../scripts/antigravityContinuityProbe';

function fixture(kind = 'success') {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const cleanup = jest.fn(async () => {}), client = new AntigravityAcpClient(child as unknown as ChildProcess, cleanup);
  const requests: Record<string, unknown>[] = [];
  const update = (value: object, sessionId = 'native') => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: value } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); requests.push(request);
    const usage = { inputTokens: 200, outputTokens: 30, cachedReadTokens: 10, cachedWriteTokens: 0, thoughtTokens: 20, totalTokens: 240 };
    queueMicrotask(() => {
      let output = '';
      if (kind === 'tool') output += update({ sessionUpdate: 'tool_call' });
      if (kind === 'flood') for (let index = 0; index < 1001; index++) output += update({ sessionUpdate: 'usage_update' });
      output += update({ sessionUpdate: 'agent_message_chunk', content: kind === 'media' ? { type: 'image' }
        : { type: 'text', text: kind === 'wrong' ? 'wrong' : kind === 'large' ? 'x'.repeat(65537) : 'CODE' } }, kind === 'foreign' ? 'other' : 'native');
      output += JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: kind === 'cancel' ? 'cancelled' : 'end_turn',
        usage: kind === 'usage' ? { ...usage, totalTokens: 1 } : usage } }) + '\n';
      if (kind === 'late') output += update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'CODE' } });
      if (kind === 'late-config') output += update({ sessionUpdate: 'config_option_update', configOptions: [
        { id: 'model', type: 'select', currentValue: 'native-model', options: [{ value: 'native-model', name: 'Native model' }] },
        { id: 'mode', type: 'select', currentValue: 'auto', options: [{ value: 'auto', name: 'Auto' }] },
      ] });
      child.stdout.write(output);
    });
  });
  return { child, cleanup, client, requests, update };
}

test('fresh recall input contains no nonce and never requests filesystem or tool work', () => {
  const prompts = antigravityContinuityPrompts();
  expect(prompts.seed).toContain(prompts.nonce); expect(prompts.recall).not.toContain(prompts.nonce);
  expect(prompts.nonce).toMatch(/^AGY_CONTINUITY_[a-f0-9]{24}$/);
});

test('production decoder and turn-local usage verify exact answer without exporting answer text', async () => {
  const value = fixture();
  try {
    const report = await probeAntigravityContinuityTurn(value.client, 'native', 'recall', 'CODE');
    expect(report).toMatchObject({ exactRecallVerified: true, productionDecoderVerified: true, counters: { totalTokens: 240 } });
    expect(JSON.stringify(report)).not.toContain('CODE'); expect(value.requests).toHaveLength(1);
    value.child.stdout.write(value.update({ sessionUpdate: 'tool_call' }));
    expect(value.client.isClosed).toBe(true);
  } finally { await value.client.close(); }
});

test.each(['tool', 'flood', 'media', 'foreign', 'large', 'wrong', 'cancel', 'usage', 'late', 'late-config'])('inconclusive continuity fails without replay (%s)', async kind => {
  const value = fixture(kind);
  try { await expect(probeAntigravityContinuityTurn(value.client, 'native', 'recall', 'CODE')).rejects.toThrow(); expect(value.requests).toHaveLength(1); }
  finally { await value.client.close(); }
});
