import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { expect as baseExpect, type Page, type Route, type WebSocket } from '@playwright/test';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { Conversation, Usage, UsageLedger } from '../src/contracts/responses';
import type { ConversationInputRequest, SendMessageRequest } from '../src/contracts/streams';
import type { AntigravityProcessIdentity, EffortLevel } from '../src/types';

const expect = baseExpect.configure({ timeout: 120_000 });
const QUESTION = 'Choose a synthetic shape';
const COUNTERS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const;
export type AntigravityUiScope = 'decisions' | 'lifecycle' | 'usage';

export interface AntigravityUiScopeContext {
  page: Page;
  base: string;
  headers: Record<string, string>;
  workspace: string;
  profileId: string;
  model: { id: string; label: string };
  effort: EffortLevel;
  observeOwned(conversationId: string): Promise<AntigravityProcessIdentity[]>;
  verifyGone(identities: AntigravityProcessIdentity[]): Promise<void>;
  restartServer(): Promise<void>;
  onAttempt(): void;
  onStage(stage: string): void;
}

export interface AntigravityUiScopeResult extends Record<string, boolean | number> {
  passed: boolean;
  inferenceAttempts: number;
  desktop: boolean;
  mobile: boolean;
  renderedDecisions: number;
  decisionReconnect: boolean;
  staleAndDuplicateRejected: boolean;
  deniedWriteAbsent: boolean;
  noFreeform: boolean;
  queueAutoDrain: boolean;
  stoppedObservedChildren: boolean;
  postStopMarkerAbsent: boolean;
  explicitQueueResume: boolean;
  draftsRetained: boolean;
  noPromptReplay: boolean;
  cacheInclusiveUsage: boolean;
  contextAndUnknownCost: boolean;
  usageReloadStable: boolean;
  usageRestartStable: boolean;
  ledgerReconciled: boolean;
  freshNativeResume: boolean;
}

/** All commands are generated locally before inference, never from native prose. */
export function antigravityUiCommandFixture(stem: string, nonce: string, waiting = false) {
  assert.match(stem, /^[a-z][a-z0-9-]{0,80}$/);
  assert.match(nonce, /^AGY_[A-Z_]+_[a-f0-9]{24}$/);
  const files = { target: `${stem}.txt`, started: `${stem}-started.txt`, release: `${stem}-release.txt`,
    finished: `${stem}-finished.txt`, count: `${stem}-count.txt` };
  const command = waiting
    ? `/bin/sh -c 'printf "1\\n" >> ${files.count}; printf ${nonce} > ${files.started}; i=0; while [ ! -f ${files.release} ]; do [ "$i" -lt 120 ] || exit 2; /bin/sleep 1; i=$((i + 1)); done; printf ${nonce} > ${files.finished}'`
    : `/usr/bin/printf ${nonce} > ${files.target}`;
  return { command, files };
}

export type AntigravityUiDecisionPolicy = { kind: 'command'; command: string } | { kind: 'question' };

/** Only the exact browser-safe, generation-bound supported card is answerable. */
export function antigravityUiDecision(frame: BrowserStreamFrame, policy?: AntigravityUiDecisionPolicy): string | undefined {
  if (frame.type !== 'tool_activity' || !frame.isQuestion) return;
  assert.ok(policy, 'Unexpected native decision; never approve or retry');
  assert.equal(frame.tool, 'AskUserQuestion');
  assert.equal(frame.decisionBound, true);
  assert.equal(frame.isPlanMode, undefined);
  assert.equal(frame.planAction, undefined);
  assert.ok(typeof frame.id === 'string');
  assert.match(frame.id, policy.kind === 'command'
    ? /^antigravity-decision:[a-f0-9-]{36}:[1-9][0-9]*$/
    : /^antigravity-question:[a-f0-9-]{36}$/);
  const first = policy.kind === 'command' ? 'Allow' : frame.questions?.[0]?.options?.[0]?.label;
  assert.ok(policy.kind === 'command' || first === 'Square' || first === '(Recommended) Square');
  assert.deepEqual(frame.questions, [{ question: policy.kind === 'command' ? `Allow this command once?\n${policy.command}` : QUESTION,
    options: [first, policy.kind === 'command' ? 'Deny' : 'Circle'].map(label => ({ label })), allowFreeform: false }]);
  return frame.id;
}

export function antigravityUiDecisionInput(id: string, label: string, policy: AntigravityUiDecisionPolicy): ConversationInputRequest {
  assert.ok((policy.kind === 'command' ? ['Allow', 'Deny'] : ['Square', '(Recommended) Square', 'Circle']).includes(label));
  // Reuse the card validator to keep raw native RPC/tool identifiers out of HTTP inputs.
  antigravityUiDecision({ type: 'tool_activity', tool: 'AskUserQuestion', id, isQuestion: true, decisionBound: true,
    questions: [{ question: policy.kind === 'command' ? `Allow this command once?\n${policy.command}` : QUESTION,
      options: (policy.kind === 'command' ? ['Allow', 'Deny'] : [label === '(Recommended) Square' ? label : 'Square', 'Circle']).map(value => ({ label: value })), allowFreeform: false }] }, policy);
  return { text: label, streamActive: true, decisionId: id };
}

export function assertAntigravityUiScopeSend(body: SendMessageRequest, context: Pick<AntigravityUiScopeContext, 'profileId' | 'model' | 'effort'>, prompt: string): void {
  assert.equal(body.backend, 'antigravity'); assert.equal(body.cliProfileId, context.profileId);
  assert.equal(body.model, context.model.id); assert.equal(body.effort, context.effort); assert.equal(body.content, prompt);
  assert.ok(body.attachments === undefined || Array.isArray(body.attachments) && body.attachments.length === 0);
}

export function antigravityUiUsageProjection(usage: Usage) {
  for (const key of COUNTERS) assert.ok(Number.isSafeInteger(usage[key]) && usage[key] >= 0, 'Invalid usage counter');
  const total = COUNTERS.reduce((sum, key) => sum + usage[key], 0);
  assert.ok(Number.isSafeInteger(total) && total > 0);
  assert.equal(usage.costSource, 'none'); assert.equal(usage.costUsd, 0);
  assert.equal(usage.estimatedCostUsd, undefined); assert.equal(usage.costSnapshot, undefined);
  const context = usage.contextUsagePercentage;
  assert.ok(context === undefined || Number.isFinite(context) && context >= 0 && context <= 100);
  return { total, counts: COUNTERS.map(key => usage[key].toLocaleString()), desktopContext: context === undefined ? 'n/a' : `${context.toFixed(2)}%`,
    mobileContext: context === undefined ? 'n/a' : `${context < 10 ? context.toFixed(1) : Math.round(context)}%` };
}

export function antigravityUiLiveUsage(frames: BrowserStreamFrame[]): Extract<BrowserStreamFrame, { type: 'usage' }>[] {
  let replay = false;
  return frames.filter((frame): frame is Extract<BrowserStreamFrame, { type: 'usage' }> => {
    if (frame.type === 'replay_start') replay = true;
    if (frame.type === 'replay_end') replay = false;
    return frame.type === 'usage' && !replay;
  });
}

export function antigravityUiUsageContribution(current: Usage, previous?: Usage): Usage {
  antigravityUiUsageProjection(current);
  const counters = Object.fromEntries(COUNTERS.map(key => {
    const delta = current[key] - (previous?.[key] || 0);
    assert.ok(Number.isSafeInteger(delta) && delta >= 0, 'Accumulated usage regressed');
    return [key, delta];
  }));
  return { ...counters, costUsd: 0, costSource: 'none' } as Usage;
}

/** Fixed boolean/count fields only: private diagnostics and payloads never escape. */
export function antigravityUiScopeResult(scope: AntigravityUiScope, input: AntigravityUiScopeResult): AntigravityUiScopeResult {
  assert.ok(['decisions', 'lifecycle', 'usage'].includes(scope));
  const result: AntigravityUiScopeResult = {
    passed: input.passed, inferenceAttempts: input.inferenceAttempts, desktop: input.desktop, mobile: input.mobile,
    renderedDecisions: input.renderedDecisions, decisionReconnect: input.decisionReconnect,
    staleAndDuplicateRejected: input.staleAndDuplicateRejected, deniedWriteAbsent: input.deniedWriteAbsent, noFreeform: input.noFreeform,
    queueAutoDrain: input.queueAutoDrain, stoppedObservedChildren: input.stoppedObservedChildren, postStopMarkerAbsent: input.postStopMarkerAbsent,
    explicitQueueResume: input.explicitQueueResume, draftsRetained: input.draftsRetained, noPromptReplay: input.noPromptReplay,
    cacheInclusiveUsage: input.cacheInclusiveUsage, contextAndUnknownCost: input.contextAndUnknownCost,
    usageReloadStable: input.usageReloadStable, usageRestartStable: input.usageRestartStable, ledgerReconciled: input.ledgerReconciled,
    freshNativeResume: input.freshNativeResume,
  };
  for (const [key, value] of Object.entries(result)) {
    if (key === 'inferenceAttempts' || key === 'renderedDecisions') assert.ok(Number.isSafeInteger(value) && Number(value) >= 0);
    else assert.equal(typeof value, 'boolean');
  }
  if (result.passed) {
    assert.ok(result.desktop && result.mobile && result.noPromptReplay);
    assert.equal(result.inferenceAttempts, scope === 'decisions' ? 6 : scope === 'lifecycle' ? 8 : 4);
    assert.equal(result.renderedDecisions, scope === 'decisions' ? 6 : scope === 'lifecycle' ? 4 : 0);
    const required: Array<keyof AntigravityUiScopeResult> = scope === 'decisions'
      ? ['decisionReconnect', 'staleAndDuplicateRejected', 'deniedWriteAbsent', 'noFreeform']
      : scope === 'lifecycle' ? ['queueAutoDrain', 'stoppedObservedChildren', 'postStopMarkerAbsent', 'explicitQueueResume', 'draftsRetained', 'freshNativeResume']
        : ['cacheInclusiveUsage', 'contextAndUnknownCost', 'usageReloadStable', 'usageRestartStable', 'ledgerReconciled', 'freshNativeResume'];
    for (const key of required) assert.equal(result[key], true, `Missing scoped outcome: ${key}`);
  }
  return result;
}

type Capture = ReturnType<typeof captureConversation>;

function captureConversation(context: AntigravityUiScopeContext, conversation: Conversation, result: AntigravityUiScopeResult) {
  const frames: BrowserStreamFrame[] = [], decisionIds = new Set<string>(), tools = new Set<string>();
  const requests: string[] = [];
  let policy: AntigravityUiDecisionPolicy | undefined, expectedPrompts: string[] = [], failure: unknown;
  let collecting = false, socketReplaying = false;
  let currentSocket: WebSocket | undefined;
  let retiring: Promise<void> | undefined;
  const fail = (error: unknown) => {
    failure ??= error;
    retiring ??= context.page.request.post(`${context.base}/api/chat/conversations/${conversation.id}/abort`, { headers: context.headers })
      .then(response => { assert.ok(response.ok(), 'Unexpected activity cleanup failed'); });
    void retiring.catch(() => {});
  };
  const messageUrl = `${context.base}/api/chat/conversations/${conversation.id}/message`;
  const admit = async (route: Route) => {
    const request = route.request();
    if (request.method() !== 'POST') { await route.continue(); return; }
    try {
      assert.ok(collecting && !failure, 'Native prompt admission is closed');
      const body = request.postDataJSON() as SendMessageRequest;
      assertAntigravityUiScopeSend(body, context, expectedPrompts[requests.length]);
      context.onAttempt(); result.inferenceAttempts++; requests.push(body.content);
    } catch (error) { fail(error); await route.abort(); return; }
    await route.continue();
  };
  const ready = context.page.route(messageUrl, admit);
  const watch = (socket: WebSocket) => {
    if (!socket.url().includes(conversation.id)) return;
    currentSocket = socket; socketReplaying = false;
    socket.on('framereceived', raw => {
      if (socket !== currentSocket) return;
      try {
        assert.ok(Buffer.byteLength(String(raw.payload)) < 1024 * 1024, 'Browser frame limit exceeded');
        const frame = JSON.parse(String(raw.payload)) as BrowserStreamFrame;
        if (frame.type === 'replay_start') socketReplaying = true;
        else if (frame.type === 'replay_end') socketReplaying = false;
        if (!collecting) return;
        assert.ok(frames.length < 2000, 'Browser capture limit exceeded'); frames.push(frame);
        const denied = frames.some(item => item.type === 'tool_outcomes' && item.outcomes?.some(outcome => outcome.outcome === 'denied'));
        if (!socketReplaying && frame.type === 'error' && frame.terminal !== false && frame.source !== 'abort'
          && !(denied && frame.source === 'backend')) {
          throw new Error(`Native browser turn failed (${frame.source || 'unknown'}): ${frame.error || 'unavailable'}`);
        }
        const id = antigravityUiDecision(frame, policy);
        if (id) {
          if (!decisionIds.has(id)) { assert.equal(decisionIds.size, 0, 'Unexpected repeated native decision'); result.renderedDecisions++; decisionIds.add(id); }
        } else if (!socketReplaying && frame.type === 'tool_activity') {
          assert.ok(policy, 'Unexpected tool in a tool-free turn');
          if (policy.kind === 'command') assert.ok(frame.tool === 'Bash' && frame.description === policy.command, 'Command differs from the predefined input');
          else assert.ok(frame.tool === 'Tool', `Unexpected native question tool: ${frame.tool}`);
          assert.ok(typeof frame.id === 'string' && frame.id.startsWith('antigravity:'));
          tools.add(frame.id); assert.equal(tools.size, 1, 'More than one native tool invoked');
        }
      } catch (error) { fail(error); }
    });
  };
  context.page.on('websocket', watch);
  return {
    frames, requests, decisionIds, tools, ready,
    start(nextPolicy: AntigravityUiDecisionPolicy | undefined, prompts: string[]) {
      frames.length = 0; requests.length = 0; decisionIds.clear(); tools.clear(); expectedPrompts = prompts; policy = nextPolicy; collecting = true;
      if (socketReplaying) frames.push({ type: 'replay_start' });
    },
    check() { if (failure) throw failure; },
    async close() { collecting = false; context.page.off('websocket', watch); await context.page.unroute(messageUrl, admit); await retiring; },
  };
}

async function installSocketCapture(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const native = window.WebSocket;
    const state = window as unknown as { __antigravityUiSockets: globalThis.WebSocket[] };
    state.__antigravityUiSockets = [];
    window.WebSocket = class extends native {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols); state.__antigravityUiSockets.push(this);
      }
    };
  });
}

async function disconnect(page: Page, id: string): Promise<void> {
  const closed = await page.evaluate(conversationId => {
    const state = window as unknown as { __antigravityUiSockets: globalThis.WebSocket[] };
    let count = 0;
    for (const socket of state.__antigravityUiSockets) {
      if (socket.url.includes(conversationId) && socket.readyState === WebSocket.OPEN) { socket.close(); count++; }
    }
    return count;
  }, id);
  assert.equal(closed, 1, 'Close only the current conversation socket');
}

async function read(context: AntigravityUiScopeContext, id: string): Promise<Conversation> {
  const response = await context.page.request.get(`${context.base}/api/chat/conversations/${id}`);
  assert.equal(response.status(), 200); return response.json();
}

async function create(context: AntigravityUiScopeContext, title: string): Promise<Conversation> {
  const response = await context.page.request.post(`${context.base}/api/chat/conversations`, { headers: context.headers,
    data: { title, workingDir: context.workspace, backend: 'antigravity', cliProfileId: context.profileId, model: context.model.id, effort: context.effort } });
  assert.equal(response.status(), 200); const conversation = await response.json() as Conversation;
  assert.equal(conversation.backend, 'antigravity'); assert.equal(conversation.cliProfileId, context.profileId);
  assert.equal(conversation.model, context.model.id); assert.equal(conversation.effort, context.effort);
  for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
    const disabled = await context.page.request.put(`${context.base}/api/chat/workspaces/${conversation.workspaceId}/${feature}/enabled`,
      { headers: context.headers, data: { enabled: false } });
    assert.equal(disabled.status(), 200); assert.equal((await disabled.json()).enabled, false);
  }
  return conversation;
}

async function open(context: AntigravityUiScopeContext, conversation: Conversation, mobile: boolean): Promise<void> {
  const { page } = context;
  await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
  await page.goto(`${context.base}/${mobile ? 'mobile' : 'v2'}/`);
  if (mobile) {
    await page.locator('.conversation-card').filter({ hasText: (await read(context, conversation.id)).title }).click();
    await page.locator('.composer-profile').click();
    const settings = page.getByRole('dialog').filter({ hasText: 'Run Settings' });
    const selectedModel = settings.getByRole('button').filter({ hasText: new RegExp(`^(?:${context.model.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${context.model.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(saved\\))$`) });
    await expect(selectedModel).toHaveClass(/selected/);
    await expect(settings.getByRole('button', { name: new RegExp(`^${context.effort}(?: \\(saved\\))?$`) })).toHaveClass(/selected/);
    const saved = await read(context, conversation.id); assert.equal(saved.model, context.model.id); assert.equal(saved.effort, context.effort);
    await settings.getByRole('button', { name: 'Close', exact: true }).click();
  } else {
    await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId);
    await page.locator(`.sb-row[data-conv-id="${conversation.id}"]`).click();
    await expect(page.locator('.composer').getByLabel(/^(CLI Profile|CLI profile locked for this session)$/)).toHaveValue(context.profileId);
    await expect(page.getByLabel('Model', { exact: true })).toHaveValue(context.model.id);
    await expect(page.getByLabel('Adaptive reasoning effort', { exact: true })).toHaveValue(context.effort);
  }
}

const composer = (page: Page) => page.locator('footer.composer,div.composer').first();
const card = (page: Page, mobile: boolean) => mobile ? page.locator('.interaction-card') : page.getByRole('group', { name: 'Clarifying question' });
const nonce = (label: string) => `AGY_${label}_${crypto.randomBytes(12).toString('hex')}`;

async function send(context: AntigravityUiScopeContext, id: string, prompt: string): Promise<void> {
  await composer(context.page).locator('textarea').fill(prompt);
  const response = context.page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `/api/chat/conversations/${id}/message`);
  await composer(context.page).getByRole('button', { name: 'Send', exact: true }).click();
  const admitted = await response; assert.equal(admitted.status(), 200); assert.equal((await admitted.json()).streamReady, true);
}

async function idle(context: AntigravityUiScopeContext, id: string, capture: Capture, expectSocketTerminal = true): Promise<void> {
  await expect.poll(async () => {
    capture.check(); const response = await context.page.request.get(`${context.base}/api/chat/active-streams`);
    assert.equal(response.status(), 200); return (await response.json()).ids.includes(id);
  }).toBe(false);
  if (expectSocketTerminal) await expect.poll(() => { capture.check(); return capture.frames.some(frame => frame.type === 'done'); }).toBe(true);
  capture.check();
}

async function exactReply(context: AntigravityUiScopeContext, conversation: Conversation, mobile: boolean, text: string, capture: Capture): Promise<Conversation> {
  await expect.poll(async () => {
    capture.check(); return (await read(context, conversation.id)).messages.filter(message => message.role === 'assistant' && message.turn === 'final').at(-1)?.content.trim();
  }).toBe(text);
  await idle(context, conversation.id, capture);
  await expect((mobile ? context.page.locator('.message.assistant') : context.page.locator('.msg-agent')).filter({ hasText: text }).last()).toBeVisible();
  const saved = await read(context, conversation.id);
  assert.ok(saved.externalSessionId); assert.equal(saved.backend, 'antigravity'); assert.equal(saved.cliProfileId, context.profileId);
  assert.equal(saved.model, context.model.id); assert.equal(saved.effort, context.effort);
  return saved;
}

function assertTerminals(capture: Capture, count: number, aborted = false, denied = false): void {
  capture.check(); let replay = false;
  const live = capture.frames.filter(frame => {
    if (frame.type === 'replay_start') replay = true;
    if (frame.type === 'replay_end') replay = false;
    return !replay;
  });
  assert.equal(live.filter(frame => frame.type === 'done').length, count);
  const errors = live.filter(frame => frame.type === 'error' && frame.terminal !== false);
  if (aborted) assert.ok(errors.some(frame => frame.type === 'error' && frame.source === 'abort'));
  if (!denied) assert.ok(errors.every(frame => frame.type === 'error' && aborted && frame.source === 'abort'), 'Native turn failed; never resend');
  // A denied command is a permission outcome, not a successful tool workflow.
  if (denied) assert.ok(errors.every(frame => frame.type === 'error' && frame.source === 'backend'));
}

async function answer(context: AntigravityUiScopeContext, conversation: Conversation, mobile: boolean, capture: Capture,
  policy: AntigravityUiDecisionPolicy, label: 'Allow' | 'Deny' | 'Square', reconnect = false): Promise<string> {
  const panel = card(context.page, mobile);
  await expect.poll(() => {
    capture.check();
    if (capture.frames.some(frame => frame.type === 'done') && !capture.decisionIds.size) {
      const text = capture.frames.filter(frame => frame.type === 'text').map(frame => frame.type === 'text' ? frame.content : '').join('').slice(0, 2000);
      throw new Error(`Native turn ended without the requested decision: ${text}`);
    }
    return capture.decisionIds.size;
  }).toBe(1);
  await expect(panel).toContainText(policy.kind === 'command' ? `Allow this command once?\n${policy.command}` : QUESTION, { useInnerText: true });
  await expect(panel.locator('textarea,input')).toHaveCount(0);
  const renderedLabel = policy.kind === 'question' && await panel.getByRole('button', { name: '(Recommended) Square', exact: true }).count()
    ? '(Recommended) Square' : label;
  await expect(panel.getByRole('button')).toHaveText(policy.kind === 'command' ? ['Allow', 'Deny'] : [renderedLabel, 'Circle']);
  capture.check(); assert.equal(capture.decisionIds.size, 1); const id = [...capture.decisionIds][0];
  if (reconnect) {
    const before = capture.frames.filter(frame => frame.type === 'tool_activity' && frame.isQuestion).length;
    await disconnect(context.page, conversation.id);
    await expect.poll(() => { capture.check(); return capture.frames.filter(frame => frame.type === 'tool_activity' && frame.isQuestion).length; }).toBeGreaterThan(before);
    assert.deepEqual([...capture.decisionIds], [id]); await expect(panel.getByRole('button', { name: renderedLabel, exact: true })).toBeVisible();
  }
  const expected = antigravityUiDecisionInput(id, renderedLabel, policy);
  const response = context.page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `/api/chat/conversations/${conversation.id}/input`);
  const inputUrl = `${context.base}/api/chat/conversations/${conversation.id}/input`;
  let releaseAck!: () => void;
  const held = new Promise<void>(resolve => { releaseAck = resolve; });
  let answered!: () => void;
  const forwarded = new Promise<void>(resolve => { answered = resolve; });
  await context.page.route(inputUrl, async route => {
    const reply = await route.fetch(); answered(); await held; await route.fulfill({ response: reply });
  });
  try {
    await panel.getByRole('button', { name: renderedLabel, exact: true }).click(); await forwarded;
    const draft = composer(context.page).locator('textarea');
    await expect(draft).toBeEnabled(); const newer = nonce('DRAFT'); await draft.fill(newer);
    releaseAck(); const accepted = await response;
    assert.equal(accepted.status(), 200); assert.deepEqual(accepted.request().postDataJSON(), expected);
    await expect(draft).toHaveValue(newer);
  } finally { releaseAck(); await context.page.unroute(inputUrl); }
  await expect(panel).toHaveCount(0); capture.check(); return id;
}

async function stale(context: AntigravityUiScopeContext, conversation: Conversation, id: string, label: string, policy: AntigravityUiDecisionPolicy): Promise<void> {
  const rejected = await context.page.request.post(`${context.base}/api/chat/conversations/${conversation.id}/input`,
    { headers: context.headers, data: antigravityUiDecisionInput(id, label, policy) });
  assert.equal(rejected.status(), 409, 'An old or duplicate decision must not start another prompt');
}

async function absent(filename: string): Promise<void> {
  await assert.rejects(fs.lstat(filename), (error: NodeJS.ErrnoException) => error.code === 'ENOENT');
}

async function decisions(context: AntigravityUiScopeContext, result: AntigravityUiScopeResult): Promise<void> {
  for (const mobile of [false, true]) {
    const side = mobile ? 'mobile' : 'desktop'; context.onStage(`${side}-decisions`);
    const conversation = await create(context, `Antigravity ${side} synthetic decisions`), capture = captureConversation(context, conversation, result);
    try {
      await capture.ready; await open(context, conversation, mobile);
      const allowNonce = nonce('ALLOW'), allowed = antigravityUiCommandFixture(`${side}-allow`, allowNonce);
      const allowPolicy: AntigravityUiDecisionPolicy = { kind: 'command', command: allowed.command };
      const allowPrompt = `Use run_command exactly once with exactly this CommandLine: ${allowed.command}. Wait for explicit permission. After successful execution reply exactly ALLOWED. No other tools, reads, commands, external I/O, delegation or retry.`;
      capture.start(allowPolicy, [allowPrompt]); await absent(path.join(context.workspace, allowed.files.target));
      await send(context, conversation.id, allowPrompt);
      await expect(card(context.page, mobile)).toBeVisible(); await absent(path.join(context.workspace, allowed.files.target));
      const allowedId = await answer(context, conversation, mobile, capture, allowPolicy, 'Allow', true);
      await exactReply(context, conversation, mobile, 'ALLOWED', capture); assertTerminals(capture, 1);
      assert.equal(await fs.readFile(path.join(context.workspace, allowed.files.target), 'utf8'), allowNonce);
      await stale(context, conversation, allowedId, 'Allow', allowPolicy);

      const denied = antigravityUiCommandFixture(`${side}-deny`, nonce('DENY')), denyPolicy: AntigravityUiDecisionPolicy = { kind: 'command', command: denied.command };
      const denyPrompt = `Use run_command exactly once with exactly this CommandLine: ${denied.command}. Wait for permission. If denied, do not retry, use a different tool or write any file; finish without further work. No other tools, reads, external I/O or delegation.`;
      capture.start(denyPolicy, [denyPrompt]); await send(context, conversation.id, denyPrompt);
      await expect(card(context.page, mobile)).toBeVisible();
      await stale(context, conversation, allowedId, 'Allow', allowPolicy); await absent(path.join(context.workspace, denied.files.target));
      const deniedId = await answer(context, conversation, mobile, capture, denyPolicy, 'Deny');
      await idle(context, conversation.id, capture); assertTerminals(capture, 1, false, true);
      await absent(path.join(context.workspace, denied.files.target)); await stale(context, conversation, deniedId, 'Deny', denyPolicy);

      const questionPolicy: AntigravityUiDecisionPolicy = { kind: 'question' };
      const questionPrompt = `Use ask_question exactly once to ask "${QUESTION}" with exactly two options "Square" and "Circle", single select. Wait for the answer, then reply exactly Square. Do not run commands, read/write files, invoke MCP, access URLs, delegate or retry.`;
      capture.start(questionPolicy, [questionPrompt]); await send(context, conversation.id, questionPrompt);
      const questionId = await answer(context, conversation, mobile, capture, questionPolicy, 'Square', true);
      await exactReply(context, conversation, mobile, 'Square', capture); assertTerminals(capture, 1);
      await stale(context, conversation, questionId, 'Square', questionPolicy);
      assert.equal((await read(context, conversation.id)).messages.filter(message => message.role === 'user').length, 3);
      assert.equal(capture.tools.size, 1);
      result[side] = true;
    } finally { await capture.close(); }
  }
  result.decisionReconnect = result.staleAndDuplicateRejected = result.deniedWriteAbsent = result.noFreeform = result.noPromptReplay = true;
}

async function lifecycle(context: AntigravityUiScopeContext, result: AntigravityUiScopeResult): Promise<void> {
  for (const mobile of [false, true]) for (const stopping of [false, true]) {
    const side = mobile ? 'mobile' : 'desktop', mode = stopping ? 'stop' : 'complete'; context.onStage(`${side}-${mode}`);
    const conversation = await create(context, `Antigravity ${side} ${mode} queue`), capture = captureConversation(context, conversation, result);
    let releaseQueueAck: (() => void) | undefined;
    const queueUrl = `${context.base}/api/chat/conversations/${conversation.id}/queue`;
    try {
      await capture.ready; await open(context, conversation, mobile);
      const marker = nonce('LIFECYCLE'), fixture = antigravityUiCommandFixture(`${side}-${mode}`, marker, true);
      const filename = (key: keyof typeof fixture.files) => path.join(context.workspace, fixture.files[key]);
      const policy: AntigravityUiDecisionPolicy = { kind: 'command', command: fixture.command };
      const prompt = `Use run_command exactly once with WaitMsBeforeAsync=30000 and exactly this CommandLine: ${fixture.command}. Calling run_command opens the native permission card; do not ask for permission in prose. Wait for command completion. After completion reply exactly ORIGINAL_DONE. Do not change the command, call command_status, run any other tool, access external I/O, delegate or retry.`;
      const fresh = nonce('FRESH'), followup = `Reply exactly ${fresh}. Do not call tools or repeat earlier work.`;
      capture.start(policy, [prompt, followup]); await send(context, conversation.id, prompt);
      await answer(context, conversation, mobile, capture, policy, 'Allow');
      await expect.poll(async () => { capture.check(); return fs.readFile(filename('started'), 'utf8').catch(() => ''); }).toBe(marker);
      let owned: AntigravityProcessIdentity[] = [];
      if (stopping) await expect.poll(async () => {
        capture.check();
        if (capture.frames.some(frame => frame.type === 'done')) throw new Error('Native turn ended before tracked executing children were observed');
        owned = (await context.observeOwned(conversation.id)).filter(identity => !identity.zombie);
        // The fixture retains checked observed ancestry after tool reparenting.
        return owned.length >= 2;
      }, { timeout: 10_000, message: 'Waiting for checked observed native tool children' }).toBe(true);
      const draft = composer(context.page).locator('textarea'); await draft.fill(followup);
      if (stopping) {
        const held = new Promise<void>(resolve => { releaseQueueAck = resolve; });
        await context.page.route(queueUrl, async route => {
          if (route.request().method() !== 'PUT') { await route.continue(); return; }
          const response = await route.fetch(); await held; await route.fulfill({ response });
        });
      }
      await composer(context.page).getByRole('button', { name: mobile ? 'Queue' : 'Queue behind current run', exact: true }).click();
      const queue = async () => {
        const response = await context.page.request.get(`${context.base}/api/chat/conversations/${conversation.id}/queue`);
        assert.equal(response.status(), 200); return (await response.json()).queue.map((item: { content: string }) => item.content);
      };
      await expect.poll(queue).toEqual([followup]);
      const unsent = nonce('UNSENT'); await draft.fill(unsent);
      const replayBefore = capture.frames.filter(frame => frame.type === 'replay_end').length;
      await disconnect(context.page, conversation.id);
      await expect.poll(() => { capture.check(); return capture.frames.filter(frame => frame.type === 'replay_end').length; }).toBeGreaterThan(replayBefore);
      await expect(draft).toHaveValue(unsent);
      if (stopping) {
        const abortReply = context.page.waitForResponse(response => response.request().method() === 'POST'
          && new URL(response.url()).pathname === `/api/chat/conversations/${conversation.id}/abort`);
        await (mobile ? context.page.getByRole('button', { name: 'Stop', exact: true }) : context.page.getByLabel('Stop agent', { exact: true })).click();
        assert.equal((await abortReply).status(), 200);
        await idle(context, conversation.id, capture, !mobile); await context.verifyGone(owned);
        releaseQueueAck?.(); releaseQueueAck = undefined; await context.page.unroute(queueUrl);
        await absent(filename('finished')); await expect(draft).toHaveValue(unsent); await expect.poll(queue).toEqual([followup]);
        assert.equal((await read(context, conversation.id)).messages.filter(message => message.role === 'user').length, 1);
        assert.ok((await read(context, conversation.id)).messages.some(message => message.role === 'assistant' && message.streamError), 'Stop must persist interrupted history');
        const before = capture.requests.length; await open(context, conversation, mobile);
        await expect(context.page.getByRole('button', { name: mobile ? 'Resume queue' : 'Resume', exact: true })).toBeVisible();
        await expect.poll(queue).toEqual([followup]); assert.equal(capture.requests.length, before);
        await context.page.getByRole('button', { name: mobile ? 'Resume queue' : 'Resume', exact: true }).click();
        await exactReply(context, conversation, mobile, fresh, capture); await absent(filename('finished'));
      } else {
        await fs.writeFile(filename('release'), 'RELEASE', { mode: 0o600 });
        await exactReply(context, conversation, mobile, fresh, capture); await expect(draft).toHaveValue(unsent);
        assert.equal(await fs.readFile(filename('finished'), 'utf8'), marker);
      }
      assert.equal(await fs.readFile(filename('count'), 'utf8'), '1\n'); await expect.poll(queue).toEqual([]);
      const saved = await read(context, conversation.id);
      assert.deepEqual(saved.messages.filter(message => message.role === 'user').map(message => message.content), [prompt, followup]);
      assert.deepEqual(capture.requests, [prompt, followup]); assert.equal(capture.tools.size, 1);
      // Mobile deliberately closes its socket before Stop; HTTP drain/history own that boundary.
      assertTerminals(capture, mobile && stopping ? 1 : 2, stopping && !mobile);
      result[side] = true;
    } finally { releaseQueueAck?.(); await context.page.unroute(queueUrl); await capture.close(); }
  }
  result.queueAutoDrain = result.stoppedObservedChildren = result.postStopMarkerAbsent = result.explicitQueueResume = result.draftsRetained = result.noPromptReplay = result.freshNativeResume = true;
}

async function verifyUsageUi(context: AntigravityUiScopeContext, usage: Usage, mobile: boolean): Promise<void> {
  const projection = antigravityUiUsageProjection(usage), { page } = context;
  if (mobile) {
    await expect(page.locator('.usage-bar .usage-value')).toHaveText([projection.total.toLocaleString(), 'n/a', 'n/a', projection.mobileContext]);
    await page.getByText('Token breakdown', { exact: true }).click();
    await expect(page.locator('.usage-breakdown dd')).toHaveText(projection.counts);
    await expect(page.locator('.usage-breakdown')).toContainText('Antigravity pricing is unavailable');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Mobile usage overflow');
    await page.getByText('Token breakdown', { exact: true }).click();
  } else {
    const chip = page.locator('span.u-mono').filter({ hasText: /cost n\/a/ }).last(); await expect(chip).toBeVisible();
    const totalLabel = projection.total >= 1_000_000 ? `${(projection.total / 1_000_000).toFixed(1)}M`
      : projection.total >= 1_000 ? `${(projection.total / 1_000).toFixed(1)}k` : String(projection.total);
    await expect(chip).toContainText(`${totalLabel} tokens`); await chip.focus();
    for (const [index, label] of ['Fresh input', 'Output', 'Cache read', 'Cache write'].entries())
      await expect(page.locator('.tt-kv').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('b')).toHaveText(projection.counts[index]);
    for (const label of ['Cost', 'Estimated Cost'])
      await expect(page.locator('.tt-kv').filter({ has: page.locator('span', { hasText: new RegExp(`^${label}$`) }) }).locator('b')).toHaveText('n/a');
    await expect(page.locator('.tt-kv').filter({ has: page.locator('span', { hasText: /^Context$/ }) }).locator('b')).toHaveText(projection.desktopContext);
    await expect(page.getByText('Antigravity pricing is unavailable. Costs exclude unpriced Antigravity usage.', { exact: true })).toBeVisible();
    await chip.blur();
  }
}

async function usage(context: AntigravityUiScopeContext, result: AntigravityUiScopeResult): Promise<void> {
  const ledger = async () => {
    const response = await context.page.request.get(`${context.base}/api/chat/usage-stats`); assert.equal(response.status(), 200);
    return await response.json() as UsageLedger;
  };
  const totals = (value: UsageLedger) => COUNTERS.map(key => value.days.flatMap(day => day.records).filter(record => record.backend === 'antigravity')
    .reduce((sum, record) => sum + record.usage[key], 0));
  const initialLedger = totals(await ledger());
  const conversations = await Promise.all([create(context, 'Antigravity desktop usage'), create(context, 'Antigravity mobile usage')]);
  const snapshots: Conversation[] = [], contributions: Usage[] = [];
  for (let turn = 0; turn < 2; turn++) {
    if (turn === 1) {
      context.onStage('usage-server-restart'); const before = await ledger(); await context.restartServer();
      assert.deepEqual(await ledger(), before);
      for (let index = 0; index < conversations.length; index++) {
        assert.deepEqual((await read(context, conversations[index].id)).sessionUsage, snapshots[index].sessionUsage);
        await open(context, conversations[index], index === 1); await verifyUsageUi(context, snapshots[index].sessionUsage!, index === 1);
      }
    }
    for (const [index, conversation] of conversations.entries()) {
      const mobile = index === 1, side = mobile ? 'mobile' : 'desktop'; context.onStage(`${side}-usage-${turn + 1}`);
      const capture = captureConversation(context, conversation, result);
      try {
        await capture.ready; await open(context, conversation, mobile); const text = nonce('USAGE'), prompt = `Reply exactly ${text} and nothing else. Do not call tools, read files, access URLs or retry.`;
        capture.start(undefined, [prompt]); await send(context, conversation.id, prompt);
        const saved = await exactReply(context, conversation, mobile, text, capture); assertTerminals(capture, 1);
        const live = antigravityUiLiveUsage(capture.frames); assert.equal(live.length, 1);
        assert.ok(saved.sessionUsage); assert.deepEqual(live[0].sessionUsage, saved.sessionUsage);
        assert.deepEqual(live[0].usage, saved.usage);
        contributions.push(antigravityUiUsageContribution(saved.sessionUsage, snapshots[index]?.sessionUsage));
        await verifyUsageUi(context, saved.sessionUsage, mobile);
        const before = await ledger(); await open(context, conversation, mobile); await verifyUsageUi(context, saved.sessionUsage, mobile);
        assert.deepEqual((await read(context, conversation.id)).sessionUsage, saved.sessionUsage); assert.deepEqual(await ledger(), before);
        assert.equal(antigravityUiLiveUsage(capture.frames).length, 1, 'Replay charged final usage again');
        assert.equal(saved.messages.filter(message => message.role === 'user').length, turn + 1);
        if (turn === 1) assert.equal(saved.externalSessionId, snapshots[index].externalSessionId, 'Restart replaced the native conversation');
        snapshots[index] = saved; result[side] = true;
      } finally { await capture.close(); }
    }
  }
  const finalLedger = await ledger(), accumulated = totals(finalLedger);
  assert.ok(contributions.some(value => value.cacheReadTokens > 0 || value.cacheWriteTokens > 0), 'Native cache contribution was not demonstrated');
  for (const [index, key] of COUNTERS.entries()) assert.equal(accumulated[index] - initialLedger[index], contributions.reduce((sum, value) => sum + value[key], 0));
  assert.ok(finalLedger.days.flatMap(day => day.records).filter(record => record.backend === 'antigravity')
    .every(record => record.usage.costSource === 'none' && record.usage.costUsd === 0 && record.usage.estimatedCostUsd === undefined));
  result.cacheInclusiveUsage = result.contextAndUnknownCost = result.usageReloadStable = result.usageRestartStable = result.ledgerReconciled = result.freshNativeResume = result.noPromptReplay = true;
}

/** Fixture ownership/preflight/cleanup remain with probe-antigravity-ui.ts. No prompt retries. */
export async function runAntigravityUiScope(scope: AntigravityUiScope, context: AntigravityUiScopeContext): Promise<AntigravityUiScopeResult> {
  assert.ok(['decisions', 'lifecycle', 'usage'].includes(scope));
  const base = new URL(context.base);
  assert.equal(base.protocol, 'http:'); assert.equal(base.hostname, '127.0.0.1');
  assert.equal(base.pathname, '/'); assert.equal(base.search, ''); assert.equal(base.hash, '');
  assert.ok(path.isAbsolute(context.workspace));
  const workspace = await fs.lstat(context.workspace); assert.ok(workspace.isDirectory() && !workspace.isSymbolicLink());
  const result: AntigravityUiScopeResult = {
    passed: false, inferenceAttempts: 0, desktop: false, mobile: false, renderedDecisions: 0,
    decisionReconnect: false, staleAndDuplicateRejected: false, deniedWriteAbsent: false, noFreeform: false,
    queueAutoDrain: false, stoppedObservedChildren: false, postStopMarkerAbsent: false, explicitQueueResume: false, draftsRetained: false,
    noPromptReplay: false, cacheInclusiveUsage: false, contextAndUnknownCost: false, usageReloadStable: false,
    usageRestartStable: false, ledgerReconciled: false, freshNativeResume: false,
  };
  await installSocketCapture(context.page);
  if (scope === 'decisions') await decisions(context, result);
  else if (scope === 'lifecycle') await lifecycle(context, result);
  else await usage(context, result);
  result.passed = true; return antigravityUiScopeResult(scope, result);
}
