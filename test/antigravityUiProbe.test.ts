import {
  ANTIGRAVITY_UI_SHA256, antigravityUiFixtureEnv, antigravityUiReport, antigravityUiSelection, antigravityUiScope,
  assertAntigravityUiFrames, assertAntigravityUiRequest, cleanupAntigravityUiProbe,
  validateAntigravityUiProbe, assertAntigravityUiProcess, type AntigravityUiResults,
} from '../scripts/probe-antigravity-ui';
import type { BrowserStreamFrame } from '../src/contracts/streamFrames';
import type { AntigravityUiScopeResult } from '../scripts/antigravityUiScenarios';
import type { AntigravityMediaUiScopeResult } from '../scripts/antigravityMediaUiScenarios';
import { emptyAntigravityCatalogUiResult, type AntigravityCatalogUiScopeResult } from '../scripts/antigravityCatalogUiScenarios';

const enabled = { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_ASSETS_READY: '1' };
const catalog = () => ({ profileId: 'antigravity-ui-fixture', backend: { id: 'antigravity', models: [
  { id: 'native-current-model', label: 'Native current model', default: true, supportedEffortLevels: ['low', 'high'] },
  { id: 'another-model', label: 'Another model' },
] } });
const results = (): AntigravityUiResults => ({ stage: 'complete', passed: true, cleanupVerified: true, inferenceAttempts: 2,
  desktopSelection: true, desktopReply: true, persistedReload: true, mobileSelectionHistory: true, mobileReply: true, unknownProfileRejected: true });

describe('Antigravity native browser probe preflight and evidence', () => {
  test('requires explicit inference and separately acknowledged rebuilt production assets', () => {
    expect(() => validateAntigravityUiProbe(enabled, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    for (const env of [{}, { ANTIGRAVITY_UI_PROBE: '1' }, { ...enabled, AUTO_UPDATER_TEST_MODE: '1' }]) {
      expect(() => validateAntigravityUiProbe(env, 'darwin', 'arm64', 'v26.0.0')).toThrow();
    }
    expect(() => validateAntigravityUiProbe(enabled, 'linux', 'arm64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityUiProbe(enabled, 'darwin', 'x64', 'v26.0.0')).toThrow();
    expect(() => validateAntigravityUiProbe(enabled, 'darwin', 'arm64', 'v22.0.0')).toThrow();
    expect(ANTIGRAVITY_UI_SHA256).toBe('fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a');
  });

  test('selects one bounded browser scope without enabling unknown capability probes', () => {
    expect(antigravityUiScope({})).toBe('text');
    for (const scope of ['text', 'decisions', 'lifecycle', 'usage', 'media', 'catalog', 'history']) {
      expect(antigravityUiScope({ ANTIGRAVITY_UI_SCOPE: scope })).toBe(scope);
      expect(() => validateAntigravityUiProbe({ ...enabled, ANTIGRAVITY_UI_SCOPE: scope }, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();
    }
    for (const scope of ['all', 'processors', 'unknown', 'Text']) {
      expect(() => antigravityUiScope({ ANTIGRAVITY_UI_SCOPE: scope })).toThrow('Unknown Antigravity UI scope');
    }
  });

  test('checked private server/daemon commands require the observed live PID start and both UIDs', () => {
    const identity = { pid: 4000, parent: 1, group: 4000, uid: 501, realUid: 501,
      started: '1794700000123456', zombie: false, marked: false };
    expect(() => assertAntigravityUiProcess(identity, identity)).not.toThrow();
    expect(() => assertAntigravityUiProcess(undefined, identity)).toThrow();
    expect(() => assertAntigravityUiProcess(identity, undefined)).toThrow();
    for (const change of [{ pid: 4001 }, { started: '1794700000123457' }, { uid: 502 }, { realUid: 502 }, { zombie: true }]) {
      expect(() => assertAntigravityUiProcess({ ...identity, ...change }, identity)).toThrow('Fixture process ownership changed');
    }
  });

  test('isolates PM2/data/CSRF state while retaining shared terminal HOME, never copying provider tokens', () => {
    const env = antigravityUiFixtureEnv({ HOME: '/Users/synthetic', USER: 'synthetic', PATH: '/usr/bin:/bin', PM2_HOME: '/normal/pm2',
      AGENT_COCKPIT_DATA_DIR: '/normal/data', AUTH_DATA_DIR: '/normal/auth', SESSION_SECRET: 'normal-secret', NODE_OPTIONS: '--inspect',
      GEMINI_API_KEY: 'private-provider-token', GOOGLE_CLIENT_SECRET: 'private-oauth', CORTEX_HOME: '/normal/cortex' }, '/private/tmp/ag-ui-test', 4567, 'a'.repeat(64));
    expect(env).toMatchObject({ HOME: '/Users/synthetic', PM2_HOME: '/private/tmp/ag-ui-test/pm2', PORT: '4567', NODE_ENV: 'test',
      AGENT_COCKPIT_DATA_DIR: '/private/tmp/ag-ui-test/data', AUTH_DATA_DIR: '/private/tmp/ag-ui-test/data/auth', WEB_BUILD_MODE: 'skip',
      SESSION_SECRET: 'a'.repeat(64), DEFAULT_WORKSPACE: '/private/tmp/ag-ui-test/workspace', TMPDIR: '/private/tmp/ag-ui-test' });
    expect(JSON.stringify(env)).not.toMatch(/private-provider-token|private-oauth|normal-secret|\/normal\/|inspect/);
    expect(() => antigravityUiFixtureEnv({ HOME: '/Users/synthetic' }, '/normal/data', 4567, 'a'.repeat(64))).toThrow();
    expect(() => antigravityUiFixtureEnv({}, '/private/tmp/ag-ui-test', 4567, 'a'.repeat(64))).toThrow();
  });

  test('uses only the exact profile native current-model effort catalog, not a static fallback', () => {
    expect(antigravityUiSelection(catalog())).toMatchObject({ model: { id: 'native-current-model' }, effort: 'low' });
    expect(() => antigravityUiSelection({ ...catalog(), profileId: 'different-profile' })).toThrow();
    expect(() => antigravityUiSelection({ ...catalog(), backend: { ...catalog().backend, id: 'claude-code' } })).toThrow();
    expect(() => antigravityUiSelection({ ...catalog(), backend: { ...catalog().backend, modelCatalog: { source: 'fallback' } } })).toThrow();
    expect(() => antigravityUiSelection({ ...catalog(), backend: { id: 'antigravity', models: [{ id: 'static', label: 'Static', default: true }] } })).toThrow();
  });

  test('checks actual browser send identity, selection, literal synthetic prompt and lack of attachments', () => {
    const body = { cliProfileId: 'antigravity-ui-fixture', backend: 'antigravity', model: 'native-current-model', effort: 'low', content: 'Synthetic nonce' };
    expect(() => assertAntigravityUiRequest(body, 'native-current-model', 'low', 'Synthetic nonce')).not.toThrow();
    for (const change of [{ cliProfileId: 'other' }, { backend: 'claude-code' }, { model: 'auto' }, { effort: 'high' },
      { content: 'Another prompt' }, { attachments: [{ filename: 'private.txt' }] }]) {
      expect(() => assertAntigravityUiRequest({ ...body, ...change }, 'native-current-model', 'low', 'Synthetic nonce')).toThrow();
    }
  });

  test('requires streamed text and terminal, rejects every native tool/decision/error without approval', () => {
    const frames: BrowserStreamFrame[] = [{ type: 'text', content: 'SYNTHETIC' }, { type: 'done' }];
    expect(() => assertAntigravityUiFrames(frames, 'SYNTHETIC')).not.toThrow();
    expect(() => assertAntigravityUiFrames(frames, 'OTHER')).toThrow();
    expect(() => assertAntigravityUiFrames(frames.slice(0, 1), 'SYNTHETIC')).toThrow();
    expect(() => assertAntigravityUiFrames([...frames, { type: 'done' }], 'SYNTHETIC')).toThrow();
    for (const frame of [{ type: 'tool_activity', tool: 'Bash' }, { type: 'tool_activity', tool: 'AskUserQuestion', isQuestion: true },
      { type: 'error', source: 'transport' }] as BrowserStreamFrame[]) {
      expect(() => assertAntigravityUiFrames([...frames, frame], 'SYNTHETIC')).toThrow();
    }
  });

  test('accepts only both client outcomes with two native sends and awaited cleanup; strips arbitrary confidential fields', () => {
    const report = antigravityUiReport(Object.assign(results(), { account: 'private account', nativeText: 'private prose', opaqueId: 'private id' }), 'a'.repeat(64));
    expect(JSON.stringify(report)).not.toMatch(/private account|private prose|private id/);
    expect(report).toMatchObject({ passed: true, realAdapter: true, sharedTerminalAuth: true, promptRetried: false,
      stopCertified: false, decisionsCertified: false, physicalMobileCertified: false, accountIsolationCertified: false, escapedChildContainmentCertified: false });
    for (const key of ['cleanupVerified', 'desktopSelection', 'desktopReply', 'persistedReload', 'mobileSelectionHistory', 'mobileReply', 'unknownProfileRejected'] as const) {
      expect(() => antigravityUiReport({ ...results(), [key]: false }, 'a'.repeat(64))).toThrow();
    }
    expect(() => antigravityUiReport({ ...results(), inferenceAttempts: 3 }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityUiReport(results())).toThrow();
    expect(antigravityUiReport({ ...results(), stage: 'desktop', passed: false, inferenceAttempts: 1 }).passed).toBe(false);
    expect(antigravityUiReport({ ...results(), stage: 'private native payload', passed: false }).stage).toBe('unknown');
  });

  test.each(['decisions', 'lifecycle', 'usage'] as const)('publishes only complete %s outcomes after checked fixture cleanup', selectedScope => {
    const scopeResults: AntigravityUiScopeResult = { passed: true, inferenceAttempts: selectedScope === 'decisions' ? 6 : selectedScope === 'lifecycle' ? 8 : 4,
      desktop: true, mobile: true, renderedDecisions: selectedScope === 'decisions' ? 6 : selectedScope === 'lifecycle' ? 4 : 0,
      decisionReconnect: true, staleAndDuplicateRejected: true, deniedWriteAbsent: true, noFreeform: true,
      queueAutoDrain: true, stoppedObservedChildren: true, postStopMarkerAbsent: true, explicitQueueResume: true,
      draftsRetained: true, noPromptReplay: true, cacheInclusiveUsage: true, contextAndUnknownCost: true,
      usageReloadStable: true, usageRestartStable: true, ledgerReconciled: true, freshNativeResume: true };
    const scoped = { ...results(), selectedScope, scopeResults, inferenceAttempts: scopeResults.inferenceAttempts };
    const report = antigravityUiReport(scoped, 'a'.repeat(64));
    expect(report.selectedScope).toBe(selectedScope);
    expect(report.stopCertified).toBe(selectedScope === 'lifecycle');
    expect(report.decisionsCertified).toBe(selectedScope === 'decisions');
    expect(() => antigravityUiReport({ ...scoped, cleanupVerified: false }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityUiReport({ ...scoped, inferenceAttempts: scoped.inferenceAttempts + 1 }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityUiReport({ ...scoped, scopeResults: { ...scopeResults, desktop: false } }, 'a'.repeat(64))).toThrow();
    expect(() => antigravityUiReport({ ...scoped, scopeResults: undefined }, 'a'.repeat(64))).toThrow();
  });

  test('publishes media acceptance only for complete desktop/mobile outcomes and checked cleanup', () => {
    const mediaResults: AntigravityMediaUiScopeResult = { passed: true, inferenceAttempts: 8, ocrRequests: 2, messageRequests: 6,
      uploads: 6, imageReplies: 4, renderedQuestions: 2, liveTerminals: 6, desktop: true, mobile: true, nativeOcr: true,
      cachedOcr: true, lateDraftRetained: true, nativeImageReplies: true, queueReload: true, uploadMetadata: true,
      filenameReferences: true, selectionRetained: true, noPromptReplay: true, composerQueueAdmissionCertified: false };
    const scoped: AntigravityUiResults = { ...results(), selectedScope: 'media', mediaResults, inferenceAttempts: 8 };
    const report = antigravityUiReport(scoped, 'a'.repeat(64));
    expect(report).toMatchObject({ selectedScope: 'media', passed: true, mediaResults, stopCertified: false,
      decisionsCertified: false, physicalMobileCertified: false, memoryKbCertified: false });
    for (const change of [{ cleanupVerified: false }, { mediaResults: undefined }, { inferenceAttempts: 7 },
      { mediaResults: { ...mediaResults, passed: false } }, { mediaResults: { ...mediaResults, mobile: false } },
      { mediaResults: { ...mediaResults, ocrRequests: 3 } }, { mediaResults: { ...mediaResults, lateDraftRetained: false } }]) {
      expect(() => antigravityUiReport({ ...scoped, ...change }, 'a'.repeat(64))).toThrow();
    }
    const published = antigravityUiReport({ ...scoped,
      mediaResults: Object.assign({}, mediaResults, { nativeText: 'private prose', attachment: '/private/upload.png' }) }, 'a'.repeat(64));
    expect(JSON.stringify(published)).not.toMatch(/private prose|private\/upload|nativeText|attachment/);
  });

  test('waits for production server then private daemon before removing scratch; rejected drains preserve it', async () => {
    let release!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const order: string[] = [];
    const cleanup = cleanupAntigravityUiProbe(async () => { order.push('server'); await waiting; }, async () => { order.push('daemon'); }, async () => { order.push('remove'); });
    expect(order).toEqual(['server']); release(); await cleanup; expect(order).toEqual(['server', 'daemon', 'remove']);
    const daemon = jest.fn(async () => {}), remove = jest.fn(async () => {});
    await expect(cleanupAntigravityUiProbe(async () => { throw new Error('server drain failed'); }, daemon, remove)).rejects.toThrow('server drain failed');
    expect(daemon).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
    await expect(cleanupAntigravityUiProbe(async () => {}, async () => { throw new Error('daemon drain failed'); }, remove)).rejects.toThrow('daemon drain failed');
    expect(remove).not.toHaveBeenCalled();
  });

  test('catalog receipts require one Check login, zero chat/OCR, both model scopes and checked PM2 cleanup', () => {
    const catalogResults: AntigravityCatalogUiScopeResult = { passed: true, inferenceAttempts: 1, checkRequests: 1,
      messageRequests: 0, ocrRequests: 0, checkNativeRuntimes: 1, selectedModelDiscoveries: 2, heldNativeResponses: 2,
      settingsBaselineCatalog: true, discoveryWithoutPrompt: true, checkLoginFreshInference: true, checkLoginCatalogReused: true,
      desktopSelectedEffort: true, mobileSelectedEffort: true, baselineDefaultRetained: true, desktopUnavailableRetained: true,
      mobileUnavailableRetained: true, desktopReloadRetained: true, mobileReloadRetained: true,
      desktopNewerModelOwned: true, mobileNewerModelOwned: true, noPromptReplay: true };
    const scoped: AntigravityUiResults = { ...results(), selectedScope: 'catalog', catalogResults, inferenceAttempts: 1,
      desktopReply: false, mobileReply: false };
    expect(antigravityUiReport(scoped, 'a'.repeat(64))).toMatchObject({ selectedScope: 'catalog', passed: true, catalogCertified: true,
      inferenceAttempts: 1, catalogResults, stopCertified: false, decisionsCertified: false, physicalMobileCertified: false,
      otherPlatformsCertified: false, accountIsolationCertified: false, memoryKbCertified: false });
    for (const change of [{ cleanupVerified: false }, { unknownProfileRejected: false }, { catalogResults: undefined },
      { inferenceAttempts: 2 }, { catalogResults: { ...catalogResults, passed: false } },
      { catalogResults: { ...catalogResults, desktopNewerModelOwned: false } },
      { catalogResults: { ...catalogResults, mobileUnavailableRetained: false } },
      { catalogResults: { ...catalogResults, checkNativeRuntimes: 2 } },
      { catalogResults: { ...catalogResults, messageRequests: 1 } },
      { catalogResults: { ...catalogResults, ocrRequests: 1 } }]) {
      expect(() => antigravityUiReport({ ...scoped, ...change }, 'a'.repeat(64))).toThrow();
    }
    const published = antigravityUiReport({ ...scoped, catalogResults: Object.assign({}, catalogResults,
      { nativeText: 'private prose', models: ['private model'], account: 'private account', fixture: '/private/fixture' }) }, 'a'.repeat(64));
    expect(JSON.stringify(published)).not.toMatch(/private prose|private model|private account|private\/fixture/);
    const failed = antigravityUiReport({ ...scoped, passed: false, stage: 'settings-catalog', inferenceAttempts: 0,
      catalogResults: emptyAntigravityCatalogUiResult() });
    expect(failed).toMatchObject({ stage: 'settings-catalog', passed: false, catalogCertified: false, inferenceAttempts: 0 });
    expect(antigravityUiReport({ ...scoped, passed: false, stage: 'mobile-catalog', catalogResults: { ...catalogResults,
      passed: false, checkNativeRuntimes: 2, checkLoginCatalogReused: false } }).catalogResults?.checkNativeRuntimes).toBe(2);
  });
});
