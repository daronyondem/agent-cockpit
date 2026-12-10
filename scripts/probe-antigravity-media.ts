import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, CliProfile, ModelOption } from '../src/types';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';

export const ANTIGRAVITY_MEDIA_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_MEDIA_MODEL = 'gemini-3.8-flash';
export const ANTIGRAVITY_VERIFIED_MEDIA_MODELS = ['gemini-3.8-flash', 'gemini-4-hydrogen'] as const;
export const ANTIGRAVITY_MEDIA_MAX_PROMPTS = 8;
export const ANTIGRAVITY_MEDIA_TOTAL_MS = 10 * 60_000;
export const ANTIGRAVITY_MEDIA_CAPTURE_BYTES = 4 * 1024 * 1024;
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function validateAntigravityMediaProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_MEDIA_PROBE, '1'); assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64'); assert.match(node, /^v26\./);
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined);
}
export function validateAntigravityMediaBuild(cli: string, helper: string): void {
  assert.equal(cli, ANTIGRAVITY_MEDIA_SHA256); assert.match(helper, /^[a-f0-9]{64}$/);
}
export function selectAntigravityMediaModel(models: readonly ModelOption[]) {
  const selected = models.find(model => (ANTIGRAVITY_VERIFIED_MEDIA_MODELS as readonly string[]).includes(model.id) && model.capabilities?.input?.image);
  assert.ok(selected, 'Verified PNG model must be present in the native production catalog');
  if (selected.supportedEffortLevels) assert.ok(selected.supportedEffortLevels.includes('high'));
  return { model: selected.id, effort: 'high' as const };
}
export async function antigravityMediaPixels() {
  const { createCanvas } = await import('@napi-rs/canvas');
  const nonce = `PIXEL_${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const canvas = createCanvas(900, 300), context = canvas.getContext('2d');
  context.fillStyle = 'white'; context.fillRect(0, 0, 900, 300); context.fillStyle = 'black'; context.font = 'bold 46px sans-serif';
  context.fillText(nonce, 30, 80); context.fillStyle = 'red'; context.beginPath(); context.arc(150, 190, 55, 0, 2 * Math.PI); context.fill();
  context.fillStyle = 'blue'; context.fillRect(450, 140, 110, 110);
  return { nonce, bytes: canvas.toBuffer('image/png') };
}
export function assertAntigravityMediaReply(text: string, nonce: string, shapes = true): void {
  assert.ok(text.includes(nonce), 'Native model did not read the pixel-only nonce');
  if (shapes) for (const word of ['red', 'blue', 'circle', 'square']) assert.ok(text.toLowerCase().includes(word), 'Native model did not describe pixel shapes');
}
export class AntigravityMediaBudget {
  prompts = 0;
  readonly frames: unknown[] = [];
  private bytes = 0;
  constructor(private readonly deadline = Date.now() + ANTIGRAVITY_MEDIA_TOTAL_MS) {}
  check(now = Date.now()): void { assert.ok(now < this.deadline, 'Media aggregate deadline expired; never retry'); }
  prompt(now = Date.now()): void { this.check(now); assert.ok(this.prompts < ANTIGRAVITY_MEDIA_MAX_PROMPTS); this.prompts++; }
  capture(frame: unknown): void {
    const bytes = Buffer.byteLength(JSON.stringify(frame)) + 1;
    assert.ok(this.bytes + bytes <= ANTIGRAVITY_MEDIA_CAPTURE_BYTES, 'Private media capture limit exceeded'); this.bytes += bytes; this.frames.push(frame);
  }
}
export async function antigravityMediaBounded<Value>(pending: Promise<Value>, timeout: number): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Media observation/cleanup deadline exceeded; retain private scratch lock')), Math.max(1, timeout));
  })]); } finally { clearTimeout(timer); }
}
export async function cleanupAntigravityMediaProbe(drain: () => Promise<void>, receipts: () => Promise<void>, remove: (check: () => void) => Promise<void>, now = Date.now): Promise<void> {
  const end = now() + 30_000, check = () => assert.ok(now() < end, 'Cleanup deadline expired; retain private scratch lock');
  await antigravityMediaBounded((async () => { await drain(); check(); await receipts(); check(); await remove(check); check(); })(), 30_000);
}
export function antigravityMediaOwners(snapshot: readonly AntigravityProcessIdentity[], root: number): AntigravityProcessIdentity[] {
  assert.ok(snapshot.some(item => item.pid === root && !item.zombie), 'Native root must be observed');
  const ids = new Set([root]); let size: number;
  do { size = ids.size; for (const item of snapshot) if (ids.has(item.parent)) ids.add(item.pid); } while (size !== ids.size);
  return snapshot.filter(item => ids.has(item.pid) && !item.zombie);
}
export function assertAntigravityMediaOwnersGone(before: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[]): void {
  assert.ok(before.length); assert.equal(after.some(item => !item.zombie && before.some(old => old.pid === item.pid && old.started === item.started)), false);
}

/** Installed before production subscribers; never grants, mutates or substitutes native work. */
export class AntigravityMediaObservation {
  rootPid?: number;
  sessionId?: string;
  prompts = 0;
  sessions = 0;
  invalid = false;
  expectedText?: string;
  private config: Record<string, string> = {};
  constructor(readonly image: Buffer | undefined, readonly nonce: string | undefined, private readonly ids: Set<string>) {}
  outgoing(method: string, params: Record<string, unknown>, pid?: number): void {
    assert.ok(pid && pid > 1); if (this.rootPid === undefined) this.rootPid = pid; else assert.equal(pid, this.rootPid);
    assert.ok(['initialize', 'session/new', 'session/set_config_option', 'session/prompt'].includes(method));
    if (method === 'session/new') assert.equal(++this.sessions, 1, 'Replacement session');
    if (method === 'session/set_config_option') assert.equal(params.sessionId, this.sessionId);
    if (method !== 'session/prompt') return;
    assert.ok(this.image && this.nonce && this.expectedText, 'Metadata inference or unowned prompt');
    assert.equal(++this.prompts, 1, 'Automatic resend'); assert.equal(this.sessions, 1); assert.equal(params.sessionId, this.sessionId);
    assert.ok((ANTIGRAVITY_VERIFIED_MEDIA_MODELS as readonly string[]).includes(this.config.model)); assert.equal(this.config.thought_level, 'high');
    assert.ok(!this.expectedText.includes(this.nonce), 'Pixel nonce leaked into text');
    assert.deepEqual(params.prompt, [{ type: 'text', text: this.expectedText }, { type: 'image', mimeType: 'image/png', data: this.image.toString('base64') }], 'Changed image bytes or production text');
  }
  response(method: string, value: unknown): void {
    const result = record(value);
    if (method === 'session/new') {
      assert.ok(typeof result.sessionId === 'string' && result.sessionId && !this.ids.has(result.sessionId));
      this.sessionId = result.sessionId; this.ids.add(result.sessionId);
    }
    if (method === 'session/new' || method === 'session/set_config_option') this.configuration(result.configOptions);
    if (method === 'session/prompt') assert.equal(result.stopReason, 'end_turn');
  }
  private configuration(value: unknown): void {
    assert.ok(Array.isArray(value)); this.config = Object.fromEntries(value.map(row => [String(record(row).id), String(record(row).currentValue)]));
  }
  incoming(frame: AntigravityRpcMessage): void {
    assert.equal(frame.id, undefined, 'No native permission/question grants in vision-only acceptance');
    assert.equal(frame.method, 'session/update'); const params = record(frame.params), update = record(params.update);
    assert.equal(params.sessionId, this.sessionId, 'Wrong native frame owner');
    assert.ok(['agent_message_chunk', 'agent_thought_chunk', 'usage_update', 'config_option_update', 'available_commands_update', 'session_info_update', 'user_message_chunk'].includes(String(update.sessionUpdate)), 'Native tool/control activity is not vision evidence');
    if (update.sessionUpdate === 'config_option_update') this.configuration(update.configOptions);
  }
  accepted(): void { assert.equal(this.invalid, false); assert.equal(this.sessions, 1); assert.equal(this.prompts, this.image ? 1 : 0); }
}
const receiptKeys = ['uploadOriginalExact', 'chatPixelNonceShapes', 'chatHttpWsHistory', 'ocrPixelNonce', 'ocrSelectionInvocationOnly', 'kbPixelNonceShapes', 'kbOriginalMediaExact', 'kbAiSourceNoRetry'] as const;
export type AntigravityMediaResults = Record<typeof receiptKeys[number], boolean> & { passed: boolean; cleanupVerified: boolean; prompts: number; nativeSessions: number };
export function antigravityMediaResults(): AntigravityMediaResults {
  return { ...Object.fromEntries(receiptKeys.map(key => [key, false])), passed: false, cleanupVerified: false, prompts: 0, nativeSessions: 0 } as AntigravityMediaResults;
}
export function antigravityMediaReport(results: AntigravityMediaResults, helper?: string, revision?: string) {
  const receipts = Object.fromEntries(receiptKeys.map(key => [key, results[key] === true]));
  if (results.passed) {
    assert.ok(Object.values(receipts).every(Boolean)); assert.equal(results.cleanupVerified, true); assert.equal(results.prompts, 3);
    assert.ok(results.nativeSessions >= 4 && results.nativeSessions <= 8); assert.match(helper || '', /^[a-f0-9]{64}$/); assert.match(revision || '', /^[a-f0-9]{40}$/);
  }
  return { schemaVersion: 1, scope: 'A40-production-PNG-chat-OCR-KB-ingestion', passed: results.passed, ...receipts,
    cleanupVerified: results.cleanupVerified, prompts: results.prompts, nativeSessions: results.nativeSessions,
    cliVersion: '1.5.9', executableSha256: ANTIGRAVITY_MEDIA_SHA256, model: ANTIGRAVITY_MEDIA_MODEL, effort: 'high',
    helperSha256: /^[a-f0-9]{64}$/.test(helper || '') ? helper : null, revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null,
    node: process.version, platform: process.platform, arch: process.arch, promptLimit: ANTIGRAVITY_MEDIA_MAX_PROMPTS,
    aggregateDeadlineMs: ANTIGRAVITY_MEDIA_TOTAL_MS, captureLimitBytes: ANTIGRAVITY_MEDIA_CAPTURE_BYTES,
    realAdapter: true, sharedTerminalAuth: true, promptRetried: false, browserCertified: false, jpegCertified: false,
    visualOfficeFormatsCertified: false, completeKbWorkflowCertified: false, artifactGenerationCertified: false,
    restrictedMemoryCertified: false, accountIsolationCertified: false, escapedChildContainmentCertified: false, otherPlatformsCertified: false };
}

async function main(): Promise<void> {
  validateAntigravityMediaProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-media-')); await fs.chmod(root, 0o700);
  const lock = path.join(root, 'active.lock'); await fs.writeFile(lock, JSON.stringify({ pid: process.pid }), { mode: 0o600, flag: 'wx' });
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR; process.env.TMPDIR = root;
  const end = Date.now() + ANTIGRAVITY_MEDIA_TOTAL_MS, budget = new AntigravityMediaBudget(end), results = antigravityMediaResults();
  const owners: AntigravityProcessIdentity[] = [], captures: Promise<void>[] = [], runs: Promise<unknown>[] = [], ids = new Set<string>();
  let app: ChatRouterEnv | undefined, adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let ingestion: import('../src/services/knowledgeBase/ingestion').KbIngestionService | undefined, workspaceId = '';
  let active: AntigravityMediaObservation | undefined, restore: (() => void) | undefined, helperHash: string | undefined, failure: unknown, cleanupFailed = false;
  let inspect: ((pids: number[]) => Promise<AntigravityProcessIdentity[]>) | undefined;
  const timer = setTimeout(() => { void adapter?.shutdown().catch(() => {}); }, ANTIGRAVITY_MEDIA_TOTAL_MS);
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const { AntigravityAcpClient } = require('../src/services/backends/antigravityProtocol') as typeof import('../src/services/backends/antigravityProtocol');
    const profile: CliProfile = { id: 'antigravity-media-fixture', name: 'Synthetic PNG fixture', harness: 'antigravity', authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-media' });
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperHash = helper.sha256;
    validateAntigravityMediaBuild(candidate.executable.sha256, helperHash); profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); inspect = pids => antigravityMacInspector(helper).snapshot(pids);
    const request = AntigravityAcpClient.prototype.request, clients = new WeakMap<InstanceType<typeof AntigravityAcpClient>, AntigravityMediaObservation>();
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeout, confirmed) {
      const owner = active; assert.ok(owner, 'Unowned native request');
      try {
        budget.check(); owner.outgoing(method, params, this.process.pid); if (method === 'session/prompt') budget.prompt(); budget.capture({ direction: 'request', method, params });
        if (!clients.has(this)) {
          clients.set(this, owner); const capture = inspect!([owner.rootPid!]).then(snapshot => { owners.push(...antigravityMediaOwners(snapshot, owner.rootPid!)); });
          captures.push(capture); void capture.catch(() => {});
          this.process.stderr?.on('data', (chunk: Buffer) => {
            try { budget.capture({ direction: 'stderr', text: chunk.toString('utf8') }); }
            catch (error) { owner.invalid = true; failure ??= error; void this.close().catch(() => {}); }
          });
          this.subscribe(frame => { try { budget.capture({ direction: 'incoming', frame }); owner.incoming(frame); }
            catch (error) { owner.invalid = true; failure ??= error; throw error; } });
        } else assert.equal(clients.get(this), owner, 'Native client reused by another workload');
      } catch (error) { owner.invalid = true; failure ??= error; void this.close().catch(() => {}); throw error; }
      return request.call(this, method, params, timeout, value => {
        try { budget.capture({ direction: 'response', method, value }); owner.response(method, value); confirmed?.(value); }
        catch (error) { owner.invalid = true; failure ??= error; throw error; }
      });
    };
    restore = () => { AntigravityAcpClient.prototype.request = request; };
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    adapter = new AntigravityAdapter({ workingDir: workspace }); const native = adapter; assert.equal(native.allowAutomaticOneShotRetry, false);
    async function observed<Value>(image: Awaited<ReturnType<typeof antigravityMediaPixels>> | undefined, invoke: () => Promise<Value>): Promise<Value> {
      budget.check(); const previous = active, owner = new AntigravityMediaObservation(image?.bytes, image?.nonce, ids); active = owner;
      const pending = Promise.resolve().then(invoke); runs.push(pending); void pending.catch(() => {});
      try { const value = await antigravityMediaBounded(pending, end - Date.now()); owner.accepted(); return value; }
      finally {
        try { await antigravityMediaBounded((async () => { await native.shutdown(); await Promise.allSettled([pending]); await Promise.all(captures);
          assertAntigravityMediaOwnersGone(owners, await inspect!(owners.map(item => item.pid))); })(), 30_000); }
        catch (error) { cleanupFailed = true; failure ??= error; throw error; }
        active = previous; assert.equal(owner.invalid, false, 'Late native activity invalidated the workload');
      }
    }
    const metadata = native.getMetadata.bind(native); native.getMetadata = options => observed(undefined, () => metadata(options));
    const selection = selectAntigravityMediaModel((await native.getMetadata({ cliProfile: profile })).models || []);
    const { createChatRouterEnv, CSRF_TOKEN } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    app = await createChatRouterEnv({ configureDefaultCli: false }); await fs.chmod(app.tmpDir, 0o700);
    assert.ok((await fs.realpath(app.tmpDir)).startsWith(root + path.sep)); const fixture = app; fixture.backendRegistry.register(native);
    fixture.mockBackend._oneShotImpl = async () => { throw new Error('No synthetic processor fallback'); };
    const settings = await fixture.chatService.getSettings(); await fixture.chatService.saveSettings({ ...settings, cliProfiles: [profile],
      knowledgeBase: { ingestionCliProfileId: profile.id, ingestionCliModel: selection.model, ingestionCliEffort: selection.effort, cliConcurrency: 1 } });
    const conv = await fixture.chatService.createConversation('Synthetic PNG', workspace, 'antigravity', selection.model, selection.effort, profile.id); workspaceId = conv.workspaceId;
    await fixture.chatService.setWorkspaceMemoryEnabled(workspaceId, false); await fixture.chatService.setWorkspaceKbEnabled(workspaceId, false);
    await fixture.chatService.setWorkspaceContextEnabled(workspaceId, false); await fixture.chatService.setWorkspaceRoutinesEnabled(workspaceId, false);
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic vision fixture\nUse only the attached image pixels. No native tools, permissions, files, MCP, agents, login, updates, external services or retries.\n', { mode: 0o600 });
    const send = native.sendMessage.bind(native); native.sendMessage = (text, options) => { assert.ok(active?.image); active.expectedText = text; return send(text, options); };
    const one = native.runOneShot.bind(native); native.runOneShot = (text, options = {}) => {
      assert.ok(active?.image); assert.equal(options.cliProfile?.id, profile.id); assert.equal(options.model, selection.model); assert.equal(options.effort, 'high');
      assert.equal(options.allowTools, true); assert.equal(options.attachments?.length, 1); active.expectedText = text;
      return (async () => {
        if (options.workingDir && options.workingDir !== workspace) {
          assert.ok(path.resolve(options.workingDir).startsWith(root + path.sep));
          await fs.writeFile(path.join(options.workingDir, 'AGENTS.md'), '# Synthetic vision fixture\nThe image referenced by the unchanged service prompt is already attached as native image input. Inspect its pixels directly. Do not list directories, run commands, read files, call tools or retry.\n', { mode: 0o600, flag: 'wx' });
        }
        return one(text, options);
      })();
    };
    const chatImage = await antigravityMediaPixels();
    const upload = await fixture.multipartRequest('POST', `/api/chat/conversations/${conv.id}/upload`, 'files', 'synthetic.png', 'image/png', chatImage.bytes);
    assert.equal(upload.status, 200); assert.equal(upload.body.files.length, 1); const file = record(upload.body.files[0]);
    assert.equal(file.name, 'synthetic.png'); assert.deepEqual(await fs.readFile(path.join(fixture.chatService.artifactsDir, conv.id, 'synthetic.png')), chatImage.bytes); results.uploadOriginalExact = true;
    await observed(chatImage, async () => {
      fixture.wsFns.clearBuffer(conv.id); const socket = await fixture.connectWs(conv.id), reading = fixture.readWsEvents(socket, end - Date.now());
      try {
        const admitted = await fixture.request('POST', `/api/chat/conversations/${conv.id}/message`, {
          content: 'Inspect only the attached image. Transcribe its identifier exactly and describe the two colored shapes from left to right. Do not call tools or read files.', attachments: [{ name: 'synthetic.png' }],
        }); assert.equal(admitted.status, 200);
        const frames = await reading as BrowserStreamFrame[]; assert.equal(frames.filter(frame => frame.type === 'done').length, 1);
        assert.equal(frames.some(frame => frame.type === 'error' || frame.type === 'tool_activity'), false);
        assert.equal(frames.filter(frame => frame.type === 'usage').length, 1);
        assertAntigravityMediaReply(frames.filter(frame => frame.type === 'text').map(frame => frame.content || '').join(''), chatImage.nonce);
        await fixture.sessionFinalizers.waitForIdle(); while (fixture.activeStreams.has(conv.id)) { budget.check(); await new Promise(resolve => setTimeout(resolve, 20)); }
        assert.equal((await fixture.streamJobs.listActive()).some(job => job.conversationId === conv.id), false);
        const saved = await fixture.chatService.getConversation(conv.id); assertAntigravityMediaReply(saved!.messages.filter(message => message.role === 'assistant' && message.turn === 'final').at(-1)?.content || '', chatImage.nonce);
        results.chatPixelNonceShapes = true; results.chatHttpWsHistory = true;
      } finally { socket.close(); await reading; }
    });
    const ocrImage = await antigravityMediaPixels(); assert.equal((await fixture.multipartRequest('POST', `/api/chat/conversations/${conv.id}/upload`, 'files', 'ocr.png', 'image/png', ocrImage.bytes)).status, 200);
    await fixture.chatService.updateConversationEffort(conv.id, 'low');
    await observed(ocrImage, async () => {
      const response = await fetch(`${fixture.baseUrl}/api/chat/conversations/${conv.id}/attachments/ocr`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': CSRF_TOKEN },
        signal: AbortSignal.timeout(Math.max(1, end - Date.now())), body: JSON.stringify({
          path: path.join(fixture.chatService.artifactsDir, conv.id, 'ocr.png'), cliProfileId: profile.id, backend: 'antigravity', ...selection,
        }),
      }); assert.equal(response.status, 200); const body = record(await response.json()); assertAntigravityMediaReply(String(body.markdown), ocrImage.nonce, false); results.ocrPixelNonce = true;
      const saved = await fixture.chatService.getConversation(conv.id); assert.equal(saved!.effort, 'low'); assert.equal(saved!.model, selection.model); assert.equal(saved!.cliProfileId, profile.id); results.ocrSelectionInvocationOnly = true;
    });
    await fixture.chatService.setWorkspaceKbEnabled(workspaceId, true); await fixture.chatService.setWorkspaceKbAutoDigest(workspaceId, false);
    const { KbIngestionService } = require('../src/services/knowledgeBase/ingestion') as typeof import('../src/services/knowledgeBase/ingestion');
    const { WorkspaceTaskQueueRegistry } = require('../src/services/knowledgeBase/workspaceTaskQueue') as typeof import('../src/services/knowledgeBase/workspaceTaskQueue');
    ingestion = new KbIngestionService({ chatService: fixture.chatService, backendRegistry: fixture.backendRegistry, queueRegistry: new WorkspaceTaskQueueRegistry() });
    const kbImage = await antigravityMediaPixels(); await observed(kbImage, async () => {
      const upload = await ingestion!.enqueueUpload(workspaceId, { filename: 'knowledge.png', mimeType: 'image/png', buffer: kbImage.bytes }); await ingestion!.waitForIdle(workspaceId);
      assert.equal(fixture.chatService.getKbDb(workspaceId)!.getRawById(upload.entry.rawId)?.status, 'ingested');
      const converted = path.join(fixture.chatService.getKbConvertedDir(workspaceId), upload.entry.rawId);
      const text = await fs.readFile(path.join(converted, 'text.md'), 'utf8'); assertAntigravityMediaReply(text, kbImage.nonce); results.kbPixelNonceShapes = true;
      assert.deepEqual(await fs.readFile(path.join(fixture.chatService.getKbRawDir(workspaceId), `${upload.entry.rawId}.png`)), kbImage.bytes);
      assert.deepEqual(await fs.readFile(path.join(converted, 'media/knowledge.png')), kbImage.bytes); results.kbOriginalMediaExact = true;
      const meta = record(JSON.parse(await fs.readFile(path.join(converted, 'meta.json'), 'utf8'))); assert.equal(meta.handler, 'passthrough/image'); assert.deepEqual(meta.mediaFiles, ['media/knowledge.png']);
      assert.equal(record(meta.metadata).source, 'artificial-intelligence'); assert.equal(record(meta.metadata).aiRetries, 0); results.kbAiSourceNoRetry = true;
    });
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); results.passed = true;
  } catch (error) { failure ??= error; results.passed = false; }
  finally {
    clearTimeout(timer);
    try {
      await cleanupAntigravityMediaProbe(async () => {
        await adapter?.shutdown({ permanent: true }); if (ingestion && workspaceId) await ingestion.waitForIdle(workspaceId); await Promise.allSettled(runs); await Promise.all(captures);
        if (app) { app.wsShutdown(); await app.chatShutdown(); await app.chatService.closeKbVectorStores(); app.chatService.closeKbDatabases();
          await new Promise<void>((resolve, reject) => app!.server.close(error => error ? reject(error) : resolve())); }
      }, async () => { assert.equal(cleanupFailed, false); if (inspect && owners.length) assertAntigravityMediaOwnersGone(owners, await inspect(owners.map(item => item.pid))); }, async check => {
        if (results.passed) { check(); if (app) await fs.rm(app.tmpDir, { recursive: true, force: true }); check(); await fs.rm(workspace, { recursive: true, force: true }); }
        check(); await fs.unlink(lock);
      }); results.cleanupVerified = true;
    } catch (error) { results.passed = false; failure ??= error; app?.wsShutdown(); app?.server.close(); }
    restore?.(); if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    results.prompts = budget.prompts; results.nativeSessions = ids.size; if (failure) results.passed = false;
    if (!results.passed) {
      await fs.writeFile(path.join(root, 'private-native.jsonl'), budget.frames.map(frame => JSON.stringify(frame)).join('\n'), { mode: 0o600, flag: 'wx' });
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? (failure.stack || failure.message).slice(0, 64 * 1024) : 'Unknown failure', { mode: 0o600, flag: 'wx' });
    }
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityMediaReport(results, helperHash, revision), null, 2), { mode: 0o600, flag: 'wx' });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity PNG media: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup unproved; retain private scratch lock. No replacement work.\n');
    if (!results.passed) process.exitCode = 1;
  }
}
if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity media preflight/report failed.\n'); process.exitCode = 1; });
