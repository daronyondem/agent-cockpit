import { AntigravityQuestions } from '../src/services/backends/antigravityQuestions';
import type { AntigravityAcpClient } from '../src/services/backends/antigravityProtocol';
import type { AntigravityReply, AntigravityRpcMessage, StreamEvent } from '../src/types';

const form = (): AntigravityRpcMessage => ({ jsonrpc: '2.0', id: '1', method: 'elicitation/create', params: { sessionId: 'session',
  toolCallId: 'native', mode: 'form', message: 'The agent has a question.', requestedSchema: { type: 'object', properties: {
    q1: { type: 'string', title: 'Choose a synthetic shape', oneOf: [{ const: '1', title: 'Square' }, { const: '2', title: 'Circle' }] },
    q1_other: { type: 'string', title: 'Other', description: 'Optional free-form answer to: Choose a synthetic shape' },
  } } } });
function fixture(version = '1.5.9', tools = true) {
  const generation = Symbol(), events: StreamEvent[] = [], state = { isClosed: false };
  const owner = new AntigravityQuestions(state as AntigravityAcpClient, 'session', generation, version, event => events.push(event), tools);
  const reply: AntigravityReply = { id: '1', respond: jest.fn(() => true), reject: jest.fn(() => true) };
  return { generation, events, state, owner, reply };
}

test('verified native single form maps an opaque decision and literal option IDs only after claim', async () => {
  const value = fixture(); expect(value.owner.handle(form(), value.reply, value.generation)).toBe(true);
  const id = value.owner.pendingId!; expect(id).not.toBe('1'); expect(value.owner.input('Square', id, value.generation)).toBe(false);
  await Promise.resolve(); expect(value.owner.input('Square', id, value.generation)).toBe(true);
  expect(value.reply.respond).toHaveBeenCalledWith({ action: 'accept', content: { q1: '1' } });
  expect(value.events[0]).toMatchObject({ decisionBound: true, questions: [{ question: 'Choose a synthetic shape', allowFreeform: false }] });
  expect(value.owner.input('Square', id, value.generation)).toBe(false);
});

test.each(['freeform', 'Square ', '1', 'Other', 'approve', ''])('unrendered input %j cannot be accepted', async text => {
  const value = fixture(); value.owner.handle(form(), value.reply, value.generation); await Promise.resolve();
  expect(value.owner.input(text, value.owner.pendingId!, value.generation)).toBe(false); expect(value.reply.respond).not.toHaveBeenCalled();
});

test('foreign generation/id and closed client cannot steal or settle a form', async () => {
  const value = fixture(); value.owner.handle(form(), value.reply, value.generation); await Promise.resolve();
  expect(value.owner.input('Square', 'native', value.generation)).toBe(false); expect(value.owner.input('Square', value.owner.pendingId!, Symbol())).toBe(false);
  value.state.isClosed = true; expect(value.owner.input('Square', value.owner.pendingId!, value.generation)).toBe(false);
});

test('cancel retires generation and native accept failures settle interrupted without replay', async () => {
  const value = fixture(); value.owner.handle(form(), value.reply, value.generation); await Promise.resolve();
  (value.reply.respond as jest.Mock).mockReturnValue(false);
  expect(value.owner.input('Circle', value.owner.pendingId!, value.generation)).toBe(false);
  expect(value.events[1]).toMatchObject({ outcomes: [{ outcome: 'interrupted', isError: true }] });
  value.owner.cancel(); expect(value.owner.handle(form(), value.reply, value.generation)).toBe(true);
  expect(value.reply.respond).toHaveBeenLastCalledWith({ action: 'decline' });
});

test('cancel is once-only and uses elicitation cancel envelope not permission outcome', () => {
  const value = fixture(); value.owner.handle(form(), value.reply, value.generation); value.owner.cancel(); value.owner.cancel();
  expect(value.reply.respond).toHaveBeenCalledTimes(1); expect(value.reply.respond).toHaveBeenCalledWith({ action: 'cancel' });
});

test('supports newer semver CLI versions while preserving strict single-select schema checks', () => {
  const value = fixture('1.5.28');
  expect(value.owner.handle(form(), value.reply, value.generation)).toBe(true);
  expect(value.owner.pendingId).not.toBeNull();
});

test.each(['version', 'tools', 'session', 'url', 'unknown', 'meta', 'multi', 'multiple', 'required', 'duplicate', 'bad-other', 'oversized'])('unknown/unsupported form %s is declined', kind => {
  const value = fixture(kind === 'version' ? 'invalid-version' : '1.5.9', kind !== 'tools'); const message = form();
  const params = message.params!, schema = params.requestedSchema as Record<string, unknown>, properties = schema.properties as Record<string, Record<string, unknown>>;
  if (kind === 'session') params.sessionId = 'foreign';
  if (kind === 'url') params.mode = 'url';
  if (kind === 'unknown') params.url = 'https://not-fetched.example';
  if (kind === 'meta') params._meta = {};
  if (kind === 'multi') properties.q1.type = 'array';
  if (kind === 'multiple') properties.q2 = { ...properties.q1 };
  if (kind === 'required') schema.required = ['q1'];
  if (kind === 'duplicate') (properties.q1.oneOf as unknown[])[1] = (properties.q1.oneOf as unknown[])[0];
  if (kind === 'bad-other') properties.q1_other.description = 'wrong';
  if (kind === 'oversized') properties.q1.title = 'x'.repeat(4001);
  value.owner.handle(message, value.reply, value.generation); expect(value.reply.respond).toHaveBeenCalledWith({ action: 'decline' }); expect(value.events).toEqual([]);
});
