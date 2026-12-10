import { probeAntigravityPermission } from '../scripts/antigravityPermissionProbe';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage } from '../src/types';

function fixture(kind = 'success') {
  let listener!: (message: AntigravityRpcMessage, reply?: AntigravityReply) => boolean | void;
  const reply = { id: '1', respond: jest.fn(() => true), reject: jest.fn(() => true) };
  const unsubscribe = jest.fn();
  const native = { isClosed: false, close: jest.fn(async () => { native.isClosed = true; }),
    subscribe: (value: typeof listener) => { listener = value; return unsubscribe; },
    request: jest.fn(async (_method, _params, _timeout, onResult) => {
      const tool = { name: 'run_command', kind: 'execute', status: 'pending', toolCallId: 'native', title: '/usr/bin/printf AGY_PERMISSION_SYNTHETIC', rawInput: { CommandLine: '/usr/bin/printf AGY_PERMISSION_SYNTHETIC' } };
      if (kind === 'flood') for (let index = 0; index < 1001; index++) listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'usage_update' } } });
      listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { ...tool, sessionUpdate: 'tool_call' } } });
      if (kind !== 'no-permission') listener({ jsonrpc: '2.0', id: '1', method: 'session/request_permission', params: {
        sessionId: kind === 'foreign' ? 'foreign' : 'session', toolCall: tool,
        options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }],
      } }, reply);
      await Promise.resolve();
      listener({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { ...tool, sessionUpdate: 'tool_call_update', status: ['completed-tool', 'allowed'].includes(kind) ? 'completed' : 'failed',
        ...(kind === 'allowed' ? { content: [{ type: 'content', content: { type: 'text', text: 'AGY_PERMISSION_SYNTHETIC' } }] } : {}) } } });
      const result = { stopReason: 'end_turn' }; onResult(result); return result;
    }) };
  return { native: native as unknown as AntigravityAcpClient, reply, unsubscribe,
    late: (message: AntigravityRpcMessage) => listener(message) };
}

test('native callback passes through production explicit Deny and verifies failed tool', async () => {
  const value = fixture(); const evidence = await probeAntigravityPermission(value.native, 'session');
  expect(evidence.report.productionDecisionVerified).toBe(true); expect(evidence.report.nativeToolFailed).toBe(true);
  expect(evidence.report.mappedEventKinds).toEqual(['tool_activity', 'tool_outcomes']);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId: 'deny' } });
  expect(value.unsubscribe).not.toHaveBeenCalled();
});

test.each(['no-permission', 'foreign', 'completed-tool', 'flood'])('native acceptance fails for %s', kind => {
  const value = fixture(kind); return expect(probeAntigravityPermission(value.native, 'session')).rejects.toThrow();
});

test('native denial probe retains late-tool rejection through EOF', async () => {
  const value = fixture(); await probeAntigravityPermission(value.native, 'session');
  expect(() => value.late({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session', update: { sessionUpdate: 'tool_call' } } })).toThrow();
});

test('explicit opt-in Allow verifies native tool output rather than assistant prose', async () => {
  const value = fixture('allowed'); const result = await probeAntigravityPermission(value.native, 'session', 'Allow');
  expect(result.report.permissionsAllowed).toBe(1); expect(result.report.nativeToolCompleted).toBe(true);
  expect(value.reply.respond).toHaveBeenCalledWith({ outcome: { outcome: 'selected', optionId: 'allow' } });
});
