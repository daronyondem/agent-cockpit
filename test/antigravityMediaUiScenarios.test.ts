import { loadImage } from '@napi-rs/canvas';
import {
  ANTIGRAVITY_MEDIA_UI_LIMITS, ANTIGRAVITY_MEDIA_UI_PROMPT, antigravityMediaUiPng,
  antigravityMediaUiScopeResult, assertAntigravityMediaUiOcr, assertAntigravityMediaUiSend,
  assertAntigravityMediaUiOutcomes, assertAntigravityMediaUiReplies,
  antigravityMediaUiTool,
  type AntigravityMediaUiScopeResult,
} from '../scripts/antigravityMediaUiScenarios';
import type { AttachmentMeta, Conversation } from '../src/contracts/responses';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { SendMessageRequest } from '../src/contracts/streams';

const selection = { profileId: 'synthetic-profile', model: { id: 'native-model', label: 'Native model' }, effort: 'low' as const };
const meta: AttachmentMeta = { name: 'synthetic-random.png', path: '/private/tmp/fixture/artifacts/conversation/synthetic-random.png', kind: 'image', size: 1234, meta: '1.2 KB' };
const result = (): AntigravityMediaUiScopeResult => ({ passed: true, inferenceAttempts: 8, ocrRequests: 2, messageRequests: 6,
  uploads: 6, imageReplies: 4, renderedQuestions: 2, liveTerminals: 6, desktop: true, mobile: true, nativeOcr: true,
  cachedOcr: true, lateDraftRetained: true, nativeImageReplies: true, queueReload: true, uploadMetadata: true,
  filenameReferences: true, selectionRetained: true, noPromptReplay: true, composerQueueAdmissionCertified: false });
const send = (): SendMessageRequest => ({ backend: 'antigravity', cliProfileId: selection.profileId, model: selection.model.id,
  effort: selection.effort, content: `${ANTIGRAVITY_MEDIA_UI_PROMPT}\n\n[Uploaded files: ${meta.path}]`, attachments: [{ name: meta.name }] });

describe('bounded native Antigravity media browser scope', () => {
  test('fresh visual challenges are valid PNGs with unrelated random filenames and no answer in the prompt', async () => {
    const first = antigravityMediaUiPng(), second = antigravityMediaUiPng();
    expect(first.buffer.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const image = await loadImage(first.buffer); expect([image.width, image.height]).toEqual([960, 180]);
    expect(first.text).toMatch(/^VISUAL [A-F0-9]{12}$/); expect(first.name).toMatch(/^synthetic-[a-f0-9]{24}\.png$/);
    expect(first.text).not.toBe(second.text); expect(first.name).not.toBe(second.name); expect(first.buffer.equals(second.buffer)).toBe(false);
    expect(first.name).not.toContain(first.text); expect(ANTIGRAVITY_MEDIA_UI_PROMPT).not.toContain(first.text);
    expect(ANTIGRAVITY_MEDIA_UI_LIMITS).toEqual({ attempts: 8, deadlineMs: 600_000 });
  });

  test('immediate and drained image sends require exact server filename references and selection, not trusted client paths', () => {
    expect(() => assertAntigravityMediaUiSend(send(), selection, ANTIGRAVITY_MEDIA_UI_PROMPT, meta, 'VISUAL ABC123456789')).not.toThrow();
    for (const change of [{ backend: 'claude-code' }, { cliProfileId: 'fallback' }, { model: 'auto' }, { effort: 'high' as const },
      { attachments: undefined }, { attachments: [] }, { attachments: [{ name: 'different.png' }] },
      { attachments: [{ name: meta.name, path: meta.path }] }, { attachments: [{ name: meta.name, kind: 'image' }] },
      { attachments: [{ name: meta.name }, { name: meta.name }] }, { content: ANTIGRAVITY_MEDIA_UI_PROMPT }]) {
      expect(() => assertAntigravityMediaUiSend({ ...send(), ...change }, selection, ANTIGRAVITY_MEDIA_UI_PROMPT, meta)).toThrow();
    }
    const plain = { ...send(), content: 'Ask one question', attachments: [] };
    expect(() => assertAntigravityMediaUiSend(plain, selection, plain.content)).not.toThrow();
    expect(() => assertAntigravityMediaUiSend(send(), selection, ANTIGRAVITY_MEDIA_UI_PROMPT, meta, 'native image input')).toThrow('Pixel answer leaked');
  });

  test('OCR retains the upload path and invocation-only native model, profile and effort without alternate providers', () => {
    const body = { path: meta.path, backend: 'antigravity', cliProfileId: selection.profileId, model: selection.model.id, effort: selection.effort };
    expect(() => assertAntigravityMediaUiOcr(body, selection, meta)).not.toThrow();
    for (const change of [{ path: '/outside.png' }, { backend: 'claude-code' }, { cliProfileId: 'fallback' }, { model: 'auto' },
      { effort: 'high' as const }, { model: undefined }, { filename: meta.name }, { allowTools: true }]) {
      expect(() => assertAntigravityMediaUiOcr({ ...body, ...change }, selection, meta)).toThrow();
    }
  });

  test('failed, interrupted and foreign question-tool outcomes cannot pass media acceptance', () => {
    const owned = new Set(['antigravity:question-tool', 'antigravity-question:decision']);
    const outcome = { toolUseId: 'antigravity:question-tool', isError: false, status: 'success', outcome: 'completed' };
    const frame: BrowserStreamFrame = { type: 'tool_outcomes', outcomes: [outcome] };
    expect(() => assertAntigravityMediaUiOutcomes(frame, owned)).not.toThrow();
    expect(() => assertAntigravityMediaUiOutcomes({ type: 'done' }, owned)).not.toThrow();
    for (const change of [{ isError: true }, { status: 'warning' }, { status: 'cancelled' }, { toolUseId: 'foreign' }]) {
      expect(() => assertAntigravityMediaUiOutcomes({ ...frame, outcomes: [{ ...outcome, ...change }] }, owned)).toThrow();
    }
    expect(() => assertAntigravityMediaUiOutcomes({ type: 'tool_outcomes', outcomes: [] }, owned)).toThrow();
  });

  test('a queued image success cannot conceal an incorrect or missing question reply', () => {
    const conversation = (replies: string[]) => ({ messages: replies.map(content => ({ role: 'assistant', turn: 'final', content })) }) as Conversation;
    expect(() => assertAntigravityMediaUiReplies(conversation(['VISUAL FIRST', 'Square', 'VISUAL LAST']), 'VISUAL FIRST', 'VISUAL LAST')).not.toThrow();
    for (const replies of [['VISUAL FIRST', 'Circle', 'VISUAL LAST'], ['VISUAL FIRST', 'VISUAL LAST'],
      ['VISUAL FIRST', 'Square', 'VISUAL LAST', 'unexpected'], ['VISUAL WRONG', 'Square', 'VISUAL LAST']]) {
      expect(() => assertAntigravityMediaUiReplies(conversation(replies), 'VISUAL FIRST', 'VISUAL LAST')).toThrow();
    }
  });

  test('replayed question-tool starts retain ownership for later live completion without admitting other tools', () => {
    const tools = new Set<string>();
    const start: BrowserStreamFrame = { type: 'tool_activity', tool: 'Tool', id: 'antigravity:question-tool' };
    antigravityMediaUiTool({ type: 'replay_start' }, true, tools); antigravityMediaUiTool(start, true, tools);
    antigravityMediaUiTool({ type: 'replay_end' }, true, tools);
    expect(() => assertAntigravityMediaUiOutcomes({ type: 'tool_outcomes', outcomes: [{
      toolUseId: start.id!, isError: false, status: 'success', outcome: 'completed',
    }] }, tools)).not.toThrow();
    expect(() => antigravityMediaUiTool(start, true, tools)).not.toThrow();
    expect(() => antigravityMediaUiTool(start, false, tools)).toThrow();
    expect(() => antigravityMediaUiTool({ ...start, tool: 'Bash' }, true, tools)).toThrow();
    expect(() => antigravityMediaUiTool({ ...start, id: 'antigravity:another-tool' }, true, tools)).toThrow();
  });

  test('successful receipts require every exact outcome and fixed count without overstating composer admission', () => {
    expect(antigravityMediaUiScopeResult(result())).toEqual(result());
    for (const [key, value] of Object.entries(result())) {
      if (key !== 'passed' && typeof value === 'boolean' && value) expect(() => antigravityMediaUiScopeResult({ ...result(), [key]: false })).toThrow();
      if (typeof value === 'number') {
        expect(() => antigravityMediaUiScopeResult({ ...result(), [key]: value - 1 })).toThrow();
        expect(() => antigravityMediaUiScopeResult({ ...result(), [key]: value + 1 })).toThrow();
      }
    }
    expect(() => antigravityMediaUiScopeResult({ ...result(), composerQueueAdmissionCertified: true } as unknown as AntigravityMediaUiScopeResult)).toThrow();
    expect(() => antigravityMediaUiScopeResult({ ...result(), queueReload: 'yes' } as unknown as AntigravityMediaUiScopeResult)).toThrow();
  });

  test('failed receipts retain partial counts but cannot exceed budgets, miscount inference or expose payloads', () => {
    const failed = { ...result(), passed: false, inferenceAttempts: 3, ocrRequests: 1, messageRequests: 2 };
    expect(antigravityMediaUiScopeResult(failed).passed).toBe(false);
    for (const value of [-1, 0.5, NaN, Infinity, 9]) expect(() => antigravityMediaUiScopeResult({ ...failed, inferenceAttempts: value })).toThrow();
    expect(() => antigravityMediaUiScopeResult({ ...failed, inferenceAttempts: 4 })).toThrow();
    const extra = Object.assign({}, failed, { nativeText: 'private prose', account: 'private account', filename: '/private/fixture.png', decisionId: 'opaque private' });
    const published = antigravityMediaUiScopeResult(extra);
    expect(JSON.stringify(published)).not.toMatch(/private|nativeText|account|filename"|decisionId/);
    expect(Object.values(published).every(value => typeof value === 'number' || typeof value === 'boolean')).toBe(true);
  });
});
