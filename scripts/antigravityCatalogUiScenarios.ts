import assert from 'assert/strict';
import path from 'path';
import { expect as baseExpect, type Page, type Route } from '@playwright/test';
import type { EffortLevel, ModelOption } from '../src/contracts/responses';

const expect = baseExpect.configure({ timeout: 120_000 });
const EFFORTS: EffortLevel[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
export const ANTIGRAVITY_CATALOG_UI_LIMITS = { checkRequests: 1, messageRequests: 0, ocrRequests: 0, deadlineMs: 600_000 } as const;
export const ANTIGRAVITY_CATALOG_UI_SELECTORS = {
  catalogRegion: 'Antigravity model catalog', discover: 'Discover models', check: 'Check login',
} as const;
const FLAGS = ['settingsBaselineCatalog', 'discoveryWithoutPrompt', 'checkLoginFreshInference', 'checkLoginCatalogReused',
  'desktopSelectedEffort', 'mobileSelectedEffort', 'baselineDefaultRetained', 'desktopUnavailableRetained',
  'mobileUnavailableRetained', 'desktopReloadRetained', 'mobileReloadRetained', 'desktopNewerModelOwned',
  'mobileNewerModelOwned', 'noPromptReplay'] as const;

export interface AntigravityCatalogUiScopeResult {
  passed: boolean;
  inferenceAttempts: number;
  checkRequests: number;
  messageRequests: number;
  ocrRequests: number;
  checkNativeRuntimes: number;
  selectedModelDiscoveries: number;
  heldNativeResponses: number;
  settingsBaselineCatalog: boolean;
  discoveryWithoutPrompt: boolean;
  checkLoginFreshInference: boolean;
  checkLoginCatalogReused: boolean;
  desktopSelectedEffort: boolean;
  mobileSelectedEffort: boolean;
  baselineDefaultRetained: boolean;
  desktopUnavailableRetained: boolean;
  mobileUnavailableRetained: boolean;
  desktopReloadRetained: boolean;
  mobileReloadRetained: boolean;
  desktopNewerModelOwned: boolean;
  mobileNewerModelOwned: boolean;
  noPromptReplay: boolean;
}

export function emptyAntigravityCatalogUiResult(): AntigravityCatalogUiScopeResult {
  return { passed: false, inferenceAttempts: 0, checkRequests: 0, messageRequests: 0, ocrRequests: 0,
    checkNativeRuntimes: 0, selectedModelDiscoveries: 0, heldNativeResponses: 0,
    ...Object.fromEntries(FLAGS.map(key => [key, false])) } as AntigravityCatalogUiScopeResult;
}

/** Reports contain fixed counts and outcomes only, never model/account/session/path payloads. */
export function antigravityCatalogUiScopeResult(input: AntigravityCatalogUiScopeResult): AntigravityCatalogUiScopeResult {
  const counts = { inferenceAttempts: 1, checkRequests: 1, messageRequests: 0, ocrRequests: 0,
    checkNativeRuntimes: 1, selectedModelDiscoveries: 2, heldNativeResponses: 2 } as const;
  const result = Object.fromEntries(['passed', ...Object.keys(counts), ...FLAGS].map(key => [key, input[key as keyof typeof input]])) as unknown as AntigravityCatalogUiScopeResult;
  for (const key of ['passed', ...FLAGS] as const) assert.equal(typeof result[key], 'boolean');
  for (const [key, maximum] of Object.entries(counts)) {
    const value = result[key as keyof typeof counts];
    assert.ok(Number.isSafeInteger(value) && value >= 0 && (key === 'checkNativeRuntimes' && !result.passed || value <= maximum), `Invalid catalog count: ${key}`);
    if (result.passed) assert.equal(value, maximum, `Missing exact catalog count: ${key}`);
  }
  assert.equal(result.inferenceAttempts, result.checkRequests);
  if (result.passed) for (const key of FLAGS) assert.equal(result[key], true, `Missing catalog outcome: ${key}`);
  return result;
}

export function antigravityCatalogUiModels(body: unknown, profileId: string): ModelOption[] {
  const catalog = body as { profileId?: string; backend?: { id?: string; models?: ModelOption[]; modelCatalog?: { source?: string } } };
  assert.equal(catalog?.profileId, profileId, 'Wrong native catalog profile');
  assert.equal(catalog.backend?.id, 'antigravity', 'No provider fallback');
  assert.notEqual(catalog.backend?.modelCatalog?.source, 'fallback');
  const models = catalog.backend?.models;
  assert.ok(Array.isArray(models) && models.length >= 2, 'Native catalog needs a real non-default model');
  const ids = new Set<string>();
  for (const model of models) {
    assert.ok(typeof model.id === 'string' && model.id && !ids.has(model.id) && typeof model.label === 'string' && model.label);
    ids.add(model.id);
    if (model.supportedEffortLevels !== undefined) {
      assert.ok(Array.isArray(model.supportedEffortLevels) && model.supportedEffortLevels.length > 0);
      assert.equal(new Set(model.supportedEffortLevels).size, model.supportedEffortLevels.length);
      assert.ok(model.supportedEffortLevels.every(effort => EFFORTS.includes(effort)));
    }
  }
  assert.equal(models.filter(model => model.default).length, 1, 'Ambiguous original native default');
  return models;
}

export function assertAntigravityCatalogUiSelected(baseline: ModelOption[], selected: ModelOption[], modelId: string): EffortLevel | undefined {
  assert.deepEqual(selected.map(model => [model.id, model.label, !!model.default]), baseline.map(model => [model.id, model.label, !!model.default]),
    'Selected discovery changed baseline choices or original default');
  assert.ok(baseline.some(model => model.id === modelId && !model.default), 'Use an actual non-default model');
  const model = selected.find(model => model.id === modelId);
  assert.ok(model, 'Selected native model is missing');
  if (!model.supportedEffortLevels?.length) {
    assert.equal(selected.some(model => model.supportedEffortLevels?.length), false, 'Effort leaked to an unselected model');
    return undefined;
  }
  assert.equal(selected.filter(model => model.supportedEffortLevels?.length).length, 1, 'Effort leaked to an unselected model');
  return model.supportedEffortLevels.includes('low') ? 'low' : model.supportedEffortLevels[0];
}

export function assertAntigravityCatalogUiCheck(body: unknown, profileId: string, modelCount: number): void {
  const response = body as { result?: { profileId?: string; harness?: string; available?: boolean; authenticated?: boolean;
    status?: string; modelsAvailable?: boolean; modelCount?: number; modelListError?: string; antigravity?: { reason?: string } } };
  const result = response?.result;
  assert.equal(result?.profileId, profileId); assert.equal(result?.harness, 'antigravity');
  assert.equal(result?.available, true); assert.equal(result?.authenticated, true); assert.equal(result?.status, 'ok');
  assert.equal(result?.antigravity?.reason, 'verified');
  assert.equal(result?.modelsAvailable, true); assert.equal(result?.modelCount, modelCount); assert.equal(result?.modelListError, undefined);
}

/** A whole-scope guard also covers other conversations/profiles and automatic background sends. */
export function antigravityCatalogUiRequest(method: string, url: string, base: string, profileId: string, checkExpected: boolean): 'check' | 'read' {
  const target = new URL(url), origin = new URL(base);
  assert.equal(target.origin, origin.origin, 'Catalog fixture must remain loopback-only');
  if (method === 'GET' || method === 'HEAD') return 'read';
  const endpoint = `/api/chat/cli-profiles/${encodeURIComponent(profileId)}/test`;
  if (method === 'POST' && target.pathname === endpoint) { assert.ok(checkExpected, 'Unexpected or repeated Check login'); return 'check'; }
  if (method === 'PATCH' && /^\/api\/chat\/conversations\/[a-f0-9-]+\/unread$/.test(target.pathname)) return 'read';
  assert.ok(!/\/(?:message|ocr|upload|goal|input|queue|title)(?:\/|$)/.test(target.pathname), 'No chat, processor, OCR or background inference in catalog scope');
  assert.ok(!/\/(?:auth|setup-auth|install|update|cli-updates|kb|memory|workspace-context|routines)(?:\/|$)/.test(target.pathname),
    'No auth/login/install/update or workflow action in catalog scope');
  assert.equal(target.pathname, '/api/chat/settings', 'Only the production Check login settings save is admitted');
  assert.equal(method, 'PUT'); return 'read';
}

export interface AntigravityCatalogUiScopeContext {
  page: Page;
  base: string;
  headers: Record<string, string>;
  workspace: string;
  profileId: string;
  profileName: string;
  result: AntigravityCatalogUiScopeResult;
  /** Cumulative detached root identities from the existing fixture's checked native watcher. */
  nativeRootCount(): Promise<number>;
  onAttempt(): void;
  onStage(stage: string): void;
}

/** Only timing is controlled: held metadata retains the actual production/native status and bytes. */
export async function runAntigravityCatalogUiScope(context: AntigravityCatalogUiScopeContext): Promise<AntigravityCatalogUiScopeResult> {
  const { page, result } = context, base = new URL(context.base);
  assert.equal(base.protocol, 'http:'); assert.equal(base.hostname, '127.0.0.1'); assert.equal(base.pathname, '/');
  assert.equal(base.search, ''); assert.equal(base.hash, ''); assert.ok(path.isAbsolute(context.workspace));
  const metadataPath = `/api/chat/cli-profiles/${encodeURIComponent(context.profileId)}/metadata`;
  let violation: unknown, checkExpected = false, checking = false;
  let releaseCheck!: () => void; const checkDone = new Promise<void>(resolve => { releaseCheck = resolve; });
  const guard = async (route: Route) => {
    try {
      const request = route.request();
      // Settings eagerly asks for an update check; keep this catalog-only fixture from executing it.
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat/cli-updates/check') { await route.abort(); return; }
      const kind = antigravityCatalogUiRequest(request.method(), request.url(), context.base, context.profileId, checkExpected);
      if (kind === 'check') {
        checkExpected = false; assert.equal(result.checkRequests, 0, 'Exactly one Check login; never retry');
        context.onAttempt(); result.checkRequests++; result.inferenceAttempts++;
        const before = await context.nativeRootCount();
        const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 150_000 });
        result.checkNativeRuntimes = (await context.nativeRootCount()) - before;
        assert.equal(result.checkNativeRuntimes, 1, 'Check login started a redundant second native runtime');
        assert.equal(response.status(), 200); assertAntigravityCatalogUiCheck(await response.json(), context.profileId, baseline.length);
        result.checkLoginFreshInference = true; result.checkLoginCatalogReused = true;
        await route.fulfill({ response }); checking = false; releaseCheck(); return;
      }
      if (checking && new URL(request.url()).pathname === metadataPath) await checkDone;
      await route.continue();
    } catch (error) { violation ??= error; checking = false; releaseCheck(); await route.abort(); }
  };
  const check = () => { if (violation) throw violation; };
  const deadline = setTimeout(() => { void page.close().catch(() => {}); }, ANTIGRAVITY_CATALOG_UI_LIMITS.deadlineMs);
  let baseline: ModelOption[] = [];
  const metadata = (model?: string) => `${context.base}${metadataPath}${model ? `?model=${encodeURIComponent(model)}` : ''}`;
  const responseFor = (model?: string) => page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === metadataPath && new URL(response.url()).searchParams.get('model') === (model ?? null));
  try {
    await page.route(`${context.base}/api/**`, guard);
    context.onStage('settings-catalog'); await page.goto(`${context.base}/v2/`);
    await page.getByTitle('Settings', { exact: true }).click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'CLI Profiles', exact: true }).click();
    const card = page.locator('.cli-card').filter({ hasText: context.profileName });
    if (await card.locator('.cli-card-head').getAttribute('aria-expanded') !== 'true') await card.locator('.cli-card-head').click();
    const region = card.getByRole('region', { name: ANTIGRAVITY_CATALOG_UI_SELECTORS.catalogRegion, exact: true });
    await expect(region).toBeVisible();
    const discovered = responseFor(); await region.getByRole('button', { name: ANTIGRAVITY_CATALOG_UI_SELECTORS.discover, exact: true }).click();
    const response = await discovered; assert.equal(response.status(), 200); baseline = antigravityCatalogUiModels(await response.json(), context.profileId);
    const originalDefault = baseline.find(model => model.default)!;
    assert.equal(baseline.filter(model => model.supportedEffortLevels?.length).length, 1);
    assert.ok(originalDefault.supportedEffortLevels?.length, 'Baseline effort must belong only to its original default');
    for (const model of baseline) await expect(region).toContainText(model.label);
    assert.equal(result.inferenceAttempts, 0); result.settingsBaselineCatalog = true; result.discoveryWithoutPrompt = true; check();
    checking = true; checkExpected = true; const checked = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === `/api/chat/cli-profiles/${encodeURIComponent(context.profileId)}/test`);
    await card.getByRole('button', { name: ANTIGRAVITY_CATALOG_UI_SELECTORS.check, exact: true }).click();
    assert.equal((await checked).status(), 200); check();
    await expect(card.locator('.cli-auth-log')).toContainText('verified by one fresh request');

    const alternative = baseline.find(model => !model.default)!;
    const selectedResponse = await page.request.get(metadata(alternative.id)); assert.equal(selectedResponse.status(), 200);
    const selected = antigravityCatalogUiModels(await selectedResponse.json(), context.profileId);
    const alternateEffort = assertAntigravityCatalogUiSelected(baseline, selected, alternative.id);
    const effort = alternateEffort || originalDefault.supportedEffortLevels![0];
    const unavailableEffort = EFFORTS.find(value => !(selected.find(model => model.id === alternative.id)!.supportedEffortLevels || []).includes(value));
    assert.ok(unavailableEffort, 'Native scope needs an explicit unsupported effort to test preservation');
    const missingModel = 'synthetic-unavailable-antigravity-model'; assert.ok(!baseline.some(model => model.id === missingModel));
    const conversationIds: string[] = [];
    for (const selection of [{ model: alternative.id, effort: unavailableEffort }, { model: missingModel, effort: unavailableEffort },
      { model: alternative.id, effort: unavailableEffort }]) {
      const created = await page.request.post(`${context.base}/api/chat/conversations`, { headers: context.headers,
        data: { title: `Antigravity catalog ${conversationIds.length}`, workingDir: context.workspace, backend: 'antigravity', cliProfileId: context.profileId, ...selection } });
      assert.equal(created.status(), 200); const conversation = await created.json(); conversationIds.push(conversation.id);
      for (const feature of ['memory', 'kb', 'workspace-context', 'routines']) {
        const disabled = await page.request.put(`${context.base}/api/chat/workspaces/${conversation.workspaceId}/${feature}/enabled`, { headers: context.headers, data: { enabled: false } });
        assert.equal(disabled.status(), 200);
      }
    }
    const read = async (id: string) => { const response = await page.request.get(`${context.base}/api/chat/conversations/${id}`); assert.equal(response.status(), 200); return response.json(); };
    for (const mobile of [false, true]) {
      const side = mobile ? 'mobile' : 'desktop'; context.onStage(`${side}-catalog`);
      await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 });
      const open = async (id: string, reload = false) => {
        if (reload) await page.reload(); else await page.goto(`${context.base}/${mobile ? 'mobile' : 'v2'}/`);
        const conversation = await read(id);
        if (mobile) await page.locator('.conversation-card').filter({ hasText: conversation.title }).click();
        else { await page.getByLabel('Workspace filter').selectOption(conversation.workspaceId); await page.locator(`.sb-row[data-conv-id="${id}"]`).click(); }
        if (mobile) await page.locator('.composer-profile').click();
      };
      const dialog = () => page.getByRole('dialog').filter({ hasText: 'Run Settings' });
      const modelPick = () => page.getByLabel('Model', { exact: true });
      const effortPick = () => page.getByLabel('Adaptive reasoning effort', { exact: true });
      const chooseModel = async (model: ModelOption) => {
        if (mobile) await dialog().getByRole('button', { name: model.label, exact: true }).click();
        else await modelPick().selectOption(model.id);
      };
      const assertSelection = async (model: string, expectedEffort: EffortLevel, unavailable = false) => {
        if (mobile) {
          const label = unavailable ? `${model} (saved)` : baseline.find(item => item.id === model)!.label;
          await expect(dialog().getByRole('button', { name: label, exact: true })).toHaveClass(/selected/);
          await expect(dialog().getByRole('button', { name: `${expectedEffort} (saved)`, exact: true })).toHaveClass(/selected/);
        } else { await expect(modelPick()).toHaveValue(model); await expect(effortPick()).toHaveValue(expectedEffort); }
      };
      const discovered = responseFor(alternative.id); await open(conversationIds[0]);
      const native = await discovered; assert.equal(native.status(), 200);
      const models = antigravityCatalogUiModels(await native.json(), context.profileId);
      assert.equal(assertAntigravityCatalogUiSelected(baseline, models, alternative.id), alternateEffort); result.selectedModelDiscoveries++;
      await assertSelection(alternative.id, unavailableEffort);
      if (!alternateEffort) {
        const defaultResponse = responseFor(originalDefault.id); await chooseModel(originalDefault);
        const nativeDefault = await defaultResponse; assert.equal(nativeDefault.status(), 200);
        const current = antigravityCatalogUiModels(await nativeDefault.json(), context.profileId);
        assert.deepEqual(current, baseline, 'Explicit default-model discovery must retain its actual efforts');
      }
      const offered = alternateEffort ? models.find(model => model.id === alternative.id)!.supportedEffortLevels! : originalDefault.supportedEffortLevels!;
      if (mobile) for (const value of offered) {
        await expect(dialog().getByRole('button', { name: value, exact: true })).toBeEnabled();
      } else for (const value of offered) {
        await expect(effortPick().locator(`option[value="${value}"]`)).toBeEnabled();
      }
      if (mobile) {
        const choice = dialog().getByRole('button', { name: effort, exact: true }); await choice.click();
        await expect(choice).toHaveClass(/selected/);
      } else { await effortPick().selectOption(effort); await expect(effortPick()).toHaveValue(effort); }
      assert.equal((await read(conversationIds[0])).effort, unavailableEffort, 'Catalog selection must not submit or rewrite saved conversation choices');
      result[mobile ? 'mobileSelectedEffort' : 'desktopSelectedEffort'] = true;
      const reloaded = responseFor(alternative.id); await open(conversationIds[0], true);
      const reloadResponse = await reloaded; assert.equal(reloadResponse.status(), 200);
      assertAntigravityCatalogUiSelected(baseline, antigravityCatalogUiModels(await reloadResponse.json(), context.profileId), alternative.id);
      await assertSelection(alternative.id, unavailableEffort);
      result[mobile ? 'mobileReloadRetained' : 'desktopReloadRetained'] = true;

      let release!: () => void, ready!: () => void, forwarded!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      const holding = new Promise<void>(resolve => { ready = resolve; });
      const delivered = new Promise<void>(resolve => { forwarded = resolve; });
      let heldOnce = false;
      const hold = async (route: Route) => {
        if (new URL(route.request().url()).searchParams.get('model') !== originalDefault.id || heldOnce) { await route.fallback(); return; }
        heldOnce = true;
        try {
          const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 120_000 }); assert.equal(response.status(), 200);
          const models = antigravityCatalogUiModels(await response.json(), context.profileId);
          assert.deepEqual(models.map(model => [model.id, !!model.default]), baseline.map(model => [model.id, !!model.default]));
          result.heldNativeResponses++; ready(); await held; await route.fulfill({ response });
        } catch (error) { violation ??= error; ready(); await route.abort(); }
        finally { forwarded(); }
      };
      await page.route(`${context.base}${metadataPath}*`, hold);
      try {
        await chooseModel(originalDefault); await holding; check();
        if (mobile) {
          // Pending mobile discovery intentionally offers no unowned model list.
          await dialog().getByRole('button', { name: 'Close', exact: true }).click();
          await page.getByRole('button', { name: 'Back', exact: true }).click();
          const newer = await read(conversationIds[2]);
          await page.locator('.conversation-card').filter({ hasText: newer.title }).click();
          await page.locator('.composer-profile').click();
        } else await chooseModel(alternative);
        await assertSelection(alternative.id, unavailableEffort);
        release(); await delivered; await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
        await assertSelection(alternative.id, unavailableEffort); check();
        if (alternateEffort) {
          if (mobile) await expect(dialog().getByRole('button', { name: effort, exact: true })).toBeEnabled();
          else await expect(effortPick().locator(`option[value="${effort}"]`)).toBeEnabled();
        } else if (mobile) await expect(dialog().getByRole('button', { name: effort, exact: true })).toHaveCount(0);
        else await expect(effortPick().locator(`option[value="${effort}"]`)).toHaveCount(0);
        result[mobile ? 'mobileNewerModelOwned' : 'desktopNewerModelOwned'] = true;
      } finally { release(); await page.unroute(`${context.base}${metadataPath}*`, hold); }
      for (const reload of [false, true]) {
        const rejected = responseFor(missingModel); await open(conversationIds[1], reload);
        assert.ok((await rejected).status() >= 400, 'Missing saved model must not silently discover a replacement');
        if (mobile) await expect(dialog().getByRole('button', { name: alternative.label, exact: true })).toBeEnabled();
        else await expect(modelPick().locator(`option[value="${alternative.id}"]`)).toBeEnabled();
        await assertSelection(missingModel, unavailableEffort, true);
        if (mobile) {
          await expect(dialog().getByRole('button', { name: `${missingModel} (saved)`, exact: true })).toBeDisabled();
          await expect(dialog().getByRole('button', { name: `${unavailableEffort} (saved)`, exact: true })).toBeDisabled();
        } else await expect(effortPick()).toBeDisabled();
      }
      const saved = await read(conversationIds[1]); assert.equal(saved.model, missingModel); assert.equal(saved.effort, unavailableEffort);
      result[mobile ? 'mobileUnavailableRetained' : 'desktopUnavailableRetained'] = true;
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); check();
    }
    const final = await page.request.get(metadata()); assert.equal(final.status(), 200);
    assert.deepEqual(antigravityCatalogUiModels(await final.json(), context.profileId), baseline);
    result.baselineDefaultRetained = true;
    for (const id of conversationIds) { const conversation = await read(id); assert.equal(conversation.messages.length, 0); assert.ok(!conversation.externalSessionId); }
    assert.equal(result.checkRequests, 1); check(); result.noPromptReplay = true; result.passed = true;
    return antigravityCatalogUiScopeResult(result);
  } catch (error) { result.passed = false; throw error; }
  finally { clearTimeout(deadline); checking = false; releaseCheck(); await page.unroute(`${context.base}/api/**`, guard); }
}
