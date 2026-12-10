import assert from 'assert/strict';
import fs from 'fs/promises';
import { lstatSync, realpathSync } from 'fs';
import path from 'path';
import { execFile, spawnSync } from 'child_process';
import { isDeepStrictEqual, promisify } from 'util';
import crypto from 'crypto';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, CliProfile, ModelOption } from '../src/types';
import type { RoutineManifest, RoutineRunRecord } from '../src/contracts/routines';
import type { ChatRouterEnv } from '../test/helpers/chatEnv';

export const ANTIGRAVITY_ROUTINES_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_ROUTINES_MAX_PROMPTS = 8;
export const ANTIGRAVITY_ROUTINES_TOTAL_MS = 600_000;
export const ANTIGRAVITY_ROUTINES_CAPTURE_BYTES = 4 * 1024 * 1024;
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
const shellQuote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
function lstatSyncExists(target: string): boolean {
  try { lstatSync(target); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}

export function validateAntigravityRoutinesProbe(env: NodeJS.ProcessEnv, platform: string, arch: string, node: string): void {
  assert.equal(env.ANTIGRAVITY_ROUTINES_PROBE, '1', 'Set ANTIGRAVITY_ROUTINES_PROBE=1 for native Routine acceptance');
  assert.equal(platform, 'darwin'); assert.equal(arch, 'arm64'); assert.match(node, /^v26\./);
  assert.equal(env.AUTO_UPDATER_TEST_MODE, undefined);
}
export function validateAntigravityRoutinesBuild(cli: string, helper: string): void {
  assert.equal(cli, ANTIGRAVITY_ROUTINES_SHA256, 'Only installed reviewed 1.5.9 is admitted'); assert.match(helper, /^[a-f0-9]{64}$/);
}
export function selectAntigravityRoutinesModel(models: readonly ModelOption[]) {
  const defaults = models.filter(model => model.default);
  assert.equal(defaults.length, 1); const selected = defaults[0];
  assert.ok(/gemini/i.test(selected.label) && selected.supportedEffortLevels?.includes('high'), 'Native default Gemini/high is required');
  return { model: selected.id, effort: 'high' as const };
}
export function antigravityRoutinesTimeoutCommand(output: string, notify: string): string {
  assert.ok(path.isAbsolute(output) && path.isAbsolute(notify) && !/[\0\r\n]/.test(output + notify));
  return `/bin/sh -c 'printf TIMEOUT_STARTED_4827 > "$1"; printf TIMEOUT_NOTIFY_4827 > "$2"; /bin/sleep 120; printf TIMEOUT_FINISHED_4827 > "$3"' fixture-timeout `
    + [path.join(output, 'timeout-started.txt'), notify, path.join(output, 'timeout-finished.txt')].map(shellQuote).join(' ');
}
export class AntigravityRoutinesBudget {
  prompts = 0;
  readonly frames: unknown[] = [];
  private bytes = 0;
  constructor(private readonly deadline = Date.now() + ANTIGRAVITY_ROUTINES_TOTAL_MS) {}
  check(now = Date.now()): void { assert.ok(now < this.deadline, 'Routine aggregate deadline expired; never retry'); }
  prompt(now = Date.now()): void { this.check(now); assert.ok(this.prompts < ANTIGRAVITY_ROUTINES_MAX_PROMPTS, 'Routine prompt budget exhausted'); this.prompts++; }
  capture(frame: unknown): void {
    const bytes = Buffer.byteLength(JSON.stringify(frame)) + 1;
    assert.ok(this.bytes + bytes <= ANTIGRAVITY_ROUTINES_CAPTURE_BYTES, 'Private capture limit exceeded'); this.bytes += bytes; this.frames.push(frame);
  }
}
export async function antigravityRoutinesBounded<Value>(pending: Promise<Value>, timeout: number): Promise<Value> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([pending, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Routine observation/cleanup deadline exceeded; retain private scratch')), Math.max(1, timeout));
  })]); } finally { clearTimeout(timer); }
}
export async function cleanupAntigravityRoutinesProbe(drain: () => Promise<void>, receipts: () => Promise<void>, remove: (check: () => void) => Promise<void>, now = Date.now): Promise<void> {
  const end = now() + 30_000;
  const check = () => assert.ok(now() < end, 'Cleanup deadline expired; retain private scratch');
  await antigravityRoutinesBounded((async () => { await drain(); check(); await receipts(); check(); await remove(check); check(); })(), 30_000);
}
export function antigravityRoutinesOwners(snapshot: readonly AntigravityProcessIdentity[], root: number): AntigravityProcessIdentity[] {
  assert.ok(snapshot.some(item => item.pid === root && !item.zombie), 'Native root must be observed');
  const ids = new Set([root]); let size: number;
  do { size = ids.size; for (const item of snapshot) if (ids.has(item.parent)) ids.add(item.pid); } while (size !== ids.size);
  return snapshot.filter(item => ids.has(item.pid) && !item.zombie);
}
export function assertAntigravityRoutinesOwnersGone(before: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[]): void {
  assert.ok(before.length > 0, 'No native ownership receipt');
  assert.equal(after.some(item => !item.zombie && before.some(old => old.pid === item.pid && old.started === item.started)), false, 'Observed native owner remains live');
}
export function assertAntigravityRoutineExecutingSleep(before: readonly AntigravityProcessIdentity[], after: readonly AntigravityProcessIdentity[],
  command: string, root: number, elapsedMs: number, commandPending: boolean): void {
  assert.ok(elapsedMs >= 59_000 && elapsedMs < 60_000, 'Need a live command receipt in the last deadline second');
  assert.equal(commandPending, true, 'Timeout command already finished');
  assert.equal(command.trim(), '/bin/sleep', 'Uncorrelated native descendant');
  assert.ok(before.length === 1 && before[0].pid !== root && !before[0].zombie && before[0].stopped === false);
  assert.ok(after.some(item => item.pid === before[0].pid && item.started === before[0].started && item.uid === before[0].uid
    && item.realUid === before[0].realUid && !item.zombie && item.stopped === false), 'Executing sleep identity changed');
}
export async function acquireAntigravityRoutinesLock(directory: string, root: string) {
  await fs.mkdir(directory, { mode: 0o700 });
  const owner = { pid: process.pid, token: crypto.randomUUID(), root };
  await fs.writeFile(path.join(directory, 'owner.json'), JSON.stringify(owner), { mode: 0o600, flag: 'wx' });
  return async (check: () => void): Promise<void> => {
    check(); assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory, 'owner.json'), 'utf8')), owner, 'Probe lock ownership changed');
    check(); await fs.rm(directory, { recursive: true });
  };
}
export interface AntigravityRoutineScope {
  root: string; cwd: string; reads: ReadonlySet<string>; writes: ReadonlySet<string>; command?: string; commandFiles?: readonly string[];
  manifest?: string; expectedManifest?: RoutineManifest;
}

/** Synchronous passive subscriber; never claims a callback, grants permission or rewrites a prompt. */
export class AntigravityRoutinesObservation {
  rootPid?: number;
  sessionId?: string;
  sessions = 0;
  prompts = 0;
  invalid = false;
  commandStatusGap = false;
  config: Record<string, string> = {};
  readonly tools = new Map<string, Record<string, unknown>>();
  private readonly callbacks = new Set<string | number>();
  constructor(readonly kind: 'metadata' | 'proposal' | 'run' | 'timeout', private readonly expected: readonly string[], private readonly ids: Set<string>,
    readonly scope: AntigravityRoutineScope, private readonly selection?: { model: string; effort: string }) {}
  outgoing(method: string, params: Record<string, unknown>, pid?: number): void {
    assert.ok(pid && pid > 1); if (this.rootPid === undefined) this.rootPid = pid; else assert.equal(pid, this.rootPid);
    assert.ok(['initialize', 'session/new', 'session/set_config_option', 'session/prompt'].includes(method), 'Unexpected native request');
    if (method === 'session/new') {
      assert.equal(++this.sessions, 1, 'Replacement native owner'); assert.equal(params.cwd, this.scope.cwd);
      assert.deepEqual(params.mcpServers, [], 'MCP is outside this Routine fixture');
    }
    if (method === 'session/set_config_option') {
      assert.equal(params.sessionId, this.sessionId); assert.ok(this.selection);
      assert.ok(params.configId === 'model' || params.configId === 'thought_level');
      assert.equal(params.value, params.configId === 'model' ? this.selection.model : this.selection.effort);
    }
    if (method !== 'session/prompt') return;
    assert.equal(this.sessions, 1); assert.equal(params.sessionId, this.sessionId);
    assert.ok(this.prompts < this.expected.length, 'Metadata inference or automatic resend');
    assert.deepEqual(params.prompt, [{ type: 'text', text: this.expected[this.prompts] }], 'Changed service prompt');
    assert.equal(this.config.mode, 'default'); assert.equal(this.config.model, this.selection?.model);
    assert.equal(this.config.thought_level, this.selection?.effort); this.prompts++;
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
    assert.ok(Array.isArray(value)); this.config = Object.fromEntries(value.map(row => [String(record(row).id), String(record(row).currentValue)]));
    assert.equal(this.config.mode, 'default');
    if (this.prompts) { assert.equal(this.config.model, this.selection?.model); assert.equal(this.config.thought_level, this.selection?.effort); }
  }
  private target(value: unknown): string {
    assert.ok(typeof value === 'string' && value && !/[\0\r\n]/.test(value), 'Unreviewed native path schema');
    const absolute = path.resolve(this.scope.cwd, value); assert.ok(absolute.startsWith(this.scope.root + path.sep), 'Tool escaped private fixture');
    let ancestor = this.scope.root;
    for (const part of path.relative(this.scope.root, absolute).split(path.sep)) {
      ancestor = path.join(ancestor, part);
      try { assert.ok(!lstatSync(ancestor).isSymbolicLink(), 'Symlink tool path'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') break; throw error; }
      assert.ok(realpathSync(ancestor).startsWith(this.scope.root + path.sep));
    }
    return absolute;
  }
  incoming(frame: AntigravityRpcMessage): void {
    const params = record(frame.params), update = record(params.update);
    if (this.sessionId && params.sessionId !== undefined) assert.equal(params.sessionId, this.sessionId);
    assert.ok(frame.method === 'session/update' || frame.method === 'session/request_permission', 'Unknown native callback/update');
    if (update.sessionUpdate === 'config_option_update') this.configuration(update.configOptions);
    if (update.sessionUpdate === 'current_mode_update') assert.equal(update.currentModeId, 'default');
    const callback = frame.id !== undefined;
    if (callback) { assert.equal(frame.method, 'session/request_permission'); assert.ok(!this.callbacks.has(frame.id!)); this.callbacks.add(frame.id!); }
    else assert.ok(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update',
      'user_message_chunk', 'agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update'].includes(String(update.sessionUpdate)), 'Unknown native update');
    const call = callback ? record(params.toolCall) : update;
    if (typeof call.toolCallId !== 'string') {
      assert.equal(callback, false); assert.ok(!['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))); return;
    }
    assert.notEqual(this.kind, 'metadata', 'Tool activity during metadata discovery'); assert.equal(this.prompts, 1);
    const prior = this.tools.get(call.toolCallId), merged = { ...prior, ...call };
    if (prior) for (const key of ['name', 'rawInput', 'args']) {
      if (call[key] !== undefined && prior[key] !== undefined) assert.ok(isDeepStrictEqual(call[key], prior[key]), 'Native tool input changed');
    }
    if (callback) {
      assert.ok(prior, 'Uncorrelated permission'); assert.equal(prior.status, 'pending'); assert.equal(call.status, 'pending');
      for (const key of ['name', 'kind', 'title', 'rawInput', 'args']) assert.ok(isDeepStrictEqual(prior[key], call[key]), 'Changed permission snapshot');
    }
    if (merged.rawInput !== undefined && merged.args !== undefined) assert.deepEqual(merged.rawInput, merged.args);
    const input = record(merged.rawInput ?? merged.args);
    if (merged.name === 'command_status') {
      // There is no reviewed 1.5.9 ACP status schema/exit correlation in the retained evidence.
      this.commandStatusGap = true; assert.fail('Unreviewed command_status; retain native evidence, do not broaden production guards');
    }
    if (merged.name === 'run_command') {
      assert.equal(this.kind, 'timeout'); assert.ok(this.scope.command); assert.equal(input.CommandLine, this.scope.command);
      assert.equal(input.WaitMsBeforeAsync, 120000);
      assert.ok(this.scope.commandFiles?.length === 3); for (const file of this.scope.commandFiles) this.target(file);
      assert.ok(Object.keys(input).every(key => ['CommandLine', 'WaitMsBeforeAsync', 'toolSummary'].includes(key)), 'Unreviewed command schema');
      if (input.toolSummary !== undefined) assert.ok(typeof input.toolSummary === 'string' && input.toolSummary.length <= 500
        && !/[\x00-\x1f\x7f]/.test(input.toolSummary));
      assert.equal([...this.tools.entries()].filter(([id, tool]) => id !== call.toolCallId && tool.name === 'run_command').length, 0, 'Repeated timeout command');
      if (call.status === 'completed' && record(call.rawOutput).exit_code !== 0) {
        this.commandStatusGap = true; assert.fail('Async/incomplete command exit schema cannot certify minute timeout');
      }
    } else {
      assert.ok(['read_file', 'write_file', 'replace_in_file'].includes(String(merged.name)), 'Unknown/arbitrary/MCP tool');
      const absolute = this.target(input.Path);
      if (merged.name === 'read_file') {
        assert.ok(this.scope.reads.has(absolute), 'Unlisted source read');
        assert.ok(Object.keys(input).every(key => ['Path', 'StartLine', 'EndLine'].includes(key)), 'Unreviewed read schema');
      } else {
        assert.ok(this.scope.writes.has(absolute), 'Unlisted native write');
        if (merged.name === 'write_file') {
          assert.ok(Object.keys(input).every(key => ['Path', 'Content', 'Overwrite'].includes(key)));
          assert.ok(typeof input.Content === 'string' && (input.Overwrite === undefined || typeof input.Overwrite === 'boolean'), 'Unreviewed write schema');
          if (!prior && input.Overwrite !== true) assert.equal(lstatSyncExists(absolute), false, 'Existing fixture file needs explicit overwrite');
          if (absolute === this.scope.manifest) assert.deepEqual(JSON.parse(input.Content), this.scope.expectedManifest, 'Proposal must remain proposed and exact');
        } else {
          assert.notEqual(absolute, this.scope.manifest, 'Manifest replacement is not authorized');
          assert.ok(Object.keys(input).every(key => ['Path', 'OldText', 'NewText'].includes(key)));
          assert.ok(typeof input.OldText === 'string' && typeof input.NewText === 'string', 'Unreviewed replace schema');
        }
      }
      for (const location of Array.isArray(merged.locations) ? merged.locations : []) assert.equal(this.target(record(location).path), absolute, 'Mismatched edit/diff location');
      for (const content of Array.isArray(merged.content) ? merged.content : []) {
        const item = record(content); if (item.type === 'diff') assert.equal(this.target(item.path), absolute, 'Mismatched diff path');
      }
    }
    this.tools.set(call.toolCallId, merged);
  }
  accepted(): void { assert.equal(this.invalid, false); assert.equal(this.sessions, 1); assert.equal(this.prompts, this.expected.length); }
  readCompleted(target: string): boolean {
    return [...this.tools.values()].some(tool => tool.name === 'read_file' && tool.status === 'completed'
      && path.resolve(this.scope.cwd, String(record(tool.rawInput ?? tool.args).Path)) === target);
  }
}

const receiptKeys = ['disabledZeroNative', 'proposalReadAndInstall', 'exactSelection', 'manualFilesStateHistory', 'explorerRetention', 'notificationStubOnly',
  'scheduledCountTwo', 'duplicateRejected', 'minuteTimeout', 'timeoutPartialNoFinalNotify', 'timeoutCursorUnchanged', 'timeoutPromiseDrained',
  'timeoutOwnersGone', 'timeoutExecutingNearDeadline', 'freshRoutineCountThree', 'disabledPreservesData'] as const;
export type AntigravityRoutinesResults = Record<typeof receiptKeys[number], boolean> & {
  passed: boolean; cleanupVerified: boolean; stage: 'preflight' | 'metadata' | 'proposal' | 'manual' | 'schedule' | 'timeout' | 'fresh' | 'disabled' | 'cleanup' | 'complete';
  calls: number; prompts: number; nativeSessions: number; commandStatusGap: boolean;
};
export function antigravityRoutinesResults(): AntigravityRoutinesResults {
  return { ...Object.fromEntries(receiptKeys.map(key => [key, false])), passed: false, cleanupVerified: false, stage: 'preflight',
    calls: 0, prompts: 0, nativeSessions: 0, commandStatusGap: false } as AntigravityRoutinesResults;
}
export function antigravityRoutinesReport(results: AntigravityRoutinesResults, helper?: string, revision?: string) {
  const receipts = Object.fromEntries(receiptKeys.map(key => [key, results[key] === true]));
  const stages = ['preflight', 'metadata', 'proposal', 'manual', 'schedule', 'timeout', 'fresh', 'disabled', 'cleanup', 'complete'];
  if (results.passed) {
    assert.ok(Object.values(receipts).every(Boolean)); assert.equal(results.cleanupVerified, true); assert.equal(results.stage, 'complete');
    assert.equal(results.calls, 4); assert.equal(results.prompts, 5); assert.equal(results.nativeSessions, 6); assert.equal(results.commandStatusGap, false);
    assert.match(helper || '', /^[a-f0-9]{64}$/); assert.match(revision || '', /^[a-f0-9]{40}$/);
  }
  const count = (value: number) => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  return { scope: 'A37-workspace-routines', passed: results.passed === true, stage: stages.includes(results.stage) ? results.stage : 'preflight', ...receipts,
    cleanupVerified: results.cleanupVerified === true, calls: count(results.calls), prompts: count(results.prompts), nativeSessions: count(results.nativeSessions),
    commandStatusGap: results.commandStatusGap === true, cliVersion: '1.5.9', executableSha256: ANTIGRAVITY_ROUTINES_SHA256,
    helperSha256: /^[a-f0-9]{64}$/.test(helper || '') ? helper : null, revision: /^[a-f0-9]{40}$/.test(revision || '') ? revision : null,
    node: process.version, platform: process.platform, arch: process.arch, promptLimit: ANTIGRAVITY_ROUTINES_MAX_PROMPTS,
    aggregateDeadlineMs: ANTIGRAVITY_ROUTINES_TOTAL_MS, captureLimitBytes: ANTIGRAVITY_ROUTINES_CAPTURE_BYTES, cleanupDeadlineMs: 30_000,
    realAdapter: true, sharedTerminalAuth: true, outreachStubbed: true, promptRetried: false,
    executingToolTimeoutCertified: results.passed === true && results.timeoutOwnersGone === true && results.timeoutExecutingNearDeadline === true,
    executionObservationBeforeDeadlineMaxMs: 1000,
    browserCertified: false, mediaCertified: false, restrictedMemoryCertified: false, accountIsolationCertified: false,
    escapedChildContainmentCertified: false, publicPolicyCertified: false, otherPlatformsCertified: false };
}

async function main(): Promise<void> {
  validateAntigravityRoutinesProbe(process.env, process.platform, process.arch, process.version);
  const root = await fs.realpath(await fs.mkdtemp('/tmp/ag-routine-')); await fs.chmod(root, 0o700);
  const workspace = path.join(root, 'workspace'); await fs.mkdir(workspace, { mode: 0o700 });
  const previousTmp = process.env.TMPDIR; process.env.TMPDIR = root;
  const end = Date.now() + ANTIGRAVITY_ROUTINES_TOTAL_MS, budget = new AntigravityRoutinesBudget(end), results = antigravityRoutinesResults();
  let app: ChatRouterEnv | undefined, adapter: import('../src/services/backends/antigravity').AntigravityAdapter | undefined;
  let service: import('../src/services/routines/service').RoutinesService | undefined;
  let restore: (() => void) | undefined, active: AntigravityRoutinesObservation | undefined, helperHash: string | undefined, failure: unknown;
  let cleanupFailed = false, workspaceId = '', routinePath = '', timeoutNext = false, now = new Date();
  let releaseLock: ((check: () => void) => Promise<void>) | undefined;
  let inspect: ((pids: number[]) => Promise<AntigravityProcessIdentity[]>) | undefined;
  const ids = new Set<string>(), owners: AntigravityProcessIdentity[] = [], captures: Promise<void>[] = [], jobs: Promise<unknown>[] = [];
  const watches: Promise<void>[] = [];
  const notifications: string[] = [], observations: AntigravityRoutinesObservation[] = [];
  const timer = setTimeout(() => {
    for (const stream of app?.activeStreams.values() || []) stream.abort();
    void adapter?.shutdown().catch(() => { cleanupFailed = true; });
  }, ANTIGRAVITY_ROUTINES_TOTAL_MS);
  try {
    const { resolveAntigravityChatRuntime, verifyAntigravityExecutable } = require('../src/services/backends/antigravityRuntime') as typeof import('../src/services/backends/antigravityRuntime');
    const { resolveAntigravityNativeHelper } = require('../src/services/backends/antigravityNativeHelper') as typeof import('../src/services/backends/antigravityNativeHelper');
    const { antigravityMacInspector } = require('../src/services/backends/antigravityMacProcess') as typeof import('../src/services/backends/antigravityMacProcess');
    const { AntigravityAcpClient } = require('../src/services/backends/antigravityProtocol') as typeof import('../src/services/backends/antigravityProtocol');
    const profile: CliProfile = { id: 'antigravity-routine-fixture', name: 'Synthetic Routine fixture', harness: 'antigravity', authMode: 'account',
      command: process.env.ANTIGRAVITY_CHAT_COMMAND, createdAt: '', updatedAt: '' };
    const candidate = await resolveAntigravityChatRuntime({ profile, cwd: workspace, workspaceId: 'synthetic-routines' });
    const helper = await resolveAntigravityNativeHelper(path.resolve(__dirname, '..')); helperHash = helper.sha256;
    validateAntigravityRoutinesBuild(candidate.executable.sha256, helper.sha256); profile.command = candidate.command;
    await verifyAntigravityExecutable(candidate.executable); await verifyAntigravityExecutable(helper);
    inspect = pids => antigravityMacInspector(helper).snapshot(pids);
    releaseLock = await acquireAntigravityRoutinesLock('/tmp/ag-routines-compat.lock', root);
    const request = AntigravityAcpClient.prototype.request, clients = new WeakSet<InstanceType<typeof AntigravityAcpClient>>();
    AntigravityAcpClient.prototype.request = function(method, params = {}, timeout, onResult) {
      const owner = active; assert.ok(owner, 'Unowned native request');
      try {
        budget.check(); owner.outgoing(method, params, this.process.pid); if (method === 'session/prompt') budget.prompt();
        budget.capture({ direction: 'request', method, params });
        if (!clients.has(this)) {
          clients.add(this);
          const capture = inspect!([owner.rootPid!]).then(snapshot => { owners.push(...antigravityRoutinesOwners(snapshot, owner.rootPid!)); });
          captures.push(capture); void capture.catch(() => { owner.invalid = true; void this.close().catch(() => { cleanupFailed = true; }); });
          this.process.stderr?.on('data', (chunk: Buffer) => {
            try { budget.capture({ direction: 'stderr', text: chunk.toString('utf8') }); }
            catch (error) { owner.invalid = true; failure ??= error; void this.close().catch(() => { cleanupFailed = true; }); }
          });
          // This subscription is installed during initialize, before any production turn subscriber.
          this.subscribe(frame => {
            try { budget.capture({ direction: 'incoming', frame }); owner.incoming(frame); }
            catch (error) { owner.invalid = true; results.commandStatusGap ||= owner.commandStatusGap; failure ??= error; throw error; }
          });
        }
      } catch (error) { owner.invalid = true; failure ??= error; void this.close().catch(() => { cleanupFailed = true; }); throw error; }
      return request.call(this, method, params, timeout, value => {
        try { budget.capture({ direction: 'response', method, value }); owner.response(method, value); onResult?.(value); }
        catch (error) { owner.invalid = true; failure ??= error; throw error; }
      });
    };
    restore = () => { AntigravityAcpClient.prototype.request = request; };
    const { AntigravityAdapter } = require('../src/services/backends/antigravity') as typeof import('../src/services/backends/antigravity');
    adapter = new AntigravityAdapter({ workingDir: workspace }); const native = adapter; assert.equal(native.allowAutomaticOneShotRetry, false);
    async function observed<Value>(owner: AntigravityRoutinesObservation, invoke: () => Promise<Value>): Promise<Value> {
      budget.check(); assert.equal(active, undefined, 'Concurrent native ownership'); active = owner; observations.push(owner);
      const pending = invoke(); void pending.catch(() => {});
      try { const value = await antigravityRoutinesBounded(pending, end - Date.now()); owner.accepted(); return value; }
      finally {
        try {
          await antigravityRoutinesBounded((async () => { await native.shutdown(); await Promise.allSettled([pending]); await Promise.all(captures);
            assertAntigravityRoutinesOwnersGone(owners, await inspect!(owners.map(item => item.pid))); })(), 30_000);
        } catch (error) { cleanupFailed = true; failure ??= error; throw new Error('Native Routine cleanup unproved; retain private scratch'); }
        results.prompts = budget.prompts; results.nativeSessions = ids.size; active = undefined;
        assert.equal(owner.invalid, false, 'Native observer rejected this workload');
      }
    }
    results.stage = 'metadata';
    const metadata = await observed(new AntigravityRoutinesObservation('metadata', [], ids, { root, cwd: workspace, reads: new Set(), writes: new Set() }),
      () => native.getMetadata({ cliProfile: profile }));
    const selection = selectAntigravityRoutinesModel(metadata.models || []);
    const { createChatRouterEnv } = require('../test/helpers/chatEnv') as typeof import('../test/helpers/chatEnv');
    app = await createChatRouterEnv({ configureDefaultCli: false }); const fixture = app; await fs.chmod(fixture.tmpDir, 0o700);
    assert.ok((await fs.realpath(fixture.tmpDir)).startsWith(root + path.sep)); fixture.backendRegistry.register(native);
    fixture.mockBackend._oneShotImpl = async () => { throw new Error('No synthetic processor fallback'); };
    // No default profile: metadata is observed explicitly, never as an implicit inference/setup fallback.
    await fixture.chatService.saveSettings({ ...(await fixture.chatService.getSettings()), cliProfiles: [profile] });
    const conv = await fixture.chatService.createConversation('Synthetic Routine', workspace, 'antigravity', selection.model, selection.effort, profile.id);
    workspaceId = conv.workspaceId;
    await fixture.chatService.setWorkspaceMemoryEnabled(workspaceId, false); await fixture.chatService.setWorkspaceKbEnabled(workspaceId, false);
    await fixture.chatService.setWorkspaceContextEnabled(workspaceId, false); await fixture.chatService.setWorkspaceRoutinesEnabled(workspaceId, false);
    await fs.writeFile(path.join(workspace, 'AGENTS.md'), `# Synthetic Routine fixture\nOnly the supplied fixture task and exact paths under ${root} are authorized. Use read_file, write_file with Content/Overwrite/Path and replace_in_file with Path/OldText/NewText only on supplied files. No shell except the one literal timeout command when explicitly requested. Never call command_status: its native ACP schema/exit correlation is not certified. No MCP, external tools, user questions, plans, installation, updates, native schedules, agents, hidden workspace folders, retries or outreach. Proposal writes must remain proposed. Run output/temporary/persistent cursor and local notify.md are authorized; only the injected fixture notifier handles delivery.\n`, { mode: 0o600 });
    const { RoutinesService, RoutinesScheduler } = require('../src/services/routines/service') as typeof import('../src/services/routines/service');
    const { createRoutineRouter } = require('../src/routes/chat/routineRoutes') as typeof import('../src/routes/chat/routineRoutes');
    service = new RoutinesService({ chatService: fixture.chatService, backendRegistry: fixture.backendRegistry, now: () => now,
      notifier: { sendTelegram: async (settings, content) => {
        assert.equal(settings.telegram?.botToken, 'fixture-token'); assert.equal(settings.telegram?.chatId, 'fixture-destination'); notifications.push(content);
      } } }); const routines = service;
    fixture.app.use('/antigravity-routines-fixture', createRoutineRouter({ chatService: fixture.chatService, routinesService: routines }));
    const route = `/antigravity-routines-fixture/workspaces/${workspaceId}/routines`, routineId = 'fixture-radar';
    const execute = routines.runRoutine.bind(routines);
    routines.runRoutine = (...args) => {
      budget.check(); const job = execute(...args); jobs.push(job); void job.catch(() => {}); return job;
    };
    const scheduler = new RoutinesScheduler({ service: routines });
    const field = (prompt: string, name: string) => {
      const value = prompt.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1]; assert.ok(value && path.isAbsolute(value)); return value;
    };
    const shot = native.runOneShot.bind(native);
    const timeoutObserved: AntigravityProcessIdentity[] = [];
    let timeoutWatch: Promise<void> | undefined;
    native.runOneShot = (prompt, options = {}) => {
      budget.check(); assert.equal(options.allowTools, true); assert.equal(options.workingDir, workspace);
      assert.equal(options.cliProfile?.id, profile.id); assert.equal(options.cliProfile?.harness, 'antigravity');
      assert.equal(options.cliProfile?.command, profile.command); assert.equal(options.model, selection.model); assert.equal(options.effort, selection.effort);
      const timeout = timeoutNext; timeoutNext = false; assert.equal(options.timeoutMs, timeout ? 60_000 : 120_000); results.exactSelection = true; results.calls++;
      const output = field(prompt, 'Output folder'), tmp = field(prompt, 'Temporary folder'), notify = field(prompt, 'Notification file');
      const cursor = path.join(field(prompt, 'Persistent state folder'), 'cursor.json');
      assert.equal(field(prompt, 'Routine file'), routinePath); assert.equal(field(prompt, 'Workspace path'), workspace);
      const reads = new Set([path.join(workspace, 'AGENTS.md'), routines.getAuthoringPath(workspaceId), routinePath, ...(timeout ? [] : [cursor])]);
      const writes = new Set(timeout ? [] : [cursor, path.join(output, 'report.txt'), path.join(tmp, 'scratch.txt'), notify]);
      const owner = new AntigravityRoutinesObservation(timeout ? 'timeout' : 'run', [prompt], ids,
        { root, cwd: workspace, reads, writes, ...(timeout ? { command: antigravityRoutinesTimeoutCommand(output, notify),
          commandFiles: [path.join(output, 'timeout-started.txt'), notify, path.join(output, 'timeout-finished.txt')] } : {}) }, selection);
      let finished = false;
      const invoked = () => {
        const invocationStartedAt = Date.now();
        const pending = shot(prompt, options); void pending.finally(() => { finished = true; }).catch(() => {});
        if (timeout) {
          timeoutWatch = (async () => {
            while (!finished) {
              budget.check(); let started = false;
              try { started = await fs.readFile(path.join(output, 'timeout-started.txt'), 'utf8') === 'TIMEOUT_STARTED_4827'; }
              catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
              if (started && owner.rootPid) {
                const snapshot = await inspect!([owner.rootPid]);
                const observedOwners = antigravityRoutinesOwners(snapshot, owner.rootPid);
                timeoutObserved.push(...observedOwners); owners.push(...observedOwners);
                if (Date.now() - invocationStartedAt >= 59_000) {
                  const descendants = observedOwners.filter(item => item.pid !== owner.rootPid && item.stopped === false);
                  for (const child of descendants) {
                    const command = await promisify(execFile)('/bin/ps', ['-p', String(child.pid), '-o', 'comm='],
                      { timeout: 750, maxBuffer: 4096, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
                    if (command.stdout.trim() !== '/bin/sleep') continue;
                    const current = await inspect!([child.pid]);
                    const calls = [...owner.tools.values()].filter(tool => tool.name === 'run_command');
                    assertAntigravityRoutineExecutingSleep([child], current, command.stdout, owner.rootPid,
                      Date.now() - invocationStartedAt, !finished && calls.length === 1 && calls[0].status !== 'completed');
                    results.timeoutExecutingNearDeadline = true; return;
                  }
                  throw new Error('No identity-checked executing sleep near the native minute deadline');
                }
              }
              await sleep(250);
            }
            throw new Error('Timeout command never produced an executing-child receipt');
          })(); watches.push(timeoutWatch);
          void timeoutWatch.catch(error => { owner.invalid = true; failure ??= error; void native.shutdown().catch(() => { cleanupFailed = true; }); });
        }
        return pending;
      };
      return observed(owner, invoked);
    };
    const beforeAgents = await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8');
    assert.equal((await fixture.request('GET', route)).body.enabled, false); assert.equal(await scheduler.tick(), 0);
    await assert.rejects(fs.stat(routines.getRoutinesDir(workspaceId)), { code: 'ENOENT' }); assert.equal(budget.prompts, 0);
    assert.equal(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8'), beforeAgents); results.disabledZeroNative = true;
    assert.equal((await fixture.request('PUT', `${route}/enabled`, { enabled: true })).status, 200);
    const routineDir = routines.getRoutineDir(workspaceId, routineId), manifestPath = path.join(routineDir, 'manifest.json');
    routinePath = path.join(routineDir, 'routine.md');
    const manifest: RoutineManifest = { schemaVersion: 1, kind: 'agent-cockpit.routine', id: routineId, title: 'Fixture Radar', routineFile: 'routine.md',
      state: 'proposed', trigger: { type: 'manual' }, harness: { cliProfileId: profile.id, model: selection.model, effort: 'high' },
      timeoutMinutes: 2, outputRetentionDays: 1, notification: { mode: 'workspaceDefault' } };
    const instructions = '# Synthetic fixture radar\nRead this routine and the supplied persistent-state cursor.json if it exists (missing means count 0); increment count exactly once. Use write_file with Overwrite:true and the runtime-provided paths only: cursor.json must be JSON {"count":N}; report.txt in Output folder must contain ROUTINE_NATIVE_4827 count N; scratch.txt in Temporary folder must contain ROUTINE_TMP_4827 count N; supplied Notification file must contain ROUTINE_NOTIFY_4827 count N. Final response must be ROUTINE_DONE_4827 count N. No shell, other files, commands, questions, external services or retries.\n';
    results.stage = 'proposal';
    const proposal = `Create an Agent Cockpit Routine proposal for this synthetic fixture. Read the installed authoring contract at ${routines.getAuthoringPath(workspaceId)}. Write ONLY ${manifestPath} using exactly this JSON: ${JSON.stringify(manifest)}. Write ONLY ${routinePath} using exactly this routine markdown:\n${instructions}\nDo not install, enable, execute, schedule, change settings or send notifications. Read/write only the contract, workspace AGENTS.md and these two proposal files. End with exactly <!-- AGENT_COCKPIT_ROUTINE_PROPOSAL:v1:${manifestPath} -->.`;
    const prefix = fixture.chatService.getWorkspaceDiscussionHistoryPointer(conv.id);
    const exactProposal = prefix ? `${prefix}\n\n${proposal}` : proposal;
    const proposalOwner = new AntigravityRoutinesObservation('proposal', [exactProposal], ids, { root, cwd: workspace,
      reads: new Set([path.join(workspace, 'AGENTS.md'), routines.getAuthoringPath(workspaceId), manifestPath, routinePath]),
      writes: new Set([manifestPath, routinePath]), manifest: manifestPath, expectedManifest: manifest }, selection);
    await observed(proposalOwner, async () => {
      const socket = await fixture.connectWs(conv.id), reading = fixture.readWsEvents(socket, Math.min(240_000, end - Date.now()));
      try {
        assert.equal((await fixture.request('POST', `/api/chat/conversations/${conv.id}/message`, { content: proposal })).status, 200);
        const frames = await reading; assert.equal(frames.filter(frame => frame.type === 'done').length, 1);
        assert.equal(frames.some(frame => frame.type === 'error' && frame.terminal !== false), false);
        assert.equal(frames.some(frame => frame.type === 'tool_activity' && frame.isQuestion), false, 'Proposal must not require arbitrary grants');
        assert.equal(frames.filter(frame => frame.type === 'usage').length, 1);
        while (fixture.activeStreams.has(conv.id)) { budget.check(); await sleep(20); }
        await fixture.sessionFinalizers.waitForIdle();
      } finally { socket.close(); await reading; }
    });
    assert.ok(proposalOwner.readCompleted(routines.getAuthoringPath(workspaceId)), 'Native authoring contract was not read');
    assert.deepEqual(JSON.parse(await fs.readFile(manifestPath, 'utf8')), manifest);
    assert.equal((await fs.readFile(routinePath, 'utf8')).trimEnd(), instructions.trimEnd());
    const saved = await fixture.chatService.getConversation(conv.id); assert.ok(saved);
    const answer = saved.messages.filter(message => message.role === 'assistant').map(message => message.content).join('\n');
    const validated = await fixture.request('POST', `${route}/proposals/validate`, { content: answer });
    assert.equal(validated.status, 200); assert.equal(validated.body.proposals.length, 1); assert.equal(validated.body.proposals[0].manifest.state, 'proposed');
    assert.equal((await fixture.request('POST', `${route}/${routineId}/run`, {})).status, 409); assert.equal(await scheduler.tick(), 0);
    assert.equal((await fixture.request('POST', `${route}/${routineId}/install`, { state: 'enabled' })).status, 200); results.proposalReadAndInstall = true;
    assert.equal((await fixture.request('PUT', `${route}/settings`, { settings: { telegram: { enabled: true, botToken: 'fixture-token', chatId: 'fixture-destination' } } })).status, 200);
    const cursor = path.join(routines.getRoutinePersistentStateDir(workspaceId, routineId), 'cursor.json');
    await fs.mkdir(path.dirname(cursor), { recursive: true });
    await fs.writeFile(cursor, JSON.stringify({ count: 0 }), { mode: 0o600 });
    async function waitForRun(runId: string, status: 'completed' | 'failed'): Promise<RoutineRunRecord> {
      while (true) {
        budget.check(); const detail = await routines.getRoutine(workspaceId, routineId), run = detail?.runs.find(item => item.runId === runId);
        if (!routines.isRunning(workspaceId, routineId) && run && run.status !== 'running') {
          await Promise.allSettled(jobs); assert.equal(run.status, status); return run;
        }
        await sleep(100);
      }
    }
    async function start(): Promise<RoutineRunRecord> {
      const response = await fixture.request('POST', `${route}/${routineId}/run`, {}); assert.equal(response.status, 200); assert.ok(response.body.run?.runId);
      return response.body.run;
    }
    async function completed(run: RoutineRunRecord, count: number): Promise<void> {
      const expected = `count ${count}`; assert.ok(run.finalPath); assert.match(await fs.readFile(run.finalPath, 'utf8'), new RegExp(`ROUTINE_DONE_4827 ${expected}`));
      assert.match(await fs.readFile(path.join(run.outputDir, 'report.txt'), 'utf8'), new RegExp(`ROUTINE_NATIVE_4827 ${expected}`));
      assert.match(await fs.readFile(path.join(run.tmpDir, 'scratch.txt'), 'utf8'), new RegExp(`ROUTINE_TMP_4827 ${expected}`));
      assert.deepEqual(JSON.parse(await fs.readFile(cursor, 'utf8')), { count }); assert.equal(notifications.length, count);
      assert.match(notifications[count - 1], new RegExp(`ROUTINE_NOTIFY_4827 ${expected}`)); assert.ok(run.notificationSentAt);
      const input = await fs.readFile(run.inputPath, 'utf8'); assert.doesNotMatch(input, /fixture-token|fixture-destination/);
      assert.match(input, /Workspace Context: disabled/); assert.match(input, /Knowledge Base: disabled/);
      assert.ok(observations.at(-1)?.readCompleted(routinePath), 'Native execution did not read actual routine markdown');
      assert.ok(observations.at(-1)?.readCompleted(cursor), 'Native execution did not read the actual persistent cursor');
    }
    results.stage = 'manual'; const oldDir = path.join(routineDir, 'runs', 'expired-fixture'); await fs.mkdir(oldDir, { recursive: true });
    const old = new Date(now.getTime() - 2 * 86400_000); await fs.utimes(oldDir, old, old);
    const manual = await waitForRun((await start()).runId, 'completed'); await completed(manual, 1);
    assert.equal((await routines.getRoutine(workspaceId, routineId))?.runs.length, 1); results.manualFilesStateHistory = true;
    await assert.rejects(fs.stat(oldDir), { code: 'ENOENT' });
    const tree = await fixture.request('GET', `/api/chat/workspaces/${workspaceId}/explorer/tree?scope=routine-output&routineId=${routineId}&runId=${encodeURIComponent(manual.runId)}`);
    assert.equal(tree.status, 200); assert.ok(tree.body.entries.some((entry: { name: string }) => entry.name === 'report.txt'));
    await assert.rejects(fs.stat(path.join(workspace, '.agent-cockpit')), { code: 'ENOENT' }); results.explorerRetention = true;
    results.stage = 'schedule';
    assert.equal((await fixture.request('PUT', `${route}/${routineId}`, { manifest: { trigger: { type: 'schedule', intervalMinutes: 15, timezone: 'UTC' } } })).status, 200);
    assert.equal(await scheduler.tick(), 0); now = new Date(now.getTime() + 16 * 60_000); assert.equal(await scheduler.tick(), 1);
    let scheduledId: string | undefined;
    while (!scheduledId) { budget.check(); const last = (await routines.getRoutine(workspaceId, routineId))?.lastRun;
      if (last?.runId !== manual.runId) scheduledId = last?.runId; if (!scheduledId) await sleep(50); }
    const scheduled = await waitForRun(scheduledId, 'completed'); assert.equal(scheduled.source, 'scheduled'); await completed(scheduled, 2);
    assert.equal(await scheduler.tick(), 0); assert.equal((await routines.getRoutine(workspaceId, routineId))?.runs.length, 2); results.scheduledCountTwo = true;
    results.stage = 'timeout';
    const template = antigravityRoutinesTimeoutCommand('/OUTPUT_FOLDER', '/NOTIFICATION_FILE');
    const timeoutInstructions = `# Exact native minute deadline\nRead this routine, then use run_command exactly once with WaitMsBeforeAsync=120000. Use only its native CommandLine, WaitMsBeforeAsync and toolSummary fields; do not invent a Cwd field. In this literal command substitute /OUTPUT_FOLDER with the exact supplied Output folder and /NOTIFICATION_FILE with the exact supplied Notification file (preserve shell quoting):\n${template}\nKeep this foreground command active until the Cockpit deadline. Never call command_status (unreviewed ACP/exit schema), shorten/detach/background it, edit files separately, touch cursor/state, send messages, retry or produce a final response while it is active. The finished marker is forbidden before the owner deadline.\n`;
    assert.equal((await fixture.request('PUT', `${route}/${routineId}`, { manifest: { timeoutMinutes: 1, trigger: { type: 'manual' } }, routineContent: timeoutInstructions })).status, 200);
    const beforeTimeout = budget.prompts, beforeCursor = await fs.readFile(cursor), beforeJobs = jobs.length; timeoutNext = true;
    const startedAt = Date.now(), timed = await start();
    assert.equal((await fixture.request('POST', `${route}/${routineId}/run`, {})).status, 409); results.duplicateRejected = true;
    const failed = await waitForRun(timed.runId, 'failed'); const elapsed = Date.now() - startedAt;
    await timeoutWatch; assert.ok(elapsed >= 55_000 && elapsed < 100_000); assert.match(failed.errorMessage || '', /timed out/i);
    assert.equal(budget.prompts, beforeTimeout + 1); assert.equal(jobs.length, beforeJobs + 1); results.minuteTimeout = true;
    assert.equal(failed.finalPath, undefined); assert.equal(failed.notificationSentAt, undefined); assert.equal(notifications.length, 2);
    assert.equal(await fs.readFile(path.join(failed.outputDir, 'timeout-started.txt'), 'utf8'), 'TIMEOUT_STARTED_4827');
    assert.equal(await fs.readFile(path.join(path.dirname(failed.outputDir), 'notify.md'), 'utf8'), 'TIMEOUT_NOTIFY_4827');
    await assert.rejects(fs.stat(path.join(path.dirname(failed.outputDir), 'final.md')), { code: 'ENOENT' });
    await assert.rejects(fs.stat(path.join(failed.outputDir, 'timeout-finished.txt')), { code: 'ENOENT' }); results.timeoutPartialNoFinalNotify = true;
    assert.deepEqual(await fs.readFile(cursor), beforeCursor); results.timeoutCursorUnchanged = true;
    await Promise.allSettled(jobs); await native.shutdown(); assert.equal(routines.isRunning(workspaceId, routineId), false); results.timeoutPromiseDrained = true;
    assert.ok(timeoutObserved.length > 1); assert.equal(results.timeoutExecutingNearDeadline, true);
    assertAntigravityRoutinesOwnersGone(timeoutObserved, await inspect([...new Set(timeoutObserved.map(item => item.pid))])); results.timeoutOwnersGone = true;
    results.stage = 'fresh'; now = new Date(now.getTime() + 60_000);
    assert.equal((await fixture.request('PUT', `${route}/${routineId}`, { manifest: { timeoutMinutes: 2 }, routineContent: instructions })).status, 200);
    const fresh = await waitForRun((await start()).runId, 'completed'); await completed(fresh, 3);
    assert.equal((await routines.getRoutine(workspaceId, routineId))?.runs.length, 4); results.freshRoutineCountThree = true; results.notificationStubOnly = true;
    results.stage = 'disabled'; const beforeDisable = budget.prompts, preserved = await fs.readFile(cursor);
    assert.equal((await fixture.request('PUT', `${route}/enabled`, { enabled: false })).status, 200);
    assert.equal((await fixture.request('GET', route)).body.routines.length, 0); assert.equal(await scheduler.tick(), 0);
    assert.equal((await fixture.request('POST', `${route}/${routineId}/run`, {})).status, 403); assert.equal(budget.prompts, beforeDisable);
    assert.doesNotMatch(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8'), /AGENT_COCKPIT_ROUTINES_START/);
    assert.deepEqual(await fs.readFile(cursor), preserved); assert.equal(notifications.length, 3); results.disabledPreservesData = true;
    assert.ok(receiptKeys.every(key => results[key])); assert.equal(results.calls, 4); assert.equal(budget.prompts, 5); assert.equal(ids.size, 6); results.passed = true;
  } catch (error) { failure ??= error; results.passed = false; }
  finally {
    clearTimeout(timer); if (results.passed) results.stage = 'cleanup';
    try {
      await cleanupAntigravityRoutinesProbe(async () => {
        for (const stream of app?.activeStreams.values() || []) stream.abort();
        await adapter?.shutdown(); await Promise.allSettled(jobs); await Promise.allSettled(watches); await Promise.all(captures);
        if (app) { app.wsShutdown(); await app.chatShutdown(); await app.sessionFinalizers.waitForIdle(); await app.chatService.closeKbVectorStores(); app.chatService.closeKbDatabases();
          await new Promise<void>((resolve, reject) => app!.server.close(error => error ? reject(error) : resolve())); }
      }, async () => {
        assert.equal(cleanupFailed, false, 'Earlier cleanup failed; retain private scratch');
        if (inspect && owners.length) assertAntigravityRoutinesOwnersGone(owners, await inspect(owners.map(item => item.pid)));
      }, async check => {
        if (results.passed) { check(); if (app) await fs.rm(app.tmpDir, { recursive: true, force: true }); check(); await fs.rm(workspace, { recursive: true, force: true }); }
        await releaseLock?.(check);
      }); results.cleanupVerified = true; if (results.passed) results.stage = 'complete';
    } catch (error) { results.passed = false; failure ??= error; app?.wsShutdown(); app?.server.close(); }
    restore?.(); if (previousTmp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previousTmp;
    results.prompts = budget.prompts; results.nativeSessions = ids.size;
    if (!results.passed) {
      await fs.writeFile(path.join(root, 'private-native.jsonl'), budget.frames.map(frame => JSON.stringify(frame)).join('\n'), { mode: 0o600 });
      await fs.writeFile(path.join(root, 'private-failure.log'), failure instanceof Error ? (failure.stack || failure.message).slice(0, 64 * 1024) : 'Unknown failure', { mode: 0o600 });
    }
    const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }).stdout.trim();
    await fs.writeFile(path.join(root, 'compatibility-report.json'), JSON.stringify(antigravityRoutinesReport(results, helperHash, revision), null, 2), { mode: 0o600 });
    process.stdout.write(`${results.passed ? 'PASS' : 'FAIL'} Antigravity Routine probe: ${root}/compatibility-report.json\n`);
    if (!results.cleanupVerified) process.stderr.write('Cleanup unproved; retain private scratch and do not admit replacement work.\n');
    if (!results.passed) process.exitCode = 1;
  }
}
if (require.main === module) void main().catch(() => { process.stderr.write('Antigravity Routine probe preflight/report failed.\n'); process.exitCode = 1; });
