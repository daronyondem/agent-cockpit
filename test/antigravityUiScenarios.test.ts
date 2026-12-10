import {
  antigravityUiCommandFixture, antigravityUiDecision, antigravityUiDecisionInput, antigravityUiLiveUsage,
  antigravityUiScopeResult, antigravityUiUsageProjection, antigravityUiUsageContribution, assertAntigravityUiScopeSend,
  type AntigravityUiDecisionPolicy, type AntigravityUiScope, type AntigravityUiScopeResult,
} from '../scripts/antigravityUiScenarios';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { Usage } from '../src/contracts/responses';

const uuid = '12345678-1234-4234-8234-123456789abc';
const marker = `AGY_SYNTHETIC_${'a'.repeat(24)}`;
const command = antigravityUiCommandFixture('desktop-allow', marker).command;
const commandPolicy: AntigravityUiDecisionPolicy = { kind: 'command', command };
const questionPolicy: AntigravityUiDecisionPolicy = { kind: 'question' };
const decisionId = `antigravity-decision:${uuid}:1`, questionId = `antigravity-question:${uuid}`;

function frame(policy: AntigravityUiDecisionPolicy = commandPolicy): Extract<BrowserStreamFrame, { type: 'tool_activity' }> {
  return { type: 'tool_activity', tool: 'AskUserQuestion', id: policy.kind === 'command' ? decisionId : questionId,
    isQuestion: true, decisionBound: true,
    questions: [{ question: policy.kind === 'command' ? `Allow this command once?\n${policy.command}` : 'Choose a synthetic shape',
      options: (policy.kind === 'command' ? ['Allow', 'Deny'] : ['Square', 'Circle']).map(label => ({ label })), allowFreeform: false }] };
}

const usage = (): Usage => ({ inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2,
  costUsd: 0, costSource: 'none', contextUsagePercentage: 4.25 });

function result(scope: AntigravityUiScope): AntigravityUiScopeResult {
  return { passed: true, inferenceAttempts: scope === 'decisions' ? 6 : scope === 'lifecycle' ? 8 : 4,
    desktop: true, mobile: true, renderedDecisions: scope === 'decisions' ? 6 : scope === 'lifecycle' ? 4 : 0,
    decisionReconnect: scope === 'decisions', staleAndDuplicateRejected: scope === 'decisions', deniedWriteAbsent: scope === 'decisions', noFreeform: scope === 'decisions',
    queueAutoDrain: scope === 'lifecycle', stoppedObservedChildren: scope === 'lifecycle', postStopMarkerAbsent: scope === 'lifecycle',
    explicitQueueResume: scope === 'lifecycle', draftsRetained: scope === 'lifecycle', noPromptReplay: true,
    cacheInclusiveUsage: scope === 'usage', contextAndUnknownCost: scope === 'usage', usageReloadStable: scope === 'usage',
    usageRestartStable: scope === 'usage', ledgerReconciled: scope === 'usage', freshNativeResume: scope !== 'decisions' };
}

describe('separately selectable Antigravity browser scenario policies', () => {
  test('generates exact local synthetic commands with bounded release waits and a once-only receipt', () => {
    expect(command).toBe(`/usr/bin/printf ${marker} > desktop-allow.txt`);
    const fixture = antigravityUiCommandFixture('mobile-stop', marker, true);
    expect(fixture.command).toBe(`/bin/sh -c 'printf "1\\n" >> mobile-stop-count.txt; printf ${marker} > mobile-stop-started.txt; i=0; while [ ! -f mobile-stop-release.txt ]; do [ "$i" -lt 120 ] || exit 2; /bin/sleep 1; i=$((i + 1)); done; printf ${marker} > mobile-stop-finished.txt'`);
    expect(fixture.files).toEqual({ target: 'mobile-stop.txt', started: 'mobile-stop-started.txt', release: 'mobile-stop-release.txt',
      finished: 'mobile-stop-finished.txt', count: 'mobile-stop-count.txt' });
    for (const stem of ['../escape', '/absolute', 'x;curl', 'x y', 'x\ncmd', '-option', 'x'.repeat(82)]) {
      expect(() => antigravityUiCommandFixture(stem, marker)).toThrow();
    }
    for (const nonce of ['private prose', 'AGY_SYNTHETIC_; touch outside', 'AGY_SYNTHETIC_$(id)', `AGY_SYNTHETIC_${'f'.repeat(23)}`]) {
      expect(() => antigravityUiCommandFixture('synthetic', nonce)).toThrow();
    }
  });

  test('uses only exact rendered supported command/form cards and their opaque generation IDs', () => {
    expect(antigravityUiDecision(frame(), commandPolicy)).toBe(decisionId);
    expect(antigravityUiDecision(frame(questionPolicy), questionPolicy)).toBe(questionId);
    expect(antigravityUiDecision({ type: 'text', content: 'Allow private native-id' })).toBeUndefined();
    expect(() => antigravityUiDecision(frame())).toThrow();
    expect(() => antigravityUiDecision(frame(), { kind: 'command', command: '/bin/cat secret' })).toThrow();
    for (const change of [{ tool: 'Bash' }, { decisionBound: false }, { decisionBound: undefined }, { id: 'native-rpc-id' },
      { id: 'antigravity:turn:native-tool-id' }, { id: questionId }, { id: `antigravity-decision:${uuid}:0` },
      { isPlanMode: true }, { planAction: 'exit' as const }, { questions: [] }]) {
      expect(() => antigravityUiDecision({ ...frame(), ...change }, commandPolicy)).toThrow();
    }
    for (const questions of [
      [{ ...frame().questions![0], allowFreeform: true }],
      [{ ...frame().questions![0], allowFreeform: undefined }],
      [{ ...frame().questions![0], question: `Allow this command once?\n${command}; /bin/cat secret` }],
      [{ ...frame().questions![0], options: [{ label: 'Always Allow' }, { label: 'Deny' }] }],
      [{ ...frame().questions![0], options: [{ label: 'Allow' }, { label: 'Deny' }, { label: 'Other' }] }],
      [frame().questions![0], frame().questions![0]],
    ]) expect(() => antigravityUiDecision({ ...frame(), questions }, commandPolicy)).toThrow();
    expect(() => antigravityUiDecision(frame(questionPolicy), commandPolicy)).toThrow();
    expect(() => antigravityUiDecision({ ...frame(questionPolicy), id: decisionId }, questionPolicy)).toThrow();
    const recommended = frame(questionPolicy);
    recommended.questions![0].options![0].label = '(Recommended) Square';
    expect(antigravityUiDecision(recommended, questionPolicy)).toBe(questionId);
    recommended.questions![0].options![0].label = '(Recommended) Triangle';
    expect(() => antigravityUiDecision(recommended, questionPolicy)).toThrow();
  });

  test('decision responses contain the rendered literal label and opaque ID, never native fields or freeform synonyms', () => {
    expect(antigravityUiDecisionInput(decisionId, 'Allow', commandPolicy)).toEqual({ text: 'Allow', streamActive: true, decisionId });
    expect(antigravityUiDecisionInput(decisionId, 'Deny', commandPolicy)).toEqual({ text: 'Deny', streamActive: true, decisionId });
    expect(antigravityUiDecisionInput(questionId, 'Square', questionPolicy)).toEqual({ text: 'Square', streamActive: true, decisionId: questionId });
    expect(antigravityUiDecisionInput(questionId, 'Circle', questionPolicy)).toEqual({ text: 'Circle', streamActive: true, decisionId: questionId });
    expect(antigravityUiDecisionInput(questionId, '(Recommended) Square', questionPolicy)).toEqual({ text: '(Recommended) Square', streamActive: true, decisionId: questionId });
    for (const label of ['allow', 'yes', 'Allow always', ' Allow ', 'Square', 'Other']) {
      expect(() => antigravityUiDecisionInput(decisionId, label, commandPolicy)).toThrow();
    }
    for (const label of ['square', 'Other', 'Violet', 'Allow']) {
      expect(() => antigravityUiDecisionInput(questionId, label, questionPolicy)).toThrow();
    }
    expect(() => antigravityUiDecisionInput('native-rpc-id', 'Allow', commandPolicy)).toThrow();
  });

  test('asserts profile/model/effort/prompt from actual browser sends and rejects provider fallback or attachments', () => {
    const selection = { profileId: 'exact-profile', model: { id: 'exact-native-model', label: 'Native label' }, effort: 'low' as const };
    const body = { backend: 'antigravity', cliProfileId: selection.profileId, model: selection.model.id, effort: selection.effort, content: 'Synthetic input' };
    expect(() => assertAntigravityUiScopeSend(body, selection, 'Synthetic input')).not.toThrow();
    expect(() => assertAntigravityUiScopeSend({ ...body, attachments: [] }, selection, 'Synthetic input')).not.toThrow();
    for (const change of [{ backend: 'claude-code' }, { cliProfileId: 'fallback' }, { model: 'auto' }, { effort: 'high' as const },
      { content: 'Replayed input' }, { attachments: [{ name: 'private.txt' }] }]) {
      expect(() => assertAntigravityUiScopeSend({ ...body, ...change }, selection, 'Synthetic input')).toThrow();
    }
  });

  test('projects cache-inclusive billing separately from context and unavailable prices', () => {
    expect(antigravityUiUsageProjection(usage())).toEqual({ total: 19, counts: ['10', '4', '3', '2'], desktopContext: '4.25%', mobileContext: '4.3%' });
    expect(antigravityUiUsageProjection({ ...usage(), contextUsagePercentage: 25.6 })).toMatchObject({ total: 19, desktopContext: '25.60%', mobileContext: '26%' });
    expect(antigravityUiUsageProjection({ ...usage(), contextUsagePercentage: undefined })).toMatchObject({ desktopContext: 'n/a', mobileContext: 'n/a' });
    for (const change of [{ inputTokens: -1 }, { cacheReadTokens: 0.5 }, { cacheWriteTokens: NaN }, { outputTokens: Infinity },
      { inputTokens: Number.MAX_SAFE_INTEGER }, { costSource: 'estimated' as const }, { costUsd: 1 }, { estimatedCostUsd: 0 },
      { contextUsagePercentage: -1 }, { contextUsagePercentage: 101 }, { contextUsagePercentage: NaN }]) {
      expect(() => antigravityUiUsageProjection({ ...usage(), ...change })).toThrow();
    }
    expect(() => antigravityUiUsageProjection({ ...usage(), inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toThrow();
  });

  test('ignores usage within replay boundaries without discarding fresh contributions before or after reconnect', () => {
    const first = { type: 'usage' as const, usage: usage(), sessionUsage: usage() };
    const second = { type: 'usage' as const, usage: { ...usage(), inputTokens: 20 } };
    expect(antigravityUiLiveUsage([first, { type: 'replay_start' }, first, { type: 'replay_end' }, second, { type: 'done' }])).toEqual([first, second]);
    expect(antigravityUiLiveUsage([{ type: 'replay_start' }, first])).toEqual([]);
    expect(antigravityUiLiveUsage([{ type: 'replay_start' }, first, { type: 'replay_end' }])).toEqual([]);
  });

  test('browser usage frames are cumulative snapshots, not native per-turn contributions', () => {
    const first = usage();
    expect(antigravityUiUsageContribution(first)).toMatchObject({ inputTokens: 10, outputTokens: 4, cacheReadTokens: 3, cacheWriteTokens: 2 });
    const second = { ...first, inputTokens: 15, outputTokens: 8, cacheReadTokens: 8, cacheWriteTokens: 4, contextUsagePercentage: 25 };
    expect(antigravityUiUsageContribution(second, first)).toEqual({ inputTokens: 5, outputTokens: 4,
      cacheReadTokens: 5, cacheWriteTokens: 2, costUsd: 0, costSource: 'none' });
    expect(antigravityUiUsageContribution(second, second)).toMatchObject({ inputTokens: 0, outputTokens: 0 });
    expect(() => antigravityUiUsageContribution(first, second)).toThrow('Accumulated usage regressed');
  });

  test.each<AntigravityUiScope>(['decisions', 'lifecycle', 'usage'])('%s reports fixed boolean/count outcomes and exact attempt boundaries', scope => {
    const value = result(scope);
    expect(antigravityUiScopeResult(scope, value)).toEqual(value);
    const privateValue = Object.assign({}, value, { nativeText: 'private prose', decisionId: 'private id', filename: '/private/path', account: 'private account' });
    const published = antigravityUiScopeResult(scope, privateValue);
    expect(JSON.stringify(published)).not.toMatch(/private|nativeText|decisionId|filename|account/);
    expect(Object.values(published).every(item => typeof item === 'boolean' || typeof item === 'number')).toBe(true);
    for (const key of ['desktop', 'mobile', 'noPromptReplay'] as const)
      expect(() => antigravityUiScopeResult(scope, { ...value, [key]: false })).toThrow();
    expect(() => antigravityUiScopeResult(scope, { ...value, inferenceAttempts: value.inferenceAttempts + 1 })).toThrow();
    expect(() => antigravityUiScopeResult(scope, { ...value, renderedDecisions: value.renderedDecisions + 1 })).toThrow();
    expect(() => antigravityUiScopeResult(scope, { ...value, inferenceAttempts: -1 })).toThrow();
    expect(() => antigravityUiScopeResult(scope, { ...value, inferenceAttempts: 1.5 })).toThrow();
    expect(() => antigravityUiScopeResult(scope, { ...value, passed: 'private prose' } as unknown as AntigravityUiScopeResult)).toThrow();
    for (const [key, enabled] of Object.entries(value)) {
      if (enabled === true && key !== 'passed') expect(() => antigravityUiScopeResult(scope, { ...value, [key]: false, passed: true })).toThrow();
    }
    expect(antigravityUiScopeResult(scope, { ...value, passed: false, inferenceAttempts: 1 }).passed).toBe(false);
  });
});
