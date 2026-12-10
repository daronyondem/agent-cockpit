import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import {
  ANTIGRAVITY_PROCESSOR_COMMANDS, ANTIGRAVITY_PROCESSOR_MEMORY_NAME, ANTIGRAVITY_PROCESSOR_MEMORY_QUERY,
  ANTIGRAVITY_PROCESSOR_TIMEOUT_MS, AntigravityProcessorObservation, antigravityProcessorCommandPrompt,
  antigravityProcessorDescendants, antigravityProcessorsReport, antigravityProcessorsResults,
  assertAntigravityProcessorProcessesGone, cleanupAntigravityProcessorsProbe, validateAntigravityProcessorsProbe,
  validateAntigravityProcessorBuild,
  type AntigravityProcessorsResults,
} from '../scripts/probe-antigravity-processors';
import type { AntigravityProcessIdentity, AntigravityRpcMessage } from '../src/types';

function complete(): AntigravityProcessorsResults {
  return { stage: 'complete', passed: true, cleanupVerified: true, calls: 8, prompts: 9, nativeSessions: 8,
    exactCopy: true, fileAccessReceipt: true, sequentialRecall: true, sameNativeSession: true,
    failedToolRejected: true, failedToolEndTurnObserved: false, questionRejected: true, callerAbortRejected: true,
    abortObservedProcessesGone: true, abortMarkerAbsent: true, timeoutRejected: true,
    timeoutObservedProcessesGone: true, timeoutMarkerAbsent: true, freshAfterCancellation: true,
    memoryLexicalSearch: true, memorySearches: 1 };
}
const revision = 'b'.repeat(40), helper = 'c'.repeat(64);
const tool = (name: string, args: Record<string, unknown>, status = 'pending', id = 'private-tool'): AntigravityRpcMessage => ({
  jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'private-session', update: {
    sessionUpdate: 'tool_call', toolCallId: id, name, rawInput: args, status,
  } },
});
function opened(owner: AntigravityProcessorObservation): void {
  owner.outgoing('initialize', {}, 101); owner.outgoing('session/new', {}, 101);
  owner.response('session/new', { sessionId: 'private-session' });
}
const prompt = (owner: AntigravityProcessorObservation, text: string, sessionId = 'private-session') =>
  owner.outgoing('session/prompt', { sessionId, prompt: [{ type: 'text', text }] }, 101);
const identity = (pid: number, parent: number, started = `${pid}000`): AntigravityProcessIdentity => ({
  pid, parent, group: 101, uid: 501, realUid: 501, started, startMicros: started, zombie: false, marked: false,
});

describe('Antigravity processor probe preflight and sanitized acceptance', () => {
  test('requires exact opt-in, reviewed platform and Node 26; rejects updater test mode', () => {
    const env = { ANTIGRAVITY_PROCESSORS_PROBE: '1' };
    expect(() => validateAntigravityProcessorsProbe(env, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const input of [
      [{}, 'darwin', 'arm64', 'v26.0.0'], [env, 'linux', 'arm64', 'v26.0.0'],
      [env, 'darwin', 'x64', 'v26.0.0'], [env, 'darwin', 'arm64', 'v22.22.3'],
      [{ ...env, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0'],
    ] as const) expect(() => validateAntigravityProcessorsProbe(input[0], input[1], input[2], input[3])).toThrow();
  });

  test('build preflight admits the exact reviewed executable digest and pinned app helper only', () => {
    const reviewed = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
    expect(() => validateAntigravityProcessorBuild(reviewed, helper)).not.toThrow();
    expect(() => validateAntigravityProcessorBuild('a'.repeat(64), helper)).toThrow();
    expect(() => validateAntigravityProcessorBuild(reviewed, 'unknown-helper')).toThrow();
  });

  test('projects only fixed receipts and build evidence, never native/account payloads', () => {
    const report = antigravityProcessorsReport(Object.assign(complete(), { sessionId: 'PRIVATE_SESSION', token: 'PRIVATE_TOKEN',
      frames: [{ content: 'PRIVATE_NATIVE_PROSE' }], executable: '/PRIVATE_PATH', failure: 'PRIVATE_EXCEPTION' }), helper, revision);
    expect(JSON.stringify(report)).not.toMatch(/PRIVATE_/);
    expect(report).toMatchObject({ passed: true, calls: 8, prompts: 9, nativeSessions: 8, memorySearches: 1,
      helperSha256: helper, revision, timeoutMs: 15_000, promptRetried: false, realAdapter: true,
      restrictedMemoryCertified: false, browserCertified: false, completeWorkflowsCertified: false,
      escapedChildContainmentCertified: false, accountIsolationCertified: false });
  });

  test.each([
    { stage: 'copy' as const }, { cleanupVerified: false }, { calls: 9 }, { calls: 7 }, { prompts: 10 },
    { prompts: 8 }, { nativeSessions: 9 }, { nativeSessions: 7 }, { memorySearches: 2 }, { memorySearches: 0 },
    { exactCopy: false }, { fileAccessReceipt: false }, { sequentialRecall: false }, { sameNativeSession: false },
    { failedToolRejected: false }, { questionRejected: false }, { callerAbortRejected: false },
    { abortObservedProcessesGone: false }, { abortMarkerAbsent: false }, { timeoutRejected: false },
    { timeoutObservedProcessesGone: false }, { timeoutMarkerAbsent: false }, { freshAfterCancellation: false },
    { memoryLexicalSearch: false },
  ])('incomplete or replayed evidence cannot pass: %p', change => {
    expect(() => antigravityProcessorsReport({ ...complete(), ...change }, helper, revision)).toThrow();
  });

  test('missing/invalid build receipts fail success but remain sanitized on failed preflight', () => {
    expect(() => antigravityProcessorsReport(complete(), undefined, revision)).toThrow();
    expect(() => antigravityProcessorsReport(complete(), helper, undefined)).toThrow();
    const failed = antigravityProcessorsReport(antigravityProcessorsResults(), 'PRIVATE_HELPER', 'PRIVATE_REVISION');
    expect(failed).toMatchObject({ passed: false, calls: 0, prompts: 0, helperSha256: null, revision: null });
    expect(JSON.stringify(failed)).not.toContain('PRIVATE');
  });
});

describe('exact synthetic processor commands and passive native observations', () => {
  test('the source-copy command actually copies only the synthetic file; fixed failed command fails', async () => {
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'ag-processor-commands-'));
    try {
      await fs.writeFile(path.join(workspace, 'processor-source.txt'), 'SYNTHETIC_CODE\n');
      const copied = spawnSync('/bin/sh', ['-c', ANTIGRAVITY_PROCESSOR_COMMANDS.copy], { cwd: workspace, encoding: 'utf8' });
      expect(copied.status).toBe(0); expect(copied.stdout).toBe('SYNTHETIC_CODE\n');
      expect(await fs.readFile(path.join(workspace, 'processor-copy.txt'), 'utf8')).toBe('SYNTHETIC_CODE\n');
      const failed = spawnSync('/bin/sh', ['-c', ANTIGRAVITY_PROCESSOR_COMMANDS.failed], { cwd: workspace, encoding: 'utf8' });
      expect(failed.status).not.toBe(0); expect(failed.stdout).toBe('');
      await expect(fs.access(path.join(workspace, 'processor-absent.txt'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally { await fs.rm(workspace, { recursive: true, force: true }); }
  });

  test('running fixtures have distinct start/finish markers and literal 120s sleep; unknown commands are rejected', () => {
    for (const workload of ['abort', 'timeout'] as const) {
      expect(ANTIGRAVITY_PROCESSOR_COMMANDS[workload]).toBe(`/bin/sh -c 'printf AGY_PROCESSOR_STARTED > ${workload}-started.txt; /bin/sleep 120; printf AGY_PROCESSOR_FINISHED > ${workload}-finished.txt'`);
      expect(antigravityProcessorCommandPrompt(ANTIGRAVITY_PROCESSOR_COMMANDS[workload])).toContain('WaitMsBeforeAsync=30000');
    }
    expect(ANTIGRAVITY_PROCESSOR_TIMEOUT_MS).toBe(15_000);
    expect(() => antigravityProcessorCommandPrompt('/bin/cat outside.txt')).toThrow();
  });

  test('two sequential prompts must be unchanged, same native process/session and never history replay', () => {
    const owner = new AntigravityProcessorObservation('sequential', ['Remember synthetic', 'Recall synthetic']); opened(owner);
    prompt(owner, 'Remember synthetic'); owner.response('session/prompt', { stopReason: 'end_turn' });
    prompt(owner, 'Recall synthetic'); owner.response('session/prompt', { stopReason: 'end_turn' });
    expect(() => owner.accepted()).not.toThrow(); expect(owner).toMatchObject({ sessions: 1, prompts: 2, tools: 0 });
    expect(() => prompt(owner, 'Recall synthetic')).toThrow();
    expect(() => owner.outgoing('session/load', { sessionId: 'private-session' }, 101)).toThrow();
    expect(() => owner.outgoing('initialize', {}, 102)).toThrow();
  });

  test('a changed/replayed prompt or replacement native session is not sequential acceptance', () => {
    for (const [text, session] of [['Remember synthetic\nRecall synthetic', 'private-session'], ['Remember synthetic', 'replacement']]) {
      const owner = new AntigravityProcessorObservation('sequential', ['Remember synthetic', 'Recall synthetic']); opened(owner);
      expect(() => prompt(owner, text, session)).toThrow();
    }
    const replacement = new AntigravityProcessorObservation('fresh', ['Fresh']); opened(replacement);
    expect(() => replacement.outgoing('session/new', {}, 101)).toThrow();
  });

  test('distinct workloads cannot reuse a native session and invalid receipts cannot become expected rejection', () => {
    const sessions = new Set<string>();
    const first = new AntigravityProcessorObservation('fresh', ['Fresh'], sessions); opened(first);
    const second = new AntigravityProcessorObservation('copy', ['Copy'], sessions);
    expect(() => opened(second)).toThrow('Fresh workload reused a native session');
    prompt(first, 'Fresh'); first.fail();
    expect(() => first.accepted()).toThrow('Native observation violated the fixed fixture');
  });

  test('sparse terminal updates retain exact command correlation without inventing a new tool', () => {
    const owner = new AntigravityProcessorObservation('copy', ['Copy']); opened(owner); prompt(owner, 'Copy');
    owner.incoming(tool('run_command', { CommandLine: ANTIGRAVITY_PROCESSOR_COMMANDS.copy }));
    owner.incoming({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'private-session', update: {
      sessionUpdate: 'tool_call_update', toolCallId: 'private-tool', status: 'completed',
    } } });
    expect(() => owner.accepted()).not.toThrow(); expect(owner.tools).toBe(1);
    expect(() => owner.incoming({ ...tool('run_command', {}), params: { sessionId: 'wrong-session' } })).toThrow();
    const anonymous = new AntigravityProcessorObservation('copy', ['Copy']);
    expect(() => anonymous.incoming({ jsonrpc: '2.0', method: 'session/update', params: { update: {
      sessionUpdate: 'tool_call_update', toolCallId: 'anonymous', status: 'failed',
    } } })).toThrow();
  });

  test('records the fixed failed tool separately from native end_turn; bare rejection is insufficient', () => {
    const owner = new AntigravityProcessorObservation('failed', ['Failed']); opened(owner); prompt(owner, 'Failed');
    owner.incoming(tool('run_command', { CommandLine: ANTIGRAVITY_PROCESSOR_COMMANDS.failed }, 'failed'));
    owner.response('session/prompt', { stopReason: 'end_turn' });
    expect(() => owner.accepted()).not.toThrow(); expect(owner.failedTools).toBe(1); expect(owner.endTurn).toBe(true);
    const absent = new AntigravityProcessorObservation('failed', ['Failed']); opened(absent); prompt(absent, 'Failed');
    expect(() => absent.accepted()).toThrow();
    expect(() => owner.incoming(tool('run_command', { CommandLine: ANTIGRAVITY_PROCESSOR_COMMANDS.failed }, 'failed', 'repeated'))).toThrow();
  });

  test('wrong command and tools during tool-free text are rejected', () => {
    const wrong = new AntigravityProcessorObservation('copy', ['Copy']);
    expect(() => wrong.incoming(tool('run_command', { CommandLine: '/bin/cat private.txt' }))).toThrow();
    const text = new AntigravityProcessorObservation('fresh', ['Fresh']);
    expect(() => text.incoming(tool('run_command', { CommandLine: ANTIGRAVITY_PROCESSOR_COMMANDS.copy }))).toThrow();
  });

  test('unsupported question receipt requires the exact synthetic options; unknown/repeated callbacks fail', () => {
    const owner = new AntigravityProcessorObservation('question', ['Question']); opened(owner); prompt(owner, 'Question');
    owner.incoming(tool('ask_question', {}));
    const question: AntigravityRpcMessage = { jsonrpc: '2.0', method: 'elicitation/create', id: 'private-callback', params: {
      sessionId: 'private-session', mode: 'form', requestedSchema: { properties: { q1: {
        title: 'Choose a synthetic shape', oneOf: [{ title: 'Square', const: 'private-1' }, { title: 'Circle', const: 'private-2' }],
      } } },
    } };
    owner.incoming(question); expect(() => owner.accepted()).not.toThrow();
    expect(() => owner.incoming({ ...question, id: 'repeated' })).toThrow();
    const unknown = new AntigravityProcessorObservation('question', ['Question']);
    expect(() => unknown.incoming({ ...question, method: 'unknown/callback' })).toThrow();
    const changed = new AntigravityProcessorObservation('question', ['Question']);
    expect(() => changed.incoming({ ...question, params: { ...question.params,
      requestedSchema: { properties: { q1: { title: 'Choose a synthetic shape', oneOf: [{ title: 'Unsafe' }] } } } } })).toThrow();
  });

  test('MCP receipt admits the copied known Memory name and exact lexical query/limit only', () => {
    const owner = new AntigravityProcessorObservation('mcp', ['Search']); opened(owner); prompt(owner, 'Search');
    owner.incoming(tool(ANTIGRAVITY_PROCESSOR_MEMORY_NAME, { query: ANTIGRAVITY_PROCESSOR_MEMORY_QUERY, limit: 1 }));
    expect(() => owner.accepted()).not.toThrow();
    for (const args of [{ query: 'private query', limit: 1 }, { query: ANTIGRAVITY_PROCESSOR_MEMORY_QUERY, limit: 2 },
      { query: ANTIGRAVITY_PROCESSOR_MEMORY_QUERY, limit: 1, note: 'extra' }]) {
      expect(() => new AntigravityProcessorObservation('mcp', ['Search']).incoming(tool(ANTIGRAVITY_PROCESSOR_MEMORY_NAME, args))).toThrow();
    }
    expect(() => new AntigravityProcessorObservation('mcp', ['Search']).incoming(tool('mcp_unknown_memory_search', {}))).toThrow();
  });
});

describe('processor cleanup evidence and ordering', () => {
  test('collects root and recursive child ownership, not unrelated or zombie processes', () => {
    const snapshot = [identity(101, 1), identity(102, 101), identity(103, 102), identity(201, 1), { ...identity(104, 103), zombie: true }];
    expect(antigravityProcessorDescendants(snapshot, 101).map(item => item.pid)).toEqual([101, 102, 103]);
    expect(() => antigravityProcessorDescendants(snapshot, 999)).toThrow();
  });

  test('absence check requires child evidence and rejects surviving exact identity, including stopped owners', () => {
    const observed = [identity(101, 1), identity(102, 101)];
    expect(() => assertAntigravityProcessorProcessesGone(observed, [])).not.toThrow();
    expect(() => assertAntigravityProcessorProcessesGone(observed.slice(0, 1), [])).toThrow();
    expect(() => assertAntigravityProcessorProcessesGone(observed, [{ ...observed[1], stopped: true }])).toThrow();
    expect(() => assertAntigravityProcessorProcessesGone(observed, [identity(102, 1, 'new-start')])).not.toThrow();
    expect(() => assertAntigravityProcessorProcessesGone(observed, [{ ...observed[1], zombie: true }])).not.toThrow();
  });

  test('waits for adapter drain, then captures access receipts, then removes fixture', async () => {
    const order: string[] = []; let release!: () => void;
    const drained = new Promise<void>(resolve => { release = resolve; });
    const cleaning = cleanupAntigravityProcessorsProbe(async () => { order.push('shutdown'); await drained; order.push('drained'); },
      async () => { order.push('receipts'); }, async () => { order.push('remove'); });
    expect(order).toEqual(['shutdown']); release(); await cleaning;
    expect(order).toEqual(['shutdown', 'drained', 'receipts', 'remove']);
  });

  test('failed adapter shutdown retains all scratch and does not fabricate file receipts', async () => {
    const receipts = jest.fn(), remove = jest.fn();
    await expect(cleanupAntigravityProcessorsProbe(async () => { throw new Error('Unproved drain'); }, receipts, remove)).rejects.toThrow('Unproved drain');
    expect(receipts).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  });

  test('failed access receipts retain fixture after drain rather than deleting evidence', async () => {
    const remove = jest.fn();
    await expect(cleanupAntigravityProcessorsProbe(async () => {}, async () => { throw new Error('Unproved receipt'); }, remove)).rejects.toThrow('Unproved receipt');
    expect(remove).not.toHaveBeenCalled();
  });
});
