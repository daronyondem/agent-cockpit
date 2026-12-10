import type { AntigravityProcessIdentity, AntigravityRpcMessage, ModelOption } from '../src/types';
import {
  ANTIGRAVITY_MEDIA_CAPTURE_BYTES, ANTIGRAVITY_MEDIA_MAX_PROMPTS, ANTIGRAVITY_MEDIA_MODEL, ANTIGRAVITY_MEDIA_SHA256,
  ANTIGRAVITY_MEDIA_TOTAL_MS, AntigravityMediaBudget, AntigravityMediaObservation, antigravityMediaBounded,
  antigravityMediaOwners, antigravityMediaPixels, antigravityMediaReport, antigravityMediaResults,
  assertAntigravityMediaOwnersGone, assertAntigravityMediaReply, cleanupAntigravityMediaProbe,
  selectAntigravityMediaModel, validateAntigravityMediaBuild, validateAntigravityMediaProbe,
} from '../scripts/probe-antigravity-media';

const helper = 'a'.repeat(64), revision = 'b'.repeat(40), nonce = 'PIXEL_PRIVATE', bytes = Buffer.from('synthetic image bytes');
const config = (model = ANTIGRAVITY_MEDIA_MODEL, effort = 'high') => [
  { id: 'model', currentValue: model }, { id: 'thought_level', currentValue: effort },
];
const identity = (pid: number, started = `${pid}000`): AntigravityProcessIdentity => ({
  pid, started, startMicros: started, parent: 1, group: pid, uid: 501, realUid: 501, zombie: false, marked: false,
});
const observer = (metadata = false, ids = new Set<string>()) => new AntigravityMediaObservation(metadata ? undefined : bytes, metadata ? undefined : nonce, ids);
function open(owner: AntigravityMediaObservation, model = ANTIGRAVITY_MEDIA_MODEL, effort = 'high'): void {
  owner.outgoing('initialize', {}, 101); owner.outgoing('session/new', {}, 101);
  owner.response('session/new', { sessionId: 'PRIVATE_SESSION', configOptions: config(model, effort) });
  if (owner.image) owner.expectedText = 'Exact production service text';
}
function prompt(owner: AntigravityMediaObservation, changes: Record<string, unknown> = {}): void {
  owner.outgoing('session/prompt', { sessionId: 'PRIVATE_SESSION', prompt: [
    { type: 'text', text: owner.expectedText }, { type: 'image', mimeType: 'image/png', data: bytes.toString('base64') },
  ], ...changes }, 101);
}
const frame = (update: Record<string, unknown>, sessionId = 'PRIVATE_SESSION'): AntigravityRpcMessage => ({
  jsonrpc: '2.0', method: 'session/update', params: { sessionId, update },
});
function complete() {
  const results = antigravityMediaResults();
  for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean') {
    (results as unknown as Record<string, unknown>)[key] = true;
  }
  return { ...results, prompts: 3, nativeSessions: 6 };
}

describe('PNG media scope and private reports', () => {
  test('requires native opt-in, Node 26, exact macOS arm64 and no updater test controls', () => {
    const env = { ANTIGRAVITY_MEDIA_PROBE: '1' };
    expect(() => validateAntigravityMediaProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const args of [[{}, 'darwin', 'arm64', 'v26.0.0'], [env, 'linux', 'arm64', 'v26.0.0'],
      [env, 'darwin', 'x64', 'v26.0.0'], [env, 'darwin', 'arm64', 'v22.0.0'],
      [{ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0']] as const) {
      expect(() => validateAntigravityMediaProbe(args[0], args[1], args[2], args[3])).toThrow();
    }
    expect(() => validateAntigravityMediaBuild(ANTIGRAVITY_MEDIA_SHA256, helper)).not.toThrow();
    expect(() => validateAntigravityMediaBuild('c'.repeat(64), helper)).toThrow();
    expect(() => validateAntigravityMediaBuild(ANTIGRAVITY_MEDIA_SHA256, 'PRIVATE_PATH')).toThrow();
  });
  test('selects only verified production PNG model and high effort, never fabricates catalog access', () => {
    const model: ModelOption = { id: ANTIGRAVITY_MEDIA_MODEL, label: 'Native', family: 'antigravity', capabilities: { input: { text: true, image: true } } };
    expect(selectAntigravityMediaModel([model])).toEqual({ model: ANTIGRAVITY_MEDIA_MODEL, effort: 'high' });
    for (const models of [[], [{ ...model, id: 'other' }], [{ ...model, capabilities: { input: { text: true } } }],
      [{ ...model, supportedEffortLevels: ['low'] as const }]]) expect(() => selectAntigravityMediaModel(models as ModelOption[])).toThrow();
  });
  test('fresh nonce exists only in rendered pixels, not plaintext PNG metadata or fixed fixture names', async () => {
    const first = await antigravityMediaPixels(), second = await antigravityMediaPixels();
    expect(first.nonce).not.toBe(second.nonce); expect(first.bytes.equals(second.bytes)).toBe(false);
    expect(first.bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(first.bytes.toString('utf8')).not.toContain(first.nonce);
    expect(first.bytes.readUInt32BE(16)).toBe(900); expect(first.bytes.readUInt32BE(20)).toBe(300);
    expect(() => assertAntigravityMediaReply(`${first.nonce}: red circle and blue square`, first.nonce)).not.toThrow();
    expect(() => assertAntigravityMediaReply('red circle and blue square', first.nonce)).toThrow();
    expect(() => assertAntigravityMediaReply(first.nonce, first.nonce)).toThrow();
    expect(() => assertAntigravityMediaReply(first.nonce, first.nonce, false)).not.toThrow();
  });
  test('sanitized outcome report excludes IDs, paths, nonce, native text and all broader claims', () => {
    const report = antigravityMediaReport(Object.assign(complete(), { nonce, prose: 'PRIVATE_PROSE', token: 'PRIVATE_TOKEN', path: 'PRIVATE_PATH' }), helper, revision);
    expect(JSON.stringify(report)).not.toContain('PRIVATE');
    expect(report).toMatchObject({ passed: true, scope: 'A40-production-PNG-chat-OCR-KB-ingestion', prompts: 3, nativeSessions: 6,
      model: ANTIGRAVITY_MEDIA_MODEL, effort: 'high', promptLimit: 8, aggregateDeadlineMs: 600_000, captureLimitBytes: 4 * 1024 * 1024,
      realAdapter: true, sharedTerminalAuth: true, promptRetried: false, browserCertified: false, jpegCertified: false,
      visualOfficeFormatsCertified: false, completeKbWorkflowCertified: false, artifactGenerationCertified: false,
      restrictedMemoryCertified: false, accountIsolationCertified: false, escapedChildContainmentCertified: false, otherPlatformsCertified: false });
  });
  test('all fixed workflow receipts, exact prompt counts, helper and revision gate success', () => {
    const results = complete();
    for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean' && key !== 'passed') {
      expect(() => antigravityMediaReport({ ...results, [key]: false }, helper, revision)).toThrow();
    }
    for (const changes of [{ prompts: 2 }, { prompts: 4 }, { nativeSessions: 3 }, { nativeSessions: 9 }]) {
      expect(() => antigravityMediaReport({ ...results, ...changes }, helper, revision)).toThrow();
    }
    expect(() => antigravityMediaReport(results, undefined, revision)).toThrow();
    expect(() => antigravityMediaReport(results, helper, undefined)).toThrow();
    expect(antigravityMediaReport(antigravityMediaResults(), 'PRIVATE_HASH', 'PRIVATE_REVISION')).toMatchObject({ passed: false, helperSha256: null, revision: null });
  });
});

describe('pre-dispatch budgets and passive exact byte ownership', () => {
  test('eight prompts, aggregate deadline and four MiB private capture fail before overflow', () => {
    const budget = new AntigravityMediaBudget(100);
    for (let index = 0; index < ANTIGRAVITY_MEDIA_MAX_PROMPTS; index++) budget.prompt(99);
    expect(() => budget.prompt(99)).toThrow(); expect(budget.prompts).toBe(8);
    const expired = new AntigravityMediaBudget(100); expect(() => expired.prompt(100)).toThrow(); expect(expired.prompts).toBe(0);
    const capture = new AntigravityMediaBudget(), exact = 'x'.repeat(ANTIGRAVITY_MEDIA_CAPTURE_BYTES - 3);
    capture.capture(exact); expect(() => capture.capture('overflow')).toThrow(); expect(capture.frames).toEqual([exact]);
    expect(ANTIGRAVITY_MEDIA_TOTAL_MS).toBe(600_000);
  });
  test('metadata discovery is inference-free and forbids native activity', () => {
    const metadata = observer(true); open(metadata); metadata.accepted(); expect(() => prompt(metadata)).toThrow();
    expect(() => metadata.incoming(frame({ sessionUpdate: 'tool_call', toolCallId: 'read' }))).toThrow();
    const owner = observer(); open(owner); prompt(owner); owner.response('session/prompt', { stopReason: 'end_turn' }); owner.accepted();
    expect(() => prompt(owner)).toThrow();
  });
  test('exact model, effort, session and owner identity must precede dispatch', () => {
    for (const [model, effort] of [['other', 'high'], [ANTIGRAVITY_MEDIA_MODEL, 'low']]) {
      const owner = observer(); open(owner, model, effort); expect(() => prompt(owner)).toThrow();
    }
    const owner = observer(); open(owner);
    expect(() => owner.outgoing('initialize', {}, 102)).toThrow();
    expect(() => owner.outgoing('session/load', {}, 101)).toThrow();
    expect(() => prompt(owner, { sessionId: 'replacement' })).toThrow();
    const ids = new Set<string>(); open(observer(false, ids)); expect(() => open(observer(false, ids))).toThrow();
    const replaced = observer(); open(replaced); expect(() => replaced.outgoing('session/new', {}, 101)).toThrow();
  });
  test('changed text, absent/reordered media, JPEG and changed bytes cannot dispatch', () => {
    for (const blocks of [[], [{ type: 'text', text: 'Changed' }, { type: 'image', mimeType: 'image/png', data: bytes.toString('base64') }],
      [{ type: 'text', text: 'Exact production service text' }],
      [{ type: 'text', text: 'Exact production service text' }, { type: 'image', mimeType: 'image/jpeg', data: bytes.toString('base64') }],
      [{ type: 'text', text: 'Exact production service text' }, { type: 'image', mimeType: 'image/png', data: 'changed' }]]) {
      const owner = observer(); open(owner); expect(() => prompt(owner, { prompt: blocks })).toThrow();
    }
    const leaked = observer(); open(leaked); leaked.expectedText = nonce; expect(() => prompt(leaked)).toThrow();
  });
  test('no native tools, permissions, questions or controls can receive a grant', () => {
    const owner = observer(); open(owner); prompt(owner);
    for (const sessionUpdate of ['tool_call', 'tool_call_update', 'current_mode_update', 'unknown']) {
      expect(() => owner.incoming(frame({ sessionUpdate, toolCallId: 'PRIVATE_TOOL', name: 'read_file' }))).toThrow();
    }
    expect(() => owner.incoming({ jsonrpc: '2.0', id: 1, method: 'session/request_permission', params: { sessionId: 'PRIVATE_SESSION', toolCall: {} } })).toThrow();
    expect(() => owner.incoming(frame({ sessionUpdate: 'agent_message_chunk' }, 'replacement'))).toThrow();
    expect(() => owner.incoming(frame({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Pixels' } }))).not.toThrow();
    expect(() => owner.response('session/prompt', { stopReason: 'cancelled' })).toThrow();
    owner.invalid = true; expect(() => owner.accepted()).toThrow();
  });
});

describe('observed native drain before scratch deletion and lock release', () => {
  test('root/descendant receipts exclude unrelated and zombie processes', () => {
    const root = identity(101), child = { ...identity(102), parent: 101 }, grandchild = { ...identity(103), parent: 102 };
    expect(antigravityMediaOwners([root, child, grandchild, identity(201), { ...identity(104), parent: 103, zombie: true }], 101)).toEqual([root, child, grandchild]);
    expect(() => antigravityMediaOwners([], 101)).toThrow();
    expect(() => assertAntigravityMediaOwnersGone([], [])).toThrow();
    expect(() => assertAntigravityMediaOwnersGone([root], [{ ...root, stopped: true }])).toThrow();
    expect(() => assertAntigravityMediaOwnersGone([root], [identity(101, 'replacement')])).not.toThrow();
  });
  test('awaits drain and checked receipts before deleting files or releasing scratch lock', async () => {
    const order: string[] = []; let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const cleanup = cleanupAntigravityMediaProbe(async () => { order.push('drain'); await pending; },
      async () => { order.push('gone'); }, async check => { check(); order.push('delete-lock'); });
    expect(order).toEqual(['drain']); release(); await cleanup; expect(order).toEqual(['drain', 'gone', 'delete-lock']);
  });
  test.each(['drain', 'receipt'])('failed %s retains scratch and lock', async phase => {
    const remove = jest.fn(), receipt = jest.fn(async () => { if (phase === 'receipt') throw new Error('unproved'); });
    await expect(cleanupAntigravityMediaProbe(async () => { if (phase === 'drain') throw new Error('unproved'); }, receipt, remove)).rejects.toThrow('unproved');
    expect(remove).not.toHaveBeenCalled();
  });
  test('late receipts and hung observation cannot imply cleanup success', async () => {
    let now = 0; const remove = jest.fn();
    await expect(cleanupAntigravityMediaProbe(async () => {}, async () => { now = 30_000; }, remove, () => now)).rejects.toThrow('retain private scratch lock');
    expect(remove).not.toHaveBeenCalled();
    await expect(antigravityMediaBounded(Promise.resolve('ready'), 100)).resolves.toBe('ready');
    await expect(antigravityMediaBounded(new Promise(() => {}), 1)).rejects.toThrow('retain private scratch lock');
  });
});
