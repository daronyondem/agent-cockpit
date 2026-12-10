import {
  ANTIGRAVITY_CHAT_COPY_COMMAND, ANTIGRAVITY_CHAT_SHA256, ANTIGRAVITY_CHAT_STOP_COMMAND,
  antigravityChatPermission, antigravityChatReport, assertAntigravityChatTurn, cleanupAntigravityChatProbe,
  validateAntigravityChatProbe, type AntigravityChatResults,
} from '../scripts/probe-antigravity-chat';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';

const permission = (command = ANTIGRAVITY_CHAT_COPY_COMMAND): BrowserStreamFrame => ({ type: 'tool_activity',
  tool: 'AskUserQuestion', id: 'opaque-rendered-decision', isQuestion: true, decisionBound: true,
  questions: [{ question: `Allow this command once?\n${command}`, options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: false }] });
const complete: BrowserStreamFrame[] = [{ type: 'usage', usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 } }, { type: 'done' }];

function results(): AntigravityChatResults {
  return { stage: 'complete', passed: true, cleanupVerified: true, inferenceAttempts: 3,
    exactText: true, coldResume: true, sameNativeSession: true, readWrite: true, renderedPermission: true,
    stopRequested: false, stoppedObservedProcesses: false, postStopMarkerAbsent: false, freshAfterStop: false };
}

describe('native production-adapter chat probe policy', () => {
  test('requires opt-in, native macOS arm64, matching SQLite Node and normal updater policy', () => {
    const enabled = { ANTIGRAVITY_CHAT_PROBE: '1' };
    expect(validateAntigravityChatProbe(enabled, 'darwin', 'arm64', 'v26.0.0')).toBe(false);
    expect(validateAntigravityChatProbe({ ...enabled, ANTIGRAVITY_CHAT_STOP_PROBE: '1' }, 'darwin', 'arm64', 'v26.0.0')).toBe(true);
    expect(() => validateAntigravityChatProbe({}, 'darwin', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityChatProbe(enabled, 'linux', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityChatProbe(enabled, 'darwin', 'x64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityChatProbe(enabled, 'darwin', 'arm64', 'v22.22.3')).toThrow();
    expect(() => validateAntigravityChatProbe({ ...enabled, AUTO_UPDATER_TEST_MODE: '1' }, 'darwin', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityChatProbe({ ...enabled, ANTIGRAVITY_CHAT_STOP_PROBE: '0' }, 'darwin', 'arm64', 'v26.0.0')).toThrow();
  });

  test('uses the reviewed production hash and exact bounded synthetic commands', () => {
    expect(ANTIGRAVITY_CHAT_SHA256).toBe('fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a');
    expect(ANTIGRAVITY_CHAT_COPY_COMMAND).toBe('/bin/cat fixture-source.txt > fixture-copy.txt && /bin/cat fixture-copy.txt');
  expect(ANTIGRAVITY_CHAT_STOP_COMMAND).toContain('/bin/sleep 120');
    expect(ANTIGRAVITY_CHAT_STOP_COMMAND).not.toMatch(/curl|wget|HOME|\/Users|kill|rm /);
  });

  test('returns only the opaque rendered identity for an exact command card', () => {
    expect(antigravityChatPermission(permission(), ANTIGRAVITY_CHAT_COPY_COMMAND)).toBe('opaque-rendered-decision');
    expect(antigravityChatPermission({ type: 'text', content: 'Allow' }, undefined)).toBeUndefined();
    expect(() => antigravityChatPermission(permission(), undefined)).toThrow();
    expect(() => antigravityChatPermission(permission('/bin/echo changed'), ANTIGRAVITY_CHAT_COPY_COMMAND)).toThrow();
  });

  test.each([
    { decisionBound: false }, { id: undefined }, { tool: 'Bash' },
    { questions: [{ question: `Allow this command once?\n${ANTIGRAVITY_CHAT_COPY_COMMAND}`, options: [{ label: 'Allow always' }, { label: 'Deny' }] }] },
    { questions: [{ question: `Allow this command once?\n${ANTIGRAVITY_CHAT_COPY_COMMAND}`, options: [{ label: 'Allow' }, { label: 'Deny' }], allowFreeform: true }] },
  ])('rejects missing authority or changed permission schemas: %p', change => {
    expect(() => antigravityChatPermission({ ...permission(), ...change }, ANTIGRAVITY_CHAT_COPY_COMMAND)).toThrow();
  });

  test('requires one success terminal and one usage, never treating a failed inference as success', () => {
    expect(() => assertAntigravityChatTurn(complete)).not.toThrow();
    expect(() => assertAntigravityChatTurn([])).toThrow();
    expect(() => assertAntigravityChatTurn([...complete, { type: 'done' }])).toThrow();
    expect(() => assertAntigravityChatTurn([{ type: 'done' }])).toThrow();
    expect(() => assertAntigravityChatTurn([...complete, complete[0]])).toThrow();
    expect(() => assertAntigravityChatTurn([{ type: 'error', source: 'backend', error: 'native prose' }, ...complete])).toThrow();
  });

  test('Stop must emit abort without accepting a backend/transport error', () => {
    expect(() => assertAntigravityChatTurn([{ type: 'error', source: 'abort' }, { type: 'done' }], true)).not.toThrow();
    expect(() => assertAntigravityChatTurn(complete, true)).toThrow();
    expect(() => assertAntigravityChatTurn([{ type: 'error', source: 'abort' }, { type: 'error', source: 'transport' }, { type: 'done' }], true)).toThrow();
  });

  test('sanitized evidence excludes unexpected payloads and keeps acceptance limits explicit', () => {
    const input = Object.assign(results(), { account: 'private account', nativeText: 'private model prose', frames: [{ id: 'opaque id' }] });
    const report = antigravityChatReport(input, 'a'.repeat(64));
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/private account|private model prose|opaque id/);
    expect(report).toMatchObject({ passed: true, realAdapter: true, sharedTerminalAuth: true, promptRetried: false,
      browserCertified: false, memoryKbCertified: false, escapedChildContainmentCertified: false, accountIsolationCertified: false });
  });

  test('report rejects incomplete success and never certifies a partial Stop run', () => {
    expect(() => antigravityChatReport({ ...results(), cleanupVerified: false }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityChatReport({ ...results(), exactText: false }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityChatReport({ ...results(), inferenceAttempts: 4 }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityChatReport(results(), undefined)).toThrow();
    expect(() => antigravityChatReport({ ...results(), stopRequested: true, inferenceAttempts: 5 }, 'a'.repeat(64))).toThrow();
    expect(antigravityChatReport({ ...results(), stopRequested: true, inferenceAttempts: 5, stoppedObservedProcesses: true,
      postStopMarkerAbsent: true, freshAfterStop: true }, 'a'.repeat(64)).passed).toBe(true);
    expect(antigravityChatReport({ ...results(), stage: 'exact-text', passed: false, inferenceAttempts: 1 }, undefined).passed).toBe(false);
  });

  test('scratch deletion follows awaited native drain and never happens after cleanup rejection', async () => {
    let release!: () => void;
    const draining = new Promise<void>(resolve => { release = resolve; });
    const removed = jest.fn(async () => {});
    const drain = jest.fn(() => draining);
    const cleanup = cleanupAntigravityChatProbe(drain, removed);
    expect(removed).not.toHaveBeenCalled();
    release();
    await cleanup;
    expect(drain).toHaveBeenCalledTimes(1); expect(removed).toHaveBeenCalledTimes(1);
    removed.mockClear();
    await expect(cleanupAntigravityChatProbe(async () => { throw new Error('native cleanup unproved'); }, removed)).rejects.toThrow('native cleanup unproved');
    expect(removed).not.toHaveBeenCalled();
  });
});
