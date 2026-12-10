import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import { expect as baseExpect } from '@playwright/test';
import type { SendMessageRequest } from '../src/contracts/streams';
import type { AntigravityUiScopeContext } from './antigravityUiScenarios';

const expect = baseExpect.configure({ timeout: 90_000 });

export interface AntigravityHistoryUiScopeResult {
  passed: boolean;
  inferenceAttempts: number;
  desktopResetPreservedDraftAndUpload: boolean;
  desktopReadOnlyHistoryStrippedPathsAndPreviewed: boolean;
  mobileSwitchPreservedDraftAndUpload: boolean;
  mobileResetPreservedDraftAndUpload: boolean;
  mobileReadOnlyHistoryNoPinAndPreviewed: boolean;
  noPromptReplay: boolean;
}

const HISTORY_FLAGS = [
  'desktopResetPreservedDraftAndUpload',
  'desktopReadOnlyHistoryStrippedPathsAndPreviewed',
  'mobileSwitchPreservedDraftAndUpload',
  'mobileResetPreservedDraftAndUpload',
  'mobileReadOnlyHistoryNoPinAndPreviewed',
  'noPromptReplay',
] as const;

export function antigravityHistoryUiScopeResult(input: AntigravityHistoryUiScopeResult): AntigravityHistoryUiScopeResult {
  const result = Object.fromEntries([
    'passed',
    'inferenceAttempts',
    ...HISTORY_FLAGS,
  ].map(key => [key, input[key as keyof typeof input]])) as unknown as AntigravityHistoryUiScopeResult;
  for (const key of ['passed', ...HISTORY_FLAGS] as const) {
    assert.equal(typeof result[key], 'boolean');
  }
  if (result.passed) {
    assert.equal(result.inferenceAttempts, 2, 'History UI scope expects exactly 2 native image turns (1 Desktop, 1 Mobile)');
    for (const key of HISTORY_FLAGS) assert.equal(result[key], true, `Missing history UI receipt: ${key}`);
  }
  return result;
}

async function createPixelPng(filePath: string): Promise<{ nonce: string; bytes: Buffer }> {
  const nonce = `HIST_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const canvas = createCanvas(800, 260);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 800, 260);
  ctx.fillStyle = 'black'; ctx.font = 'bold 42px sans-serif';
  ctx.fillText(nonce, 28, 120);
  const bytes = canvas.toBuffer('image/png');
  await fs.writeFile(filePath, bytes, { mode: 0o600 });
  return { nonce, bytes };
}

export async function runAntigravityHistoryUiScope(context: AntigravityUiScopeContext): Promise<AntigravityHistoryUiScopeResult> {
  const { page, base, headers, workspace, profileId, model, effort, onAttempt } = context;
  const result: AntigravityHistoryUiScopeResult = {
    passed: false,
    inferenceAttempts: 0,
    desktopResetPreservedDraftAndUpload: false,
    desktopReadOnlyHistoryStrippedPathsAndPreviewed: false,
    mobileSwitchPreservedDraftAndUpload: false,
    mobileResetPreservedDraftAndUpload: false,
    mobileReadOnlyHistoryNoPinAndPreviewed: false,
    noPromptReplay: false,
  };

  let totalMessagesSent = 0;
  page.on('request', req => {
    if (req.method() === 'POST' && /\/api\/chat\/conversations\/[^/]+\/message$/.test(req.url())) {
      totalMessagesSent += 1;
      const body = req.postDataJSON() as SendMessageRequest;
      assert.ok(Array.isArray(body.attachments) && body.attachments.length === 1 && typeof body.attachments[0].name === 'string');
    }
  });

  const createConv = async (title: string) => {
    const res = await page.request.post(`${base}/api/chat/conversations`, {
      headers,
      data: { title, workingDir: workspace, cliProfileId: profileId, backend: 'antigravity', model: model.id, effort },
    });
    assert.ok(res.ok());
    const conv = await res.json();
    for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
      const dis = await page.request.put(`${base}/api/chat/workspaces/${conv.workspaceId}/${feature}/enabled`, { headers, data: { enabled: false } });
      assert.ok(dis.ok());
    }
    const named = await page.request.put(`${base}/api/chat/conversations/${conv.id}`, { headers, data: { title } });
    assert.equal(named.status(), 200);
    return conv as { id: string; workspaceId: string; title: string };
  };

  const waitStreamIdle = async (convId: string) => {
    await expect.poll(async () => {
      const res = await page.request.get(`${base}/api/chat/active-streams`);
      assert.equal(res.status(), 200);
      return ((await res.json()).ids as string[]).includes(convId);
    }).toBe(false);
  };

  // --- 1. Desktop session history, reset preservation & read-only preview ---
  context.onStage('desktop-history');
  await page.setViewportSize({ width: 1280, height: 900 });
  const deskConv = await createConv('Desktop History Alpha');
  const deskPngPath = path.join(workspace, 'desk-history.png');
  const deskImg = await createPixelPng(deskPngPath);
  const deskKeepPngPath = path.join(workspace, 'desk-keep.png');
  await createPixelPng(deskKeepPngPath);

  await page.goto(`${base}/v2/`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Workspace filter').selectOption(deskConv.workspaceId);
  await page.locator(`.sb-row[data-conv-id="${deskConv.id}"]`).click();
  const deskComposer = page.locator('div.composer');
  await expect(deskComposer.locator('textarea')).toBeVisible();

  await page.locator('input[type="file"]').first().setInputFiles(deskPngPath);
  await expect(page.locator('.att-card.att-image').filter({ hasText: 'desk-history.png' })).toBeVisible();

  onAttempt();
  result.inferenceAttempts += 1;
  await deskComposer.locator('textarea').fill('Read only the visible identifier in the attached PNG and reply with that identifier only. Do not call tools.');
  await deskComposer.getByRole('button', { name: 'Send', exact: true }).click();
  await waitStreamIdle(deskConv.id);
  await expect(page.locator('.msg-agent').filter({ hasText: deskImg.nonce }).last()).toBeVisible();

  // Rename back to distinct title if first-turn naming changed it, then stage draft + pending PNG before Reset!
  await page.locator('input[type="file"]').first().setInputFiles(deskKeepPngPath);
  await expect(page.locator('.att-card.att-image').filter({ hasText: 'desk-keep.png' })).toBeVisible();
  await deskComposer.locator('textarea').fill('Desktop preserved draft across reset');

  await page.locator('button[title="Reset session"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click();

  await expect(page.locator('.msg-agent').filter({ hasText: deskImg.nonce })).toHaveCount(0);
  await expect(deskComposer.locator('textarea')).toHaveValue('Desktop preserved draft across reset');
  await expect(page.locator('.att-card.att-image').filter({ hasText: 'desk-keep.png' })).toBeVisible();
  result.desktopResetPreservedDraftAndUpload = true;

  // Open Sessions modal -> View Session 1 -> verify stripped upload syntax + file card Preview!
  await page.locator('button[title="Session history"]').click();
  const modal = page.getByRole('dialog', { name: 'Session History' });
  await expect(modal).toContainText('Session 1');
  await modal.locator('.sh-item').filter({ hasText: 'Session 1' }).getByRole('button', { name: 'View', exact: true }).click();

  const detailDialog = page.getByRole('dialog', { name: 'Session 1' });
  await expect(detailDialog).toContainText(deskImg.nonce);
  await expect(detailDialog).not.toContainText('[Uploaded file');
  await expect(detailDialog).toContainText('desk-history.png');
  await detailDialog.getByRole('button', { name: 'Preview', exact: true }).first().click();
  await expect(detailDialog.locator('img[alt*="desk-history.png"]')).toBeVisible();
  await detailDialog.getByRole('button', { name: /Back to Session/i }).click();
  await detailDialog.getByRole('button', { name: 'Close', exact: true }).click();
  result.desktopReadOnlyHistoryStrippedPathsAndPreviewed = true;

  // --- 2. Mobile switch/reset draft+upload preservation & read-only session viewer ---
  context.onStage('mobile-history');
  await page.setViewportSize({ width: 390, height: 844 });
  const mobConvA = await createConv('Mobile History One');
  const mobConvB = await createConv('Mobile History Two');
  void mobConvB;
  const mobPngPath = path.join(workspace, 'mob-history.png');
  const mobImg = await createPixelPng(mobPngPath);
  const mobKeepPngPath = path.join(workspace, 'mob-keep.png');
  await createPixelPng(mobKeepPngPath);

  await page.goto(`${base}/mobile/`, { waitUntil: 'domcontentloaded' });
  await page.locator('.conversation-card').filter({ hasText: 'Mobile History One' }).click();

  const mobComposer = page.locator('footer.composer');
  await expect(mobComposer.locator('textarea')).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles(mobPngPath);
  await expect(page.locator('.attachment-chip').filter({ hasText: 'mob-history.png' })).toBeVisible();

  onAttempt();
  result.inferenceAttempts += 1;
  await mobComposer.locator('textarea').fill('Read only the visible identifier in the attached PNG and reply with that identifier only. Do not call tools.');
  await mobComposer.getByRole('button', { name: 'Send', exact: true }).click();
  await waitStreamIdle(mobConvA.id);
  await expect(page.locator('.message.assistant').filter({ hasText: mobImg.nonce }).last()).toBeVisible();

  // Stage draft + pending PNG on Mobile History One, switch to Mobile History Two, then back -> preserved!
  await page.locator('input[type="file"]').first().setInputFiles(mobKeepPngPath);
  await expect(page.locator('.attachment-chip').filter({ hasText: 'mob-keep.png' })).toBeVisible();
  await mobComposer.locator('textarea').fill('Mobile preserved across switch and reset');

  await page.locator('button.nav-button.back').click();
  await page.locator('.conversation-card').filter({ hasText: 'Mobile History Two' }).click();
  await expect(mobComposer.locator('textarea')).toHaveValue('');
  await expect(page.locator('.attachment-chip')).toHaveCount(0);

  await page.locator('button.nav-button.back').click();
  await page.locator('.conversation-card').filter({ hasText: 'Mobile History One' }).click();
  await expect(mobComposer.locator('textarea')).toHaveValue('Mobile preserved across switch and reset');
  await expect(page.locator('.attachment-chip').filter({ hasText: 'mob-keep.png' })).toBeVisible();
  result.mobileSwitchPreservedDraftAndUpload = true;

  // Reset Session on Mobile History One -> preserves draft & completed upload!
  const prevSessionId = ((await (await page.request.get(`${base}/api/chat/conversations/${mobConvA.id}`)).json()) as { currentSessionId: string }).currentSessionId;
  page.once('dialog', d => void d.accept());
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Reset Session', exact: true }).click();
  await expect.poll(async () => ((await (await page.request.get(`${base}/api/chat/conversations/${mobConvA.id}`)).json()) as { currentSessionId: string }).currentSessionId === prevSessionId).toBe(false);

  await expect(page.locator('.message.assistant').filter({ hasText: mobImg.nonce })).toHaveCount(0);
  await expect(mobComposer.locator('textarea')).toHaveValue('Mobile preserved across switch and reset');
  await expect(page.locator('.attachment-chip').filter({ hasText: 'mob-keep.png' })).toBeVisible();
  result.mobileResetPreservedDraftAndUpload = true;

  // Open Sessions -> View Session 01 -> verify read-only viewer (no composer, no Pin button, image preview opens)!
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Sessions', exact: true }).click();
  const sessionsDialog = page.getByRole('dialog').filter({ hasText: 'Sessions' });
  await expect(sessionsDialog.locator('.session-card')).toHaveCount(2);
  await sessionsDialog.locator('.session-card').filter({ hasText: 'Session 01' }).getByRole('button', { name: 'View', exact: true }).click();

  const roScreen = page.locator('.session-viewer-screen');
  await expect(roScreen).toBeVisible();
  await expect(roScreen).toContainText(mobImg.nonce);
  await expect(roScreen.locator('button[title="Pin"]')).toHaveCount(0);
  await expect(roScreen.locator('textarea,footer.composer')).toHaveCount(0);
  await roScreen.locator('.file-card').filter({ hasText: 'mob-history.png' }).first().getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('dialog').filter({ hasText: 'mob-history.png' })).toBeVisible();
  result.mobileReadOnlyHistoryNoPinAndPreviewed = true;

  assert.equal(totalMessagesSent, 2, 'History scope must send exactly 2 messages with zero prompt replay');
  const finalMobConv = await (await page.request.get(`${base}/api/chat/conversations/${mobConvA.id}`)).json();
  assert.equal(finalMobConv.messages.length, 0);
  result.noPromptReplay = true;
  result.passed = true;
  return antigravityHistoryUiScopeResult(result);
}
