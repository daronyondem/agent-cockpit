import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import type { AntigravityProcessIdentity, AntigravityRpcMessage, ModelOption } from '../src/types';
import {
  ANTIGRAVITY_ROUTINES_CAPTURE_BYTES, ANTIGRAVITY_ROUTINES_MAX_PROMPTS, ANTIGRAVITY_ROUTINES_SHA256,
  AntigravityRoutinesBudget, AntigravityRoutinesObservation, antigravityRoutinesBounded,
  antigravityRoutinesOwners, assertAntigravityRoutinesOwnersGone, antigravityRoutinesResults,
  antigravityRoutinesReport, antigravityRoutinesTimeoutCommand, cleanupAntigravityRoutinesProbe,
  acquireAntigravityRoutinesLock,
  assertAntigravityRoutineExecutingSleep,
  selectAntigravityRoutinesModel, validateAntigravityRoutinesBuild, validateAntigravityRoutinesProbe,
} from '../scripts/probe-antigravity-routines';

const helper = 'a'.repeat(64), revision = 'b'.repeat(40);
function complete() {
  const results = antigravityRoutinesResults();
  for (const key of Object.keys(results)) if (typeof (results as unknown as Record<string, unknown>)[key] === 'boolean') {
    (results as unknown as Record<string, unknown>)[key] = key !== 'commandStatusGap';
  }
  return { ...results, stage: 'complete' as const, calls: 4, prompts: 5, nativeSessions: 6 };
}
const identity = (pid: number, started = String(pid)): AntigravityProcessIdentity => ({
  pid, started, startMicros: started, parent: 1, group: pid, uid: 501, realUid: 501, zombie: false, marked: false,
});

describe('Antigravity Routine native gates, budgets and honest reports', () => {
  test('requires opt-in, reviewed platform/runtime and no updater mode', () => {
    const env = { ANTIGRAVITY_ROUTINES_PROBE: '1' };
    expect(() => validateAntigravityRoutinesProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const args of [[{}, 'darwin', 'arm64', 'v26.0.0'], [env, 'linux', 'arm64', 'v26.0.0'],
      [env, 'darwin', 'x64', 'v26.0.0'], [env, 'darwin', 'arm64', 'v22.0.0'],
      [{ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0']] as const) {
      expect(() => validateAntigravityRoutinesProbe(args[0], args[1], args[2], args[3])).toThrow();
    }
    expect(() => validateAntigravityRoutinesBuild(ANTIGRAVITY_ROUTINES_SHA256, helper)).not.toThrow();
    expect(() => validateAntigravityRoutinesBuild('c'.repeat(64), helper)).toThrow();
    expect(() => validateAntigravityRoutinesBuild(ANTIGRAVITY_ROUTINES_SHA256, 'private')).toThrow();
  });
  test('selection is the actual native default Gemini/high, not a guessed model', () => {
    const model: ModelOption = { id: 'native', label: 'Gemini fixture', family: 'antigravity', default: true, supportedEffortLevels: ['high'] };
    expect(selectAntigravityRoutinesModel([model])).toEqual({ model: 'native', effort: 'high' });
    for (const rows of [[], [{ ...model, default: false }], [{ ...model, label: 'Other' }],
      [{ ...model, supportedEffortLevels: ['low'] }], [model, model]] as ModelOption[][]) {
      expect(() => selectAntigravityRoutinesModel(rows)).toThrow();
    }
  });
  test('successful reports require every receipt, exact counts, cleanup and no status-schema gap', () => {
    const results = complete();
    expect(antigravityRoutinesReport(results, helper, revision)).toMatchObject({ passed: true, scope: 'A37-workspace-routines',
      prompts: 5, calls: 4, nativeSessions: 6, promptLimit: 8, aggregateDeadlineMs: 600_000, outreachStubbed: true,
      promptRetried: false, browserCertified: false, restrictedMemoryCertified: false, escapedChildContainmentCertified: false });
    for (const [key, value] of Object.entries(results)) if (value === true && key !== 'passed') {
      expect(() => antigravityRoutinesReport({ ...results, [key]: false }, helper, revision)).toThrow();
    }
    for (const change of [{ calls: 3 }, { prompts: 8 }, { nativeSessions: 5 }, { stage: 'timeout' as const }, { commandStatusGap: true }]) {
      expect(() => antigravityRoutinesReport({ ...results, ...change }, helper, revision)).toThrow();
    }
    expect(() => antigravityRoutinesReport(results, undefined, revision)).toThrow();
  });
  test('projection strips native IDs, private prose, paths, tokens and errors', () => {
    const results = Object.assign(complete(), { token: 'PRIVATE_TOKEN', failure: 'PRIVATE_STACK', sessionId: 'PRIVATE_SESSION', path: 'PRIVATE_PATH' });
    expect(JSON.stringify(antigravityRoutinesReport(results, helper, revision))).not.toContain('PRIVATE_');
    expect(antigravityRoutinesReport(antigravityRoutinesResults(), 'PRIVATE_HASH', 'PRIVATE_REVISION')).toMatchObject({
      passed: false, helperSha256: null, revision: null, executingToolTimeoutCertified: false,
    });
    const failed = Object.assign(antigravityRoutinesResults(), { stage: 'PRIVATE_STAGE', env: 'PRIVATE_ENV', prose: 'PRIVATE_TEXT' });
    expect(JSON.stringify(antigravityRoutinesReport(failed))).not.toContain('PRIVATE_');
  });
  test('dispatch budget stops before ninth prompt or expiry and capture overflow is not retained', () => {
    const budget = new AntigravityRoutinesBudget(100);
    for (let index = 0; index < ANTIGRAVITY_ROUTINES_MAX_PROMPTS; index++) budget.prompt(99);
    expect(() => budget.prompt(99)).toThrow(); expect(budget.prompts).toBe(8);
    const expired = new AntigravityRoutinesBudget(100); expect(() => expired.prompt(100)).toThrow(); expect(expired.prompts).toBe(0);
    const capture = new AntigravityRoutinesBudget(); capture.capture('x'.repeat(ANTIGRAVITY_ROUTINES_CAPTURE_BYTES - 3));
    expect(() => capture.capture('overflow')).toThrow(); expect(capture.frames).toHaveLength(1);
  });
  test('timeout command quotes spaced/metacharacter paths and never backgrounds the hold', () => {
    const command = antigravityRoutinesTimeoutCommand('/tmp/private fixture/it\'s;output', '/tmp/private fixture/notify.md');
    expect(command).toContain('/bin/sleep 120'); expect(command).toContain('TIMEOUT_FINISHED_4827');
    expect(command).toContain("'\\''"); expect(command).not.toContain('&');
    expect(() => antigravityRoutinesTimeoutCommand('relative', '/tmp/notify')).toThrow();
    expect(() => antigravityRoutinesTimeoutCommand('/tmp/\noutput', '/tmp/notify')).toThrow();
  });
});

describe('Routine synchronous native owner and file scope', () => {
  let root: string, cwd: string, source: string, output: string;
  const selection = { model: 'native-model', effort: 'high' };
  const owner = (kind: 'metadata' | 'run' | 'timeout' = 'run', command?: string) => new AntigravityRoutinesObservation(kind,
    kind === 'metadata' ? [] : ['Original prompt'], new Set(), { root, cwd, reads: new Set([source]), writes: new Set([output]), command,
      commandFiles: [path.join(root, 'timeout-started.txt'), path.join(root, 'notify.md'), path.join(root, 'timeout-finished.txt')] }, selection);
  function open(observation: AntigravityRoutinesObservation) {
    observation.outgoing('initialize', {}, 101); observation.outgoing('session/new', { cwd, mcpServers: [] }, 101);
    observation.response('session/new', { sessionId: 'PRIVATE_SESSION', configOptions: [
      { id: 'model', currentValue: selection.model }, { id: 'thought_level', currentValue: selection.effort }, { id: 'mode', currentValue: 'default' },
    ] });
  }
  const prompt = (observation: AntigravityRoutinesObservation, text = 'Original prompt') => observation.outgoing('session/prompt', {
    sessionId: 'PRIVATE_SESSION', prompt: [{ type: 'text', text }],
  }, 101);
  const tool = (name: string, input: Record<string, unknown>, extra: Record<string, unknown> = {}): AntigravityRpcMessage => ({
    jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'PRIVATE_SESSION', update: {
      sessionUpdate: 'tool_call', toolCallId: `${name}-${JSON.stringify(input)}`, name, status: 'in_progress', rawInput: input, ...extra,
    } },
  });
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ag-routine-guard-'))); cwd = path.join(root, 'workspace');
    source = path.join(root, 'routine.md'); output = path.join(root, 'output.txt'); await fs.mkdir(cwd); await fs.writeFile(source, 'Synthetic routine');
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });
  test('metadata stays inference/tool free and prompts cannot replay/change owner/configuration', () => {
    const metadata = owner('metadata'); open(metadata); metadata.accepted(); expect(() => prompt(metadata)).toThrow();
    expect(() => metadata.incoming(tool('read_file', { Path: source }))).toThrow();
    const observation = owner(); open(observation); expect(() => prompt(observation, 'Rewritten')).toThrow(); prompt(observation);
    expect(() => prompt(observation)).toThrow(); expect(() => observation.outgoing('session/load', {}, 101)).toThrow();
    expect(() => observation.outgoing('initialize', {}, 102)).toThrow(); observation.accepted();
  });
  test('only exact listed reads/writes are admitted; lifecycle metadata/state is not a writable scope', () => {
    const observation = owner(); open(observation); prompt(observation);
    observation.incoming(tool('read_file', { Path: source }, { status: 'completed' })); expect(observation.readCompleted(source)).toBe(true);
    observation.incoming(tool('write_file', { Path: output, Content: 'Synthetic report', Overwrite: true }));
    for (const target of [source, path.join(root, 'state.json'), '/etc/passwd', path.join(root + '-other', 'output.txt')]) {
      expect(() => observation.incoming(tool('write_file', { Path: target, Content: 'bad', Overwrite: true }))).toThrow();
    }
    expect(() => observation.incoming(tool('mcp_external', { Path: source }))).toThrow();
    expect(() => observation.incoming(tool('read_file', { path: source }))).toThrow();
  });
  test('symlinks and mismatched diff paths reject before grant', async () => {
    const observation = owner(); open(observation); prompt(observation);
    await fs.symlink(source, output);
    expect(() => observation.incoming(tool('write_file', { Path: output, Content: 'bad', Overwrite: true }))).toThrow();
    await fs.unlink(output);
    expect(() => observation.incoming(tool('write_file', { Path: output, Content: 'bad', Overwrite: true }, { content: [{ type: 'diff', path: source }] }))).toThrow();
  });
  test('omitted native Overwrite is allowed for new fixture files but not existing state', async () => {
    const observation = owner(); open(observation); prompt(observation);
    const start = tool('write_file', { Path: output, Content: 'new' }); observation.incoming(start);
    await fs.writeFile(output, 'new');
    observation.incoming({ ...start, params: { sessionId: 'PRIVATE_SESSION', update: {
      ...(start.params!.update as Record<string, unknown>), sessionUpdate: 'tool_call_update', status: 'completed',
    } } });
    const existing = owner(); open(existing); prompt(existing);
    expect(() => existing.incoming(tool('write_file', { Path: output, Content: 'replacement' }))).toThrow();
  });
  test('timeout admits only one exact fixed command and leaves unreviewed async status as a gap', () => {
    const command = antigravityRoutinesTimeoutCommand(root, path.join(root, 'notify.md')), observation = owner('timeout', command);
    open(observation); prompt(observation);
    observation.incoming(tool('run_command', { CommandLine: command, WaitMsBeforeAsync: 120000, toolSummary: 'Hold synthetic deadline' }));
    expect(() => observation.incoming(tool('run_command', { CommandLine: 'ls', WaitMsBeforeAsync: 120000 }))).toThrow();
    expect(() => observation.incoming(tool('command_status', { CommandId: 'private' }))).toThrow(); expect(observation.commandStatusGap).toBe(true);
    const ordinary = owner(); open(ordinary); prompt(ordinary);
    expect(() => ordinary.incoming(tool('run_command', { CommandLine: command, WaitMsBeforeAsync: 120000 }))).toThrow();
    const asyncOwner = owner('timeout', command); open(asyncOwner); prompt(asyncOwner);
    expect(() => asyncOwner.incoming(tool('run_command', { CommandLine: command, WaitMsBeforeAsync: 120000 },
      { status: 'completed', rawOutput: { command_id: 'native-async' } }))).toThrow(); expect(asyncOwner.commandStatusGap).toBe(true);
  });
  test('unknown updates, alias schemas, changed modes and unlisted input keys fail closed', () => {
    const observation = owner(); open(observation); prompt(observation);
    for (const update of [{ sessionUpdate: 'unknown' }, { sessionUpdate: 'current_mode_update', currentModeId: 'plan' },
      { sessionUpdate: 'tool_call', status: 'pending' }]) {
      expect(() => observation.incoming({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'PRIVATE_SESSION', update } })).toThrow();
    }
    expect(() => observation.incoming(tool('write_file', { Path: output, Content: 'bad', Overwrite: true, external: true }))).toThrow();
    const supported = tool('write_file', { Path: output, Content: 'good', Overwrite: true }); observation.incoming(supported);
    expect(() => observation.incoming(tool('write_file', { Path: output, Content: 'changed', Overwrite: true },
      { toolCallId: (supported.params!.update as Record<string, unknown>).toolCallId }))).toThrow();
  });

  test('proposal file content must remain the exact proposed manifest, not a lifecycle change', () => {
    const manifest = { schemaVersion: 1 as const, kind: 'agent-cockpit.routine' as const, id: 'fixture-radar', title: 'Fixture Radar',
      routineFile: 'routine.md', state: 'proposed' as const, trigger: { type: 'manual' as const } };
    const manifestPath = path.join(root, 'manifest.json');
    const observation = new AntigravityRoutinesObservation('proposal', ['Original prompt'], new Set(), {
      root, cwd, reads: new Set([source]), writes: new Set([manifestPath]), manifest: manifestPath, expectedManifest: manifest,
    }, selection);
    open(observation); prompt(observation);
    observation.incoming(tool('write_file', { Path: manifestPath, Content: JSON.stringify(manifest), Overwrite: true }));
    expect(() => observation.incoming(tool('write_file', { Path: manifestPath,
      Content: JSON.stringify({ ...manifest, state: 'enabled' }), Overwrite: true }))).toThrow();
    expect(() => observation.incoming(tool('replace_in_file', { Path: manifestPath, OldText: 'proposed', NewText: 'enabled' }))).toThrow();
  });

  test('permission callbacks require observed pending identity and unchanged literal input', () => {
    const command = antigravityRoutinesTimeoutCommand(root, path.join(root, 'notify.md')), observation = owner('timeout', command);
    open(observation); prompt(observation);
    const frame = tool('run_command', { CommandLine: command, WaitMsBeforeAsync: 120000 }, { status: 'pending' });
    const update = frame.params!.update as Record<string, unknown>;
    observation.incoming(frame);
    const callback: AntigravityRpcMessage = { jsonrpc: '2.0', id: 'permission-1', method: 'session/request_permission',
      params: { sessionId: 'PRIVATE_SESSION', toolCall: update } };
    observation.incoming(callback);
    expect(() => observation.incoming(callback)).toThrow();
    expect(() => observation.incoming({ ...callback, id: 'permission-2', params: {
      sessionId: 'PRIVATE_SESSION', toolCall: { ...update, rawInput: { CommandLine: 'ls', WaitMsBeforeAsync: 120000 } },
    } })).toThrow();
  });
});

describe('Routine native drain and scratch retention', () => {
  test('executing timeout requires a bracketed live sleep identity within the final deadline second', () => {
    const child = { ...identity(102), parent: 101, stopped: false };
    expect(() => assertAntigravityRoutineExecutingSleep([child], [child], '/bin/sleep\n', 101, 59_250, true)).not.toThrow();
    for (const [elapsed, pending, command] of [[100, true, '/bin/sleep'], [60_000, true, '/bin/sleep'],
      [59_100, false, '/bin/sleep'], [59_100, true, '/usr/bin/security']] as const) {
      expect(() => assertAntigravityRoutineExecutingSleep([child], [child], command, 101, elapsed, pending)).toThrow();
    }
    for (const current of [[], [{ ...child, stopped: true }], [{ ...child, started: 'reused' }], [{ ...child, uid: 502 }]]) {
      expect(() => assertAntigravityRoutineExecutingSleep([child], current, '/bin/sleep', 101, 59_250, true)).toThrow();
    }
    expect(() => assertAntigravityRoutineExecutingSleep([{ ...child, stopped: true }], [child], '/bin/sleep', 101, 59_250, true)).toThrow();
  });
  test('probe lock prevents a second runner and checks identity before release', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-routine-lock-')), lock = path.join(root, 'lock');
    try {
      const release = await acquireAntigravityRoutinesLock(lock, root);
      await expect(acquireAntigravityRoutinesLock(lock, root)).rejects.toMatchObject({ code: 'EEXIST' });
      const owner = JSON.parse(await fs.readFile(path.join(lock, 'owner.json'), 'utf8'));
      await fs.writeFile(path.join(lock, 'owner.json'), JSON.stringify({ ...owner, token: 'changed' }));
      await expect(release(() => {})).rejects.toThrow(); expect((await fs.stat(lock)).isDirectory()).toBe(true);
      await fs.writeFile(path.join(lock, 'owner.json'), JSON.stringify(owner)); await release(() => {});
      await expect(fs.stat(lock)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  test('descendant receipts exclude unrelated owners and stopped owners remain live', () => {
    const root = identity(101), child = { ...identity(102), parent: 101 };
    expect(antigravityRoutinesOwners([root, child, identity(201)], 101)).toEqual([root, child]);
    expect(() => assertAntigravityRoutinesOwnersGone([root], [{ ...root, stopped: true }])).toThrow();
    expect(() => assertAntigravityRoutinesOwnersGone([root], [identity(101, 'new-start')])).not.toThrow();
    expect(() => assertAntigravityRoutinesOwnersGone([], [])).toThrow();
  });
  test('cleanup awaits native and original run drain before owner receipts and removal', async () => {
    const order: string[] = []; let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
    const cleanup = cleanupAntigravityRoutinesProbe(async () => { order.push('drain'); await pending; },
      async () => { order.push('receipt'); }, async check => { check(); order.push('delete'); });
    expect(order).toEqual(['drain']); release(); await cleanup; expect(order).toEqual(['drain', 'receipt', 'delete']);
  });
  test.each(['drain', 'receipt'])('failed %s retains scratch', async stage => {
    const remove = jest.fn();
    await expect(cleanupAntigravityRoutinesProbe(async () => { if (stage === 'drain') throw new Error('Unproved'); },
      async () => { if (stage === 'receipt') throw new Error('Unproved'); }, remove)).rejects.toThrow('Unproved');
    expect(remove).not.toHaveBeenCalled();
  });
  test('late receipts or bounded hung awaits never certify removal', async () => {
    let now = 0; const remove = jest.fn();
    await expect(cleanupAntigravityRoutinesProbe(async () => {}, async () => { now = 30_000; }, remove, () => now)).rejects.toThrow();
    expect(remove).not.toHaveBeenCalled(); await expect(antigravityRoutinesBounded(new Promise(() => {}), 1)).rejects.toThrow('retain private scratch');
  });
});
