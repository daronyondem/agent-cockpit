import assert from 'assert/strict';
import fs from 'fs/promises';
import { lstatSync, realpathSync } from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, CliProfile, MemoryUpdateEvent, ModelOption } from '../src/types';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';
import { BackendCleanupError } from '../src/services/backends/base';

export const ANTIGRAVITY_CONTEXT_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_CONTEXT_MAX_PROMPTS = 8;
export const ANTIGRAVITY_CONTEXT_TOTAL_MS = 10 * 60_000;
export const ANTIGRAVITY_CONTEXT_CAPTURE_BYTES = 4 * 1024 * 1024;
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
export function validateAntigravityContextProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_CONTEXT_PROBE, '1', 'Set ANTIGRAVITY_CONTEXT_PROBE=1 for native Context acceptance');
  assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64'); assert.match(node, /^v26\./);
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined);
}
export function validateAntigravityContextBuild(cli: string, helper: string): void {
  assert.equal(cli, ANTIGRAVITY_CONTEXT_SHA256, 'Only installed reviewed 1.5.9 is admitted'); assert.match(helper, /^[a-f0-9]{64}$/);
}
export function selectAntigravityContextModel(models: readonly ModelOption[], modelId?: string, effort: 'low' | 'high' = 'low') {
  const selected = modelId === undefined ? models.find(model => model.default) : models.find(model => model.id === modelId);
  assert.ok(selected?.id && (modelId !== undefined || selected.supportedEffortLevels?.includes(effort)), 'Native selected model is unavailable');
  // Nondefault effort metadata is withheld; configure must confirm requested levels before dispatch.
  return { model: selected.id, effort,
    overrideEffort: modelId !== undefined || selected.supportedEffortLevels?.includes('high') ? 'high' as const : 'low' as const };
}
export class AntigravityContextBudget {
  prompts = 0;
  readonly frames: unknown[] = [];
  private bytes = 0;
  constructor(private readonly deadline = Date.now() + ANTIGRAVITY_CONTEXT_TOTAL_MS) {}
  check(now = Date.now()): void { assert.ok(now < this.deadline, 'Context aggregate deadline expired; never retry'); }
  prompt(now = Date.now()): void { this.check(now); assert.ok(this.prompts < ANTIGRAVITY_CONTEXT_MAX_PROMPTS, 'Context prompt budget exhausted'); this.prompts++; }
  capture(frame: unknown): void {
    const bytes = Buffer.byteLength(JSON.stringify(frame)) + 1;
    assert.ok(this.bytes + bytes <= ANTIGRAVITY_CONTEXT_CAPTURE_BYTES, 'Private capture limit exceeded'); this.bytes += bytes; this.frames.push(frame);
  }
}
export async function antigravityContextBounded<Value>(pending: Promise<Value>, timeout: number): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Context observation/cleanup deadline exceeded; retain private scratch')), Math.max(1, timeout));
  })]); } finally { clearTimeout(timer); }
}
export async function cleanupAntigravityContextProbe(drain: () => Promise<void>, receipts: () => Promise<void>, remove: (check: () => void) => Promise<void>, now = Date.now): Promise<void> {
  const end = now() + 30_000;
  const check = () => assert.ok(now() < end, 'Cleanup deadline expired; retain private scratch');
  await antigravityContextBounded((async () => { await drain(); check(); await receipts(); check(); await remove(check); check(); })(), 30_000);
}
export function antigravityContextOwners(snapshot: readonly AntigravityProcessIdentity[], root: number): AntigravityProcessIdentity[] {
  assert.ok(snapshot.some(item => item.pid === root && !item.zombie), 'Native root must be observed');
  const ids = new Set([root]); let size: number;
  do { size = ids.size; for (const item of snapshot) if (ids.has(item.parent)) ids.add(item.pid); } while (size !== ids.size);
  return snapshot.filter(item => ids.has(item.pid) && !item.zombie);
}
export function assertAntigravityContextOwnersGone(before: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[]): void {
  assert.ok(before.length > 0, 'No native ownership receipt');
  assert.equal(after.some(item => !item.zombie && before.some(old => old.pid === item.pid && old.started === item.started)), false, 'Observed native owner remains live');
}

/** Passive, synchronous observer precedes the production processor's command-grant subscriber. */
export class AntigravityContextObservation {
  rootPid?: number;
  sessionId?: string;
  prompts = 0;
  sessions = 0;
  invalid = false;
  config: Record<string, string> = {};
  readonly tools = new Map<string, Record<string, unknown>>();
  constructor(readonly kind: 'metadata' | 'context' | 'cancel', private readonly expected: readonly string[], private readonly ids: Set<string>,
    private readonly scope: { root: string; cwd: string; context: string; reads: ReadonlySet<string> }, private readonly selection?: { model: string; effort: string }) {}
  outgoing(method: string, params: Record<string, unknown>, pid?: number): void {
    assert.ok(pid && pid > 1); if (this.rootPid === undefined) this.rootPid = pid; else assert.equal(pid, this.rootPid);
    assert.ok(['initialize', 'session/new', 'session/set_config_option', 'session/prompt'].includes(method), 'Unexpected native request');
    if (method === 'session/new') assert.equal(++this.sessions, 1, 'Replacement native owner');
    if (method !== 'session/prompt') return;
    assert.equal(this.sessions, 1); assert.equal(params.sessionId, this.sessionId);
    assert.ok(this.prompts < this.expected.length, 'Metadata inference or automatic resend');
    assert.deepEqual(params.prompt, [{ type: 'text', text: this.expected[this.prompts] }], 'Changed service prompt');
    assert.equal(this.config.model, this.selection?.model); assert.equal(this.config.thought_level, this.selection?.effort); this.prompts++;
  }
  response(method: string, value: unknown): void {
    const result = record(value);
    if (method === 'session/new') {
      assert.ok(typeof result.sessionId === 'string' && result.sessionId && !this.ids.has(result.sessionId));
      this.ids.add(result.sessionId); this.sessionId = result.sessionId;
    }
    if (method === 'session/new' || method === 'session/set_config_option') this.configuration(result.configOptions);
  }
  private configuration(value: unknown): void {
    assert.ok(Array.isArray(value));
    this.config = Object.fromEntries(value.map(row => [String(record(row).id), String(record(row).currentValue)]));
  }
  incoming(frame: AntigravityRpcMessage): void {
    const params = record(frame.params), update = record(params.update);
    if (this.sessionId && params.sessionId !== undefined) assert.equal(params.sessionId, this.sessionId);
    if (update.sessionUpdate === 'config_option_update') this.configuration(update.configOptions);
    if (frame.id !== undefined) assert.equal(frame.method, 'session/request_permission', 'Unknown callback');
    const call = frame.id !== undefined ? record(params.toolCall) : update;
    if (typeof call.toolCallId !== 'string') return;
    assert.notEqual(this.kind, 'metadata', 'Tool activity during metadata discovery');
    const merged = { ...this.tools.get(call.toolCallId), ...call }, input = record(merged.rawInput ?? merged.args);
    assert.ok(['read_file', 'write_file', 'replace_in_file'].includes(String(merged.name)), 'Unsupported native tool; diagnose privately, never broaden grants');
    const target = input.Path; assert.ok(typeof target === 'string' && target && !target.includes('\0'), 'Unreviewed native path schema');
    const absolute = path.resolve(this.scope.cwd, target);
    assert.ok(absolute.startsWith(this.scope.root + path.sep), 'Tool escaped private fixture');
    // Existing and not-yet-created targets cannot traverse symlinks outside the fixture.
    let ancestor = this.scope.root;
    for (const part of path.relative(this.scope.root, absolute).split(path.sep)) {
      ancestor = path.join(ancestor, part);
      try { assert.ok(!lstatSync(ancestor).isSymbolicLink(), 'Symlink tool path'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') break; throw error; }
      assert.ok(realpathSync(ancestor).startsWith(this.scope.root + path.sep));
    }
    if (merged.name === 'read_file') assert.ok(this.scope.reads.has(absolute) || absolute.startsWith(this.scope.context + path.sep), 'Unlisted source read');
    else assert.ok(absolute.startsWith(this.scope.context + path.sep) && absolute.endsWith('.md'), 'Native may write context markdown only; never Memory/references/assets');
    for (const location of Array.isArray(merged.locations) ? merged.locations : []) {
      assert.equal(path.resolve(this.scope.cwd, String(record(location).path)), absolute, 'Mismatched edit/diff location');
    }
    this.tools.set(call.toolCallId, merged);
  }
  accepted(): void { assert.equal(this.invalid, false); assert.equal(this.sessions, 1); assert.equal(this.prompts, this.expected.length); }
  readCompleted(target: string): boolean {
    return [...this.tools.values()].some(tool => tool.name === 'read_file' && tool.status === 'completed'
      && path.resolve(this.scope.cwd, String(record(tool.rawInput ?? tool.args).Path)) === target);
  }
}
const receiptKeys = ['disabledZeroNative', 'zeroSourceCompleted', 'scanUploadWritten', 'nativeSourceReads', 'nativeMaintenanceReads', 'overrideConfirmed',
  'memoryFoldDeleted', 'inactiveRetained', 'referencesAssetsExact', 'silentMemoryUpdate', 'expiredReportRemoved', 'cadenceSkipped',
  'scheduledScan', 'scheduledMaintenance', 'stopAcknowledged', 'stopPromiseDrained', 'stoppedMemoryRetained', 'cancelOwnerGone',
  'freshAfterStop', 'disabledAfterStop'] as const;
export type AntigravityContextResults = Record<typeof receiptKeys[number], boolean> & {
  passed: boolean; cleanupVerified: boolean; stage: 'preflight' | 'metadata' | 'scan' | 'maintenance' | 'scheduler' | 'cancel' | 'fresh' | 'cleanup' | 'complete';
  calls: number; prompts: number; nativeSessions: number; overrideHigh: boolean;
};
export function antigravityContextResults(): AntigravityContextResults {
  return { ...Object.fromEntries(receiptKeys.map(key => [key, false])), passed: false, cleanupVerified: false, stage: 'preflight',
    calls: 0, prompts: 0, nativeSessions: 0, overrideHigh: false } as AntigravityContextResults;
}
export function antigravityContextReport(results: AntigravityContextResults, helper?: string, revision?: string) {
  const receipts = Object.fromEntries(receiptKeys.map(key => [key, results[key] === true]));
  if (results.passed) {
    assert.ok(Object.values(receipts).every(Boolean)); assert.equal(results.cleanupVerified, true); assert.equal(results.stage, 'complete');
    assert.equal(results.calls, 6); assert.equal(results.prompts, 6); assert.equal(results.nativeSessions, 7);
    assert.match(helper || '', /^[a-f0-9]{64}$/); assert.match(revision || '', /^[a-f0-9]{40}$/);
  }
  return { scope: 'A36-workspace-context', passed: results.passed === true, stage: results.stage, ...receipts,
    cleanupVerified: results.cleanupVerified === true, calls: results.calls, prompts: results.prompts, nativeSessions: results.nativeSessions,
    overrideHigh: results.overrideHigh === true, cliVersion: '1.5.9', helperSha256: /^[a-f0-9]{64}$/.test(helper || '') ? helper : null,
    revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null, node: process.version, platform: process.platform, arch: process.arch,
    promptLimit: ANTIGRAVITY_CONTEXT_MAX_PROMPTS, aggregateDeadlineMs: ANTIGRAVITY_CONTEXT_TOTAL_MS, captureLimitBytes: ANTIGRAVITY_CONTEXT_CAPTURE_BYTES,
    realAdapter: true, sharedTerminalAuth: true, promptRetried: false, executingToolInterruptionCertified: false,
    browserCertified: false, mediaCertified: false, restrictedMemoryCertified: false, accountIsolationCertified: false,
    escapedChildContainmentCertified: false, publicPolicyCertified: false, otherPlatformsCertified: false };
}

async function main(): Promise<void> {
  validateAntigravityContextProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-context-')); await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR; process.env.TMPDIR = root;
  const end = Date.now() + ANTIGRAVITY_CONTEXT_TOTAL_MS, budget = new AntigravityContextBudget(end), results = antigravityContextResults();
  let app: ChatRouterEnv | undefined, adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let service: import('../src/services/workspaceContext/service').WorkspaceContextService | undefined;
  let restore: (() => void) | undefined, active: AntigravityContextObservation | undefined, helperHash: string | undefined, failure: unknown, cleanupFailed = false;
  let workspaceId = '', contextDir = '', now = new Date(Date.now() - 86400_000), cancelNext = false, stopPending: Promise<boolean> | undefined;
  const sessionIds = new Set<string>(), owners: AntigravityProcessIdentity[] = [], captures: Promise<void>[] = [], runs: Promise<unknown>[] = [];
  let cancelled: AntigravityProcessIdentity[] = [], inspect: ((pids: number[]) => Promise<AntigravityProcessIdentity[]>) | undefined;
  const timer = setTimeout(() => { void service?.stopWorkspace(workspaceId).catch(() => {}); void adapter?.shutdown().catch(() => {}); }, ANTIGRAVITY_CONTEXT_TOTAL_MS);
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const { AntigravityAcpClient } = require('../src/services/backends/antigravityProtocol') as typeof import('../src/services/backends/antigravityProtocol');
    const profile: CliProfile = { id: 'antigravity-context-fixture', name: 'Synthetic Context fixture', harness: 'antigravity', authMode: 'account',
      command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-context' });
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperHash = helper.sha256;
    validateAntigravityContextBuild(candidate.executable.sha256, helper.sha256); profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    inspect = pids => antigravityMacInspector(helper).snapshot(pids);
    const request = AntigravityAcpClient.prototype.request, clients = new WeakSet<InstanceType<typeof AntigravityAcpClient>>();
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeout, onResult) {
      const owner = active; assert.ok(owner, 'Unowned native request');
      try {
        budget.check(); owner.outgoing(method, params, this.process.pid); if (method === 'session/prompt') budget.prompt();
        budget.capture({ direction: 'request', method, params });
        if (!clients.has(this)) {
          clients.add(this);
          const capture = inspect!([owner.rootPid!]).then(snapshot => { owners.push(...antigravityContextOwners(snapshot, owner.rootPid!)); });
          captures.push(capture); void capture.catch(() => {});
          this.process.stderr?.on('data', (chunk: Buffer) => {
            try { budget.capture({ direction: 'stderr', text: chunk.toString('utf8') }); }
            catch (error) { owner.invalid = true; failure ??= error; void this.close().catch(() => {}); }
          });
          this.subscribe(frame => {
            try { budget.capture({ direction: 'incoming', frame }); owner.incoming(frame); }
            catch (error) { owner.invalid = true; failure ??= error; throw error; }
          });
        }
      } catch (error) { owner.invalid = true; throw error; }
      const pending = request.call(this, method, params, timeout, value => {
        try { budget.capture({ direction: 'response', method, value }); owner.response(method, value); onResult?.(value); }
        catch (error) { owner.invalid = true; failure ??= error; throw error; }
      });
      if (method === 'session/prompt' && owner.kind === 'cancel') {
        const capture = inspect!([owner.rootPid!]).then(async snapshot => {
          cancelled = antigravityContextOwners(snapshot, owner.rootPid!); owners.push(...cancelled);
          stopPending = service!.stopWorkspace(workspaceId); assert.equal(await stopPending, true); results.stopAcknowledged = true;
        });
        captures.push(capture); void capture.catch(() => {});
      }
      return pending;
    };
    restore = () => { AntigravityAcpClient.prototype.request = request; };
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    adapter = new AntigravityAdapter({ workingDir: workspace }); const native = adapter; assert.equal(native.allowAutomaticOneShotRetry, false);
    async function observed<Value>(kind: AntigravityContextObservation['kind'], prompts: readonly string[], invoke: () => Promise<Value>, selection?: { model: string; effort: string }): Promise<Value> {
      budget.check(); assert.equal(active, undefined, 'Concurrent native ownership');
      const reads = new Set([path.join(workspace, 'AGENTS.md'), path.join(workspace, 'guidance.txt')]);
      if (service && workspaceId) reads.add(path.join(service.getReferenceFilesDir(workspaceId), 'release-guidance.md'));
      if (service && workspaceId) reads.add(path.join(service.getAssetsDir(workspaceId), 'palette.csv'));
      for (const prompt of prompts) for (const match of prompt.matchAll(/(?:^|\n)(?:- |Workspace Context instructions: )(.*)/g)) {
        const target = match[1].replace(/^notes\/[^:]+: /, '').replace(/ \([^\n]* bytes\)$/, ''); if (path.isAbsolute(target)) reads.add(target);
      }
      const owner = new AntigravityContextObservation(kind, prompts, sessionIds, { root, cwd: workspace, context: contextDir, reads }, selection);
      active = owner; if (kind !== 'metadata') results.calls++;
      try { const value = await antigravityContextBounded(invoke(), end - Date.now()); owner.accepted(); return value; }
      finally {
        try {
          await antigravityContextBounded(Promise.all([native.shutdown(), Promise.all(captures)]), 30_000);
          assertAntigravityContextOwnersGone(owners, await inspect!(owners.map(item => item.pid)));
        } catch (error) { cleanupFailed = true; failure ??= error; throw new BackendCleanupError('Context native cleanup unproved; retain private scratch'); }
        assert.equal(owner.invalid, false); results.prompts = budget.prompts; results.nativeSessions = sessionIds.size;
        if (results.stage === 'scan') results.nativeSourceReads = owner.readCompleted(path.join(workspace, 'guidance.txt'))
          && [...reads].filter(target => target.endsWith('.json')).some(target => owner.readCompleted(target));
        if (results.stage === 'maintenance') results.nativeMaintenanceReads = [...reads].filter(target => target.includes('/memory/') && target.endsWith('.md')).some(target => owner.readCompleted(target))
          && [...reads].filter(target => target.endsWith('/references/release-guidance.md')).some(target => owner.readCompleted(target));
        active = undefined;
      }
    }
    results.stage = 'metadata'; const metadata = await observed('metadata', [], () => native.getMetadata({ cliProfile: profile }));
    const requestedEffort = process.env.ANTIGRAVITY_CONTEXT_EFFORT || 'low';
    assert.ok(requestedEffort === 'low' || requestedEffort === 'high');
    const selection = selectAntigravityContextModel(metadata.models || [], process.env.ANTIGRAVITY_CONTEXT_MODEL, requestedEffort); results.overrideHigh = selection.overrideEffort === 'high';
    const override = { ...profile, id: 'antigravity-context-override' };
    const one = native.runOneShot.bind(native);
    native.runOneShot = (prompt, options = {}) => {
      assert.equal(options.allowTools, true); assert.equal(options.workingDir, workspace);
      const isOverride = options.cliProfile?.id === override.id;
      assert.equal(options.cliProfile?.id, isOverride ? override.id : profile.id); assert.equal(options.model, selection.model);
      assert.equal(options.effort, isOverride ? selection.overrideEffort : selection.effort);
      const kind = cancelNext ? 'cancel' : 'context'; cancelNext = false;
      return observed(kind, [prompt], () => one(prompt, options), { model: selection.model, effort: options.effort! });
    };
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    app = await createChatRouterEnv({ configureDefaultCli: false }); await fs.chmod(app.tmpDir, 0o700);
    assert.ok((await fs.realpath(app.tmpDir)).startsWith(root + path.sep)); app.backendRegistry.register(native);
    app.mockBackend._oneShotImpl = async () => { throw new Error('No synthetic processor fallback'); };
    const settings = await app.chatService.getSettings();
    await app.chatService.saveSettings({ ...settings, cliProfiles: [profile, override], workspaceContext: { cliProfileId: profile.id,
      cliModel: selection.model, cliEffort: selection.effort, scanIntervalMinutes: 5, cliConcurrency: 1, maintenanceIntervalHours: 1, maintenanceCliConcurrency: 1 } });
    const conv = await app.chatService.createConversation('Synthetic Context', workspace, 'antigravity', selection.model, 'low', profile.id); workspaceId = conv.workspaceId;
    await app.chatService.setWorkspaceMemoryEnabled(workspaceId, false); await app.chatService.setWorkspaceKbEnabled(workspaceId, false);
    await app.chatService.setWorkspaceRoutinesEnabled(workspaceId, false); await app.chatService.setWorkspaceContextEnabled(workspaceId, false);
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), `# Synthetic Context fixture\nOnly the current service task and supplied synthetic paths under ${root} are authorized. Read listed sources with read_file. The existing initial context file is overview.md; do not guess or read nonexistent index.md or other unlisted files. Write durable updates to overview.md using write_file with Overwrite:true, preserving its existing knowledge. Write markdown only in the supplied context folder; never write/delete Memory, references, assets or state. No shell commands, external tools, login, updates, other workspaces or retries. Fold useful Memory and return the exact service action block.\n`, { mode: 0o600 });
    const { WorkspaceContextService, WorkspaceContextScheduler } = require('../src/services/workspaceContext/service') as typeof import('../src/services/workspaceContext/service');
    const updates: MemoryUpdateEvent[] = [];
    service = new WorkspaceContextService({ chatService: app.chatService, backendRegistry: app.backendRegistry, now: () => now,
      minVisibleNoSourceRunMs: 0, emitMemoryUpdate: (_id, frame) => { updates.push(frame); } }); const context = service;
    const processWorkspace = context.processWorkspace.bind(context);
    context.processWorkspace = (id, options) => { budget.check(); const pending = processWorkspace(id, options); runs.push(pending); void pending.catch(() => {}); return pending; };
    const beforeAgents = await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8');
    assert.equal((await context.processWorkspace(workspaceId)).skippedReason, 'disabled');
    assert.equal(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8'), beforeAgents);
    await assert.rejects(fs.stat(context.getWorkspaceContextDir(workspaceId)), { code: 'ENOENT' }); assert.equal(budget.prompts, 0); results.disabledZeroNative = true;
    await app.chatService.setWorkspaceContextEnabled(workspaceId, true);
    assert.equal((await context.processWorkspace(workspaceId)).filesConsidered, 0); assert.equal(budget.prompts, 0);
    assert.equal((await context.getState(workspaceId)).lastRun?.status, 'completed'); results.zeroSourceCompleted = true;
    contextDir = context.getContextFilesDir(workspaceId);
    const content = async () => (await Promise.all((await context.listFiles(workspaceId)).map(file => context.readFile(workspaceId, file.path)))).map(file => file?.content || '').join('\n');
    const note = (hint: string, text: string) => app!.chatService.addMemoryNoteEntry(workspaceId, { source: 'memory-note', filenameHint: hint,
      content: `---\nname: ${hint}\ndescription: Synthetic fixture\ntype: project\n---\n\n${text}\n` });
    const memoryFiles = async () => (await app!.chatService.getWorkspaceMemory(workspaceId))!.files.map(file => file.filename);
    results.stage = 'scan'; await fs.writeFile(path.join(workspace, 'guidance.txt'), 'UPLOAD_CONTEXT_4827 requires a SHA256 manifest for every fixture build.\n', { mode: 0o600 });
    await app.chatService.addMessage(conv.id, 'user', `ORCHID_CONTEXT_4827 is the permanent synthetic release identifier.\n[Uploaded files: ${path.join(workspace, 'guidance.txt')}]`, 'antigravity');
    assert.equal((await context.processWorkspace(workspaceId, { source: 'manual_catchup', forceAll: true })).filesConsidered, 2);
    assert.match(await content(), /ORCHID_CONTEXT_4827/); assert.match(await content(), /UPLOAD_CONTEXT_4827/); assert.equal(results.nativeSourceReads, true); results.scanUploadWritten = true;
    results.stage = 'maintenance'; await app.chatService.setWorkspaceMemoryEnabled(workspaceId, true);
    const accepted = await note('release-lane', 'MEMORY_CONTEXT_4827 permanently identifies the magenta release lane. Add this durable rule to context.');
    const inactive = await note('obsolete-lane', 'INACTIVE_CONTEXT_4827 is obsolete.'); await app.chatService.patchMemoryEntryMetadata(workspaceId, [{ filename: inactive, patch: { status: 'superseded' } }]);
    const reference = '# Exact guidance\nREFERENCE_CONTEXT_4827 requires SHA256. Preserve verbatim.\n', asset = Buffer.from('lane,color\nOrchid,magenta\n');
    await context.writeReference(workspaceId, 'release-guidance.md', reference); await context.writeAsset(workspaceId, 'palette.csv', asset);
    const storage = context.getWorkspaceContextDir(workspaceId), old = new Date(now.getTime() - 8 * 86400_000).toISOString(), oldName = old.replace(/[:.]/g, '-') + '-scheduled.md';
    await fs.writeFile(path.join(storage, 'runs', oldName), '# Expired synthetic report\n');
    const state = await context.getState(workspaceId); await fs.writeFile(path.join(storage, 'state.json'), JSON.stringify({ ...state, runs: [...state.runs,
      { runId: 'expired-fixture', source: 'scheduled', status: 'completed', startedAt: old, completedAt: old, filesConsidered: 0, summary: 'Old' }] }));
    await app.chatService.setWorkspaceContextSettings(workspaceId, { processorMode: 'override', cliProfileId: override.id, cliModel: selection.model, cliEffort: selection.overrideEffort });
    now = new Date(now.getTime() + 60_000); const maintained = await context.processWorkspace(workspaceId, { source: 'maintenance' });
    assert.match(maintained.summary || '', /Consumed 1 Memory entry/); assert.match(await content(), /MEMORY_CONTEXT_4827/); assert.ok(!(await memoryFiles()).includes(accepted)); results.memoryFoldDeleted = true;
    assert.ok((await memoryFiles()).includes(inactive)); assert.doesNotMatch(await content(), /INACTIVE_CONTEXT_4827/); results.inactiveRetained = true;
    assert.equal(updates.length, 1); assert.deepEqual(updates[0].changedFiles, [accepted]); assert.equal(updates[0].displayInChat, false); results.silentMemoryUpdate = true;
    assert.equal((await context.readReference(workspaceId, 'release-guidance.md'))?.content, reference); assert.deepEqual(await fs.readFile(path.join(context.getAssetsDir(workspaceId), 'palette.csv')), asset); results.referencesAssetsExact = true;
    const report = await fs.readFile(path.join(storage, 'runs/latest.md'), 'utf8');
    const blocks = [...report.matchAll(/```workspace-context-memory-actions\s*\n([\s\S]*?)```/g)]; assert.equal(blocks.length, 1); assert.deepEqual(JSON.parse(blocks[0][1]), { acceptedMemoryFiles: [accepted] }); results.overrideConfirmed = true;
    await assert.rejects(fs.stat(path.join(storage, 'runs', oldName)), { code: 'ENOENT' }); assert.ok(!(await context.getState(workspaceId)).runs.some(run => run.runId === 'expired-fixture')); results.expiredReportRemoved = true;
    results.stage = 'scheduler'; const scheduler = new WorkspaceContextScheduler({ chatService: app.chatService, processor: context, now: () => now });
    const count = budget.prompts; await scheduler.tick(); assert.equal(budget.prompts, count); assert.equal(context.isRunning(workspaceId), false); results.cadenceSkipped = true;
    async function tick(source: string): Promise<void> {
      const timestamp = now.toISOString(); await scheduler.tick();
      while (true) { budget.check(); const last = (await context.getState(workspaceId)).lastRun;
        if (!context.isRunning(workspaceId) && last?.source === source && last.startedAt === timestamp) { assert.equal(last.status, 'completed'); return; }
        await new Promise(resolve => setTimeout(resolve, 50)); }
    }
    await app.chatService.addMessage(conv.id, 'user', 'SCHEDULE_CONTEXT_4827 permanently identifies the fixture verification milestone.', 'antigravity');
    now = new Date(now.getTime() + 6 * 60_000); await tick('scheduled'); assert.match(await content(), /SCHEDULE_CONTEXT_4827/); assert.equal(budget.prompts, count + 1); results.scheduledScan = true;
    await app.chatService.setWorkspaceContextSettings(workspaceId, { processorMode: 'override', cliProfileId: override.id, cliModel: selection.model, cliEffort: selection.overrideEffort, scanIntervalMinutes: 1440 });
    now = new Date(now.getTime() + 65 * 60_000); await tick('maintenance'); assert.equal(budget.prompts, count + 2); results.scheduledMaintenance = true;
    results.stage = 'cancel'; const retained = await note('pending-lane', 'RETAINED_CONTEXT_4827 permanently identifies the pending blue fixture lane.');
    const beforeStop = budget.prompts; cancelNext = true; const stopped = await context.processWorkspace(workspaceId, { source: 'maintenance' });
    assert.equal(await stopPending, true); assert.equal(stopped.stopped, true); assert.equal(context.isRunning(workspaceId), false); assert.equal((await context.getState(workspaceId)).lastRun?.status, 'stopped'); results.stopPromiseDrained = true;
    assert.equal(budget.prompts, beforeStop + 1); assert.ok((await memoryFiles()).includes(retained)); results.stoppedMemoryRetained = true;
    assertAntigravityContextOwnersGone(cancelled, await inspect(cancelled.map(item => item.pid))); results.cancelOwnerGone = true;
    results.stage = 'fresh'; await context.processWorkspace(workspaceId, { source: 'maintenance' }); assert.equal(budget.prompts, beforeStop + 2);
    assert.match(await content(), /RETAINED_CONTEXT_4827/); assert.ok(!(await memoryFiles()).includes(retained)); results.freshAfterStop = true;
    await app.chatService.setWorkspaceContextEnabled(workspaceId, false); now = new Date(now.getTime() + 2 * 86400_000); await scheduler.tick();
    assert.equal((await context.processWorkspace(workspaceId)).skippedReason, 'disabled'); assert.equal(budget.prompts, beforeStop + 2); results.disabledAfterStop = true;
    assert.ok(receiptKeys.every(key => results[key])); assert.equal(results.calls, 6); assert.equal(budget.prompts, 6); assert.equal(sessionIds.size, 7);
    results.passed = true;
  } catch (error) { failure ??= error; results.passed = false; }
  finally {
    clearTimeout(timer); if (results.passed) results.stage = 'cleanup';
    try {
      await cleanupAntigravityContextProbe(async () => {
        await service?.stopWorkspace(workspaceId); await adapter?.shutdown(); await Promise.allSettled(runs); await Promise.all(captures);
        if (app) { app.wsShutdown(); await app.chatShutdown(); await app.chatService.closeKbVectorStores(); app.chatService.closeKbDatabases();
          await new Promise<void>((resolve, reject) => app!.server.close(error => error ? reject(error) : resolve())); }
      }, async () => {
        assert.equal(cleanupFailed, false, 'Earlier cleanup failed; retain private scratch');
        if (inspect && owners.length) assertAntigravityContextOwnersGone(owners, await inspect(owners.map(item => item.pid)));
      }, async check => {
        if (results.passed) { check(); if (app) await fs.rm(app.tmpDir, { recursive: true, force: true }); check(); await fs.rm(workspace, { recursive: true, force: true }); }
      }); results.cleanupVerified = true; if (results.passed) results.stage = 'complete';
    } catch (error) { results.passed = false; failure ??= error; app?.wsShutdown(); app?.server.close(); }
    restore?.(); if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    results.prompts = budget.prompts; results.nativeSessions = sessionIds.size;
    if (!results.passed) {
      await fs.writeFile(path.join(root, 'private-native.jsonl'), budget.frames.map(frame => JSON.stringify(frame)).join('\n'), { mode: 0o600 });
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? (failure.stack || failure.message).slice(0, 64 * 1024) : 'Unknown failure', { mode: 0o600 });
    }
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityContextReport(results, helperHash, revision), null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity Context probe: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup unproved; retain private scratch and do not admit replacement work.\n');
    if (!results.passed) process.exitCode = 1;
  }
}
if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity Context probe preflight/report failed.\n'); process.exitCode = 1; });
