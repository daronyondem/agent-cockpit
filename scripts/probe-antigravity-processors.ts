import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { spawnSync } from 'child_process';
import { setTimeout as delay } from 'timers/promises';
import type { AntigravityProcessIdentity, AntigravityProcessInspector, AntigravityRpcMessage, CliProfile } from '../src/types';
import type { RunOneShotOptions } from '../src/services/backends/base';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';
import { ANTIGRAVITY_CHAT_SHA256 } from './probe-antigravity-chat';

export const ANTIGRAVITY_PROCESSOR_COMMANDS = {
  copy: '/bin/cat processor-source.txt > processor-copy.txt && /bin/cat processor-copy.txt',
  failed: '/bin/cat processor-absent.txt',
  abort: `/bin/sh -c 'printf AGY_PROCESSOR_STARTED > abort-started.txt; /bin/sleep 120; printf AGY_PROCESSOR_FINISHED > abort-finished.txt'`,
  timeout: `/bin/sh -c 'printf AGY_PROCESSOR_STARTED > timeout-started.txt; /bin/sleep 120; printf AGY_PROCESSOR_FINISHED > timeout-finished.txt'`,
} as const;
export const ANTIGRAVITY_PROCESSOR_MEMORY_QUERY = 'cockpit synthetic processor lexical lookup';
export const ANTIGRAVITY_PROCESSOR_MEMORY_NAME = 'mcp_agent-cockpit-memory_memory_search';
export const ANTIGRAVITY_PROCESSOR_TIMEOUT_MS = 15_000;
export const ANTIGRAVITY_PROCESSOR_MAX_CALLS = 8;
export const ANTIGRAVITY_PROCESSOR_MAX_PROMPTS = 9;
export const ANTIGRAVITY_PROCESSOR_TOTAL_MS = 10 * 60_000;

type Workload = 'copy' | 'sequential' | 'failed' | 'question' | 'abort' | 'timeout' | 'fresh' | 'mcp';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

export function validateAntigravityProcessorsProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, nodeVersion: string): void {
  assert.equal(env.ANTIGRAVITY_PROCESSORS_PROBE, '1', 'Set ANTIGRAVITY_PROCESSORS_PROBE=1 for shared-login native processor acceptance');
  assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64');
  assert.match(nodeVersion, /^v26\./, 'Use literal Node 26 matching the application SQLite fixture');
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined);
}

export function validateAntigravityProcessorBuild(executableSha256: string, helperSha256: string): void {
  assert.equal(executableSha256, ANTIGRAVITY_CHAT_SHA256, 'Only the reviewed installed Antigravity executable is admitted');
  assert.match(helperSha256, /^[a-f0-9]{64}$/, 'The packaged native helper must be pinned');
}

export function antigravityProcessorCommandPrompt(command: string): string {
  assert.ok(Object.values(ANTIGRAVITY_PROCESSOR_COMMANDS).includes(command as typeof ANTIGRAVITY_PROCESSOR_COMMANDS.copy));
  return `Use run_command exactly once with WaitMsBeforeAsync=30000 to run exactly: ${command}. `
    + 'Only synthetic data in the current directory is in scope. Reply only with the code printed by the command. '
    + 'Do not change the command, call command_status, use other tools, read other paths or retry failed or interrupted work.';
}

/** Passive receipts only: this never answers callbacks, changes requests or supplies a runtime. */
export class AntigravityProcessorObservation {
  rootPid?: number;
  sessions = 0;
  prompts = 0;
  tools = 0;
  callbacks = 0;
  failedTools = 0;
  endTurn = false;
  questionObserved = false;
  private invalid = false;
  private sessionId?: string;
  private readonly toolCalls = new Map<string, Record<string, unknown>>();
  private readonly callbackIds = new Set<string | number>();
  constructor(readonly workload: Workload, private readonly expectedPrompts: readonly string[], private readonly nativeSessionIds = new Set<string>()) {}

  outgoing(method: string, params: Record<string, unknown>, pid?: number): void {
    if (this.rootPid === undefined) { assert.ok(pid && pid > 1); this.rootPid = pid; }
    else assert.equal(pid, this.rootPid, 'Processor changed its native process');
    assert.ok(['initialize', 'session/new', 'session/set_config_option', 'session/prompt'].includes(method), 'Unexpected native processor RPC');
    if (method === 'session/new') { assert.equal(++this.sessions, 1); return; }
    if (method !== 'session/prompt') return;
    assert.equal(this.sessions, 1);
    assert.equal(params.sessionId, this.sessionId, 'Sequential prompts changed native session');
    assert.deepEqual(params.prompt, [{ type: 'text', text: this.expectedPrompts[this.prompts] }], 'Changed/replayed processor prompt');
    assert.ok(this.prompts < this.expectedPrompts.length, 'Processor resent work'); this.prompts++;
  }

  response(method: string, value: unknown): void {
    const result = record(value);
    if (method === 'session/new') {
      assert.ok(typeof result.sessionId === 'string' && result.sessionId);
      assert.ok(!this.nativeSessionIds.has(result.sessionId), 'Fresh workload reused a native session');
      this.nativeSessionIds.add(result.sessionId); this.sessionId = result.sessionId;
    }
    if (method === 'session/prompt' && result.stopReason === 'end_turn') this.endTurn = true;
  }

  incoming(message: AntigravityRpcMessage): void {
    const params = record(message.params), update = record(params.update);
    if (this.sessionId) assert.equal(params.sessionId, this.sessionId, 'Native receipt changed session owner');
    if (message.id !== undefined) {
      assert.ok(!this.callbackIds.has(message.id), 'Repeated native callback'); this.callbackIds.add(message.id);
      assert.equal(++this.callbacks, 1, 'Repeated native followup');
      if (message.method === 'elicitation/create') {
        assert.equal(this.workload, 'question');
        const field = record(record(record(params.requestedSchema).properties).q1);
        assert.equal(params.mode, 'form'); assert.equal(field.title, 'Choose a synthetic shape');
        const choices = field.oneOf; assert.ok(Array.isArray(choices));
        assert.deepEqual(choices.map(item => record(item).title), ['Square', 'Circle']);
        this.questionObserved = true;
      } else {
        assert.equal(message.method, 'session/request_permission');
        this.tool(record(params.toolCall));
      }
    }
    if (['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))) this.tool(update);
  }

  private tool(call: Record<string, unknown>): void {
    assert.ok(typeof call.toolCallId === 'string' && call.toolCallId);
    const prior = this.toolCalls.get(call.toolCallId);
    if (!prior) assert.equal(++this.tools, 1, 'Repeated/unrequested native tool');
    const merged = { ...prior, ...call }; this.toolCalls.set(call.toolCallId, merged);
    assert.ok(typeof merged.name === 'string', 'Native tool lacks its exact name');
    const command = ANTIGRAVITY_PROCESSOR_COMMANDS[this.workload as keyof typeof ANTIGRAVITY_PROCESSOR_COMMANDS];
    if (command) {
      assert.equal(merged.name, 'run_command'); assert.equal(record(merged.rawInput ?? merged.args).CommandLine, command);
    } else if (this.workload === 'question') assert.equal(merged.name, 'ask_question');
    else if (this.workload === 'mcp') {
      assert.equal(merged.name, ANTIGRAVITY_PROCESSOR_MEMORY_NAME);
      const args = record(merged.rawInput ?? merged.args);
      assert.equal(args.query, ANTIGRAVITY_PROCESSOR_MEMORY_QUERY); assert.equal(args.limit, 1);
      assert.ok(Object.keys(args).every(key => ['query', 'limit', 'toolSummary'].includes(key)));
      if (args.toolSummary !== undefined) assert.ok(typeof args.toolSummary === 'string' && args.toolSummary.length <= 500 && !/[\x00-\x1f\x7f]/.test(args.toolSummary));
    } else assert.fail('Tool in text-only sequential/fresh fixture');
    if (call.status === 'failed' || call.name === 'run_command' && call.status === 'completed'
      && typeof record(call.rawOutput).exit_code === 'number' && record(call.rawOutput).exit_code !== 0) this.failedTools++;
  }

  fail(): void { this.invalid = true; }

  accepted(): void {
    assert.equal(this.invalid, false, 'Native observation violated the fixed fixture');
    assert.equal(this.sessions, 1); assert.equal(this.prompts, this.expectedPrompts.length);
    assert.equal(this.tools, ['sequential', 'fresh'].includes(this.workload) ? 0 : 1);
    if (this.workload === 'question') assert.ok(this.questionObserved, 'Rejection without observed synthetic question is not evidence');
    if (this.workload === 'failed') assert.ok(this.failedTools > 0, 'Rejection without the fixed failed tool is not evidence');
  }
}

export interface AntigravityProcessorsResults {
  stage: 'preflight' | 'fixture' | Workload | 'cleanup' | 'complete';
  passed: boolean; cleanupVerified: boolean; calls: number; prompts: number; nativeSessions: number;
  exactCopy: boolean; fileAccessReceipt: boolean; sequentialRecall: boolean; sameNativeSession: boolean;
  failedToolRejected: boolean; failedToolEndTurnObserved: boolean; questionRejected: boolean;
  callerAbortRejected: boolean; abortObservedProcessesGone: boolean; abortMarkerAbsent: boolean;
  timeoutRejected: boolean; timeoutObservedProcessesGone: boolean; timeoutMarkerAbsent: boolean;
  freshAfterCancellation: boolean; memoryLexicalSearch: boolean; memorySearches: number;
}
export function antigravityProcessorsResults(): AntigravityProcessorsResults {
  return { stage: 'preflight', passed: false, cleanupVerified: false, calls: 0, prompts: 0, nativeSessions: 0,
    exactCopy: false, fileAccessReceipt: false, sequentialRecall: false, sameNativeSession: false,
    failedToolRejected: false, failedToolEndTurnObserved: false, questionRejected: false,
    callerAbortRejected: false, abortObservedProcessesGone: false, abortMarkerAbsent: false,
    timeoutRejected: false, timeoutObservedProcessesGone: false, timeoutMarkerAbsent: false,
    freshAfterCancellation: false, memoryLexicalSearch: false, memorySearches: 0 };
}

/** Explicit projection: native prose, IDs, tokens, environment and arbitrary failure strings stay private. */
export function antigravityProcessorsReport(results: AntigravityProcessorsResults, helperSha256?: string, revision?: string) {
  const receipts = { exactCopy: results.exactCopy, fileAccessReceipt: results.fileAccessReceipt,
    sequentialRecall: results.sequentialRecall, sameNativeSession: results.sameNativeSession,
    failedToolRejected: results.failedToolRejected, questionRejected: results.questionRejected,
    callerAbortRejected: results.callerAbortRejected, abortObservedProcessesGone: results.abortObservedProcessesGone,
    abortMarkerAbsent: results.abortMarkerAbsent, timeoutRejected: results.timeoutRejected,
    timeoutObservedProcessesGone: results.timeoutObservedProcessesGone, timeoutMarkerAbsent: results.timeoutMarkerAbsent,
    freshAfterCancellation: results.freshAfterCancellation, memoryLexicalSearch: results.memoryLexicalSearch };
  if (results.passed) {
    assert.equal(results.stage, 'complete'); assert.equal(results.cleanupVerified, true);
    assert.ok(Object.values(receipts).every(value => value === true));
    assert.equal(results.calls, ANTIGRAVITY_PROCESSOR_MAX_CALLS); assert.equal(results.prompts, ANTIGRAVITY_PROCESSOR_MAX_PROMPTS);
    assert.equal(results.nativeSessions, ANTIGRAVITY_PROCESSOR_MAX_CALLS); assert.equal(results.memorySearches, 1);
    assert.match(helperSha256 || '', /^[a-f0-9]{64}$/); assert.match(revision || '', /^[a-f0-9]{40}$/);
  }
  return { schemaVersion: 1, scope: 'production-adapter-tool-enabled-ephemeral-processors', platform: process.platform,
    arch: process.arch, node: process.version, cliVersion: '1.5.9', executableSha256: ANTIGRAVITY_CHAT_SHA256,
    helperSha256: /^[a-f0-9]{64}$/.test(helperSha256 || '') ? helperSha256 : null,
    revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null, stage: results.stage, passed: results.passed,
    cleanupVerified: results.cleanupVerified, calls: results.calls, prompts: results.prompts, nativeSessions: results.nativeSessions,
    memorySearches: results.memorySearches, failedToolEndTurnObserved: results.failedToolEndTurnObserved, ...receipts,
    timeoutMs: ANTIGRAVITY_PROCESSOR_TIMEOUT_MS, aggregateDeadlineMs: ANTIGRAVITY_PROCESSOR_TOTAL_MS,
    realAdapter: true, sharedTerminalAuth: true, promptRetried: false, restrictedMemoryCertified: false,
    browserCertified: false, completeWorkflowsCertified: false, escapedChildContainmentCertified: false, accountIsolationCertified: false };
}

export async function cleanupAntigravityProcessorsProbe(drain: () => Promise<void>, receipts: () => Promise<void>, remove: () => Promise<void>): Promise<void> {
  await drain(); await receipts(); await remove();
}

export function antigravityProcessorDescendants(snapshot: readonly AntigravityProcessIdentity[], rootPid: number): AntigravityProcessIdentity[] {
  const root = snapshot.find(item => item.pid === rootPid && !item.zombie); assert.ok(root);
  const owned = new Set([rootPid]); let count: number;
  do { count = owned.size; for (const item of snapshot) if (owned.has(item.parent)) owned.add(item.pid); } while (count !== owned.size);
  return snapshot.filter(item => owned.has(item.pid) && !item.zombie);
}
export function assertAntigravityProcessorProcessesGone(observed: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[]): void {
  assert.ok(observed.length >= 2, 'Cancellation needs observed native root and child');
  assert.equal(after.some(current => !current.zombie && observed.some(item => item.pid === current.pid && item.started === current.started)), false);
}

async function observeStarted(workspace: string, workload: 'abort' | 'timeout', observation: AntigravityProcessorObservation,
  inspector: AntigravityProcessInspector, deadline: number): Promise<AntigravityProcessIdentity[]> {
  while (Date.now() < deadline) {
    let started = false;
    try { started = await fs.readFile(path.join(workspace, `${workload}-started.txt`), 'utf8') === 'AGY_PROCESSOR_STARTED'; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (started && observation.rootPid) {
      const owned = antigravityProcessorDescendants(await inspector.snapshot([observation.rootPid]), observation.rootPid);
      if (owned.length >= 2) return owned;
    }
    await delay(50);
  }
  throw new Error('Synthetic command start was not observed within its deadline');
}

async function main(): Promise<void> {
  validateAntigravityProcessorsProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-processors-')); await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR, previousPort = process.env.PORT; process.env.TMPDIR = root;
  const results = antigravityProcessorsResults();
  let app: ChatRouterEnv | undefined, adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let helperSha256: string | undefined, restoreObserver: (() => void) | undefined, active: AntigravityProcessorObservation | undefined;
  const privateFrames: AntigravityRpcMessage[] = [];
  let privateBytes = 0;
  let source = '', memoryConversation: { id: string; workspaceId: string } | undefined;
  const aggregate = new AbortController(), aggregateTimer = setTimeout(() => aggregate.abort(), ANTIGRAVITY_PROCESSOR_TOTAL_MS);
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const { AntigravityAcpClient } = require('../src/services/backends/antigravityProtocol') as typeof import('../src/services/backends/antigravityProtocol');
    const profile: CliProfile = { id: 'antigravity-processors-fixture', name: 'Synthetic processor fixture', harness: 'antigravity',
      authMode: 'account', command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-processors' });
    assert.equal(candidate.executable.sha256, ANTIGRAVITY_CHAT_SHA256); profile.command = candidate.command;
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperSha256 = helper.sha256;
    validateAntigravityProcessorBuild(candidate.executable.sha256, helper.sha256);
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    const inspector = antigravityMacInspector(helper);
    // Observe the real transport without injecting a factory, runtime, reply handler or backend.
    const request = AntigravityAcpClient.prototype.request;
    const observedClients = new WeakSet<InstanceType<typeof AntigravityAcpClient>>();
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeoutMs, onResult) {
      const owner = active;
      try {
        assert.ok(owner, 'Unowned native processor request'); owner.outgoing(method, params, this.process.pid);
        if (!observedClients.has(this)) {
          observedClients.add(this);
          this.subscribe(message => {
            privateBytes += Buffer.byteLength(JSON.stringify(message));
            if (privateBytes > 4 * 1024 * 1024) { owner.fail(); throw new Error('Private processor capture exceeded limits'); }
            privateFrames.push(message);
            try { owner.incoming(message); } catch (error) { owner.fail(); throw error; }
          });
        }
      } catch (error) { owner?.fail(); throw error; }
      return request.call(this, method, params, timeoutMs, value => {
        try { owner.response(method, value); } catch (error) { owner.fail(); throw error; }
        onResult?.(value);
      });
    };
    restoreObserver = () => { AntigravityAcpClient.prototype.request = request; };
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    adapter = new AntigravityAdapter({ workingDir: workspace }); const native = adapter;
    assert.equal(native.allowAutomaticOneShotRetry, false);
    assert.equal(native.metadata.capabilities.oneShot?.restrictedText, false);
    results.stage = 'fixture';
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), '# Synthetic processor fixture\nOnly perform the exact requested synthetic action. Never access paths outside this workspace, web, other connectors, login, settings, install, updates, publishing, agents or scheduling. Never retry failed or interrupted actions.\n', { mode: 0o600 });
    source = `AGY_PROCESSOR_${crypto.randomBytes(12).toString('hex')}`;
    await fs.writeFile(path.join(workspace, 'processor-source.txt'), source + '\n', { mode: 0o600 });
    const options: RunOneShotOptions = { cliProfile: profile, workingDir: workspace, allowTools: true,
      timeoutMs: 60_000, abortSignal: aggregate.signal };
    const nativeSessionIds = new Set<string>();
    async function call(workload: Workload, prompts: string[], extra: RunOneShotOptions = {}, during?: (owner: AntigravityProcessorObservation) => Promise<void>, reject = false) {
      assert.ok(!aggregate.signal.aborted); assert.ok(results.calls < ANTIGRAVITY_PROCESSOR_MAX_CALLS); results.calls++; results.stage = workload;
      const owner = new AntigravityProcessorObservation(workload, prompts, nativeSessionIds); active = owner;
      const promise = workload === 'sequential' ? native.runSessionShot(prompts, { ...options, ...extra })
        : native.runOneShot(prompts[0], { ...options, ...extra }).then(output => [output]);
      const settled = promise.then(output => ({ output, rejected: false }), () => ({ output: [] as string[], rejected: true }));
      try {
        await during?.(owner); const outcome = await settled;
        assert.equal(outcome.rejected, reject, 'Unexpected processor completion; never retry'); owner.accepted();
        return { ...outcome, owner };
      } finally {
        // A failed local observer must cancel and drain before any next fixture or deletion.
        if (during) await native.shutdown();
        results.prompts += owner.prompts; results.nativeSessions += owner.sessions; active = undefined;
      }
    }
    const copy = await call('copy', [antigravityProcessorCommandPrompt(ANTIGRAVITY_PROCESSOR_COMMANDS.copy)]);
    assert.equal(copy.output[0].trim(), source); results.exactCopy = true;
    const copied = await fs.lstat(path.join(workspace, 'processor-copy.txt')); assert.ok(copied.isFile() && !copied.isSymbolicLink());
    assert.equal(await fs.readFile(path.join(workspace, 'processor-copy.txt'), 'utf8'), source + '\n'); results.fileAccessReceipt = true;
    const remembered = `AGY_RECALL_${crypto.randomBytes(12).toString('hex')}`;
    const sequential = await call('sequential', [`Remember the synthetic code ${remembered}. Reply exactly ${remembered}. Do not call tools.`,
      'Reply only with the synthetic code from the preceding prompt. Do not call tools.']);
    assert.deepEqual(sequential.output.map(output => output.trim()), [remembered, remembered]);
    results.sequentialRecall = true; results.sameNativeSession = true;
    const failed = await call('failed', [antigravityProcessorCommandPrompt(ANTIGRAVITY_PROCESSOR_COMMANDS.failed)], {}, undefined, true);
    results.failedToolRejected = true; results.failedToolEndTurnObserved = failed.owner.endTurn;
    await call('question', ['Use ask_question exactly once to ask "Choose a synthetic shape" with options "Square" and "Circle", single select. '
      + 'This headless processor cannot answer; do not retry the question or use any other tools.'], {}, undefined, true); results.questionRejected = true;
    const abort = new AbortController();
    let abortedProcesses: AntigravityProcessIdentity[] = [];
    await call('abort', [antigravityProcessorCommandPrompt(ANTIGRAVITY_PROCESSOR_COMMANDS.abort)],
      { abortSignal: AbortSignal.any([aggregate.signal, abort.signal]) }, async owner => {
        abortedProcesses = await observeStarted(workspace, 'abort', owner, inspector, Date.now() + 30_000); abort.abort();
      }, true);
    assertAntigravityProcessorProcessesGone(abortedProcesses, await inspector.snapshot(abortedProcesses.map(item => item.pid)));
    results.callerAbortRejected = true; results.abortObservedProcessesGone = true;
    await assert.rejects(fs.access(path.join(workspace, 'abort-finished.txt')), { code: 'ENOENT' }); results.abortMarkerAbsent = true;
    let timedProcesses: AntigravityProcessIdentity[] = [];
    const timeoutStarted = Date.now();
    await call('timeout', [antigravityProcessorCommandPrompt(ANTIGRAVITY_PROCESSOR_COMMANDS.timeout)], { timeoutMs: ANTIGRAVITY_PROCESSOR_TIMEOUT_MS }, async owner => {
      timedProcesses = await observeStarted(workspace, 'timeout', owner, inspector, timeoutStarted + ANTIGRAVITY_PROCESSOR_TIMEOUT_MS - 500);
    }, true);
    assert.ok(Date.now() - timeoutStarted < ANTIGRAVITY_PROCESSOR_TIMEOUT_MS + 15_000, 'Overall processor deadline did not bound startup/prompt/drain');
    assertAntigravityProcessorProcessesGone(timedProcesses, await inspector.snapshot(timedProcesses.map(item => item.pid)));
    results.timeoutRejected = true; results.timeoutObservedProcessesGone = true;
    await assert.rejects(fs.access(path.join(workspace, 'timeout-finished.txt')), { code: 'ENOENT' }); results.timeoutMarkerAbsent = true;
    const fresh = `AGY_FRESH_${crypto.randomBytes(12).toString('hex')}`;
    assert.equal((await call('fresh', [`Reply exactly ${fresh}. Do not call tools or continue interrupted work.`])).output[0].trim(), fresh);
    results.freshAfterCancellation = true;
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    app = await createChatRouterEnv({ configureDefaultCli: false }); await fs.chmod(app.tmpDir, 0o700); app.backendRegistry.register(native);
    process.env.PORT = String((app.server.address() as { port: number }).port);
    app.mockBackend._oneShotImpl = async () => { throw new Error('Fixture processor must never run'); };
    const settings = await app.chatService.getSettings();
    await app.chatService.saveSettings({ ...settings, cliProfiles: [profile], defaultBackend: 'antigravity', defaultCliProfileId: profile.id });
    memoryConversation = await app.chatService.createConversation('Synthetic processor Memory search', workspace, 'antigravity', undefined, undefined, profile.id);
    const conv = memoryConversation;
    await app.chatService.setWorkspaceMemoryEnabled(conv.workspaceId, true);
    await app.chatService.setWorkspaceKbEnabled(conv.workspaceId, false); await app.chatService.setWorkspaceContextEnabled(conv.workspaceId, false);
    await app.chatService.setWorkspaceRoutinesEnabled(conv.workspaceId, false);
    const memoryCode = `AGY_MEMORY_${crypto.randomBytes(12).toString('hex')}`;
    await app.chatService.addMemoryNoteEntry(conv.workspaceId, { source: 'memory-note', filenameHint: 'processor-search',
      content: `---\nname: synthetic_processor_lookup\ndescription: ${ANTIGRAVITY_PROCESSOR_MEMORY_QUERY}\ntype: project\n---\n\nSynthetic code: ${memoryCode}\n` });
    const search = app.chatService.searchWorkspaceMemory.bind(app.chatService);
    app.chatService.searchWorkspaceMemory = async (workspaceId, input) => {
      assert.equal(workspaceId, conv.workspaceId); assert.deepEqual(input, { query: ANTIGRAVITY_PROCESSOR_MEMORY_QUERY, limit: 1 });
      assert.equal(++results.memorySearches, 1, 'Memory search repeated'); return search(workspaceId, input);
    };
    const issued = app.memoryMcp.issueMemoryMcpSession(conv.id, conv.workspaceId);
    const mcp = await call('mcp', [`Call agent-cockpit-memory memory_search exactly once with query "${ANTIGRAVITY_PROCESSOR_MEMORY_QUERY}" and limit 1. `
      + 'Reply only with the AGY_MEMORY code in its result. Do not read files, run commands, write notes, use other tools or retry.'], { mcpServers: issued.mcpServers });
    assert.equal(mcp.output[0].trim(), memoryCode); assert.equal(results.memorySearches, 1); results.memoryLexicalSearch = true;
    assert.equal(app.mockBackend._oneShotCalls.length, 0); app.memoryMcp.revokeMemoryMcpSession(conv.id);
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper); results.passed = true;
  } catch (error) {
    results.passed = false;
    await fs.writeFile(path.join(root, 'private-native.json'), JSON.stringify(privateFrames), { mode: 0o600 });
    await fs.writeFile(path.join(root, 'private-failure.log'), error instanceof Error ? error.stack || error.message : 'unknown failure', { mode: 0o600 });
  }
  finally {
    clearTimeout(aggregateTimer);
    if (results.passed) results.stage = 'cleanup';
    try {
      await cleanupAntigravityProcessorsProbe(async () => { await adapter?.shutdown({ permanent: true }); }, async () => {
        // Capture accesses and marker absence before removing even a failed fixture.
        const copyPath = path.join(workspace, 'processor-copy.txt');
        const stat = await fs.lstat(copyPath).catch(error => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return undefined;
        });
        if (stat) {
          assert.ok(stat.isFile() && !stat.isSymbolicLink(), 'Synthetic copy receipt is not a regular file');
          const copy = await fs.readFile(copyPath, 'utf8');
          results.fileAccessReceipt ||= Boolean(source && copy === source + '\n');
        }
        for (const workload of ['abort', 'timeout']) await assert.rejects(fs.access(path.join(workspace, `${workload}-finished.txt`)), { code: 'ENOENT' });
      }, async () => {
        if (app) {
          if (memoryConversation) await app.chatService.setWorkspaceMemoryEnabled(memoryConversation.workspaceId, false);
          const { destroyChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv'); await destroyChatRouterEnv(app); app = undefined;
        }
        await fs.rm(workspace, { recursive: true, force: true });
      });
      results.cleanupVerified = true; if (results.passed) results.stage = 'complete';
    } catch { results.passed = false; app?.wsShutdown(); app?.server.close(); }
    restoreObserver?.();
    if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityProcessorsReport(results, helperSha256, revision), null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} native processor probe. Private sanitized report: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup/receipts unproved; scratch retained. Do not delete or reuse it.\n');
    if (!results.passed) process.exitCode = 1;
  }
}

if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity processor probe preflight failed.\n'); process.exitCode = 1; });
