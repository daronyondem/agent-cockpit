import assert from 'assert/strict';
import fs from 'fs/promises';
import path from 'path';
import { execFile, spawnSync } from 'child_process';
import { promisify } from 'util';
import { pathToFileURL } from 'url';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, CliProfile, ModelOption } from '../src/types';
import type { RunOneShotOptions } from '../src/services/backends/base';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';

export const ANTIGRAVITY_KB_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_KB_MAX_PROMPTS = 30;
export const ANTIGRAVITY_KB_TOTAL_MS = 15 * 60_000;
export const ANTIGRAVITY_KB_CAPTURE_BYTES = 4 * 1024 * 1024;
export const ANTIGRAVITY_KB_OLLAMA = 'http://127.0.0.1:11434';
export const ANTIGRAVITY_KB_TEXT = '# Indigo synthetic release policy\n\n'
  + 'INDIGO_KB_4827 identifies the synthetic release process. Every build requires a checksum manifest. '
  + 'The fixture maintainer verifies the checksum before delivery.\n\n'
  + 'QVM means Quality Verification Manifest. QVM records the build ID and SHA256 checksum for every delivered fixture.\n\n'
  + 'A failed checksum prevents delivery. The fixture maintainer records the verification outcome before publishing the synthetic build.\n';

type Workload = 'metadata' | 'ingestion' | 'digest' | 'dream' | 'redream' | 'search' | 'verify' | 'cancel' | 'fresh';
type Stage = 'preflight' | 'fixtures' | Workload | 'vectors' | 'revocation' | 'cleanup' | 'complete';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

export function antigravityKbObservedOwners(snapshot: readonly AntigravityProcessIdentity[], rootPid: number): AntigravityProcessIdentity[] {
  assert.ok(snapshot.some(item => item.pid === rootPid && !item.zombie), 'Native root not observed');
  const owned = new Set([rootPid]); let previous: number;
  do {
    previous = owned.size;
    for (const item of snapshot) if (owned.has(item.parent)) owned.add(item.pid);
  } while (owned.size !== previous);
  return snapshot.filter(item => owned.has(item.pid) && !item.zombie);
}

export function validateAntigravityKbProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_KB_PROBE, '1', 'Set ANTIGRAVITY_KB_PROBE=1 for native TEXT KB acceptance');
  assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64'); assert.match(node, /^v26\./);
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined);
}
export function validateAntigravityKbBuild(cli: string, helper: string): void {
  assert.equal(cli, ANTIGRAVITY_KB_SHA256, 'Only the reviewed installed 1.5.9 executable is admitted');
  assert.match(helper, /^[a-f0-9]{64}$/);
}
export function selectAntigravityKbModel(models: readonly ModelOption[]): { model: string; effort?: 'low' } {
  const selected = models.find(model => model.default) || models[0];
  assert.ok(selected?.id, 'Owned native metadata must supply the selected model');
  return { model: selected.id, ...(selected.supportedEffortLevels?.includes('low') ? { effort: 'low' as const } : {}) };
}

/** Checked before actual transport dispatch, never after inference. */
export class AntigravityKbBudget {
  prompts = 0;
  private bytes = 0;
  readonly frames: unknown[] = [];
  constructor(private readonly deadline = Date.now() + ANTIGRAVITY_KB_TOTAL_MS) {}
  check(now = Date.now()): void { assert.ok(now < this.deadline, 'Aggregate KB deadline expired; never retry'); }
  prompt(now = Date.now()): void {
    this.check(now); assert.ok(this.prompts < ANTIGRAVITY_KB_MAX_PROMPTS, 'Native KB prompt budget exhausted'); this.prompts++;
  }
  capture(frame: unknown): void {
    const bytes = Buffer.byteLength(JSON.stringify(frame)) + 1;
    assert.ok(this.bytes + bytes <= ANTIGRAVITY_KB_CAPTURE_BYTES, 'Private native capture limit exceeded');
    this.bytes += bytes; this.frames.push(frame);
  }
}

/** Passive receipts: no factory, replacement runtime, reply handle or request mutation. */
export class AntigravityKbObservation {
  rootPid?: number;
  prompts = 0;
  sessions = 0;
  invalid = false;
  sessionId?: string;
  readonly tools = new Map<string, Record<string, unknown>>();
  constructor(readonly workload: Workload, private readonly expected: readonly string[], private readonly sessionIds: Set<string>,
    private readonly scope?: { root: string; cwd: string }) {}
  outgoing(method: string, params: Record<string, unknown>, pid?: number): void {
    assert.ok(pid && pid > 1);
    if (this.rootPid === undefined) this.rootPid = pid; else assert.equal(pid, this.rootPid);
    assert.ok(['initialize', 'session/new', 'session/set_config_option', 'session/prompt'].includes(method));
    if (method === 'session/new') assert.equal(++this.sessions, 1, 'Replacement native session');
    if (method !== 'session/prompt') return;
    assert.equal(this.sessions, 1); assert.equal(params.sessionId, this.sessionId);
    assert.ok(this.prompts < this.expected.length, 'Automatic resend or inference during metadata discovery');
    assert.deepEqual(params.prompt, [{ type: 'text', text: this.expected[this.prompts] }], 'Changed/replayed service prompt');
    this.prompts++;
  }
  response(method: string, value: unknown): void {
    if (method !== 'session/new') return;
    const id = record(value).sessionId;
    assert.ok(typeof id === 'string' && id && !this.sessionIds.has(id), 'Native session reused across workloads');
    this.sessionIds.add(id); this.sessionId = id;
  }
  incoming(frame: AntigravityRpcMessage): void {
    const params = record(frame.params), update = record(params.update);
    if (params.sessionId !== undefined && this.sessionId) assert.equal(params.sessionId, this.sessionId);
    const call = frame.id !== undefined ? record(params.toolCall) : update;
    if (frame.id !== undefined) assert.equal(frame.method, 'session/request_permission', 'Unknown native callback');
    if (typeof call.toolCallId !== 'string') return;
    const merged = { ...this.tools.get(call.toolCallId), ...call };
    if (this.workload === 'metadata' || this.workload === 'fresh') assert.fail('Tool activity in inference-free/fresh text workload');
    if (this.scope) {
      const input = record(merged.rawInput ?? merged.args);
      if (this.workload === 'verify') {
        assert.equal(merged.name, 'run_command');
        const command = this.expected[0]?.match(/to run exactly: ([\s\S]+?)\. These are authorized synthetic/)?.[1];
        assert.ok(command); assert.equal(input.CommandLine, command);
      } else if (String(merged.name).startsWith('mcp_agent-cockpit-kb-search_')) {
        assert.ok(['dream', 'redream', 'search'].includes(this.workload));
        assert.ok(['search_entries', 'search_topics', 'get_topic', 'find_similar_topics', 'find_unconnected_similar',
          'get_topic_neighborhood', 'list_documents', 'get_document_structure', 'get_source_range']
          .some(name => merged.name === `mcp_agent-cockpit-kb-search_${name}`));
      } else if (merged.name === 'run_command' && ['dream', 'redream'].includes(this.workload)) {
        assert.ok(['ls', 'ls -la', 'ls -la topics || ls -la'].includes(String(input.CommandLine)),
          'Only the observed read-only synthetic directory commands are authorized');
      } else {
        assert.equal(merged.name, 'read_file', 'Unexpected native tool; only synthetic source reads are authorized');
        const target = input.file_path ?? input.path ?? input.Path ?? input.AbsolutePath;
        assert.equal(typeof target, 'string');
        const absolute = path.resolve(this.scope.cwd, target as string);
        assert.ok(absolute.startsWith(this.scope.root + path.sep), 'Read escaped the synthetic fixture');
      }
    } else if (this.workload === 'verify') assert.equal(merged.name, 'run_command');
    if (this.workload === 'search') {
      assert.ok(['mcp_agent-cockpit-kb-search_search_entries', 'mcp_agent-cockpit-kb-search_search_topics'].includes(String(merged.name)));
      const input = record(merged.rawInput ?? merged.args); assert.equal(input.query, 'checksum');
      assert.ok(Object.keys(input).every(key => ['query', 'toolSummary'].includes(key)));
    }
    this.tools.set(call.toolCallId, merged);
  }
  accepted(expectedPrompts = this.expected.length): void {
    assert.equal(this.invalid, false, 'Invalid passive native receipt');
    assert.equal(this.sessions, 1); assert.equal(this.prompts, expectedPrompts);
  }
  completedTool(name: string, command?: string): boolean {
    return [...this.tools.values()].some(call => call.name === name && call.status === 'completed'
      && (command === undefined || record(call.rawInput ?? call.args).CommandLine === command && record(call.rawOutput).exit_code === 0));
  }
}

export function antigravityKbOfficeCommands(dir: string, pandoc: string, office: string) {
  assert.ok(path.isAbsolute(dir) && path.isAbsolute(pandoc) && path.isAbsolute(office));
  return [
    ...['docx', 'pptx'].map(ext => ({ binary: pandoc, args: ['source.md', '-o', `fixture.${ext}`], timeout: 60_000 })),
    { binary: office, args: ['--headless', '--norestore', '--nolockcheck',
      `-env:UserInstallation=${pathToFileURL(path.join(dir, 'private office profile')).href}`,
      '--convert-to', 'pdf', '--outdir', dir, path.join(dir, 'fixture.pptx')], timeout: 120_000 },
  ];
}
export function validateAntigravityKbOfficeBuffer(buffer: Buffer, extension: 'docx' | 'pptx'): void {
  const AdmZip = require('adm-zip') as typeof import('adm-zip');
  const entries = new AdmZip(buffer).getEntries();
  assert.ok(entries.some(entry => entry.entryName === (extension === 'docx' ? 'word/document.xml' : 'ppt/slides/slide1.xml')));
  assert.equal(entries.some(entry => /^(word|ppt)\/media\//.test(entry.entryName)), false, 'Synthetic Office fixture contains media');
}
export async function antigravityKbFixtures(dir: string) {
  const { detectPandoc } = require('../src/services/knowledgeBase/pandoc') as typeof import('../src/services/knowledgeBase/pandoc');
  const { detectLibreOffice } = require('../src/services/knowledgeBase/libreOffice') as typeof import('../src/services/knowledgeBase/libreOffice');
  const pandoc = await detectPandoc({ refresh: true }), office = await detectLibreOffice({ refresh: true });
  assert.ok(pandoc.available && pandoc.binaryPath, 'Real Pandoc is required; no install or skip');
  assert.ok(office.available && office.binaryPath, 'Real LibreOffice is required; no install or skip');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(dir, 'source.md'), ANTIGRAVITY_KB_TEXT, { mode: 0o600 });
  const execute = promisify(execFile);
  for (const command of antigravityKbOfficeCommands(dir, pandoc.binaryPath, office.binaryPath)) {
    await execute(command.binary, command.args, { cwd: dir, timeout: command.timeout, maxBuffer: 1024 * 1024 });
  }
  const files = [];
  for (const [ext, mimeType] of [
    ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'], ['pdf', 'application/pdf'],
  ]) {
    const buffer = await fs.readFile(path.join(dir, `fixture.${ext}`)); assert.ok(buffer.length > 0);
    if (ext === 'docx' || ext === 'pptx') validateAntigravityKbOfficeBuffer(buffer, ext);
    files.push({ filename: `fixture.${ext}`, mimeType, buffer });
  }
  return files;
}
export async function antigravityKbLocalEmbedding(input: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<number[]> {
  const response = await fetcher(`${ANTIGRAVITY_KB_OLLAMA}/api/embed`, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'nomic-embed-text', input }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) });
  assert.equal(response.ok, true, 'Local Ollama and installed nomic-embed-text are required');
  const embeddings = record(await response.json()).embeddings;
  assert.ok(Array.isArray(embeddings) && embeddings.length === 1);
  const vector = embeddings[0];
  assert.ok(Array.isArray(vector) && vector.length === 768 && vector.every(value => typeof value === 'number' && Number.isFinite(value)));
  assert.ok(vector.some(value => value !== 0), 'Empty embedding is not real vector evidence'); return vector;
}

const receiptKeys = ['markdownIngested', 'dedupNoInference', 'officeTextIngested', 'pdfSafeTextExtracted', 'digestGleanSameSession',
  'entriesMaterialized', 'dreamTopicsMembershipsFiles', 'redreamRebuilt', 'nativeConvertedAndEntryReads', 'nativeSearchEntries',
  'nativeSearchTopics', 'tokenRevoked401', 'realEntryVectors', 'realTopicVectors', 'cancelledDigestFailed',
  'cancelNoEntryOutputs', 'cancelNoRetry', 'cancelOwnerGone', 'freshAfterCancellation'] as const;
type Receipt = typeof receiptKeys[number];
export type AntigravityKbResults = Record<Receipt, boolean> & {
  stage: Stage; passed: boolean; cleanupVerified: boolean; calls: number; prompts: number; nativeSessions: number;
  entryCount: number; topicCount: number; revokedStatus: number;
};
export function antigravityKbResults(): AntigravityKbResults {
  return { ...Object.fromEntries(receiptKeys.map(key => [key, false])), stage: 'preflight', passed: false, cleanupVerified: false,
    calls: 0, prompts: 0, nativeSessions: 0, entryCount: 0, topicCount: 0, revokedStatus: 0 } as AntigravityKbResults;
}
export function antigravityKbReport(results: AntigravityKbResults, helper?: string, revision?: string) {
  const receipts = Object.fromEntries(receiptKeys.map(key => [key, results[key] === true]));
  if (results.passed) {
    assert.equal(results.stage, 'complete'); assert.equal(results.cleanupVerified, true);
    assert.ok(Object.values(receipts).every(Boolean)); assert.ok(results.prompts > 0 && results.prompts <= ANTIGRAVITY_KB_MAX_PROMPTS);
    assert.ok(results.calls > 0 && results.nativeSessions >= results.calls && results.entryCount > 0 && results.topicCount > 0);
    assert.equal(results.revokedStatus, 401); assert.match(helper || '', /^[a-f0-9]{64}$/); assert.match(revision || '', /^[a-f0-9]{40}$/);
  }
  return { schemaVersion: 1, scope: 'A35-production-text-kb', text: true, media: false, cliVersion: '1.5.9',
    platform: process.platform, arch: process.arch, node: process.version, executableSha256: ANTIGRAVITY_KB_SHA256,
    helperSha256: /^[a-f0-9]{64}$/.test(helper || '') ? helper : null, revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null,
    stage: results.stage, passed: results.passed, cleanupVerified: results.cleanupVerified,
    calls: results.calls, prompts: results.prompts, nativeSessions: results.nativeSessions, entryCount: results.entryCount,
    topicCount: results.topicCount, revokedStatus: results.revokedStatus, ...receipts,
    promptLimit: ANTIGRAVITY_KB_MAX_PROMPTS, aggregateDeadlineMs: ANTIGRAVITY_KB_TOTAL_MS,
    realAdapter: true, sharedTerminalAuth: true, promptRetried: false, pdfLocalBackupRaster: true,
    browserCertified: false, otherPlatformsCertified: false, restrictedMemoryCertified: false,
    escapedChildContainmentCertified: false, accountIsolationCertified: false };
}
export async function cleanupAntigravityKbProbe(drain: () => Promise<void>, receipts: () => Promise<void>, remove: () => Promise<void>): Promise<void> {
  await drain(); await receipts(); await remove();
}

export async function antigravityKbBounded<Value>(pending: Promise<Value>, timeout: number): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([pending, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Native KB observation/cleanup deadline exceeded; retain private scratch')), Math.max(1, timeout));
    })]);
  } finally { clearTimeout(timer); }
}
export function assertAntigravityKbOwnerGone(observed: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[]): void {
  assert.ok(observed.length > 0, 'Cancelled native owner must be observed before shutdown');
  assert.equal(after.some(current => !current.zombie && observed.some(prior => prior.pid === current.pid && prior.started === current.started)), false);
}

async function main(): Promise<void> {
  validateAntigravityKbProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-kb-')); await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  let processorCwd = workspace;
  const previousTmp = process.env.TMPDIR, previousPort = process.env.PORT; process.env.TMPDIR = root;
  const results = antigravityKbResults(), budget = new AntigravityKbBudget(), aggregate = new AbortController();
  const deadline = Date.now() + ANTIGRAVITY_KB_TOTAL_MS;
  let app: ChatRouterEnv | undefined, adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let helperSha256: string | undefined, restoreObserver: (() => void) | undefined, active: AntigravityKbObservation | undefined;
  let workload: Workload = 'metadata', cancelDispatched = false, cancelDrain: Promise<void> | undefined;
  let cancelledOwners: AntigravityProcessIdentity[] = [], failure: unknown;
  const allOwners: AntigravityProcessIdentity[] = [], sessionIds = new Set<string>(), observations: AntigravityKbObservation[] = [];
  const captures: Promise<void>[] = [];
  let inspect: ((pids: number[]) => Promise<AntigravityProcessIdentity[]>) | undefined;
  const timer = setTimeout(() => { aggregate.abort(); void adapter?.shutdown().catch(() => {}); }, ANTIGRAVITY_KB_TOTAL_MS);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options = {}) => originalFetch(input, { ...options,
    signal: AbortSignal.any([aggregate.signal, AbortSignal.timeout(30_000), ...(options.signal ? [options.signal] : [])]) });
  try {
    await antigravityKbLocalEmbedding('synthetic fixture health check', fetch, aggregate.signal);
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const { AntigravityAcpClient } = require('../src/services/backends/antigravityProtocol') as typeof import('../src/services/backends/antigravityProtocol');
    const profile: CliProfile = { id: 'antigravity-kb-fixture', name: 'Synthetic text KB fixture', harness: 'antigravity',
      authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-text-kb' });
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperSha256 = helper.sha256;
    validateAntigravityKbBuild(candidate.executable.sha256, helper.sha256); profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    const inspector = antigravityMacInspector(helper); inspect = pids => inspector.snapshot(pids);
    const request = AntigravityAcpClient.prototype.request, clients = new WeakSet<InstanceType<typeof AntigravityAcpClient>>();
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeoutMs, onResult) {
      const owner = active;
      try {
        budget.check(); assert.ok(owner, 'Unowned native KB request');
        owner.outgoing(method, params, this.process.pid);
        if (method === 'session/prompt') budget.prompt();
        budget.capture({ direction: 'request', method, params });
        if (!clients.has(this)) {
          clients.add(this);
          const captured = inspector.snapshot([owner.rootPid!]).then(snapshot => {
            allOwners.push(...antigravityKbObservedOwners(snapshot, owner.rootPid!));
          });
          captures.push(captured); void captured.catch(() => {});
          this.subscribe(frame => {
            try { budget.capture({ direction: 'incoming', frame }); owner.incoming(frame); }
            catch (error) { owner.invalid = true; throw error; }
          });
        }
      } catch (error) { if (owner) owner.invalid = true; throw error; }
      const pending = request.call(this, method, params, timeoutMs, value => {
        try { budget.capture({ direction: 'response', method, value }); owner.response(method, value); }
        catch (error) { owner.invalid = true; throw error; }
        onResult?.(value);
      });
      if (method === 'session/prompt' && owner.workload === 'cancel' && !cancelDispatched) {
        cancelDispatched = true;
        // Cancel the real caller owner after dispatch; never alter prompts or introduce a sleep/tool fixture.
        cancelDrain = inspector.snapshot([owner.rootPid!]).then(snapshot => {
          cancelledOwners = antigravityKbObservedOwners(snapshot, owner.rootPid!);
          allOwners.push(...cancelledOwners); return adapter!.shutdown();
        });
        void cancelDrain.catch(() => {});
      }
      return pending;
    };
    restoreObserver = () => { AntigravityAcpClient.prototype.request = request; };
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    adapter = new AntigravityAdapter({ workingDir: workspace }); const native = adapter;
    assert.equal(native.allowAutomaticOneShotRetry, false);
    async function observed<T>(kind: Workload, prompts: readonly string[], invoke: () => Promise<T>): Promise<T> {
      budget.check(); assert.equal(active, undefined, 'Concurrent KB processor ownership');
      const owner = new AntigravityKbObservation(kind, [...prompts], sessionIds, { root,
        cwd: kind === 'metadata' ? workspace : processorCwd });
      active = owner; observations.push(owner);
      if (kind !== 'metadata') results.calls++;
      try { return await antigravityKbBounded(invoke(), deadline - Date.now()); }
      finally {
        await antigravityKbBounded(Promise.all([native.shutdown(), Promise.all(captures)]), 30_000);
        assertAntigravityKbOwnerGone(allOwners, await inspector.snapshot(allOwners.map(item => item.pid)));
        assert.equal(owner.invalid, false); if (kind !== 'cancel') owner.accepted();
        results.prompts = budget.prompts; results.nativeSessions = sessionIds.size; active = undefined;
      }
    }
    const metadata = native.getMetadata.bind(native);
    native.getMetadata = options => observed('metadata', [], () => metadata(options));
    const one = native.runOneShot.bind(native), sequence = native.runSessionShot.bind(native);
    native.runOneShot = (prompt, options) => observed(workload, [prompt], () => one(prompt, options));
    native.runSessionShot = (prompts, options) => observed(workload, prompts, () => sequence(prompts, options));
    const selection = selectAntigravityKbModel((await native.getMetadata({ cliProfile: profile })).models || []);
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    app = await createChatRouterEnv({ configureDefaultCli: false }); await fs.chmod(app.tmpDir, 0o700);
    assert.ok((await fs.realpath(app.tmpDir)).startsWith(root + path.sep)); app.backendRegistry.register(native);
    process.env.PORT = String((app.server.address() as { port: number }).port);
    app.mockBackend._oneShotImpl = async () => { throw new Error('Synthetic backend must not execute'); };
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Authorized synthetic text KB fixture\nOnly the current task and synthetic paths under this private fixture are authorized. No other workspaces, auth, login, settings, installs, updates, external services, agents, scheduling or publishing. Configured local KB tools are authorized. Never retry interrupted work.\n', { mode: 0o600 });
    const settings = await app.chatService.getSettings();
    await app.chatService.saveSettings({ ...settings, cliProfiles: [profile], defaultCliProfileId: profile.id,
      knowledgeBase: { ingestionCliProfileId: profile.id, ingestionCliModel: selection.model, ingestionCliEffort: selection.effort,
        digestionCliProfileId: profile.id, digestionCliModel: selection.model, digestionCliEffort: selection.effort,
        dreamingCliProfileId: profile.id, dreamingCliModel: selection.model, dreamingCliEffort: selection.effort,
        cliConcurrency: 1, convertSlidesToImages: false, kbGleaningEnabled: true } });
    const conv = await app.chatService.createConversation('Synthetic text KB', workspace, 'antigravity', selection.model, selection.effort, profile.id);
    const workspaceId = conv.workspaceId;
    processorCwd = app.chatService.getKbKnowledgeDir(workspaceId);
    await app.chatService.setWorkspaceMemoryEnabled(workspaceId, false); await app.chatService.setWorkspaceContextEnabled(workspaceId, false);
    await app.chatService.setWorkspaceRoutinesEnabled(workspaceId, false); await app.chatService.setWorkspaceKbEnabled(workspaceId, true);
    await app.chatService.setWorkspaceKbEmbeddingConfig(workspaceId, { dimensions: 768, model: 'nomic-embed-text', ollamaHost: ANTIGRAVITY_KB_OLLAMA });
    const maybeDb = app.chatService.getKbDb(workspaceId); assert.ok(maybeDb); const db = maybeDb;
    await fs.mkdir(processorCwd, { recursive: true });
    await fs.writeFile(path.join(processorCwd, 'AGENTS.md'), '# Synthetic KB compatibility task\n'
      + 'Only perform the supplied KB service prompt. Read the named entry/source files with read_file. '
      + 'Do not inspect topic directories, list files or run shell commands unless the current prompt explicitly supplies an exact run_command invocation. '
      + 'There are no other authorized workspaces or external connectors. Return only the requested entry/JSON schema. '
      + 'Configured local KB read tools are authorized; do not ingest or modify source files. Never retry failed or interrupted operations.\n', { mode: 0o600 });
    const { WorkspaceTaskQueueRegistry } = require('../src/services/knowledgeBase/workspaceTaskQueue') as typeof import('../src/services/knowledgeBase/workspaceTaskQueue');
    const { KbIngestionService } = require('../src/services/knowledgeBase/ingestion') as typeof import('../src/services/knowledgeBase/ingestion');
    const { KbDigestionService } = require('../src/services/knowledgeBase/digest') as typeof import('../src/services/knowledgeBase/digest');
    const { KbDreamService } = require('../src/services/knowledgeBase/dream') as typeof import('../src/services/knowledgeBase/dream');
    const { createKbSearchMcpServer } = require('../src/services/kbSearchMcp') as typeof import('../src/services/kbSearchMcp');
    const queueRegistry = new WorkspaceTaskQueueRegistry();
    const ingestion = new KbIngestionService({ chatService: app.chatService, backendRegistry: app.backendRegistry, queueRegistry });
    const digestion = new KbDigestionService({ chatService: app.chatService, backendRegistry: app.backendRegistry, queueRegistry });
    const kb = createKbSearchMcpServer({ chatService: app.chatService }); app.app.use('/antigravity-kb-fixture', kb.router);
    const issue = kb.issueKbSearchSession.bind(kb);
    kb.issueKbSearchSession = (...args) => {
      const issued = issue(...args);
      for (const server of issued.mcpServers) for (const variable of server.env || []) {
        if (variable.name === 'KB_SEARCH_ENDPOINT') variable.value = `${app!.baseUrl}/antigravity-kb-fixture/kb-search/call`;
      }
      return issued;
    };
    const dreaming = new KbDreamService({ chatService: app.chatService, backendRegistry: app.backendRegistry, kbSearchMcp: kb });
    results.stage = 'fixtures'; const office = await antigravityKbFixtures(path.join(root, 'office fixtures')); budget.check();
    const files = [{ filename: 'policy.md', mimeType: 'text/markdown', buffer: Buffer.from(ANTIGRAVITY_KB_TEXT) }, ...office];
    const rawIds: string[] = [];
    for (const file of files) {
      results.stage = 'ingestion'; workload = 'ingestion'; const before = budget.prompts;
      const upload = await ingestion.enqueueUpload(workspaceId, file); await ingestion.waitForIdle(workspaceId);
      assert.equal(db.getRawById(upload.entry.rawId)?.status, 'ingested'); rawIds.push(upload.entry.rawId);
      const dir = path.join(app.chatService.getKbConvertedDir(workspaceId), upload.entry.rawId);
      const text = await fs.readFile(path.join(dir, 'text.md'), 'utf8'), metaBytes = await fs.readFile(path.join(dir, 'meta.json'), 'utf8');
      const meta = record(JSON.parse(metaBytes)), counts = record(record(meta.metadata).sourceCounts);
      assert.match(text, /INDIGO_KB_4827/); assert.equal(budget.prompts, before, 'Text conversion invoked native media/inference');
      assert.equal(Number(counts['artificial-intelligence'] || 0), 0);
      if (file.filename.endsWith('.pdf')) {
        assert.ok(Number(counts.pdfjs) > 0, 'PDF is not safe-text extraction; no media fallback accepted'); results.pdfSafeTextExtracted = true;
      } else assert.deepEqual(meta.mediaFiles, []);
      const duplicate = await ingestion.enqueueUpload(workspaceId, { ...file, folderPath: 'dedup' }); await ingestion.waitForIdle(workspaceId);
      assert.equal(duplicate.deduped, true); assert.equal(duplicate.entry.rawId, upload.entry.rawId);
      assert.equal(await fs.readFile(path.join(dir, 'meta.json'), 'utf8'), metaBytes); assert.equal(budget.prompts, before);
    }
    results.markdownIngested = true; results.dedupNoInference = true; results.officeTextIngested = true;
    results.stage = 'digest'; workload = 'digest'; const beforeDigest = observations.length;
    const digested = await digestion.enqueueDigest(workspaceId, rawIds[0]);
    assert.equal(digested.error, undefined); assert.ok(digested.entryIds.length > 0);
    const digests = observations.slice(beforeDigest).filter(owner => owner.workload === 'digest');
    assert.equal(digests.length, 1); digests[0].accepted(2); results.digestGleanSameSession = true;
    results.entryCount = db.listEntries().length;
    for (const id of digested.entryIds) assert.ok((await fs.lstat(path.join(app.chatService.getKbEntriesDir(workspaceId), id, 'entry.md'))).isFile());
    results.entriesMaterialized = true;
    const shotOptions: RunOneShotOptions = { cliProfile: profile, ...selection, allowTools: true,
      timeoutMs: 120_000, workingDir: app.chatService.getKbKnowledgeDir(workspaceId), abortSignal: aggregate.signal };
    results.stage = 'verify'; workload = 'verify';
    const quote = (value: string) => `'${value.replace(/'/g, `'"'"'`)}'`;
    const command = `/bin/cat ${quote(path.join(app.chatService.getKbConvertedDir(workspaceId), rawIds[0], 'text.md'))} `
      + quote(path.join(app.chatService.getKbEntriesDir(workspaceId), digested.entryIds[0], 'entry.md'));
    const verified = await native.runOneShot(`Use run_command exactly once with WaitMsBeforeAsync=30000 to run exactly: ${command}. `
      + 'These are authorized synthetic converted text and materialized entry files. Return INDIGO_KB_4827 and the checksum rule from their contents. '
      + 'Do not change this command, read other paths, use other tools or retry.', shotOptions);
    assert.match(verified, /INDIGO_KB_4827/); assert.match(verified, /checksum/i);
    assert.equal(observations.at(-1)!.tools.size, 1);
    assert.ok(observations.at(-1)!.completedTool('run_command', command)); results.nativeConvertedAndEntryReads = true;
    async function synthesis(mode: 'dream' | 'redream') {
      results.stage = mode; workload = mode;
      const outcome = mode === 'dream' ? await dreaming.dream(workspaceId) : await dreaming.redream(workspaceId);
      assert.deepEqual(outcome.errors, []); assert.ok(outcome.processedEntries > 0); assert.equal(outcome.skippedBatches, 0);
      const topics = db.listTopics(); assert.ok(topics.length > 0); results.topicCount = topics.length;
      assert.ok(db.listSynthesisRuns().some(run => run.mode === (mode === 'dream' ? 'incremental' : 'redream') && run.status === 'completed'));
      assert.match(await fs.readFile(path.join(app!.chatService.getKbSynthesisDir(workspaceId), 'index.md'), 'utf8'), /Topic Index/);
      for (const topic of topics) {
        assert.ok(db.listTopicEntryIds(topic.topicId).length > 0);
        assert.ok((await fs.lstat(path.join(app!.chatService.getKbSynthesisDir(workspaceId), 'topics', `${topic.topicId}.md`))).isFile());
      }
    }
    await synthesis('dream'); results.dreamTopicsMembershipsFiles = true;
    await synthesis('redream'); results.redreamRebuilt = true;
    results.stage = 'vectors'; const vector = await antigravityKbLocalEmbedding('checksum Quality Verification Manifest', fetch, aggregate.signal);
    const store = await app.chatService.getKbVectorStore(workspaceId, 768); assert.ok(store);
    assert.deepEqual(await store.getMeta(), { model: 'nomic-embed-text', dimensions: 768 });
    const entryHits = await store.vectorSearchEntries(vector, 5), topicHits = await store.vectorSearchTopics(vector, 5);
    assert.ok(entryHits.length && entryHits.every(hit => db.getEntry(hit.id) && Number.isFinite(hit.score))); results.realEntryVectors = true;
    assert.ok(topicHits.length && topicHits.every(hit => db.listTopicIds().includes(hit.id) && Number.isFinite(hit.score))); results.realTopicVectors = true;
    results.stage = 'search'; workload = 'search'; const search = kb.issueKbSearchSession('native-text-search', workspaceId);
    const answer = await native.runOneShot('Call the configured agent-cockpit-kb-search search_entries exactly once with query "checksum" and '
      + 'search_topics exactly once with query "checksum". State the checksum rule using only both tool results. Do not read files, use other tools or retry.',
    { ...shotOptions, mcpServers: search.mcpServers });
    const searchOwner = observations.at(-1)!; assert.match(answer, /checksum/i);
    assert.equal(searchOwner.tools.size, 2, 'Native search tools repeated');
    assert.ok(searchOwner.completedTool('mcp_agent-cockpit-kb-search_search_entries')); results.nativeSearchEntries = true;
    assert.ok(searchOwner.completedTool('mcp_agent-cockpit-kb-search_search_topics')); results.nativeSearchTopics = true;
    kb.revokeKbSearchSession('native-text-search'); results.stage = 'revocation';
    const revoked = await fetch(`${app.baseUrl}/antigravity-kb-fixture/kb-search/call`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-kb-search-token': search.token },
      body: JSON.stringify({ tool: 'search_entries', arguments: { query: 'checksum' } }), signal: AbortSignal.timeout(30_000) });
    results.revokedStatus = revoked.status; assert.equal(revoked.status, 401); results.tokenRevoked401 = true;
    results.stage = 'cancel'; workload = 'ingestion';
    const interrupted = await ingestion.enqueueUpload(workspaceId, { filename: 'cancelled.md', mimeType: 'text/markdown',
      buffer: Buffer.from('# Synthetic cancelled policy\nThe maintainer checks a checksum manifest before synthetic delivery.\n') });
    await ingestion.waitForIdle(workspaceId); const beforeCancel = budget.prompts; workload = 'cancel';
    const stopped = await digestion.enqueueDigest(workspaceId, interrupted.entry.rawId); await cancelDrain;
    assert.equal(cancelDispatched, true); assert.ok(stopped.error); assert.equal(db.getRawById(interrupted.entry.rawId)?.status, 'failed');
    assert.equal(budget.prompts, beforeCancel + 1); results.cancelledDigestFailed = true; results.cancelNoRetry = true;
    assert.deepEqual(db.listEntryIdsByRawId(interrupted.entry.rawId), []); results.cancelNoEntryOutputs = true;
    assertAntigravityKbOwnerGone(cancelledOwners, await inspector.snapshot(cancelledOwners.map(owner => owner.pid))); results.cancelOwnerGone = true;
    results.stage = 'fresh'; workload = 'fresh';
    assert.equal((await native.runOneShot('Reply exactly KB_READY. Do not use tools or continue interrupted work.', shotOptions)).trim(), 'KB_READY');
    results.freshAfterCancellation = true; assert.equal(app.mockBackend._oneShotCalls.length, 0);
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); budget.check(); results.passed = true;
  } catch (error) { failure = error; results.passed = false; }
  finally {
    clearTimeout(timer); aggregate.abort(); if (results.passed) results.stage = 'cleanup';
    const cleanupDeadline = Date.now() + 30_000;
    try {
      await antigravityKbBounded(cleanupAntigravityKbProbe(async () => { await cancelDrain; await adapter?.shutdown({ permanent: true }); await Promise.all(captures); }, async () => {
        assert.ok(Date.now() < cleanupDeadline, 'Cleanup deadline exceeded; retain scratch');
        if (inspect && allOwners.length) assertAntigravityKbOwnerGone(allOwners, await inspect(allOwners.map(owner => owner.pid)));
        if (app) assert.equal(app.mockBackend._oneShotCalls.length, 0);
      }, async () => {
        assert.ok(Date.now() < cleanupDeadline, 'Cleanup deadline exceeded; do not delete scratch');
        // Failed service DB/files remain private; only successful scratch is removed.
        if (app) {
          await app.chatService.closeKbVectorStores(); app.chatService.closeKbDatabases();
          if (results.passed) {
            const { destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv'); await destroyChatRouterEnv(app);
          } else {
            app.wsShutdown(); await app.chatShutdown(); await new Promise<void>((resolve, reject) => app!.server.close(error => error ? reject(error) : resolve()));
          }
        }
        if (results.passed) { await fs.rm(workspace, { recursive: true, force: true }); await fs.rm(path.join(root, 'office fixtures'), { recursive: true, force: true }); }
      }), 30_000);
      results.cleanupVerified = true; if (results.passed) results.stage = 'complete';
    } catch (error) { results.passed = false; failure ??= error; app?.wsShutdown(); app?.server.close(); }
    restoreObserver?.(); globalThis.fetch = originalFetch;
    if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    results.prompts = budget.prompts; results.nativeSessions = sessionIds.size;
    if (!results.passed) {
      await fs.writeFile(path.join(root, 'private-native.jsonl'), budget.frames.map(frame => JSON.stringify(frame)).join('\n'), { mode: 0o600 });
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? (failure.stack || failure.message).slice(0, 64 * 1024) : 'Unknown failure', { mode: 0o600 });
    }
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityKbReport(results, helperSha256, revision), null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity TEXT KB probe: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup unproved; retain private scratch and do not admit replacement work.\n');
    if (!results.passed) process.exitCode = 1;
  }
}
if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity TEXT KB probe preflight failed.\n'); process.exitCode = 1; });
