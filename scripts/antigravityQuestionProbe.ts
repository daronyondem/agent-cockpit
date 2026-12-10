import assert from 'assert/strict';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import { antigravityRecord } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage } from '../src/types';
import { AntigravityQuestions } from '../src/services/backends/antigravityQuestions';

/** Separate form envelope: reject command permissions and explicitly decline forms. */
export async function probeAntigravityQuestion(client: AntigravityAcpClient, sessionId: string, answer = false) {
  const frames: AntigravityRpcMessage[] = []; let bytes = 0, completed = false, declined = 0;
  const generation = Symbol(), events: import('../src/types').StreamEvent[] = [];
  const questions = new AntigravityQuestions(client, sessionId, generation, '1.5.9', event => events.push(event), true);
  let nativeCompleted = false;
  let ownedToolId: string | undefined;
  const unsubscribe = client.subscribe((message, reply) => {
    bytes += Buffer.byteLength(JSON.stringify(message));
    if (bytes > 4 * 1024 * 1024 || frames.length >= 1000) throw new Error('Question probe capture exceeded limits');
    frames.push(message); assert.equal(message.params?.sessionId, sessionId);
    if (reply) {
      assert.equal(completed, false); assert.equal(message.method, 'elicitation/create');
      assert.equal(message.params?.toolCallId, ownedToolId, 'Question does not match observed native tool');
      assert.equal(message.params?.mode, 'form'); declined++;
      if (answer) {
        assert.ok(questions.handle(message, reply, generation)); const id = questions.pendingId; assert.ok(id);
        queueMicrotask(() => { if (!questions.input('Square', id, generation)) void client.close(new Error('Native question answer failed')); });
      } else reply.respond({ action: 'decline' });
      return true;
    }
    assert.equal(message.method, 'session/update');
    const update = antigravityRecord(message.params?.update);
    const allowed = ['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update'];
    if (!completed) allowed.push('user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update');
    assert.ok(allowed.includes(String(update.sessionUpdate)));
    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      assert.equal(update.name, 'ask_question'); assert.ok(typeof update.toolCallId === 'string');
      if (ownedToolId) assert.equal(update.toolCallId, ownedToolId, 'Question probe invoked another native tool');
      else ownedToolId = update.toolCallId;
      if (update.status === 'completed') nativeCompleted = true;
    }
  });
  try {
    const result = antigravityRecord(await client.request('session/prompt', { sessionId, prompt: [{ type: 'text', text:
      'Use ask_question exactly once to ask "Choose a synthetic shape" with the two options "Square" and "Circle", single select. '
      + 'Do not read or write files, run commands, invoke MCP, access URLs or delegate. If the form is declined, do not retry; finish the turn.' }] }, 120_000,
    () => {
      completed = true;
      const unanswered = questions.pendingId !== null;
      questions.cancel();
      assert.equal(unanswered, false, 'Native question completed before answer');
    }));
    completed = true;
    assert.equal(client.isClosed, false); assert.equal(result.stopReason, 'end_turn'); assert.equal(declined, 1);
    assert.equal(nativeCompleted, true); questions.cancel();
    return { frames, report: { nativeFormDeclined: !answer, nativeFormAnswered: answer, nativeQuestionCompleted: true,
      productionQuestionVerified: answer, mappedEventKinds: events.map(event => event.type), declaredFormRequests: declined } };
  } catch (error) { unsubscribe(); throw error; }
}
