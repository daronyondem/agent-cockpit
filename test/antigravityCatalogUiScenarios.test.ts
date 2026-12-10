import {
  ANTIGRAVITY_CATALOG_UI_LIMITS, ANTIGRAVITY_CATALOG_UI_SELECTORS, antigravityCatalogUiModels,
  antigravityCatalogUiRequest, antigravityCatalogUiScopeResult, assertAntigravityCatalogUiCheck,
  assertAntigravityCatalogUiSelected, emptyAntigravityCatalogUiResult, type AntigravityCatalogUiScopeResult,
} from '../scripts/antigravityCatalogUiScenarios';
import type { ModelOption } from '../src/contracts/responses';

const profileId = 'synthetic-profile', base = 'http://127.0.0.1:4567';
const baseline = (): ModelOption[] => [
  { id: 'native-default', label: 'Native default', default: true, supportedEffortLevels: ['low', 'high'] },
  { id: 'native-alternative', label: 'Native alternative', default: false },
];
const catalog = (models = baseline()) => ({ profileId, backend: { id: 'antigravity', models } });
const selected = (): ModelOption[] => [
  { id: 'native-default', label: 'Native default', default: true },
  { id: 'native-alternative', label: 'Native alternative', default: false, supportedEffortLevels: ['medium', 'high'] },
];
const result = (): AntigravityCatalogUiScopeResult => ({ passed: true, inferenceAttempts: 1, checkRequests: 1,
  messageRequests: 0, ocrRequests: 0, checkNativeRuntimes: 1, selectedModelDiscoveries: 2, heldNativeResponses: 2,
  settingsBaselineCatalog: true, discoveryWithoutPrompt: true, checkLoginFreshInference: true, checkLoginCatalogReused: true,
  desktopSelectedEffort: true, mobileSelectedEffort: true, baselineDefaultRetained: true, desktopUnavailableRetained: true,
  mobileUnavailableRetained: true, desktopReloadRetained: true, mobileReloadRetained: true,
  desktopNewerModelOwned: true, mobileNewerModelOwned: true, noPromptReplay: true });
const checked = () => ({ result: { profileId, harness: 'antigravity', status: 'ok', available: true, authenticated: true,
  antigravity: { reason: 'verified' }, modelsAvailable: true, modelCount: 2 } });

describe('bounded Antigravity native Settings/catalog browser scope', () => {
  test('requires actual non-default native choices, never another profile or provider fallback', () => {
    expect(antigravityCatalogUiModels(catalog(), profileId)).toEqual(baseline());
    for (const body of [null, {}, { ...catalog(), profileId: 'other-profile' },
      { ...catalog(), backend: { ...catalog().backend, id: 'claude-code' } },
      { ...catalog(), backend: { ...catalog().backend, modelCatalog: { source: 'fallback' } } },
      catalog(baseline().slice(0, 1)), catalog(baseline().map(model => ({ ...model, default: false }))),
      catalog(baseline().map(model => ({ ...model, default: true }))), catalog([baseline()[0], baseline()[0]]),
      catalog([{ ...baseline()[0], label: '' }, baseline()[1]]),
      catalog([{ ...baseline()[0], supportedEffortLevels: [] }, baseline()[1]]),
      catalog([{ ...baseline()[0], supportedEffortLevels: ['low', 'low'] }, baseline()[1]])]) {
      expect(() => antigravityCatalogUiModels(body, profileId)).toThrow();
    }
    expect(() => antigravityCatalogUiModels(catalog([{ ...baseline()[0], supportedEffortLevels: ['invented'] } as unknown as ModelOption, baseline()[1]]), profileId)).toThrow();
  });

  test('selected discovery scopes native effort to the selected model while retaining the original default', () => {
    expect(assertAntigravityCatalogUiSelected(baseline(), selected(), 'native-alternative')).toBe('medium');
    expect(assertAntigravityCatalogUiSelected(baseline(), selected().map(model => model.id === 'native-alternative'
      ? { ...model, supportedEffortLevels: ['low', 'medium'] } : model), 'native-alternative')).toBe('low');
    for (const models of [baseline(), selected().map(model => ({ ...model, default: !model.default })),
      selected().map(model => ({ ...model, supportedEffortLevels: ['high'] as const as unknown as ModelOption['supportedEffortLevels'] })),
      selected().map(model => ({ ...model, label: 'Different native label' })), selected().slice(1), [...selected(), { id: 'static', label: 'Static' }]]) {
      expect(() => assertAntigravityCatalogUiSelected(baseline(), models, 'native-alternative')).toThrow();
    }
    expect(() => assertAntigravityCatalogUiSelected(baseline(), selected(), 'native-default')).toThrow();
    expect(() => assertAntigravityCatalogUiSelected(baseline(), selected(), 'missing')).toThrow();
    expect(assertAntigravityCatalogUiSelected(baseline(), selected().map(({ supportedEffortLevels: _levels, ...model }) => model), 'native-alternative')).toBeUndefined();
  });

  test('Check login requires verified fresh inference plus the same native catalog, not availability/discovery alone', () => {
    expect(() => assertAntigravityCatalogUiCheck(checked(), profileId, 2)).not.toThrow();
    for (const change of [{ profileId: 'other' }, { harness: 'codex' }, { available: false }, { authenticated: null },
      { authenticated: false }, { status: 'error' }, { antigravity: { reason: 'request-failed' } },
      { antigravity: undefined }, { modelsAvailable: false }, { modelCount: 1 }, { modelListError: 'private error' }]) {
      expect(() => assertAntigravityCatalogUiCheck({ result: { ...checked().result, ...change } }, profileId, 2)).toThrow();
    }
    expect(() => assertAntigravityCatalogUiCheck({}, profileId, 2)).toThrow();
  });

  test('counts the one actual profile test request and blocks every other prompt/action route', () => {
    const testUrl = `${base}/api/chat/cli-profiles/${profileId}/test`;
    expect(antigravityCatalogUiRequest('POST', testUrl, base, profileId, true)).toBe('check');
    expect(() => antigravityCatalogUiRequest('POST', testUrl, base, profileId, false)).toThrow('Unexpected or repeated Check login');
    expect(antigravityCatalogUiRequest('GET', `${base}/api/chat/cli-profiles/${profileId}/metadata?model=native-alternative`, base, profileId, false)).toBe('read');
    expect(antigravityCatalogUiRequest('PUT', `${base}/api/chat/settings`, base, profileId, false)).toBe('read');
    expect(antigravityCatalogUiRequest('PATCH', `${base}/api/chat/conversations/1234-abcd/unread`, base, profileId, false)).toBe('read');
    expect(() => antigravityCatalogUiRequest('POST', `${base}/api/chat/conversations/1234-abcd/unread`, base, profileId, false)).toThrow();
    for (const endpoint of ['cli-profiles/other/test', 'cli-profiles/other/auth/start', 'cli-profiles/setup-auth/antigravity/test',
      'install/welcome-complete', 'cli-updates/check', 'cli-updates/profile/update', 'conversations/other/message',
      'conversations/other/ocr', 'conversations/other/upload', 'conversations/other/input', 'conversations/other/goal',
      'conversations/other/queue', 'conversations/other/title', 'memory/process', 'kb/process', 'routines/run']) {
      expect(() => antigravityCatalogUiRequest('POST', `${base}/api/chat/${endpoint}`, base, profileId, true)).toThrow();
    }
    expect(() => antigravityCatalogUiRequest('GET', 'https://external.invalid/catalog', base, profileId, true)).toThrow('loopback-only');
    expect(() => antigravityCatalogUiRequest('POST', `${base}/api/chat/settings`, base, profileId, true)).toThrow();
    expect(ANTIGRAVITY_CATALOG_UI_LIMITS).toEqual({ checkRequests: 1, messageRequests: 0, ocrRequests: 0, deadlineMs: 600_000 });
    expect(ANTIGRAVITY_CATALOG_UI_SELECTORS).toEqual({ catalogRegion: 'Antigravity model catalog', discover: 'Discover models', check: 'Check login' });
  });

  test('complete receipts need both client selections, unavailable/reload/race evidence and no redundant runtime', () => {
    expect(antigravityCatalogUiScopeResult(result())).toEqual(result());
    for (const [key, value] of Object.entries(result())) {
      if (key === 'passed') continue;
      expect(() => antigravityCatalogUiScopeResult({ ...result(), [key]: typeof value === 'boolean' ? false : value + 1 })).toThrow();
      if (typeof value === 'number' && value > 0) expect(() => antigravityCatalogUiScopeResult({ ...result(), [key]: value - 1 })).toThrow();
    }
    expect(() => antigravityCatalogUiScopeResult({ ...result(), desktopSelectedEffort: 'yes' } as unknown as AntigravityCatalogUiScopeResult)).toThrow();
    expect(() => antigravityCatalogUiScopeResult({ ...result(), checkLoginCatalogReused: undefined } as unknown as AntigravityCatalogUiScopeResult)).toThrow();
  });

  test('failed receipts retain bounded partial evidence and confidential fields never become report content', () => {
    const empty = emptyAntigravityCatalogUiResult(); expect(antigravityCatalogUiScopeResult(empty)).toEqual(empty);
    const failed = { ...result(), passed: false, checkNativeRuntimes: 2, selectedModelDiscoveries: 1, heldNativeResponses: 0,
      mobileSelectedEffort: false, checkLoginCatalogReused: false };
    expect(antigravityCatalogUiScopeResult(failed)).toEqual(failed);
    for (const value of [-1, 0.5, NaN, Infinity, 2]) expect(() => antigravityCatalogUiScopeResult({ ...failed, inferenceAttempts: value })).toThrow();
    expect(() => antigravityCatalogUiScopeResult({ ...failed, checkRequests: 0 })).toThrow();
    expect(() => antigravityCatalogUiScopeResult({ ...failed, messageRequests: 1 })).toThrow();
    expect(() => antigravityCatalogUiScopeResult({ ...failed, ocrRequests: 1 })).toThrow();
    const published = antigravityCatalogUiScopeResult(Object.assign({}, failed, { account: 'private account', nativeText: 'private prose',
      modelId: 'private model', sessionId: 'opaque private', path: '/private/tmp/fixture', token: 'private secret', loginUrl: 'https://private.invalid' }));
    expect(JSON.stringify(published)).not.toMatch(/private|account|nativeText|modelId|sessionId|token|loginUrl/);
    expect(Object.values(published).every(value => typeof value === 'boolean' || typeof value === 'number')).toBe(true);
  });
});
