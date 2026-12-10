import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, ModelOption } from '../src/types';
import {
  ANTIGRAVITY_CONTEXT_CAPTURE_BYTES, ANTIGRAVITY_CONTEXT_MAX_PROMPTS, ANTIGRAVITY_CONTEXT_SHA256, ANTIGRAVITY_CONTEXT_TOTAL_MS,
  AntigravityContextBudget, AntigravityContextObservation, antigravityContextBounded, antigravityContextOwners,
  antigravityContextReport, antigravityContextResults, assertAntigravityContextOwnersGone, cleanupAntigravityContextProbe,
  selectAntigravityContextModel, validateAntigravityContextBuild, validateAntigravityContextProbe, type AntigravityContextResults,
} from '../scripts/probe-antigravity-context';

const helper = 'a'.repeat(64), revision = 'b'.repeat(40);
function complete(): AntigravityContextResults {
  const results = antigravityContextResults();
  for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean') {
    (results as unknown as Record<string, unknown>)[key] = true;
  }
  return { ...results, stage: 'complete', calls: 6, prompts: 6, nativeSessions: 7 };
}
const identity = (pid: number, started = `${pid}000`): AntigravityProcessIdentity => ({
  pid, started, startMicros: started, parent: 1, group: pid, uid: 501, realUid: 501, zombie: false, marked: false,
});
const config = (effort = 'low') => [
  { id: 'model', currentValue: 'native-model' }, { id: 'thought_level', currentValue: effort },
];
function open(owner: AntigravityContextObservation, effort = 'low'): void {
  owner.outgoing('initialize', {}, 101); owner.outgoing('session/new', {}, 101);
  owner.response('session/new', { sessionId: 'PRIVATE_SESSION', configOptions: config(effort) });
}
const prompt = (owner: AntigravityContextObservation, text = 'Unchanged service prompt') => owner.outgoing('session/prompt', {
  sessionId: 'PRIVATE_SESSION', prompt: [{ type: 'text', text }],
}, 101);
const tool = (name: string, target: string, extra: Record<string, unknown> = {}): AntigravityRpcMessage => ({
  jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'PRIVATE_SESSION', update: {
    sessionUpdate: 'tool_call', toolCallId: name + target, name, status: 'in_progress', rawInput: { Path: target }, ...extra,
  } },
});

describe('Context native preflight, exact receipts and private reports', () => {
  test('requires explicit opt-in, Node 26, native macOS arm64 and no updater test mode', () => {
    const env = { ANTIGRAVITY_CONTEXT_PROBE: '1' };
    expect(() => validateAntigravityContextProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const args of [
      [{}, 'darwin', 'arm64', 'v26.0.0'], [env, 'linux', 'arm64', 'v26.0.0'],
      [env, 'darwin', 'x64', 'v26.0.0'], [env, 'darwin', 'arm64', 'v22.22.3'],
      [{ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0'],
    ] as const) expect(() => validateAntigravityContextProbe(args[0], args[1], args[2], args[3])).toThrow();
  });
  test('build gate pins installed reviewed executable and prebuilt helper hash', () => {
    expect(() => validateAntigravityContextBuild(ANTIGRAVITY_CONTEXT_SHA256, helper)).not.toThrow();
    expect(() => validateAntigravityContextBuild('c'.repeat(64), helper)).toThrow();
    expect(() => validateAntigravityContextBuild(ANTIGRAVITY_CONTEXT_SHA256, 'PRIVATE_PATH')).toThrow();
  });
  test('uses native default and supported low/high only, never fabricated model or effort', () => {
    const model: ModelOption = { id: 'native', label: 'Native', family: 'antigravity', default: true, supportedEffortLevels: ['low', 'high'] };
    expect(selectAntigravityContextModel([model])).toEqual({ model: 'native', effort: 'low', overrideEffort: 'high' });
    expect(selectAntigravityContextModel([{ ...model, default: false }], 'native')).toEqual({ model: 'native', effort: 'low', overrideEffort: 'high' });
    expect(() => selectAntigravityContextModel([model], 'absent-model')).toThrow();
    expect(selectAntigravityContextModel([{ ...model, default: false, supportedEffortLevels: undefined }], 'native'))
      .toEqual({ model: 'native', effort: 'low', overrideEffort: 'high' });
    expect(selectAntigravityContextModel([{ ...model, supportedEffortLevels: ['low'] }])).toEqual({ model: 'native', effort: 'low', overrideEffort: 'low' });
    const unsupported: ModelOption[][] = [[], [{ ...model, default: false }], [{ ...model, supportedEffortLevels: ['high'] }]];
    for (const models of unsupported) {
      expect(() => selectAntigravityContextModel(models)).toThrow();
    }
  });
  test('allowlisted report strips native IDs, prose, usage, paths, tokens and exceptions', () => {
    const results = Object.assign(complete(), { sessionId: 'PRIVATE_ID', prose: 'PRIVATE_PROSE', usage: 'PRIVATE_USAGE',
      path: 'PRIVATE_PATH', failure: 'PRIVATE_STACK', token: 'PRIVATE_TOKEN' });
    const report = antigravityContextReport(results, helper, revision);
    expect(JSON.stringify(report)).not.toContain('PRIVATE_');
    expect(report).toMatchObject({ passed: true, scope: 'A36-workspace-context', cliVersion: '1.5.9', helperSha256: helper, revision,
      promptLimit: 8, aggregateDeadlineMs: 600_000, captureLimitBytes: 4 * 1024 * 1024, realAdapter: true, sharedTerminalAuth: true,
      promptRetried: false, executingToolInterruptionCertified: false, browserCertified: false, mediaCertified: false,
      restrictedMemoryCertified: false, accountIsolationCertified: false, escapedChildContainmentCertified: false,
      publicPolicyCertified: false, otherPlatformsCertified: false });
  });
  test('every outcome, exact native counts and awaited cleanup gate successful evidence', () => {
    const results = complete();
    for (const key of Object.keys(results)) if (typeof results[key as keyof typeof results] === 'boolean' && !['passed', 'overrideHigh'].includes(key)) {
      expect(() => antigravityContextReport({ ...results, [key]: false }, helper, revision)).toThrow();
    }
    for (const change of [{ stage: 'cancel' as const }, { calls: 5 }, { prompts: 9 }, { nativeSessions: 6 }]) {
      expect(() => antigravityContextReport({ ...results, ...change }, helper, revision)).toThrow();
    }
    expect(() => antigravityContextReport(results, undefined, revision)).toThrow();
    expect(() => antigravityContextReport(results, helper, undefined)).toThrow();
    expect(antigravityContextReport(antigravityContextResults(), 'PRIVATE_HASH', 'PRIVATE_REVISION')).toMatchObject({ passed: false, helperSha256: null, revision: null, prompts: 0 });
    expect(() => antigravityContextReport({ ...results, overrideHigh: false }, helper, revision)).not.toThrow();
  });
});

describe('pre-dispatch budgets and capture bounds', () => {
  test('admits at most eight prompts before dispatch; expiry does not consume a prompt', () => {
    const budget = new AntigravityContextBudget(100);
    for (let index = 0; index < ANTIGRAVITY_CONTEXT_MAX_PROMPTS; index++) budget.prompt(99);
    expect(() => budget.prompt(99)).toThrow(); expect(budget.prompts).toBe(8);
    const expired = new AntigravityContextBudget(100); expect(() => expired.prompt(100)).toThrow(); expect(expired.prompts).toBe(0);
    expect(ANTIGRAVITY_CONTEXT_TOTAL_MS).toBe(600_000);
  });
  test('bounds encoded private frames to four MiB and never retains an overflow frame', () => {
    const budget = new AntigravityContextBudget(); const exact = 'x'.repeat(ANTIGRAVITY_CONTEXT_CAPTURE_BYTES - 3);
    budget.capture(exact); expect(() => budget.capture('extra')).toThrow(); expect(budget.frames).toEqual([exact]);
    const overflow = new AntigravityContextBudget(); expect(() => overflow.capture('x'.repeat(ANTIGRAVITY_CONTEXT_CAPTURE_BYTES))).toThrow();
    expect(overflow.frames).toEqual([]);
  });
  test('bounded awaits reject hung observations without claiming cleanup', async () => {
    await expect(antigravityContextBounded(Promise.resolve('ready'), 1000)).resolves.toBe('ready');
    await expect(antigravityContextBounded(new Promise(() => {}), 1)).rejects.toThrow('retain private scratch');
  });
});

describe('passive owner and synchronous native tool scopes', () => {
  let root: string, cwd: string, context: string, source: string, memory: string;
  const selection = { model: 'native-model', effort: 'low' };
  const observer = (kind: AntigravityContextObservation['kind'] = 'context', ids = new Set<string>()) => new AntigravityContextObservation(
    kind, kind === 'metadata' ? [] : ['Unchanged service prompt'], ids, { root, cwd, context, reads: new Set([source, memory]) }, selection);
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ag-context-guard-'))); cwd = path.join(root, 'workspace');
    context = path.join(root, 'data/context'); source = path.join(root, 'data/session.json'); memory = path.join(root, 'data/memory/notes/accepted.md');
    await fs.mkdir(cwd); await fs.mkdir(context, { recursive: true }); await fs.mkdir(path.dirname(memory), { recursive: true });
    await fs.writeFile(source, '{"messages":[{"role":"user","content":"Synthetic source"}]}'); await fs.writeFile(memory, 'Synthetic active note');
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  test('metadata is inference-free and unchanged service prompts cannot replay', () => {
    const metadata = observer('metadata'); open(metadata); metadata.accepted(); expect(() => prompt(metadata)).toThrow();
    expect(() => metadata.incoming(tool('read_file', source))).toThrow();
    const owner = observer(); open(owner); prompt(owner); owner.accepted(); expect(() => prompt(owner)).toThrow();
    const changed = observer(); open(changed); expect(() => prompt(changed, 'Rewritten')).toThrow();
  });
  test('exact native configuration, process and session identity must match before dispatch', () => {
    const wrong = observer(); open(wrong, 'high'); expect(() => prompt(wrong)).toThrow();
    const owner = observer(); open(owner); expect(() => owner.outgoing('session/set_config_option', {}, 102)).toThrow();
    expect(() => owner.outgoing('session/load', {}, 101)).toThrow(); expect(() => owner.outgoing('session/new', {}, 101)).toThrow();
    const ids = new Set<string>(); open(observer('context', ids)); expect(() => open(observer('context', ids))).toThrow();
    const media = observer(); open(media); expect(() => media.outgoing('session/prompt', { sessionId: 'PRIVATE_SESSION', prompt: [{ type: 'image', data: 'PRIVATE' }] }, 101)).toThrow();
  });
  test('only listed synthetic reads and context markdown edits are permitted', () => {
    const owner = observer(); open(owner); prompt(owner);
    expect(() => owner.incoming(tool('read_file', source))).not.toThrow();
    expect(() => owner.incoming(tool('read_file', memory))).not.toThrow();
    const output = path.join(context, 'project.md'); expect(() => owner.incoming(tool('write_file', output))).not.toThrow();
    expect(() => owner.incoming(tool('replace_in_file', output))).not.toThrow();
    owner.incoming(tool('read_file', source, { status: 'completed' })); expect(owner.readCompleted(source)).toBe(true);
    expect(owner.readCompleted(memory)).toBe(false);
    for (const name of ['write_file', 'replace_in_file']) {
      for (const target of [memory, source, path.join(root, 'data/references/exact.md'), path.join(root, 'data/assets/palette.csv'), path.join(context, 'executable.sh')]) {
        expect(() => owner.incoming(tool(name, target))).toThrow();
      }
    }
  });
  test('unknown tools, external paths and run_command reject before a permission can be granted', () => {
    const owner = observer(); open(owner); prompt(owner);
    for (const name of ['fetch', 'apply_patch', 'run_command', 'delete_file', 'mcp_external_search']) {
      expect(() => owner.incoming(tool(name, source, { rawInput: { Path: source, CommandLine: '/bin/cat /etc/passwd' } }))).toThrow();
    }
    for (const target of ['/etc/passwd', '../../../etc/passwd', path.join(root, 'unlisted.md'), path.join(root + '-other', 'entry.md')]) {
      expect(() => owner.incoming(tool('read_file', target))).toThrow();
    }
    expect(() => owner.incoming(tool('read_file', source, { rawInput: { path: source } }))).toThrow();
    expect(() => owner.incoming({ jsonrpc: '2.0', id: 1, method: 'unknown/callback', params: {} })).toThrow();
    expect(() => owner.incoming({ jsonrpc: '2.0', id: 1, method: 'session/request_permission', params: { sessionId: 'PRIVATE_SESSION',
      toolCall: { toolCallId: 'PRIVATE_TOOL', name: 'run_command', rawInput: { CommandLine: 'ls' } } } })).toThrow();
  });
  test('symlink components cannot redirect permitted reads or new markdown writes', async () => {
    const link = path.join(context, 'linked'); await fs.symlink('/etc', link);
    const owner = observer(); open(owner); prompt(owner);
    expect(() => owner.incoming(tool('read_file', path.join(link, 'passwd')))).toThrow();
    expect(() => owner.incoming(tool('write_file', path.join(link, 'new.md')))).toThrow();
    const nested = path.join(context, 'nested.md'); await fs.symlink(source, nested);
    expect(() => owner.incoming(tool('write_file', nested))).toThrow();
  });
  test('diff location mismatch and different frame owner fail closed', () => {
    const owner = observer(); open(owner); prompt(owner);
    expect(() => owner.incoming(tool('write_file', path.join(context, 'project.md'), { locations: [{ path: memory }] }))).toThrow();
    expect(() => owner.incoming({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'replacement', update: {} } })).toThrow();
    owner.invalid = true; expect(() => owner.accepted()).toThrow();
  });
});

describe('Stop drain receipts and pre-delete deadline ordering', () => {
  test('observes root and descendants, never unrelated or zombie owners', () => {
    const root = identity(101), child = { ...identity(102), parent: 101 }, grandchild = { ...identity(103), parent: 102 };
    expect(antigravityContextOwners([root, child, grandchild, identity(201), { ...identity(104), parent: 103, zombie: true }], 101)).toEqual([root, child, grandchild]);
    expect(() => antigravityContextOwners([], 101)).toThrow();
  });
  test('stopped is live; PID reuse with a different start is not the cancelled owner', () => {
    expect(() => assertAntigravityContextOwnersGone([], [])).toThrow();
    expect(() => assertAntigravityContextOwnersGone([identity(101)], [{ ...identity(101), stopped: true }])).toThrow();
    expect(() => assertAntigravityContextOwnersGone([identity(101)], [identity(101, 'replacement')])).not.toThrow();
    expect(() => assertAntigravityContextOwnersGone([identity(101)], [])).not.toThrow();
  });
  test('awaits actual processing/adapter drain before receipt checks and deletion', async () => {
    const order: string[] = []; let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const cleanup = cleanupAntigravityContextProbe(async () => { order.push('stop-ack'); await pending; order.push('processing-drained'); },
      async () => { order.push('owners-gone'); }, async check => { check(); order.push('delete'); });
    expect(order).toEqual(['stop-ack']); release(); await cleanup;
    expect(order).toEqual(['stop-ack', 'processing-drained', 'owners-gone', 'delete']);
  });
  test.each(['drain', 'receipts'])('failed %s retains scratch without deletion', async phase => {
    const receipts = jest.fn(async () => { if (phase === 'receipts') throw new Error('Unproved'); }); const remove = jest.fn();
    await expect(cleanupAntigravityContextProbe(async () => { if (phase === 'drain') throw new Error('Unproved'); }, receipts, remove)).rejects.toThrow('Unproved');
    expect(remove).not.toHaveBeenCalled(); if (phase === 'drain') expect(receipts).not.toHaveBeenCalled();
  });
  test('deadline is checked after drain and immediately before deletion, including a late async receipt', async () => {
    let now = 0; const remove = jest.fn();
    await expect(cleanupAntigravityContextProbe(async () => {}, async () => { now = 30_000; }, remove, () => now)).rejects.toThrow('retain private scratch');
    expect(remove).not.toHaveBeenCalled();
    now = 0; const lateRemove = jest.fn(async check => { now = 30_001; check(); });
    await expect(cleanupAntigravityContextProbe(async () => {}, async () => {}, lateRemove, () => now)).rejects.toThrow('retain private scratch');
  });
});
