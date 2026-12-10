import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage, AntigravityReply } from '../src/types';
import { guardAntigravityVerification, verifyAntigravityInference } from '../src/services/backends/antigravityAuthVerification';
import { AntigravityAcpClient as NativeClient } from '../src/services/backends/antigravityProtocol';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { ChildProcess } from 'child_process';

function fixture(kind = 'success') {
  let listener!: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void;
  const unsubscribe = jest.fn(); const close = jest.fn(async () => {});
  const request = jest.fn(async (_method, params) => {
    const prompt = params.prompt[0].text as string;
    const nonce = prompt.match(/AGY_AUTH_[a-f0-9]+/)![0];
    if (kind === 'rpc') throw new Error('private account error');
    const update = (value: Record<string, unknown>, id = 'native-session') => listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: id, update: value } });
    if (kind === 'tool') update({ sessionUpdate: 'tool_call' });
    if (kind === 'thinking') {
      update({ sessionUpdate: 'config_option_update', configOptions: [] });
      update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'synthetic thought' } });
    }
    if (kind === 'unknown') update({ sessionUpdate: 'private_unknown_activity' });
    if (kind === 'permission') listener({ jsonrpc: '2.0', id: 5, method: 'session/request_permission' }, {} as AntigravityReply);
    update({ sessionUpdate: 'agent_message_chunk', content: { type: kind === 'media' ? 'image' : 'text', text: kind === 'mismatch' ? 'wrong' : kind === 'oversized' ? 'x'.repeat(4097) : nonce } }, kind === 'foreign' ? 'another-session' : 'native-session');
    return { stopReason: kind === 'cancelled' ? 'cancelled' : 'end_turn', private: 'account data' };
  });
  const client = { subscribe: (value: typeof listener) => { listener = value; return unsubscribe; }, request, close, isClosed: kind === 'closed' } as unknown as AntigravityAcpClient;
  return { client, request, close, unsubscribe };
}

test('one synthetic nonce turn proves fresh inference without returning native text/account/usage payload', async () => {
  const value = fixture();
  expect(await verifyAntigravityInference(value.client, 'native-session')).toEqual({ exactResponse: true, stopReason: 'end_turn', toolEvents: 0, decisions: 0 });
  expect(value.request).toHaveBeenCalledTimes(1); expect(value.request.mock.calls[0][0]).toBe('session/prompt');
  expect(value.unsubscribe).toHaveBeenCalledTimes(1); expect(value.close).not.toHaveBeenCalled();
});

test('thinking text is not counted as the exact assistant answer', async () => {
  const value = fixture('thinking'); await expect(verifyAntigravityInference(value.client, 'native-session')).resolves.toMatchObject({ exactResponse: true });
});

test.each(['rpc', 'tool', 'unknown', 'permission', 'media', 'mismatch', 'oversized', 'foreign', 'cancelled', 'closed'])('failed check retires ownership with no retry or raw diagnostics (%s)', async kind => {
  const value = fixture(kind); await expect(verifyAntigravityInference(value.client, 'native-session')).rejects.toThrow('Antigravity fresh authentication inference failed');
  expect(value.close).toHaveBeenCalledTimes(1); expect(value.unsubscribe).toHaveBeenCalledTimes(1); expect(value.request).toHaveBeenCalledTimes(1);
});

test.each(['tool', 'unknown', 'foreign'])('lifetime verification guard rejects late %s after completed nonce result', async kind => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  const native = new NativeClient(child as unknown as ChildProcess, async () => {});
  const remove = guardAntigravityVerification(native, () => 'native-session');
  child.stdin.on('data', (chunk: Buffer) => {
    const request = JSON.parse(chunk.toString());
    const nonce = request.params.prompt[0].text.match(/AGY_AUTH_[a-f0-9]+/)[0];
    queueMicrotask(() => {
      child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'native-session',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: nonce } } } }) + '\n');
      child.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: { stopReason: 'end_turn' } }) + '\n');
    });
  });
  await verifyAntigravityInference(native, 'native-session');
  await new Promise(resolve => setImmediate(resolve));
  child.stdout.write(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: kind === 'foreign' ? 'other-session' : 'native-session',
    update: { sessionUpdate: kind === 'tool' ? 'tool_call' : kind === 'unknown' ? 'unknown_update' : 'usage_update' } } }) + '\n');
  expect((await native.closed).message).toBe('Antigravity ACP listener failed'); await native.close(); remove();
});
