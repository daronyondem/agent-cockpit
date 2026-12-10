import { probeAntigravityReadEvents } from '../scripts/antigravityEventProbe';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage } from '../src/types';
import { AntigravityAcpClient as NativeClient } from '../src/services/backends/antigravityProtocol';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';

function fixture(kind = 'success') {
  let listener!: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void;
  const unsubscribe = jest.fn(); const reject = jest.fn();
  const request = jest.fn(async () => {
    const update = (value: object) => listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'synthetic', update: value } });
    update({ sessionUpdate: 'available_commands_update' });
    if (kind === 'foreign') listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'another', update: { sessionUpdate: 'usage_update' } } });
    if (kind === 'metadata-flood') for (let index = 0; index < 1001; index++) update({ sessionUpdate: 'usage_update' });
    if (kind === 'permission') listener({ jsonrpc: '2.0', id: 0, method: 'session/request_permission' }, { id: 0, reject, respond: jest.fn() });
    if (kind !== 'no-tool') {
      update({ sessionUpdate: 'tool_call', toolCallId: 'read-native', title: 'File fixture-native.txt', kind: kind === 'unexpected-tool' ? 'execute' : 'read', status: 'in_progress' });
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'read-native', status: kind === 'failed-tool' ? 'failed' : 'completed' });
    }
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: kind === 'wrong-text' ? 'wrong' : 'AGY_READ_SYNTHETIC' } });
    return { stopReason: kind === 'cancelled' ? 'cancelled' : 'end_turn' };
  });
  const native = { request, isClosed: false, subscribe: (selected: typeof listener) => { listener = selected; return unsubscribe; } } as unknown as AntigravityAcpClient;
  return { native, unsubscribe, request, reject, late: (message: AntigravityRpcMessage) => listener(message) };
}

test('synthetic read acceptance requires owned real tool outcome and exact mapped answer', async () => {
  const value = fixture(); const result = await probeAntigravityReadEvents(value.native, 'synthetic', 'AGY_READ_SYNTHETIC');
  expect(result.report.decoderVerified).toBe(true); expect(result.report.mappedEventKinds).toEqual(['tool_activity', 'tool_outcomes', 'text', 'result', 'done']);
  expect(value.request).toHaveBeenCalledTimes(1); expect(value.unsubscribe).not.toHaveBeenCalled();
  result.stopObserving(); expect(value.unsubscribe).toHaveBeenCalledTimes(1);
});

test.each(['tool_call', 'unknown', 'agent_message_chunk'])('completed probe retains late %s rejection until caller disposes', async kind => {
  const value = fixture(); const result = await probeAntigravityReadEvents(value.native, 'synthetic', 'AGY_READ_SYNTHETIC');
  expect(() => value.late({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'synthetic', update: { sessionUpdate: kind } } })).toThrow('late turn activity');
  result.stopObserving();
});

test.each(['no-tool', 'failed-tool', 'wrong-text', 'cancelled', 'permission', 'foreign', 'metadata-flood', 'unexpected-tool'])('unusable required tool run is not an acceptance pass (%s)', async kind => {
  const value = fixture(kind); await expect(probeAntigravityReadEvents(value.native, 'synthetic', 'AGY_READ_SYNTHETIC')).rejects.toThrow();
  expect(value.request).toHaveBeenCalledTimes(1); expect(value.unsubscribe).toHaveBeenCalledTimes(1);
  if (kind === 'permission') expect(value.reject).toHaveBeenCalledTimes(1);
});

test('real transport same-burst post-result tool cannot pass decoder acceptance', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const native = new NativeClient(child as unknown as ChildProcess, async () => {});
  const update = (value: object) => JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'synthetic', update: value } }) + '\n';
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString());
    queueMicrotask(() => child.stdout.write(
      update({ sessionUpdate: 'tool_call', toolCallId: 'first', kind: 'read', status: 'completed' })
      + update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'AGY_READ_SYNTHETIC' } })
      + JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn' } }) + '\n'
      + update({ sessionUpdate: 'tool_call', toolCallId: 'late', kind: 'read', status: 'completed' })));
  });
  await expect(probeAntigravityReadEvents(native, 'synthetic', 'AGY_READ_SYNTHETIC')).rejects.toThrow('transport retired');
  await native.close();
});
