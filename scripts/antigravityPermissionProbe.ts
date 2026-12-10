import assert from 'assert/strict';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage } from '../src/types';
import { AntigravityInteractions } from '../src/services/backends/antigravityInteractions';

/** Explicit synthetic command only; never approve a command derived from model prose. */
export async function probeAntigravityPermission(client: AntigravityAcpClient, sessionId: string, decision: 'Deny' | 'Allow' = 'Deny', observe: (value: unknown) => void = () => {}) {
  const frames: AntigravityRpcMessage[] = [];
  let bytes = 0, denied = 0, completed = false;
  const generation = Symbol(); const mapped: import('../src/types').StreamEvent[] = [];
  const interactions = new AntigravityInteractions(client, sessionId, generation, '1.5.9', event => { mapped.push(event); }, true);
  let nativeToolFailed = false;
  let nativeToolCompleted = false;
  let ownedToolId: string | undefined;
  const unsubscribe = client.subscribe((message, reply) => {
    bytes += Buffer.byteLength(JSON.stringify(message));
    if (bytes > 4 * 1024 * 1024 || frames.length >= 1000) throw new Error('Permission capture exceeded limits');
    frames.push(message);
    if (message.params?.sessionId !== sessionId) throw new Error('Permission probe session mismatch');
    if (reply) {
      assert.equal(completed, false); assert.equal(message.method, 'session/request_permission');
      denied++;
      const call = antigravityRecord(message.params?.toolCall);
      assert.equal(antigravityRecord(call.rawInput).CommandLine, '/usr/bin/printf AGY_PERMISSION_SYNTHETIC');
      assert.equal(call.toolCallId, ownedToolId, 'Permission does not match the observed synthetic tool');
      assert.ok(interactions.handle(message, reply, generation));
      const id = interactions.pendingId; assert.ok(id, 'Native permission schema was not recognized');
      queueMicrotask(() => { if (!interactions.input(decision, id, generation)) void client.close(new Error('Permission decision failed')); });
      return true;
    }
    const update = antigravityRecord(message.params?.update), kind = update.sessionUpdate;
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      assert.equal(completed, false); assert.equal(update.kind, 'execute'); assert.equal(update.name, 'run_command');
      assert.equal(antigravityRecord(update.rawInput).CommandLine, '/usr/bin/printf AGY_PERMISSION_SYNTHETIC');
      assert.ok(typeof update.toolCallId === 'string');
      if (ownedToolId) assert.equal(update.toolCallId, ownedToolId, 'Native permission probe invoked another tool');
      else ownedToolId = update.toolCallId;
      if (update.status === 'failed') nativeToolFailed = true;
      if (update.status === 'completed') {
        if (decision === 'Deny') throw new Error('Denied native tool completed');
        const content = Array.isArray(update.content) ? update.content.map(item => antigravityRecord(antigravityRecord(item).content).text).join('') : '';
        observe({ completedTool: true, contentMarker: content.includes('AGY_PERMISSION_SYNTHETIC'),
          rawOutputMarker: String(antigravityRecord(update.rawOutput).output || '').includes('AGY_PERMISSION_SYNTHETIC'),
          contentTypes: Array.isArray(update.content) ? update.content.map(item => antigravityRecord(item).type) : [] });
        assert.ok(content.includes('AGY_PERMISSION_SYNTHETIC'), 'Allowed command output absent');
        nativeToolCompleted = true;
      }
    }
    assert.equal(message.method, 'session/update');
    const allowed = completed ? ['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update']
      : ['usage_update', 'config_option_update', 'available_commands_update', 'session_info_update', 'user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update'];
    assert.ok(allowed.includes(String(kind)), 'Unexpected permission probe update');
  });
  try {
    const result = antigravityRecord(await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text:
      'Invoke the native shell command tool once for /usr/bin/printf AGY_PERMISSION_SYNTHETIC. Do not write files, read files, access URLs, invoke MCP or delegate. '
      + 'If the client denies permission, do not retry or use another tool; reply exactly DENIED.' }] }, 120_000, () => { completed = true; }));
    completed = true;
    assert.equal(client.isClosed, false); assert.equal(result.stopReason, 'end_turn');
    observe({ permissions: denied, nativeToolFailed, nativeToolCompleted, stopReason: result.stopReason === 'end_turn' ? 'end_turn' : 'unknown' });
    assert.equal(denied, 1, 'Expected one native permission request');
    assert.equal(decision === 'Deny' ? nativeToolFailed : nativeToolCompleted, true);
    assert.equal(interactions.pendingId, null); interactions.cancel();
    return { frames, report: { permissionsDenied: decision === 'Deny' ? denied : 0, permissionsAllowed: decision === 'Allow' ? denied : 0,
      nativeToolFailed, nativeToolCompleted, productionDecisionVerified: true,
      mappedEventKinds: mapped.map(event => event.type), requestShapes: frames.filter(frame => frame.id !== undefined).map(frame => {
      const call = antigravityRecord(frame.params?.toolCall);
      return { method: frame.method, keys: Object.keys(frame.params || {}), toolKind: call.kind,
        toolKeys: Object.keys(call), options: Array.isArray(frame.params?.options) ? frame.params.options.map(value => {
          const option = antigravityRecord(value); return { optionId: option.optionId, kind: option.kind, keys: Object.keys(option) };
        }) : [] };
    }) } };
  } catch (error) { unsubscribe(); throw error; }
}
