import { probeAntigravityQuestion } from '../scripts/antigravityQuestionProbe';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage } from '../src/types';
import { AntigravityAcpClient as NativeClient } from '../src/services/backends/antigravityProtocol';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';

function fixture() {
  let listener!: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void;
  const reply = { id: '1', respond: jest.fn(() => true), reject: jest.fn(() => true) };
  const native = { isClosed: false, subscribe: (value: typeof listener) => { listener = value; return jest.fn(); }, close: jest.fn(async () => {}),
    request: jest.fn(async (_method, _params, _timeout, seal) => {
      listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call', name: 'ask_question', toolCallId: 'native', status: 'pending' } } });
      listener({ jsonrpc: '2.0', id: '1', method: 'elicitation/create', params: { sessionId: 'session', mode: 'form', toolCallId: 'native', message: 'The agent has a question.',
        requestedSchema: { type: 'object', properties: { q1: { type: 'string', title: 'Choose a synthetic shape', oneOf: [{ const: '1', title: 'Square' }, { const: '2', title: 'Circle' }] },
          q1_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Choose a synthetic shape' } } } } }, reply);
      await Promise.resolve(); listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call_update', name: 'ask_question', toolCallId: 'native', status: 'completed' } } });
      const result = { stopReason: 'end_turn' }; seal(result); return result;
    }) };
  return { native: native as unknown as AntigravityAcpClient, reply, late: (message: AntigravityRpcMessage) => listener(message) };
}
test.each([false, true])('native question action uses distinct elicitation envelope (answer=%s)', async answer => {
  const value = fixture(); const report = await probeAntigravityQuestion(value.native, 'session', answer);
  expect(report.report.nativeQuestionCompleted).toBe(true); expect(report.report.productionQuestionVerified).toBe(answer);
  expect(value.reply.respond).toHaveBeenCalledWith(answer ? { action: 'accept', content: { q1: '1' } } : { action: 'decline' });
  expect(() => value.late({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call' } } })).toThrow();
});

test('same-burst premature terminal response retires unanswered form before its queued accept', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const native = new NativeClient(child as unknown as ChildProcess, async () => {}); const writes: AntigravityRpcMessage[] = [];
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString()); writes.push(request);
    if (request.method !== 'session/prompt') return;
    const frame = (value: object) => JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n';
    queueMicrotask(() => child.stdout.write(frame({ method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call', toolCallId: 'native', name: 'ask_question', status: 'pending' } } })
      + frame({ id: 'form', method: 'elicitation/create', params: { sessionId: 'session', mode: 'form', toolCallId: 'native', message: 'The agent has a question.', requestedSchema: { type: 'object', properties: {
        q1: { type: 'string', title: 'Choose a synthetic shape', oneOf: [{ const: '1', title: 'Square' }, { const: '2', title: 'Circle' }] },
        q1_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Choose a synthetic shape' } } } } })
      + frame({ id: request.id, result: { stopReason: 'end_turn' } })));
  });
  await expect(probeAntigravityQuestion(native, 'session', true)).rejects.toThrow();
  await Promise.resolve(); expect(writes.some(frame => (frame.result as { action?: string })?.action === 'accept')).toBe(false); await native.close();
});
