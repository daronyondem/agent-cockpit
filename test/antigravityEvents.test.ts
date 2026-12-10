import { AntigravityEventDecoder, antigravityToolOutcomeText } from '../src/services/backends/antigravityEvents';
import { antigravityRuntimeError } from '../src/services/backends/antigravityErrors';
import { AntigravityRpcError } from '../src/services/backends/antigravityProtocol';
import type { AntigravityRpcMessage } from '../src/types';

const frame = (update: Record<string, unknown>, sessionId = 'native-session'): AntigravityRpcMessage => ({ jsonrpc: '2.0',
  method: 'session/update', params: { sessionId, update } });
const chunk = (text: string, thought = false) => frame({ sessionUpdate: thought ? 'agent_thought_chunk' : 'agent_message_chunk', content: { type: 'text', text } });
const tool = (status = 'in_progress', more: Record<string, unknown> = {}) => frame({ sessionUpdate: 'tool_call', toolCallId: 'call native/1',
  kind: 'read', title: 'File fixture-native.txt', status, ...more });
function fixture(turn = 'turn-one') { const generation = Symbol(); return { generation, decoder: new AntigravityEventDecoder('native-session', generation, turn) }; }

test('native text/thinking chunks remain distinct and one terminal result carries only current segment', () => {
  const { decoder, generation } = fixture();
  expect(decoder.decode(chunk('synthetic thought', true), generation)).toEqual([{ type: 'thinking', content: 'synthetic thought', streaming: true }]);
  expect(decoder.decode(chunk('hello '), generation)).toEqual([{ type: 'text', content: 'hello ', streaming: true }]);
  decoder.decode(chunk('world'), generation);
  expect(decoder.finish({ stopReason: 'end_turn', usage: { private: 'ignored' } }, generation)).toEqual([{ type: 'result', content: 'hello world' }, { type: 'done' }]);
  expect(decoder.finish({ stopReason: 'end_turn' }, generation)).toEqual([]);
  expect(decoder.decode(chunk('late'), generation)).toEqual([]);
});

test('native read start/completion without content yields matching ID and status, not invented output', () => {
  const { decoder, generation } = fixture();
  const start = decoder.decode(tool(), generation);
  expect(start).toEqual([{ type: 'tool_activity', id: 'antigravity:turn-one:call%20native%2F1', tool: 'Read', description: 'File fixture-native.txt' }]);
  expect(decoder.decode(tool('completed', { rawOutput: 'private unknown raw data' }), generation)).toEqual([
    { type: 'tool_outcomes', outcomes: [{ toolUseId: 'antigravity:turn-one:call%20native%2F1', isError: false, status: 'success', outcome: 'completed' }] },
  ]);
  expect(decoder.decode(tool('failed'), generation)).toEqual([]);
});

test('tool boundary segments prose without duplicating earlier text in final answer', () => {
  const { decoder, generation } = fixture(); decoder.decode(chunk('before tool'), generation);
  expect(decoder.decode(tool(), generation)[0]).toEqual({ type: 'turn_boundary' });
  decoder.decode(tool('completed'), generation); decoder.decode(chunk('after tool'), generation);
  expect(decoder.finish({ stopReason: 'end_turn' }, generation)[0]).toEqual({ type: 'result', content: 'after tool' });
});

test('generation, foreign session, replay and reverse requests never become live output', () => {
  const { decoder, generation } = fixture();
  expect(decoder.decode(chunk('wrong generation'), Symbol())).toEqual([]);
  expect(decoder.decode(frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'foreign' } }, 'other'), generation)).toEqual([]);
  expect(decoder.decode(chunk('replayed history'), generation, true)).toEqual([]);
  expect(decoder.decode({ ...tool(), id: 0 }, generation)).toEqual([]);
  expect(decoder.finish({ stopReason: 'end_turn' }, Symbol())).toEqual([]);
  expect(decoder.finish({ stopReason: 'end_turn' }, generation)).toEqual([{ type: 'result', content: '' }, { type: 'done' }]);
});

test('same native tool ID in different turn owners does not settle another tool', () => {
  const first = fixture('turn-first'), second = fixture('turn-second');
  expect(first.decoder.decode(tool(), first.generation)).not.toEqual(second.decoder.decode(tool(), second.generation));
  expect(second.decoder.decode(tool('completed'), first.generation)).toEqual([]);
  expect(second.decoder.finish({ stopReason: 'end_turn' }, second.generation).at(-2)).toMatchObject({ type: 'error' });
});

test.each(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update', 'user_message_chunk'])('metadata %s does not invent usage, media, goals or browser controls', kind => {
  const { decoder, generation } = fixture();
  expect(decoder.decode(frame({ sessionUpdate: kind, used: 200, size: 1000, private: 'ignored' }), generation)).toEqual([]);
});

test('tool updates before starts produce one activity/outcome; repeats are deduplicated', () => {
  const { decoder, generation } = fixture();
  const events = decoder.decode(tool('completed', { sessionUpdate: 'tool_call_update' }), generation);
  expect(events.map(event => event.type)).toEqual(['tool_activity', 'tool_outcomes']);
  expect(decoder.decode(tool('completed'), generation)).toEqual([]);
});

test('pending native tool at end_turn fails closed and settles interruption before done', () => {
  const { decoder, generation } = fixture(); decoder.decode(tool(), generation);
  const events = decoder.finish({ stopReason: 'end_turn' }, generation);
  expect(events.map(event => event.type)).toEqual(['tool_outcomes', 'error', 'done']);
  expect(events[0]).toMatchObject({ outcomes: [{ status: 'error', outcome: 'interrupted' }] });
  expect(events.some(event => event.type === 'result')).toBe(false);
});

test('cancel settles pending tools once and never returns a successful result', () => {
  const { decoder, generation } = fixture(); decoder.decode(tool(), generation);
  expect(decoder.finish({ stopReason: 'cancelled' }, generation)).toEqual([
    { type: 'tool_outcomes', outcomes: [{ toolUseId: 'antigravity:turn-one:call%20native%2F1', isError: true, status: 'cancelled', outcome: 'cancelled' }] },
    { type: 'error', error: 'Antigravity turn cancelled.', source: 'abort' }, { type: 'done' },
  ]);
  expect(decoder.fail(new Error('late'), generation)).toEqual([]);
});

test.each(['max_tokens', 'refusal', undefined])('unknown or incomplete stop %s is not success', stopReason => {
  const { decoder, generation } = fixture();
  expect(decoder.finish({ stopReason }, generation)).toEqual([
    { type: 'error', error: 'Antigravity stopped before completing the turn.', source: 'backend' }, { type: 'done' },
  ]);
});

test('native errors are locally classified without accounts, URLs, tokens or raw data', () => {
  expect(antigravityRuntimeError(new AntigravityRpcError('Authentication required', -32000))).toMatchObject({ source: 'backend', error: 'Antigravity requires native authentication for this session.' });
  const secret = new AntigravityRpcError('private https://credential.example/login?token=secret', -32603, { private: 'secret' });
  expect(JSON.stringify(antigravityRuntimeError(secret))).not.toContain('secret');
  const { decoder, generation } = fixture(); expect(decoder.fail(secret, generation)).toHaveLength(2);
});

test('explicit tool text/diff content maps outcomes only, with bounded text and no resource fetch', () => {
  expect(antigravityToolOutcomeText([{ type: 'diff', path: 'created.md', newText: 'new file' }]))
    .toBe('Updated created.md\n---\n\n+++\nnew file');
  expect(() => antigravityToolOutcomeText([{ type: 'diff', path: 'created.md', newText: 'new file', oldText: false }])).toThrow('unsupported');
  expect(antigravityToolOutcomeText([{ type: 'content', content: { type: 'text', text: 'synthetic result' } },
    { type: 'diff', path: 'fixture.txt', oldText: null, newText: 'new' }])).toBe('synthetic result\nUpdated fixture.txt\n---\n\n+++\nnew');
  expect(antigravityToolOutcomeText([{ type: 'content', content: { type: 'text', text: 'x'.repeat(2000) } }])).toHaveLength(1000);
  expect(antigravityToolOutcomeText([{ type: 'content', content: { type: 'resource', resource: { text: 'embedded note' } } }])).toBe('embedded note');
  expect(antigravityToolOutcomeText([{ type: 'content', content: { type: 'resource', resource: { name: 'chart.png', blob: Buffer.from('png').toString('base64') } } }])).toBe('chart.png');
  expect(antigravityToolOutcomeText([{ type: 'content', content: { type: 'resource_link', uri: 'file:///tmp/report.csv', name: 'report.csv' } }])).toBe('report.csv');
  expect(() => antigravityToolOutcomeText([{ type: 'content', content: { type: 'resource_link', uri: 'https://private.example' } }])).toThrow('unsupported');
});

test('splits and strips FILE_DELIVERY markers across chunks while preserving ordinary HTML comments', () => {
  const { decoder, generation } = fixture();
  const first = decoder.decode(chunk('Summary <!-- regular -->\n<!-- FILE_DEL'), generation);
  expect(first).toEqual([{ type: 'text', content: 'Summary <!-- regular -->\n', streaming: true }]);
  const second = decoder.decode(chunk('IVERY:/tmp/export.csv -->\nDone'), generation);
  expect(second).toEqual([{ type: 'text', content: '\nDone', streaming: true }]);
  expect(decoder.deliveries).toEqual(['/tmp/export.csv']);
  expect(decoder.finish({ stopReason: 'end_turn' }, generation)).toEqual([
    { type: 'result', content: 'Summary <!-- regular -->\n\nDone' },
    { type: 'done' },
  ]);
});

test.each([frame({ sessionUpdate: 'unknown' }), frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'image', data: 'private' } }),
  tool('invalid'), tool('completed', { toolCallId: '' }), tool('completed', { content: {} })])('invalid/unsupported native payload fails without raw data (%#)', message => {
  const { decoder, generation } = fixture(); expect(() => decoder.decode(message, generation)).toThrow(/Antigravity/);
  expect(decoder.finish({ stopReason: 'end_turn' }, generation).some(event => event.type === 'result')).toBe(false);
});

test('tool failures are explicit outcomes rather than positive-control workflow completion', () => {
  const { decoder, generation } = fixture();
  expect(decoder.decode(tool('failed', { kind: 'execute', title: 'synthetic command' }), generation)[1]).toMatchObject({ type: 'tool_outcomes', outcomes: [{ isError: true, status: 'error' }] });
});

test('bounded text and tool content fail instead of accumulating unlimited state', () => {
  const { decoder, generation } = fixture(); expect(() => decoder.decode(chunk('x'.repeat(4 * 1024 * 1024 + 1)), generation)).toThrow('could not be decoded');
  expect(() => antigravityToolOutcomeText([{ type: 'content', content: { type: 'text', text: 'x'.repeat(1024 * 1024 + 1) } }])).toThrow('exceeds limits');
});

test('progress content is validated and retained for a completion update lacking content', () => {
  const { decoder, generation } = fixture(); decoder.decode(tool('in_progress', { content: [{ type: 'content', content: { type: 'text', text: 'synthetic read' } }] }), generation);
  expect(decoder.decode(tool('completed'), generation)[0]).toMatchObject({ outcomes: [{ outcome: 'synthetic read' }] });
});

test.each(['constructor', '__proto__', 'toString', 'unknown'])('unknown native tool kind %s remains a literal string fallback', kind => {
  const { decoder, generation } = fixture(); expect(decoder.decode(tool('pending', { kind, title: undefined }), generation)[0]).toMatchObject({ tool: 'Tool', description: 'Tool' });
});

test('projects generate_image tool_call and content-free tool_call_update as ImageGen with readable summary', () => {
  const { decoder, generation } = fixture();
  const started = decoder.decode(tool('in_progress', {
    toolCallId: 'img-1',
    kind: 'other',
    name: 'generate_image',
    title: 'Run generate_image',
    rawInput: { ImageName: 'app_logo', Prompt: 'Minimal blue cube\non transparent background', AspectRatio: '1:1' },
  }), generation);
  expect(started).toEqual([{
    type: 'tool_activity',
    id: expect.stringContaining('img-1'),
    tool: 'ImageGen',
    description: 'app_logo — Minimal blue cube on transparent background',
  }]);
  const completed = decoder.decode(frame({
    sessionUpdate: 'tool_call_update',
    toolCallId: 'img-1',
    kind: 'other',
    name: 'generate_image',
    title: 'Run generate_image',
    status: 'completed',
  }), generation);
  expect(completed).toEqual([{
    type: 'tool_outcomes',
    outcomes: [{ toolUseId: expect.stringContaining('img-1'), isError: false, status: 'success', outcome: 'completed' }],
  }]);
  // Fallback description branches (prompt-only, name-only, custom title, empty).
  expect(decoder.decode(tool('in_progress', { toolCallId: 'img-2', kind: 'other', name: 'generate_image', title: 'Run generate_image', rawInput: { Prompt: 'Sunset' } }), generation)[0])
    .toMatchObject({ tool: 'ImageGen', description: 'Sunset' });
  expect(decoder.decode(tool('in_progress', { toolCallId: 'img-3', kind: 'other', name: 'generate_image', title: 'Run generate_image', rawInput: { ImageName: 'banner' } }), generation)[0])
    .toMatchObject({ tool: 'ImageGen', description: 'banner' });
  expect(decoder.decode(tool('in_progress', { toolCallId: 'img-4', kind: 'other', name: 'generate_image', title: 'Custom image title', rawInput: {} }), generation)[0])
    .toMatchObject({ tool: 'ImageGen', description: 'Custom image title' });
  expect(decoder.decode(tool('in_progress', { toolCallId: 'img-5', kind: 'other', name: 'generate_image', title: 'Run generate_image', rawInput: {} }), generation)[0])
    .toMatchObject({ tool: 'ImageGen', description: 'Generating image' });
  // Built-in image-generator subagent (invoke_subagent) projects as ImageGen, while other subagents stay Tool.
  expect(decoder.decode(tool('in_progress', {
    toolCallId: 'sub-img',
    kind: 'other',
    name: 'invoke_subagent',
    title: 'Run invoke_subagent',
    rawInput: { TypeName: 'image-generator', Role: 'Icon Artist', Prompt: 'Flat cobalt prism' },
  }), generation)[0]).toMatchObject({ tool: 'ImageGen', description: 'Icon Artist — Flat cobalt prism' });
  expect(decoder.decode(tool('in_progress', {
    toolCallId: 'sub-other',
    kind: 'other',
    name: 'invoke_subagent',
    title: 'Run invoke_subagent',
    rawInput: { TypeName: 'research', Prompt: 'Find docs' },
  }), generation)[0]).toMatchObject({ tool: 'Tool' });

  // Wake-up text appended after initial text inserts turn_boundary and strips FILE_DELIVERY.
  decoder.decode(chunk('Starting generation...'), generation);
  const wakeEvents = decoder.appendWakeUpText('Image ready!\n<!-- FILE_DELIVERY:/tmp/prism.jpg -->', generation);
  expect(wakeEvents).toEqual([
    { type: 'turn_boundary' },
    { type: 'text', content: 'Image ready!\n', streaming: true },
  ]);
  expect(decoder.deliveries).toContain('/tmp/prism.jpg');
});

