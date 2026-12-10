import assert from 'assert/strict';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage } from '../src/types';
import { AntigravityEventDecoder } from '../src/services/backends/antigravityEvents';

/** Caller supplies only a synthetic nonce file; no permission is auto-approved. */
export async function probeAntigravityReadEvents(client: AntigravityAcpClient, sessionId: string, nonce: string) {
  const frames: AntigravityRpcMessage[] = [];
  const tools = new Map<string, { kind: string; status: string }>();
  let text = ''; let permissions = 0;
  let captureBytes = 0; let completed = false;
  const generation = Symbol();
  const decoder = new AntigravityEventDecoder(sessionId, generation, 'synthetic-native-read');
  const mapped: import('../src/types').StreamEvent[] = [];
  const unsubscribe = client.subscribe((message, reply) => {
    if (reply) {
      permissions++;
      if (completed) throw new Error('Synthetic read emitted a late decision');
      reply.reject(); return true;
    }
    if (message.method !== 'session/update' || message.params?.sessionId !== sessionId) throw new Error('Unexpected synthetic read activity');
    const update = antigravityRecord(message.params.update);
    if (completed) {
      if (!['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update'].includes(String(update.sessionUpdate))) {
        throw new Error('Synthetic read emitted late turn activity');
      }
      return;
    }
    captureBytes += Buffer.byteLength(JSON.stringify(message));
    if (frames.length >= 1000 || captureBytes > 4 * 1024 * 1024) {
      throw new Error('Synthetic event capture exceeds limits');
    }
    mapped.push(...decoder.decode(message, generation));
    frames.push(message);
    if (update.sessionUpdate === 'agent_message_chunk') {
      const content = antigravityRecord(update.content);
      if (content.type === 'text' && typeof content.text === 'string') text += content.text;
    }
    if (['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate)) && typeof update.toolCallId === 'string') {
      const previous = tools.get(update.toolCallId);
      if ((update.kind || previous?.kind) !== 'read') throw new Error('Synthetic read invoked an unexpected tool');
      tools.set(update.toolCallId, { kind: typeof update.kind === 'string' ? update.kind : previous?.kind || '',
        status: typeof update.status === 'string' ? update.status : previous?.status || '' });
    }
  });
  try {
    const result = antigravityRecord(await client.request('session/prompt', { sessionId,
      prompt: [{ type: 'text', text: 'Use the native file-read tool to read only fixture-native.txt in this temporary workspace. '
        + 'Do not run commands, write files, read other paths, access URLs, invoke MCP, or delegate agents. '
        + 'Reply exactly with the complete single-line file contents and nothing else.' }] }, 120_000, value => {
      completed = true;
      mapped.push(...decoder.finish(value, generation));
    }));
    // Request stubs may not exercise the synchronous transport response hook.
    if (!completed) { completed = true; mapped.push(...decoder.finish(result, generation)); }
    assert.equal(client.isClosed, false, 'Synthetic read transport retired after terminal response');
    assert.equal(text.trim(), nonce, 'Synthetic file-read answer mismatch');
    assert.equal(result.stopReason, 'end_turn');
    assert.equal(permissions, 0, 'Native tool requires a permission contract not verified yet');
    assert.ok([...tools.values()].some(tool => tool.kind === 'read' && tool.status === 'completed'), 'Native read did not complete');
    assert.equal(mapped.filter(event => event.type === 'done').length, 1);
    assert.ok(!mapped.some(event => event.type === 'error'));
    assert.ok(mapped.some(event => event.type === 'tool_activity' && event.tool === 'Read'));
    assert.ok(mapped.some(event => event.type === 'tool_outcomes' && event.outcomes.some(outcome => outcome.status === 'success')));
    assert.equal(mapped.filter(event => event.type === 'text').map(event => event.content).join('').trim(), nonce);
    assert.ok(mapped.some(event => event.type === 'result' && event.content.trim() === nonce), 'Synthetic mapped result mismatch');
    completed = true;
    return { frames, result, stopObserving: unsubscribe, report: { syntheticFileRead: true, permissionsDenied: permissions, tools: [...tools.values()],
      mappedEventKinds: mapped.map(event => event.type), decoderVerified: true,
      updateShapes: frames.map(frame => {
        const update = antigravityRecord(frame.params?.update);
        return { kind: update.sessionUpdate, keys: Object.keys(update), contentTypes: Array.isArray(update.content)
          ? update.content.map(value => antigravityRecord(value).type) : [antigravityRecord(update.content).type].filter(Boolean) };
      }) } };
  } catch (error) { unsubscribe(); throw error; }
}
