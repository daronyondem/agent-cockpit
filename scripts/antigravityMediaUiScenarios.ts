import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import { expect as baseExpect, type Route, type WebSocket } from '@playwright/test';
import type { AttachmentMeta, Conversation, QueuedMessage } from '../src/contracts/responses';
import type { SendMessageRequest } from '../src/contracts/streams';
import type { AttachmentOcrRequest, AttachmentOcrResponse } from '../src/contracts/uploads';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import { antigravityUiDecision, antigravityUiDecisionInput, assertAntigravityUiScopeSend, type AntigravityUiScopeContext } from './antigravityUiScenarios';

const expect = baseExpect.configure({ timeout: 90_000 });
export type AntigravityMediaUiScopeContext = AntigravityUiScopeContext;
export const ANTIGRAVITY_MEDIA_UI_LIMITS = { attempts: 8, deadlineMs: 600_000 } as const;
export const ANTIGRAVITY_MEDIA_UI_PROMPT = 'Look directly at the attached PNG using native image input. Reply with only the visible text, preserving every character. Do not read it as a disk file, run commands, use tools, access URLs, delegate or retry.';
const QUESTION_PROMPT = 'Use ask_question exactly once to ask "Choose a synthetic shape" with exactly two options "Square" and "Circle", single select. Wait for the answer, then reply exactly Square. Do not run commands, read/write files, invoke MCP, access URLs, delegate or retry.';
const FLAGS = ['desktop', 'mobile', 'nativeOcr', 'cachedOcr', 'lateDraftRetained', 'nativeImageReplies', 'queueReload', 'uploadMetadata', 'filenameReferences', 'selectionRetained', 'noPromptReplay'] as const;
export interface AntigravityMediaUiScopeResult {
  passed: boolean;
  inferenceAttempts: number;
  ocrRequests: number;
  messageRequests: number;
  uploads: number;
  imageReplies: number;
  renderedQuestions: number;
  liveTerminals: number;
  desktop: boolean;
  mobile: boolean;
  nativeOcr: boolean;
  cachedOcr: boolean;
  lateDraftRetained: boolean;
  nativeImageReplies: boolean;
  queueReload: boolean;
  uploadMetadata: boolean;
  filenameReferences: boolean;
  selectionRetained: boolean;
  noPromptReplay: boolean;
  composerQueueAdmissionCertified: false;
}

export function antigravityMediaUiScopeResult(input: AntigravityMediaUiScopeResult): AntigravityMediaUiScopeResult {
  const result = Object.fromEntries(['passed', ...FLAGS, 'composerQueueAdmissionCertified', 'inferenceAttempts', 'ocrRequests', 'messageRequests', 'uploads', 'imageReplies', 'renderedQuestions', 'liveTerminals'].map(key => [key, input[key as keyof typeof input]])) as unknown as AntigravityMediaUiScopeResult;
  for (const key of ['passed', ...FLAGS] as const) assert.equal(typeof result[key], 'boolean');
  assert.equal(result.composerQueueAdmissionCertified, false);
  const counts = { inferenceAttempts: 8, ocrRequests: 2, messageRequests: 6, uploads: 6, imageReplies: 4, renderedQuestions: 2, liveTerminals: 6 } as const;
  for (const [key, maximum] of Object.entries(counts)) {
    const value = result[key as keyof typeof counts]; assert.ok(Number.isSafeInteger(value) && value >= 0 && value <= maximum);
    if (result.passed) assert.equal(value, maximum, `Missing exact media count: ${key}`);
  }
  assert.equal(result.inferenceAttempts, result.ocrRequests + result.messageRequests);
  if (result.passed) for (const key of FLAGS) assert.equal(result[key], true, `Missing media outcome: ${key}`);
  return result;
}

export function antigravityMediaUiPng() {
  const text = `VISUAL ${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const name = `synthetic-${crypto.randomBytes(12).toString('hex')}.png`;
  const canvas = createCanvas(960, 180), drawing = canvas.getContext('2d');
  drawing.fillStyle = 'white'; drawing.fillRect(0, 0, 960, 180);
  drawing.fillStyle = 'black'; drawing.font = '48px monospace'; drawing.fillText(text, 30, 105);
  assert.ok(!name.includes(text)); return { text, name, buffer: canvas.toBuffer('image/png') };
}

export function assertAntigravityMediaUiSend(body: SendMessageRequest, context: Pick<AntigravityMediaUiScopeContext, 'profileId' | 'model' | 'effort'>, prompt: string, attachment?: AttachmentMeta, visualText?: string): void {
  const content = attachment ? `${prompt}\n\n[Uploaded files: ${attachment.path}]` : prompt;
  assertAntigravityUiScopeSend({ ...body, attachments: [] }, context, content);
  assert.deepEqual(body.attachments || [], attachment ? [{ name: attachment.name }] : []);
  if (visualText) assert.ok(!body.content.includes(visualText), 'Pixel answer leaked into prompt');
}

export function assertAntigravityMediaUiOcr(body: AttachmentOcrRequest, context: Pick<AntigravityMediaUiScopeContext, 'profileId' | 'model' | 'effort'>, attachment: AttachmentMeta): void {
  assert.deepEqual(body, { path: attachment.path, backend: 'antigravity', cliProfileId: context.profileId, model: context.model.id, effort: context.effort });
}

export function assertAntigravityMediaUiOutcomes(frame: BrowserStreamFrame, ownedIds: ReadonlySet<string>): void {
  if (frame.type !== 'tool_outcomes') return;
  assert.ok(Array.isArray(frame.outcomes) && frame.outcomes.length > 0, 'Missing media tool outcome');
  for (const outcome of frame.outcomes) {
    assert.ok(ownedIds.has(outcome.toolUseId), 'Unexpected media tool outcome');
    assert.equal(outcome.isError, false, 'Native media question tool failed');
    assert.equal(outcome.status, 'success', 'Native media question tool did not complete');
  }
}

export function antigravityMediaUiTool(frame: BrowserStreamFrame, questionMode: boolean, tools: Set<string>): void {
  if (frame.type !== 'tool_activity' || frame.isQuestion) return;
  assert.ok(questionMode && frame.tool === 'Tool' && typeof frame.id === 'string' && frame.id.startsWith('antigravity:'), 'Unexpected native tool; never grant commands');
  tools.add(frame.id!); assert.equal(tools.size, 1);
}

export function assertAntigravityMediaUiReplies(conversation: Conversation, immediate: string, queued: string): void {
  const replies = conversation.messages.filter(message => message.role === 'assistant' && message.turn === 'final').map(message => message.content.trim());
  assert.deepEqual(replies, [immediate, 'Square', queued], 'Native media question or image reply is incorrect');
}

/** Real app/native responses only; held OCR acknowledgements change timing, never bytes. */
export async function runAntigravityMediaUiScope(context: AntigravityMediaUiScopeContext): Promise<AntigravityMediaUiScopeResult> {
  const { page } = context, base = new URL(context.base);
  assert.equal(base.protocol, 'http:'); assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.pathname, '/'); assert.equal(base.search, ''); assert.equal(base.hash, '');
  assert.ok(path.isAbsolute(context.workspace));
  const directory = await fs.lstat(context.workspace); assert.ok(directory.isDirectory() && !directory.isSymbolicLink());
  const result = { passed: false, composerQueueAdmissionCertified: false, inferenceAttempts: 0, ocrRequests: 0, messageRequests: 0, uploads: 0, imageReplies: 0, renderedQuestions: 0, liveTerminals: 0,
    ...Object.fromEntries(FLAGS.map(key => [key, false])) } as AntigravityMediaUiScopeResult;
  const deadline = setTimeout(() => { void page.close().catch(() => {}); }, ANTIGRAVITY_MEDIA_UI_LIMITS.deadlineMs);
  const composer = () => page.locator('footer.composer,div.composer').first();
  const read = async (id: string): Promise<Conversation> => { const response = await page.request.get(`${context.base}/api/chat/conversations/${id}`); assert.equal(response.status(), 200); return response.json(); };
  const attempt = (kind: 'ocrRequests' | 'messageRequests') => {
    assert.ok(result.inferenceAttempts < ANTIGRAVITY_MEDIA_UI_LIMITS.attempts, 'Media attempt budget exhausted; no retry');
    context.onAttempt(); result.inferenceAttempts++; result[kind]++;
  };
  try {
    for (const mobile of [false, true]) {
      const side = mobile ? 'mobile' : 'desktop'; context.onStage(`${side}-media`);
      const created = await page.request.post(`${context.base}/api/chat/conversations`, { headers: context.headers,
        data: { title: `Antigravity ${side} synthetic media`, workingDir: context.workspace, backend: 'antigravity', cliProfileId: context.profileId, model: context.model.id, effort: context.effort } });
      assert.equal(created.status(), 200); const conversation = await created.json() as Conversation;
      for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
        const disabled = await page.request.put(`${context.base}/api/chat/workspaces/${conversation.workspaceId}/${feature}/enabled`, { headers: context.headers, data: { enabled: false } });
        assert.equal(disabled.status(), 200); assert.equal((await disabled.json()).enabled, false);
      }
      const url = `${context.base}/api/chat/conversations/${conversation.id}`;
      const named = await page.request.put(url, { headers: context.headers, data: { title: conversation.title } });
      assert.equal(named.status(), 200); assert.equal((await named.json()).titleManuallySet, true);
      const open = async () => {
        await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
        await page.goto(`${context.base}/${mobile ? 'mobile' : 'v2'}/`);
        if (mobile) await page.locator('.conversation-card').filter({ hasText: (await read(conversation.id)).title }).click();
        else { await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId); await page.locator(`.sb-row[data-conv-id="${conversation.id}"]`).click(); }
        await expect(composer().locator('textarea')).toBeVisible();
        if (mobile) {
          await page.locator('.composer-profile').click(); const settings = page.getByRole('dialog').filter({ hasText: 'Run Settings' });
          const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          await expect(settings.getByRole('button').filter({ hasText: new RegExp(`^(?:${escape(context.model.label)}|${escape(context.model.id)} \\(saved\\))$`) })).toHaveClass(/selected/);
          await expect(settings.getByRole('button', { name: new RegExp(`^${context.effort}(?: \\(saved\\))?$`) })).toHaveClass(/selected/);
          await settings.getByRole('button', { name: 'Close', exact: true }).click();
        } else {
          await expect(composer().getByLabel(/^(CLI Profile|CLI profile locked for this session)$/)).toHaveValue(context.profileId);
          await expect(page.getByLabel('Model', { exact: true })).toHaveValue(context.model.id);
          await expect(page.getByLabel('Adaptive reasoning effort', { exact: true })).toHaveValue(context.effort);
        }
        const saved = await read(conversation.id);
        assert.equal(saved.backend, 'antigravity'); assert.equal(saved.cliProfileId, context.profileId); assert.equal(saved.model, context.model.id); assert.equal(saved.effort, context.effort);
      };
      const expected: Array<{ prompt: string; attachment?: AttachmentMeta; visual?: string }> = [];
      let failure: unknown, questionId: string | undefined, questionMode = false, currentSocket: WebSocket | undefined, collecting = true;
      const tools = new Set<string>(); let releaseOcr: (() => void) | undefined, retiring: Promise<void> | undefined;
      const fail = (error: unknown) => {
        failure ??= error;
        retiring ??= page.request.post(`${url}/abort`, { headers: context.headers }).then(response => { assert.ok(response.ok(), 'Unexpected native activity did not drain'); });
        void retiring.catch(() => {});
      };
      const admit = async (route: Route) => {
        if (route.request().method() !== 'POST') { await route.continue(); return; }
        try {
          const next = expected.shift(); assert.ok(next, 'Unexpected prompt/replay');
          assertAntigravityMediaUiSend(route.request().postDataJSON(), context, next.prompt, next.attachment, next.visual);
          questionMode = next.prompt === QUESTION_PROMPT; attempt('messageRequests');
          await route.continue();
        } catch (error) { fail(error); await route.abort(); }
      };
      const watch = (socket: WebSocket) => {
        if (!socket.url().includes(conversation.id)) return;
        currentSocket = socket; let replay = false;
        socket.on('framereceived', raw => {
          if (!collecting || socket !== currentSocket) return;
          try {
            assert.ok(Buffer.byteLength(String(raw.payload)) < 1024 * 1024);
            const frame = JSON.parse(String(raw.payload)) as BrowserStreamFrame;
            if (frame.type === 'replay_start') replay = true;
            else if (frame.type === 'replay_end') replay = false;
            const decision = antigravityUiDecision(frame, questionMode ? { kind: 'question' } : undefined);
            if (decision) { assert.ok(!questionId || questionId === decision); if (!questionId) result.renderedQuestions++; questionId = decision; }
            antigravityMediaUiTool(frame, questionMode, tools);
            if (replay) return;
            assert.ok(frame.type !== 'error', 'Native media turn failed; never resend');
            assertAntigravityMediaUiOutcomes(frame, new Set([...tools, ...(questionId ? [questionId] : [])]));
            if (frame.type === 'done') result.liveTerminals++;
          } catch (error) { fail(error); }
        });
      };
      const check = () => { if (failure) throw failure; };
      const send = async (prompt: string) => {
        await composer().locator('textarea').fill(prompt);
        const reply = page.waitForResponse(response => response.url() === `${url}/message` && response.request().method() === 'POST');
        await composer().getByRole('button', { name: 'Send', exact: true }).click(); assert.equal((await reply).status(), 200); check();
      };
      const upload = async () => {
        const image = antigravityMediaUiPng();
        const response = page.waitForResponse(response => response.url() === `${url}/upload` && response.request().method() === 'POST');
        await page.locator('input[type=file]').first().setInputFiles({ name: image.name, mimeType: 'image/png', buffer: image.buffer });
        const received = await response; assert.equal(received.status(), 200); const payload = await received.json() as { files: AttachmentMeta[] };
        assert.equal(payload.files.length, 1); const meta = payload.files[0];
        assert.equal(meta.kind, 'image'); assert.equal(meta.size, image.buffer.length); assert.ok(path.isAbsolute(meta.path));
        assert.ok(meta.name.endsWith(image.name)); assert.equal(path.basename(meta.path), meta.name);
        assert.equal(path.basename(path.dirname(meta.path)), conversation.id); assert.ok(!meta.path.includes(image.text)); result.uploads++;
        const chip = page.locator(mobile ? '.attachment-chip' : '.att-card.att-image').filter({ hasText: mobile ? image.name : meta.name });
        await expect(chip.getByRole('button', { name: mobile ? 'OCR' : 'OCR image to Markdown', exact: true })).toBeEnabled();
        return { ...image, meta, chip };
      };
      const complete = async (text: string, image = false) => {
        await expect.poll(async () => { check(); return (await read(conversation.id)).messages.filter(message => message.role === 'assistant' && message.turn === 'final').at(-1)?.content.trim(); }).toBe(text);
        await expect.poll(async () => { check(); const response = await page.request.get(`${context.base}/api/chat/active-streams`); assert.equal(response.status(), 200); return (await response.json()).ids.includes(conversation.id); }).toBe(false);
        await expect((mobile ? page.locator('.message.assistant') : page.locator('.msg-agent')).filter({ hasText: text }).last()).toBeVisible();
        if (image) result.imageReplies++;
      };
      const queue = async (): Promise<QueuedMessage[]> => { const response = await page.request.get(`${url}/queue`); assert.equal(response.status(), 200); return (await response.json()).queue; };
      await page.route(`${url}/message`, admit); page.on('websocket', watch);
      try {
        await open(); const ocrImage = await upload(); let ocrPosts = 0;
        const held = new Promise<void>(resolve => { releaseOcr = resolve; });
        let native!: (response: AttachmentOcrResponse) => void, rejectNative!: (error: unknown) => void, ocrReady = false;
        const nativeResult = new Promise<AttachmentOcrResponse>((resolve, reject) => { native = resolve; rejectNative = reject; });
        void nativeResult.catch(() => {});
        await page.route(`${url}/attachments/ocr`, async route => {
          try {
            assert.equal(++ocrPosts, 1, 'Cached OCR invoked native inference again');
            assertAntigravityMediaUiOcr(route.request().postDataJSON(), context, ocrImage.meta); attempt('ocrRequests');
            const response = await route.fetch({ timeout: 90_000, maxRetries: 0 }); assert.equal(response.status(), 200);
            const payload = await response.json() as AttachmentOcrResponse; assert.ok(payload.markdown.includes(ocrImage.text));
            native(payload); ocrReady = true; await held; await route.fulfill({ response });
          } catch (error) { fail(error); rejectNative(error); await route.abort(); }
        });
        const draft = composer().locator('textarea'); await draft.fill('OLDER DRAFT ');
        await ocrImage.chip.getByRole('button', { name: mobile ? 'OCR' : 'OCR image to Markdown', exact: true }).click();
        await expect.poll(() => { check(); return result.ocrRequests; }).toBe(mobile ? 2 : 1);
        await expect.poll(() => { check(); return ocrReady; }).toBe(true);
        assert.ok((await nativeResult).markdown.includes(ocrImage.text)); const newer = `NEWER ${crypto.randomBytes(8).toString('hex')}`;
        await draft.fill(newer); assert.ok(releaseOcr); releaseOcr();
        await expect.poll(() => draft.inputValue()).toContain(ocrImage.text);
        const firstInsertion = await draft.inputValue(); assert.ok(firstInsertion.includes(newer) && !firstInsertion.includes('OLDER DRAFT'));
        const cached = ocrImage.chip.getByRole('button', { name: mobile ? 'Insert OCR' : 'OCR image to Markdown', exact: true });
        await expect(cached).toBeEnabled(); if (!mobile) await expect(cached).toHaveAttribute('title', 'Insert OCR Markdown (cached)');
        await cached.click(); await expect.poll(async () => (await draft.inputValue()).split(ocrImage.text).length - 1).toBe(2);
        assert.equal(ocrPosts, 1); await ocrImage.chip.getByRole('button', { name: 'Remove', exact: true }).click();
        await page.unroute(`${url}/attachments/ocr`); await draft.fill('');
        const immediate = await upload(); expected.push({ prompt: ANTIGRAVITY_MEDIA_UI_PROMPT, attachment: immediate.meta, visual: immediate.text });
        await send(ANTIGRAVITY_MEDIA_UI_PROMPT); await complete(immediate.text, true);
        expected.push({ prompt: QUESTION_PROMPT }); await send(QUESTION_PROMPT);
        const panel = mobile ? page.locator('.interaction-card') : page.getByRole('group', { name: 'Clarifying question' });
        await expect.poll(() => { check(); return !!questionId; }).toBe(true); await expect(panel).toContainText('Choose a synthetic shape');
        await expect(panel.locator('textarea,input')).toHaveCount(0);
        const queued = await upload();
        expected.push({ prompt: ANTIGRAVITY_MEDIA_UI_PROMPT, attachment: queued.meta, visual: queued.text });
        // Both clients intentionally disable composer queue admission during a pending question.
        if (mobile) await expect(composer().getByRole('button', { name: 'Queue', exact: true })).toBeDisabled();
        else await expect(composer().getByRole('button', { name: 'Queue behind current run', exact: true })).toHaveCount(0);
        const queuedItem = { content: ANTIGRAVITY_MEDIA_UI_PROMPT, attachments: [queued.meta] };
        const persisted = await page.request.put(`${url}/queue`, { headers: context.headers, data: { queue: [queuedItem] } });
        assert.equal(persisted.status(), 200);
        await expect.poll(queue).toEqual([queuedItem]);
        await open(); await expect.poll(queue).toEqual([queuedItem]);
        await expect(panel).toBeVisible();
        const label = await panel.getByRole('button', { name: '(Recommended) Square', exact: true }).count() ? '(Recommended) Square' : 'Square';
        await expect(panel.getByRole('button')).toHaveText([label, 'Circle']);
        const answered = page.waitForResponse(response => response.url() === `${url}/input` && response.request().method() === 'POST');
        await panel.getByRole('button', { name: label, exact: true }).click(); const answer = await answered;
        assert.equal(answer.status(), 200); assert.deepEqual(answer.request().postDataJSON(), antigravityUiDecisionInput(questionId!, label, { kind: 'question' }));
        await complete(queued.text, true); await expect.poll(queue).toEqual([]); assert.equal(expected.length, 0); check();
        const saved = await read(conversation.id), users = saved.messages.filter(message => message.role === 'user');
        assertAntigravityMediaUiReplies(saved, immediate.text, queued.text);
        assert.equal(users.length, 3); assert.ok(saved.externalSessionId);
        assert.equal(users[0].content.includes(immediate.text), false); assert.equal(users[2].content.includes(queued.text), false);
        await expect.poll(() => { check(); return result.liveTerminals; }).toBe(mobile ? 6 : 3);
        result[side] = true;
      } catch (error) { fail(error); throw error; } finally {
        collecting = false; releaseOcr?.(); page.off('websocket', watch); await page.unroute(`${url}/message`, admit); await page.unroute(`${url}/attachments/ocr`);
        await retiring;
      }
    }
    for (const flag of FLAGS) result[flag] = true;
    result.passed = true; return antigravityMediaUiScopeResult(result);
  } finally { clearTimeout(deadline); }
}
