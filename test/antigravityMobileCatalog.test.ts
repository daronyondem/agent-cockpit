/** @jest-environment jsdom */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import ts from 'typescript';
import { act, createElement, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as cliProfiles from '../src/contracts/cliProfiles';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';
import type { BackendMetadata } from '../src/contracts/responses';

const appModel = loadMobileModule('appModel.ts');
const { useRunSelection } = loadFrontendModule('mobile/AgentCockpitPWA/src/useRunSelection.ts', {
  react: require('react'), './appModel': appModel, '../../../src/contracts/cliProfiles': cliProfiles,
}, {
  setInterval: (callback: () => void, delay: number) => setInterval(callback, delay),
  clearInterval: (timer: ReturnType<typeof setInterval>) => clearInterval(timer),
});
const jsx = { 'react/jsx-runtime': require('react/jsx-runtime') };
const { RunSettingsModal } = loadMobileModule('mobileConversationModals.tsx', {
  ...jsx, react: require('react'), './appModel': appModel, '../../../src/contracts/cliProfiles': cliProfiles,
  './mobileIcons': loadMobileModule('mobileIcons.tsx', jsx), './mobilePrimitives': loadMobileModule('mobilePrimitives.tsx', jsx),
});
const profile = { id: 'mobile-antigravity', name: 'Antigravity', harness: 'antigravity', authMode: 'server-configured' };
const codex = { id: 'codex', name: 'Codex', harness: 'codex' };
const nativeDefault = 'native-default';
const alternate = 'publisher/model?branch=a&percent=%# spaced';
const conversation = { id: 'mobile', cliProfileId: profile.id, backend: 'antigravity', model: alternate, effort: 'xhigh', messages: [] };
const settings = { cliProfiles: [profile, codex], defaultCliProfileId: codex.id, defaultBackend: 'codex',
  defaultModel: 'global-codex-model', defaultEffort: 'high' };
const api = { getCliProfileMetadata: jest.fn() };
const onError = jest.fn();
let container: HTMLDivElement, root: Root, selection: any;

function catalog(model = nativeDefault, label = 'Antigravity'): BackendMetadata {
  return { id: 'antigravity', label, models: [
    { id: nativeDefault, label: nativeDefault, default: true, ...(model === nativeDefault ? { supportedEffortLevels: ['low', 'high'] } : {}) },
    { id: alternate, label: alternate, ...(model === alternate ? { supportedEffortLevels: ['medium'] } : {}) },
  ] };
}
function deferred() {
  let resolve!: (value: any) => void, reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function Harness({ options }: any) {
  selection = useRunSelection(options);
  return createElement(RunSettingsModal as ComponentType<any>, {
    profiles: selection.availableProfiles, selectedProfile: selection.selectedProfile,
    runtimeImplemented: selection.runtimeImplemented, selectedCliProfileId: selection.selectedCliProfileId,
    selectedBackendID: selection.selectedBackendID, selectedBackendMetadata: selection.selectedBackendMetadata,
    selectedModel: selection.selectedModel, selectedEffort: selection.selectedEffort,
    supportedEfforts: selection.supportedEfforts, locked: selection.profileSelectionLocked,
    claudeCodeModeEnabled: selection.claudeCodeModeEnabled, serviceTierEnabled: selection.serviceTierEnabled,
    onClose: jest.fn(), onProfile: selection.chooseProfile, onModel: selection.setSelectedModel,
    onEffort: selection.setSelectedEffort, onClaudeCodeMode: selection.setSelectedClaudeCodeMode,
    onServiceTier: selection.setSelectedServiceTier,
  });
}
async function renderHook(overrides: Record<string, unknown> = {}) {
  const options = { activeConversation: conversation, settings, clientRef: { current: api }, onError,
    backends: [catalog(nativeDefault, 'Forbidden provider fallback')], ...overrides };
  await act(async () => root.render(createElement(Harness, { options })));
}
const button = (label: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === label);
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks(); api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => Promise.resolve(catalog(model)));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); jest.useRealTimers(); });

function loadApi(fetch: jest.Mock) {
  const sourcePath = path.resolve(__dirname, '../mobile/AgentCockpitPWA/src/api.ts');
  const transformed = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    transformers: { before: [context => source => {
      const visit: ts.Visitor = node => ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword
        ? context.factory.createIdentifier('testImportMeta') : ts.visitEachChild(node, visit, context);
      return ts.visitNode(source, visit) as ts.SourceFile;
    }] },
  }).outputText;
  const module = { exports: {} as Record<string, any> };
  vm.runInNewContext(transformed, { module, exports: module.exports, URL, fetch, testImportMeta: { env: {} } });
  return new module.exports.AgentCockpitAPI('http://localhost/');
}
test('mobile API transports the opaque selected model without altering defaults and omits absent model queries', async () => {
  const metadata = catalog(alternate);
  const fetch = jest.fn(async (url: string) => ({ ok: true,
    json: async () => new URL(url).pathname === '/api/csrf-token' ? { csrfToken: 'fixture' } : { backend: metadata } }));
  const client = loadApi(fetch);
  expect(await client.getCliProfileMetadata('profile/with space', alternate)).toEqual(metadata);
  await client.getCliProfileMetadata('profile/with space');
  const requests = fetch.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/metadata'));
  expect(requests).toHaveLength(2);
  expect(new URL(requests[0][0]).pathname).toBe('/api/chat/cli-profiles/profile%2Fwith%20space/metadata');
  expect(new URL(requests[0][0]).searchParams.get('model')).toBe(alternate);
  expect(new URL(requests[1][0]).search).toBe('');
  expect(metadata.models![0].default).toBe(true); expect(metadata.models![1].default).toBeUndefined();
});
test.each([false, true])('explicit selected model owns effort discovery without rewriting saved choices (locked=%s)', async locked => {
  const saved = { ...conversation, messages: locked ? [{ role: 'user', content: 'existing' }] : [] };
  await renderHook({ activeConversation: saved }); await act(async () => selection.hydrateSelectionFromConversation(saved));
  expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(1);
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id, alternate);
  expect(selection.supportedEfforts).toEqual(['medium']); expect(selection.selectedModelMetadata.id).toBe(alternate);
  expect(selection.selectedBackendMetadata.models.find((model: any) => model.default).id).toBe(nativeDefault);
  expect(selection.selectedModel).toBe(alternate); expect(selection.selectedEffort).toBe('xhigh');
  expect(button('xhigh (saved)')?.disabled).toBe(true); expect(button('medium')?.disabled).toBe(false);
  expect(selection.profileSelectionLocked).toBe(locked);
  await act(async () => button('medium')!.click()); expect(selection.selectedEffort).toBe('medium');
  expect(selection.goalCapable).toBe(false); expect(selection.claudeCodeModeEnabled).toBe(false); expect(selection.serviceTierEnabled).toBe(false);
});
test('an explicit new profile discovers native default efforts but leaves model and effort overrides omitted', async () => {
  await renderHook({ activeConversation: null }); await act(async () => selection.chooseProfile(profile.id));
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id);
  expect(selection.selectedModelMetadata.id).toBe(nativeDefault); expect(selection.supportedEfforts).toEqual(['low', 'high']);
  expect(selection.selectedModel).toBeUndefined(); expect(selection.selectedEffort).toBeUndefined();
  await act(async () => selection.setSelectedModel(alternate));
  expect(api.getCliProfileMetadata).toHaveBeenLastCalledWith(profile.id, alternate);
  expect(selection.supportedEfforts).toEqual(['medium']); expect(selection.selectedEffort).toBeUndefined();
  await act(async () => window.dispatchEvent(new Event('focus'))); expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(2);
});
test.each(['antigravity', 'codex'])('saved Antigravity identity does not inherit omitted model or effort from global defaults (backend=%s)', async backend => {
  const saved = { ...conversation, backend, model: undefined, effort: undefined };
  await renderHook({ activeConversation: saved }); await act(async () => selection.hydrateSelectionFromConversation(saved));
  expect(selection.selectedBackendID).toBe('antigravity'); expect(selection.selectedModel).toBeUndefined(); expect(selection.selectedEffort).toBeUndefined();
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id); expect(selection.supportedEfforts).toEqual(['low', 'high']);
});
test('hydrating saved Antigravity defaults does not synthesize high from supported efforts', async () => {
  const savedSettings = { ...settings, defaultCliProfileId: profile.id, defaultBackend: 'antigravity', defaultModel: alternate, defaultEffort: undefined };
  await renderHook({ activeConversation: null, settings: savedSettings }); await act(async () => selection.hydrateSelectionDefaults(savedSettings));
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id, alternate); expect(selection.selectedEffort).toBeUndefined();
  await act(async () => selection.hydrateSelectionDefaults({ ...savedSettings, defaultEffort: 'xhigh' }));
  expect(selection.selectedEffort).toBe('xhigh'); expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(1);
});
test.each([false, true])('late old-model completion cannot override the current selected-model catalog (failure=%s)', async failed => {
  const old = deferred(), latest = deferred(); api.getCliProfileMetadata.mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, model: nativeDefault }));
  await act(async () => selection.setSelectedModel(alternate));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id, nativeDefault], [profile.id, alternate]]);
  expect(selection.selectedBackendMetadata).toBeUndefined(); expect(selection.supportedEfforts).toEqual([]); expect(selection.selectedEffort).toBe('xhigh');
  await act(async () => latest.resolve(catalog(alternate, 'Latest model')));
  await act(async () => { if (failed) old.reject(new Error('stale model failure')); else old.resolve(catalog(nativeDefault, 'Wrong model')); });
  expect(selection.selectedBackendMetadata.label).toBe('Latest model'); expect(selection.supportedEfforts).toEqual(['medium']);
  expect(Object.values(selection.profileMetadata)).toHaveLength(1); expect(onError).not.toHaveBeenCalled();
});
test('model-specific cache entries never expose another model effort and revisiting a model retains separate ownership', async () => {
  const revisit = deferred();
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, model: nativeDefault }));
  await act(async () => selection.setSelectedModel(alternate));
  expect(selection.supportedEfforts).toEqual(['medium']); expect(Object.values(selection.profileMetadata)).toHaveLength(2);
  api.getCliProfileMetadata.mockReturnValueOnce(revisit.promise);
  await act(async () => selection.setSelectedModel(nativeDefault));
  expect(selection.supportedEfforts).toEqual(['low', 'high']); expect(selection.selectedEffort).toBe('xhigh');
  await act(async () => revisit.resolve(catalog(nativeDefault, 'Revisited model')));
  expect(selection.selectedBackendMetadata.label).toBe('Revisited model');
  expect(Object.values(selection.profileMetadata).map((metadata: any) => metadata.models.find((model: any) => model.supportedEffortLevels)?.id).sort())
    .toEqual([nativeDefault, alternate].sort());
});
test('returning to the same model does not resurrect its earlier pending request', async () => {
  const first = deferred(), middle = deferred(), latest = deferred();
  api.getCliProfileMetadata.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(middle.promise).mockReturnValueOnce(latest.promise);
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, model: nativeDefault }));
  await act(async () => selection.setSelectedModel(alternate)); await act(async () => selection.setSelectedModel(nativeDefault));
  await act(async () => latest.resolve(catalog(nativeDefault, 'Newest generation')));
  await act(async () => { first.resolve(catalog(nativeDefault, 'Old generation')); middle.reject(new Error('Retired alternate')); });
  expect(selection.selectedBackendMetadata.label).toBe('Newest generation'); expect(onError).not.toHaveBeenCalled();
});
test.each([false, true])('same-ID profile edits isolate catalogs and reject stale completions (failure=%s)', async failed => {
  const old = deferred(), latest = deferred(); api.getCliProfileMetadata.mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  await renderHook({ settings: { ...settings, cliProfiles: [{ ...profile, env: { MODEL_SCOPE: 'changed' } }, codex] } });
  await act(async () => latest.resolve(catalog(alternate, 'Changed profile')));
  await act(async () => { if (failed) old.reject(new Error('Retired profile')); else old.resolve(catalog(alternate, 'Old profile')); });
  expect(selection.selectedBackendMetadata.label).toBe('Changed profile'); expect(selection.selectedEffort).toBe('xhigh'); expect(onError).not.toHaveBeenCalled();
  await renderHook({ settings: { ...settings, cliProfiles: [{ ...profile, env: { MODEL_SCOPE: 'changed' } }, codex] } });
  expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(2);
});
test.each(['failed', 'empty', 'wrong-backend', 'missing-model'])('unavailable %s discovery retains explicit choices without global catalog fallback', async outcome => {
  api.getCliProfileMetadata.mockImplementation(() => outcome === 'failed' ? Promise.reject(new Error('Discovery failed'))
    : Promise.resolve(outcome === 'empty' ? { id: 'antigravity', models: [] }
      : outcome === 'wrong-backend' ? { ...catalog(alternate), id: 'codex' }
        : { id: 'antigravity', models: [{ id: nativeDefault, default: true }] }));
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  expect(selection.selectedModel).toBe(alternate); expect(selection.selectedEffort).toBe('xhigh'); expect(selection.supportedEfforts).toEqual([]);
  expect(button(`${alternate} (saved)`)?.disabled).toBe(true); expect(button('xhigh (saved)')?.disabled).toBe(true);
  expect(container.textContent).not.toContain('Forbidden provider fallback'); expect(onError).toHaveBeenCalledTimes(outcome === 'failed' ? 1 : 0);
});
test('missing per-model effort metadata explains discovery without offering borrowed efforts', async () => {
  api.getCliProfileMetadata.mockResolvedValue({ ...catalog(alternate), models: [{ id: alternate }] });
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  expect(container.textContent).toContain('Antigravity effort choices are loading or unavailable for this model');
  expect(container.textContent).toContain('Omitted effort uses the native default');
  expect(button('xhigh (saved)')?.disabled).toBe(true); expect(selection.supportedEfforts).toEqual([]);
});
test('selected-model HTTP 503 recovers actual replacement models with no borrowed effort, then explicit replacement discovers its effort', async () => {
  const removed = 'absent-saved-model';
  const baseline = { ...catalog(), models: catalog().models!.filter(model => model.id === nativeDefault) };
  const fetch = jest.fn(async (url: string) => {
    const query = new URL(url);
    if (query.pathname === '/api/csrf-token') return { ok: true, json: async () => ({ csrfToken: 'fixture' }) };
    return query.searchParams.get('model') === removed
      ? { ok: false, status: 503, json: async () => ({ error: 'Selected model unavailable' }) }
      : { ok: true, json: async () => ({ backend: baseline }) };
  });
  const client = loadApi(fetch);
  await renderHook({ clientRef: { current: client } });
  await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, model: removed }));
  const queries = () => fetch.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/metadata'))
    .map(([url]) => new URL(url).searchParams.get('model'));
  expect(queries()).toEqual([removed, null]);
  expect(selection.selectedModel).toBe(removed); expect(selection.selectedEffort).toBe('xhigh');
  expect(button(`${removed} (saved)`)?.disabled).toBe(true); expect(button(nativeDefault)?.disabled).toBe(false);
  expect(selection.supportedEfforts).toEqual([]);
  expect(selection.selectedBackendMetadata.models[0].default).toBe(true);
  expect(selection.selectedBackendMetadata.models[0]).not.toHaveProperty('supportedEffortLevels');
  expect(button('high')).toBeUndefined(); expect(onError.mock.calls[0][0].status).toBe(503);
  await act(async () => button(nativeDefault)!.click());
  expect(queries()).toEqual([removed, null, nativeDefault]);
  expect(selection.supportedEfforts).toEqual(['low', 'high']); expect(selection.selectedEffort).toBe('xhigh');
  expect(button('high')?.disabled).toBe(false); expect(container.textContent).not.toContain('Forbidden provider fallback');
});
test('baseline recovery cannot validate effort even when the failed queried model is still listed', async () => {
  api.getCliProfileMetadata.mockReset().mockRejectedValueOnce(new Error('Selected scope failed')).mockResolvedValueOnce(catalog());
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, model: nativeDefault }));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id, nativeDefault], [profile.id]]);
  expect(selection.selectedModelMetadata.id).toBe(nativeDefault); expect(selection.supportedEfforts).toEqual([]);
  expect(selection.selectedEffort).toBe('xhigh'); expect(button('high')).toBeUndefined();
  expect(container.textContent).toContain('Antigravity effort choices are loading or unavailable for this model');
});
test.each(['model', 'profile', 'unmount'])('retired baseline recovery cannot publish metadata or errors after %s change', async retirement => {
  const baseline = deferred();
  api.getCliProfileMetadata.mockReset().mockRejectedValueOnce(new Error('Retired selected failure'))
    .mockReturnValueOnce(baseline.promise).mockResolvedValue(catalog(nativeDefault, 'Current owner'));
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id, alternate], [profile.id]]);
  if (retirement === 'model') await act(async () => selection.setSelectedModel(nativeDefault));
  else if (retirement === 'profile') await renderHook({ settings: { ...settings, cliProfiles: [{ ...profile, command: '/changed/agy' }, codex] } });
  else await act(async () => root.render(null));
  await act(async () => baseline.resolve(catalog(alternate, 'Retired baseline')));
  expect(onError).not.toHaveBeenCalled();
  expect(Object.values(selection.profileMetadata).some((metadata: any) => metadata.label === 'Retired baseline')).toBe(false);
  if (retirement !== 'unmount') expect(selection.selectedBackendMetadata.label).toBe('Current owner');
});
test.each(['failed', 'wrong-backend'])('failed selected-model discovery with %s baseline still cannot borrow provider models', async outcome => {
  const selectedError = new Error('Selected model failed');
  api.getCliProfileMetadata.mockReset().mockRejectedValueOnce(selectedError);
  if (outcome === 'failed') api.getCliProfileMetadata.mockRejectedValueOnce(new Error('Baseline failed'));
  else api.getCliProfileMetadata.mockResolvedValueOnce({ ...catalog(), id: 'codex' });
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id, alternate], [profile.id]]);
  expect(selection.selectedBackendMetadata).toBeUndefined(); expect(selection.supportedEfforts).toEqual([]);
  expect(selection.selectedModel).toBe(alternate); expect(selection.selectedEffort).toBe('xhigh');
  expect(onError).toHaveBeenCalledTimes(1); expect(onError).toHaveBeenCalledWith(selectedError);
});
test.each([false, true])('Runtime default clears explicit Antigravity effort without synthesizing a supported default (unavailable=%s)', async unavailable => {
  if (unavailable) api.getCliProfileMetadata.mockResolvedValue({ id: 'antigravity', models: [] });
  await renderHook(); await act(async () => selection.hydrateSelectionFromConversation(conversation));
  if (!unavailable) await act(async () => button('medium')!.click());
  const reset = button('Runtime default')!;
  expect(reset.disabled).toBe(false); expect(reset.classList.contains('selected')).toBe(false);
  await act(async () => reset.click());
  expect(selection.selectedEffort).toBeUndefined(); expect(selection.selectedModel).toBe(alternate);
  expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(1);
  if (!unavailable) expect(button('Runtime default')?.classList.contains('selected')).toBe(true);
});
test.each([false, true])('Copilot focus/timer refreshes accept only the latest request within one effect (failure=%s)', async failed => {
  jest.useFakeTimers();
  const copilot = { id: 'copilot', name: 'Copilot', harness: 'copilot' };
  const first = deferred(), focused = deferred(), latest = deferred();
  api.getCliProfileMetadata.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(focused.promise).mockReturnValueOnce(latest.promise);
  const options = { settings: { cliProfiles: [copilot] }, backends: [] };
  await renderHook(options); await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, cliProfileId: copilot.id, backend: 'copilot' }));
  await act(async () => window.dispatchEvent(new Event('focus')));
  await act(async () => jest.advanceTimersByTime(60_000));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[copilot.id], [copilot.id], [copilot.id]]);
  await act(async () => latest.resolve({ id: 'copilot', label: 'Latest Copilot', models: [{ id: alternate, supportedEffortLevels: ['low'] }] }));
  await act(async () => {
    first.resolve({ id: 'copilot', label: 'Old Copilot', models: [] });
    if (failed) focused.reject(new Error('Stale refresh')); else focused.resolve({ id: 'copilot', label: 'Old focused catalog', models: [] });
  });
  expect(selection.selectedBackendMetadata.label).toBe('Latest Copilot'); expect(selection.supportedEfforts).toEqual(['low']); expect(onError).not.toHaveBeenCalled();
  await act(async () => selection.setSelectedModel('another-model')); expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(3);
});
test.each(['claude-code', 'claude-code-interactive', 'codex', 'grok-build', 'cortex-code'])('other harness %s keeps profile-only discovery and mode/speed behavior', async backendID => {
  const other = { id: 'other', name: 'Other', harness: backendID === 'claude-code-interactive' ? 'claude-code' : backendID,
    protocol: backendID === 'claude-code-interactive' ? 'interactive' : undefined, cortexCode: { connection: 'fixture' } };
  const metadata = { id: backendID, models: [{ id: nativeDefault, supportedEffortLevels: ['high', 'xhigh'] }, { id: alternate, supportedEffortLevels: ['high', 'xhigh'] }] };
  api.getCliProfileMetadata.mockResolvedValue(metadata);
  await renderHook({ settings: { cliProfiles: [other] }, backends: [metadata] });
  await act(async () => selection.hydrateSelectionFromConversation({ ...conversation, cliProfileId: other.id, backend: backendID, model: nativeDefault }));
  await act(async () => selection.setSelectedModel(alternate));
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[other.id]]); expect(selection.selectedEffort).toBe('xhigh');
  expect(selection.claudeCodeModeEnabled).toBe(backendID.startsWith('claude-code')); expect(selection.serviceTierEnabled).toBe(backendID === 'codex');
});

test('getProfileMetadata resolves keyed Copilot goal capabilities and useGoalState preserves paused goals across refreshes', async () => {
  const { useGoalState } = loadMobileModule('useGoalState.ts', {
    react: require('react'),
    './api': { AgentAPIError: class extends Error {} },
    './appModel': appModel,
    '../../../src/contracts/goals': require('../src/contracts/goals'),
  });
  const copilot = { id: 'copilot-browser', name: 'Copilot browser fixture', harness: 'copilot' };
  const copilotMeta: BackendMetadata = {
    id: 'copilot',
    label: 'GitHub Copilot',
    capabilities: { goals: { set: true, status: 'native', pause: true, resume: true, clear: false } },
    models: [{ id: 'auto', label: 'auto' }],
  };
  const pendingMeta = deferred();
  api.getCliProfileMetadata.mockReset().mockReturnValueOnce(pendingMeta.promise);
  const pausedGoal = {
    backend: 'copilot',
    objective: 'COPILOT_UI_GOAL_PAUSE',
    status: 'paused',
    supportedActions: { clear: false, stopTurn: true, pause: true, resume: true },
    source: 'native',
  };
  const getGoal = jest.fn(async () => ({ goal: pausedGoal }));
  const copilotConv = { id: 'conv-goal', cliProfileId: copilot.id, backend: 'copilot', model: 'auto', messages: [] };
  let goalHook: any;
  function GoalHarness({ options }: any) {
    selection = useRunSelection(options);
    goalHook = useGoalState({
      activeConversation: copilotConv,
      activeConversationRef: { current: copilotConv },
      backends: [{ id: 'copilot', label: 'GitHub Copilot', capabilities: { goals: false } }],
      clientRef: { current: { getGoal } },
      profileMetadata: selection.profileMetadata,
      getProfileMetadata: selection.getProfileMetadata,
      selectedBackend: selection.selectedBackend,
      selectedBackendID: selection.selectedBackendID,
      selectedCliProfileId: selection.selectedCliProfileId,
      selectedModel: selection.selectedModel,
      selectedEffort: selection.selectedEffort,
      claudeCodeModeForRequest: selection.claudeCodeModeForRequest,
      claudeCodeModeForSelection: selection.claudeCodeModeForSelection,
      selectedServiceTier: selection.selectedServiceTier,
      selectedGoalCapability: selection.selectedGoalCapability,
      goalCapable: selection.goalCapable,
      serviceTierEnabled: selection.serviceTierEnabled,
      isStreaming: false,
      startStream: jest.fn(),
      setDraft: jest.fn(),
      setPendingAttachments: jest.fn(),
      setPendingInteraction: jest.fn(),
      setActiveConversation: jest.fn(),
      setErrorMessage: jest.fn(),
      applyServerMessage: jest.fn(),
      onError,
    });
    return null;
  }
  await act(async () => root.render(createElement(GoalHarness, {
    options: { activeConversation: copilotConv, settings: { cliProfiles: [copilot] }, clientRef: { current: api }, onError, backends: [] },
  })));
  await act(async () => selection.hydrateSelectionFromConversation(copilotConv));
  expect(selection.getProfileMetadata(copilot.id)).toBeUndefined();
  await act(async () => { await goalHook.refreshGoalState(copilotConv.id); });
  expect(getGoal).toHaveBeenCalledTimes(1);
  expect(goalHook.goal).toMatchObject({ status: 'paused', objective: 'COPILOT_UI_GOAL_PAUSE' });

  await act(async () => pendingMeta.resolve(copilotMeta));
  expect(selection.getProfileMetadata(copilot.id)).toEqual(copilotMeta);
  await act(async () => { await goalHook.refreshGoalState(copilotConv.id); });
  expect(getGoal).toHaveBeenCalledTimes(2);
  expect(goalHook.goal).toMatchObject({ status: 'paused', objective: 'COPILOT_UI_GOAL_PAUSE' });
});
