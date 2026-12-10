/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as cliProfiles from '../src/contracts/cliProfiles';
import { loadFrontendModule, loadMobileModule } from './mobileModuleLoader';

const catalog = require('../web/AgentCockpitWeb/src/profileCatalog.js');
const api = { getCliProfileMetadata: jest.fn() };
const store = {
  setComposerCliProfile: jest.fn(), setComposerBackend: jest.fn(), setComposerModel: jest.fn(),
  setComposerEffort: jest.fn(), setComposerClaudeCodeMode: jest.fn(), setComposerServiceTier: jest.fn(),
};
const { useProfileBackends } = loadFrontendModule('web/AgentCockpitWeb/src/useProfileBackends.js', {
  react: require('react'), './api.js': { AgentApi: api },
}, { window });
const { default: ComposerPicks } = loadFrontendModule('web/AgentCockpitWeb/src/chat/composerPicks.jsx', {
  react: require('react'), 'react/jsx-runtime': require('react/jsx-runtime'),
  '../../../../src/contracts/cliProfiles': cliProfiles, '../useProfileBackends.js': { useProfileBackends },
  '../streamStore.js': { StreamStore: store }, '../icons.jsx': { Ico: { chevD: () => null } },
  '../shellState.jsx': { BackendInlineIcon: () => null, modelDisplayLabel: catalog.modelDisplayLabel },
  './chatHelpers.js': {
    backendIdForProfile: catalog.backendIdForProfile,
    cliHarnessForBackend: (id: string) => id === 'claude-code-interactive' ? 'claude-code' : id,
    isClaudeBackend: (id: string) => id === 'claude-code' || id === 'claude-code-interactive',
  },
}, { window });
const { useRunSelection } = loadMobileModule('useRunSelection.ts', {
  react: require('react'), './appModel': loadMobileModule('appModel.ts'),
  '../../../src/contracts/cliProfiles': cliProfiles,
});
const profile = { id: 'saved-antigravity', name: 'Saved Antigravity', harness: 'antigravity', authMode: 'server-configured' };
const codex = { id: 'codex', name: 'Codex', harness: 'codex' };
const backend = { id: 'antigravity', label: 'Antigravity', models: [{ id: 'current', default: true, supportedEffortLevels: ['low', 'high'] }] };
const codexBackend = { ...backend, id: 'codex' };
const savedModel = 'openrouter/opaque-saved-model', savedEffort = 'opaque-effort';
const props = { convId: 'conversation', backends: [backend, codexBackend], cliProfiles: [profile, codex],
  composerCliProfileId: profile.id, composerBackend: 'antigravity', composerModel: savedModel,
  composerEffort: savedEffort };
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks(); api.getCliProfileMetadata.mockImplementation((id: string) => Promise.resolve(id === codex.id ? codexBackend : backend));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const render = async (value: Record<string, unknown> = props) => { await act(async () => root.render(createElement(ComposerPicks, value))); };
const select = (label: string) => container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
const change = async (element: HTMLSelectElement, value: string) => {
  await act(async () => { element.value = value; element.dispatchEvent(new Event('change', { bubbles: true })); });
};
const expectSavedDesktop = () => {
  expect(select('Model').value).toBe(savedModel); expect(select('Model').selectedOptions[0].disabled).toBe(true);
  expect(select('Adaptive reasoning effort').value).toBe(savedEffort);
  expect(store.setComposerModel).not.toHaveBeenCalled(); expect(store.setComposerEffort).not.toHaveBeenCalled();
  expect(store.setComposerCliProfile).not.toHaveBeenCalled();
};
function deferred() { let resolve!: (value: any) => void, reject!: (error: Error) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

test.each([false, true])('desktop explicitly selected Antigravity discovers models and retains saved choices (locked=%s)', async profileLocked => {
  await render({ ...props, profileLocked });
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id);
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id, savedModel);
  expect(select(profileLocked ? 'CLI profile locked for this session' : 'CLI Profile').value).toBe(profile.id);
  expect(select('Model').options).toHaveLength(2); expectSavedDesktop();
  expect(select('Claude Code mode')).toBeNull(); expect(select('Codex service tier')).toBeNull();
  await act(async () => window.dispatchEvent(new Event('focus')));
  expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(2);
});
test.each(['empty', 'failed', 'wrong-backend'])('desktop preserves saved choices with %s discovery and ignores global Antigravity fallback', async outcome => {
  api.getCliProfileMetadata.mockImplementation(() => outcome === 'failed' ? Promise.reject(new Error('private failure'))
    : Promise.resolve(outcome === 'empty' ? { ...backend, models: [] } : codexBackend));
  await render(); expectSavedDesktop();
  expect(select('Model').options).toHaveLength(1); expect(container.textContent).toContain('Antigravity models unavailable');
  expect(container.textContent).not.toContain('private failure');
});
test('desktop same-ID profile changes reject stale catalogs and retain saved effort for a current model', async () => {
  const old = deferred(), next = deferred(), oldEffort = deferred(), nextEffort = deferred();
  let baselineCalls = 0, effortCalls = 0;
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => !model
    ? (++baselineCalls === 1 ? old.promise : next.promise)
    : (++effortCalls === 1 ? oldEffort.promise : effortCalls === 2 ? nextEffort.promise : Promise.resolve(backend)));
  await render(); expectSavedDesktop();
  await render({ ...props, cliProfiles: [{ ...profile, command: '/changed/agy' }, codex] });
  await act(async () => old.resolve({ ...backend, models: [{ id: 'WRONG' }] }));
  await act(async () => oldEffort.resolve({ ...backend, models: [{ id: savedModel, supportedEffortLevels: ['xhigh'] }] }));
  expect(container.textContent).not.toContain('WRONG'); expectSavedDesktop();
  await act(async () => next.resolve(backend));
  await act(async () => nextEffort.resolve(backend));
  await render({ ...props, cliProfiles: [{ ...profile, command: '/changed/agy' }, codex], composerModel: 'current' });
  expect(select('Adaptive reasoning effort').value).toBe(savedEffort);
  expect(select('Adaptive reasoning effort').disabled).toBe(false);
  expect(store.setComposerEffort).not.toHaveBeenCalled();
  await change(select('Adaptive reasoning effort'), 'high');
  expect(store.setComposerEffort).toHaveBeenCalledWith('conversation', 'high');
});
test('desktop retains disabled saved identity without discovery and allows only explicit enabled replacement', async () => {
  await render({ ...props, backends: [], cliProfiles: [{ ...profile, disabled: true }, codex], profileLocked: true });
  const picker = select('Select replacement CLI profile');
  expect(picker.value).toBe(profile.id); expect(picker.selectedOptions[0].disabled).toBe(true); expectSavedDesktop();
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await change(picker, profile.id); expect(store.setComposerCliProfile).not.toHaveBeenCalled();
  await change(picker, codex.id); expect(store.setComposerCliProfile).toHaveBeenCalledWith('conversation', codex.id, 'codex');
});
test('desktop offers Antigravity for explicit new choices but never infers a sole Antigravity profile', async () => {
  await render({ ...props, composerCliProfileId: null, composerBackend: null, composerModel: null, composerEffort: null, cliProfiles: [profile] });
  const picker = select('CLI Profile'); expect(picker.value).toBe('');
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled(); expect(store.setComposerCliProfile).not.toHaveBeenCalled();
  await change(picker, profile.id); expect(store.setComposerCliProfile).toHaveBeenCalledWith('conversation', profile.id, 'antigravity');
});
test.each([null, 'deleted'])('desktop never substitutes Codex for backend-only or deleted Antigravity (profile=%s)', async composerCliProfileId => {
  await render({ ...props, composerCliProfileId, cliProfiles: [codex] });
  expectSavedDesktop(); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
});
test('desktop profile identity owns metadata even when the saved backend is stale', async () => {
  await render({ ...props, composerBackend: 'codex' });
  expect(select('CLI Profile').value).toBe(profile.id); expect(select('Codex service tier')).toBeNull();
  expect(store.setComposerCliProfile).toHaveBeenCalledWith('conversation', profile.id, 'antigravity');
  expect(store.setComposerModel).not.toHaveBeenCalled(); expect(store.setComposerEffort).not.toHaveBeenCalled();
});

test('desktop model races retain explicit effort and show only the selected model effort catalog', async () => {
  const old = deferred(), next = deferred();
  const models = [{ id: 'model-a', default: true }, { id: 'model-b' }];
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => model === 'model-a' ? old.promise
    : model === 'model-b' ? next.promise : Promise.resolve({ ...backend, models: models.map(option => ({ ...option,
      ...(option.id === 'model-a' ? { supportedEffortLevels: ['low', 'high'] } : {}) })) }));
  await render({ ...props, composerModel: 'model-a', composerEffort: 'low' });
  await render({ ...props, composerModel: 'model-b', composerEffort: 'low' });
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, 'model-a'], [profile.id, 'model-b']]);
  expect(select('Model').value).toBe('model-b'); expect(select('Model').disabled).toBe(false);
  expect(select('Adaptive reasoning effort').disabled).toBe(true);
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low']);
  await act(async () => next.resolve({ ...backend, models: models.map(model => ({ ...model,
    ...(model.id === 'model-b' ? { supportedEffortLevels: ['medium', 'high'] } : {}) })) }));
  expect(select('Model').value).toBe('model-b');
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low', 'medium', 'high']);
  expect(select('Adaptive reasoning effort').value).toBe('low');
  await act(async () => old.resolve({ ...backend, models: models.map(model => ({ ...model,
    ...(model.id === 'model-a' ? { supportedEffortLevels: ['low', 'xhigh'] } : {}) })) }));
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low', 'medium', 'high']);
  expect(store.setComposerEffort).not.toHaveBeenCalled(); expect(store.setComposerModel).not.toHaveBeenCalled();
  await render({ ...props, composerModel: 'model-a', composerEffort: 'low' });
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low', 'xhigh']);
  expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(3);
});

test('desktop omitted Antigravity effort remains runtime-owned during default and selected model discovery', async () => {
  const models = [{ id: 'current', default: true, supportedEffortLevels: ['low', 'high'] }, { id: 'other' }];
  api.getCliProfileMetadata.mockImplementation((_id: string, model?: string) => Promise.resolve({ ...backend,
    models: model === 'other' ? models.map(option => ({ ...option, supportedEffortLevels: option.id === 'other' ? ['medium', 'xhigh'] : undefined })) : models }));
  await render({ ...props, composerModel: undefined, composerEffort: undefined });
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id);
  expect(select('Adaptive reasoning effort').value).toBe(''); expect(container.textContent).toContain('Runtime default');
  expect(store.setComposerEffort).not.toHaveBeenCalled(); expect(store.setComposerModel).toHaveBeenCalledWith('conversation', 'current');
  store.setComposerModel.mockClear();
  await render({ ...props, composerModel: 'other', composerEffort: undefined });
  expect(api.getCliProfileMetadata).toHaveBeenLastCalledWith(profile.id, 'other');
  expect(select('Adaptive reasoning effort').value).toBe('');
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'medium', 'xhigh']);
  expect(store.setComposerEffort).not.toHaveBeenCalled(); expect(store.setComposerModel).not.toHaveBeenCalled();
  await change(select('Adaptive reasoning effort'), 'medium');
  expect(store.setComposerEffort).toHaveBeenCalledWith('conversation', 'medium');
  await change(select('Adaptive reasoning effort'), '');
  expect(store.setComposerEffort).toHaveBeenLastCalledWith('conversation', '');
});

test('desktop rejected unknown-model discovery retains the saved choice and actual baseline replacements without borrowing effort', async () => {
  const selected = deferred();
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => !model ? Promise.resolve(backend)
    : model === savedModel ? Promise.reject(new Error('Antigravity selection is unavailable in this session')) : selected.promise);
  await render(); expectSavedDesktop();
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, savedModel]]);
  expect(Array.from(select('Model').options).map(option => option.value)).toEqual([savedModel, 'current']);
  expect(select('Model').disabled).toBe(false); expect(select('Model').options[1].disabled).toBe(false);
  expect(container.textContent).not.toContain('Antigravity models unavailable');
  expect(container.textContent).not.toContain('Antigravity selection is unavailable');
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', savedEffort]);
  expect(select('Adaptive reasoning effort').disabled).toBe(true);
  await change(select('Model'), 'current');
  expect(store.setComposerModel).toHaveBeenCalledWith('conversation', 'current'); store.setComposerModel.mockClear();
  await render({ ...props, composerModel: 'current' });
  expect(select('Model').value).toBe('current'); expect(select('Model').disabled).toBe(false);
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', savedEffort]);
  expect(select('Adaptive reasoning effort').disabled).toBe(true);
  await act(async () => selected.resolve(backend));
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', savedEffort, 'low', 'high']);
  expect(select('Adaptive reasoning effort').disabled).toBe(false);
  await render({ ...props, composerModel: 'current' });
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, savedModel], [profile.id, 'current']]);
  expect(store.setComposerModel).not.toHaveBeenCalled(); expect(store.setComposerEffort).not.toHaveBeenCalled();
});

test.each([false, true])('desktop baseline and effort replies retain separate ownership (selected first=%s)', async selectedFirst => {
  const baseline = deferred(), selected = deferred();
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => model ? selected.promise : baseline.promise);
  await render({ ...props, composerModel: 'current', composerEffort: 'low' });
  const baselineResult = { ...backend, models: [...backend.models, { id: 'actual-replacement' }] };
  const selectedResult = { ...backend, models: [{ id: 'current', supportedEffortLevels: ['medium', 'high'] }, { id: 'SCOPED-LIST-NOT-BASELINE' }] };
  if (selectedFirst) {
    await act(async () => selected.resolve(selectedResult));
    expect(select('Model').options).toHaveLength(1); expect(select('Model').disabled).toBe(true);
    expect(select('Adaptive reasoning effort').disabled).toBe(true);
    await act(async () => baseline.resolve(baselineResult));
  } else {
    await act(async () => baseline.resolve(baselineResult));
    expect(select('Model').disabled).toBe(false); expect(select('Adaptive reasoning effort').disabled).toBe(true);
    expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low']);
    await act(async () => selected.resolve(selectedResult));
  }
  expect(Array.from(select('Model').options).map(option => option.value)).toEqual(['current', 'actual-replacement']);
  expect(container.textContent).not.toContain('SCOPED-LIST-NOT-BASELINE');
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low', 'medium', 'high']);
  expect(select('Adaptive reasoning effort').value).toBe('low'); expect(select('Adaptive reasoning effort').disabled).toBe(false);
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, 'current']]);
  expect(store.setComposerModel).not.toHaveBeenCalled(); expect(store.setComposerEffort).not.toHaveBeenCalled();
});

test('desktop failed selected query for a baseline model cannot reuse that model baseline effort', async () => {
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => model
    ? Promise.reject(new Error('private configure failure')) : Promise.resolve(backend));
  await render({ ...props, composerModel: 'current', composerEffort: 'low' });
  expect(select('Model').value).toBe('current'); expect(select('Model').disabled).toBe(false);
  expect(select('Adaptive reasoning effort').value).toBe('low'); expect(select('Adaptive reasoning effort').disabled).toBe(true);
  expect(Array.from(select('Adaptive reasoning effort').options).map(option => option.value)).toEqual(['', 'low']);
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, 'current']]);
  expect(store.setComposerEffort).not.toHaveBeenCalled(); expect(store.setComposerModel).not.toHaveBeenCalled();
});

test('desktop unavailable baseline never substitutes the selected-query list or a global provider catalog', async () => {
  api.getCliProfileMetadata.mockReset().mockImplementation((_id: string, model?: string) => model
    ? Promise.resolve(backend) : Promise.reject(new Error('private baseline failure')));
  await render(); expectSavedDesktop();
  expect(select('Model').options).toHaveLength(1);
  expect(container.textContent).toContain('Antigravity models unavailable');
  expect(select('Adaptive reasoning effort').disabled).toBe(true);
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[profile.id], [profile.id, savedModel]]);
});

test('Settings projection keeps baseline models and independent model-scoped efforts without provider fallback', () => {
  const baseline = { ...backend, models: [{ id: 'current', default: true, supportedEffortLevels: ['low'] }, { id: 'other' }] };
  const key = catalog.profileModelCatalogKey(profile.id, 'other');
  const scoped = { ...baseline, models: [{ id: 'current', default: true }, { id: 'other', supportedEffortLevels: ['medium', 'high'] }] };
  const catalogs = { [profile.id]: baseline, [key]: scoped };
  expect(key).toBe(JSON.stringify([profile.id, 'other']));
  expect(catalog.modelsForProfile([codexBackend], catalogs, profile)).toEqual(baseline.models);
  expect(catalog.effortLevelsForProfile([codexBackend], catalogs, profile, 'other')).toEqual(['medium', 'high']);
  expect(catalog.effortLevelsForProfile([backend], { [profile.id]: baseline }, profile, 'other')).toEqual([]);
  expect(catalog.effortLevelsForProfile([backend], { ...catalogs, [key]: null }, profile, 'other')).toEqual([]);
  expect(catalog.effortLevelsForProfile([backend], { ...catalogs, [catalog.profileModelCatalogKey(profile.id, 'current')]: null }, profile, 'current')).toEqual([]);
  expect(catalog.effortLevelsForProfile([backend], { ...catalogs, [key]: codexBackend }, profile, 'other')).toEqual([]);
  expect(catalog.modelsForProfile([backend, codexBackend], {}, profile)).toEqual([]);
  expect(catalog.effortLevelsForProfile([backend], {}, profile, 'current')).toEqual([]);
});

test.each(['claude-code', 'claude-code-interactive', 'codex', 'grok-build', 'cortex-code', 'copilot'])('desktop %s keeps unscoped catalogs and its existing effort reconciliation', async id => {
  const existing = { id: 'existing', name: 'Existing', harness: id === 'claude-code-interactive' ? 'claude-code' : id,
    protocol: id === 'claude-code-interactive' ? 'interactive' : undefined, cortexCode: { connection: 'fixture' } };
  const metadata = { ...backend, id, models: [{ id: 'current', default: true, supportedEffortLevels: ['low', 'high'] }, { id: 'other', supportedEffortLevels: ['low', 'high'] }] };
  api.getCliProfileMetadata.mockResolvedValue(metadata);
  await render({ ...props, backends: [metadata], cliProfiles: [existing], composerCliProfileId: existing.id,
    composerBackend: id, composerModel: 'current', composerEffort: undefined });
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[existing.id]]);
  expect(select('Adaptive reasoning effort').value).toBe('high'); expect(store.setComposerEffort).toHaveBeenCalledWith('conversation', 'high');
  await render({ ...props, backends: [metadata], cliProfiles: [existing], composerCliProfileId: existing.id,
    composerBackend: id, composerModel: 'other', composerEffort: 'low' });
  expect(api.getCliProfileMetadata.mock.calls).toEqual([[existing.id]]);
  expect(select('Adaptive reasoning effort').value).toBe('low');
});

const conversation = { id: 'conversation', cliProfileId: profile.id, backend: 'antigravity', model: savedModel, effort: savedEffort, messages: [] };
const settings = { cliProfiles: [profile, codex], defaultCliProfileId: profile.id, defaultBackend: 'antigravity', defaultModel: savedModel, defaultEffort: savedEffort };
let mobile: any;
function MobileHarness({ options }: any) { mobile = useRunSelection(options); return createElement('output', null, mobile.selectedEffort); }
async function renderMobile(overrides: Record<string, unknown> = {}) {
  const options = { activeConversation: conversation, settings, backends: [backend, codexBackend], clientRef: { current: api }, onError: jest.fn(), ...overrides };
  await act(async () => root.render(createElement(MobileHarness, { options })));
}
const expectSavedMobile = () => {
  expect(mobile.selectedCliProfileId).toBe(profile.id); expect(mobile.selectedModel).toBe(savedModel); expect(mobile.selectedEffort).toBe(savedEffort);
  expect(mobile.goalCapable).toBe(false); expect(mobile.claudeCodeModeEnabled).toBe(false); expect(mobile.serviceTierEnabled).toBe(false);
};
test.each([false, true])('mobile hydrates explicit Antigravity and discovers without rewriting effort (messages=%s)', async hasMessages => {
  const saved = { ...conversation, messages: hasMessages ? [{ role: 'user', content: 'existing' }] : [] };
  await renderMobile({ activeConversation: saved }); await act(async () => mobile.hydrateSelectionFromConversation(saved));
  expectSavedMobile(); expect(mobile.runtimeImplemented).toBe(true); expect(mobile.availableProfiles).toEqual([profile, codex]);
  expect(mobile.profileSelectionLocked).toBe(hasMessages); expect(api.getCliProfileMetadata).toHaveBeenCalledTimes(1);
  expect(mobile.selectedBackendMetadata).toEqual(backend);
});
test.each(['empty', 'failed', 'wrong-backend'])('mobile retains explicit model/effort through %s catalogs', async outcome => {
  api.getCliProfileMetadata.mockImplementation(() => outcome === 'failed' ? Promise.reject(new Error('catalog failed'))
    : Promise.resolve(outcome === 'empty' ? { ...backend, models: [] } : codexBackend));
  await renderMobile(); await act(async () => mobile.hydrateSelectionFromConversation(conversation)); expectSavedMobile();
  expect(mobile.supportedEfforts).toEqual([]);
});
test('mobile rejects late same-ID catalogs and retains a noncurrent effort for a current selected model', async () => {
  const old = deferred(), next = deferred(), current = deferred();
  api.getCliProfileMetadata.mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise).mockReturnValueOnce(current.promise);
  await renderMobile(); await act(async () => mobile.hydrateSelectionFromConversation(conversation));
  await renderMobile({ settings: { ...settings, cliProfiles: [{ ...profile, command: '/changed/agy' }, codex] } });
  await act(async () => old.resolve({ ...backend, models: [{ id: 'WRONG', supportedEffortLevels: ['high'] }] }));
  expect(mobile.selectedBackendMetadata).toBeUndefined(); expectSavedMobile();
  await act(async () => next.resolve(backend)); await act(async () => mobile.setSelectedModel('current'));
  expect(api.getCliProfileMetadata).toHaveBeenLastCalledWith(profile.id, 'current');
  expect(mobile.supportedEfforts).toEqual([]); expect(mobile.selectedEffort).toBe(savedEffort);
  await act(async () => current.resolve(backend));
  expect(mobile.supportedEfforts).toEqual(['low', 'high']); expect(mobile.selectedEffort).toBe(savedEffort);
});
test('mobile disabled saved profiles keep identity, skip discovery and allow explicit repair despite historical messages', async () => {
  const saved = { ...conversation, messages: [{ role: 'user', content: 'existing' }] };
  await renderMobile({ activeConversation: saved, settings: { ...settings, cliProfiles: [{ ...profile, disabled: true }, codex] } });
  await act(async () => mobile.hydrateSelectionFromConversation(saved)); expectSavedMobile();
  expect(mobile.runtimeImplemented).toBe(false); expect(mobile.profileSelectionLocked).toBe(false); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await act(async () => { mobile.chooseProfile(profile.id); mobile.chooseProfile('missing'); }); expectSavedMobile();
  await act(async () => mobile.chooseProfile(codex.id)); expect(mobile.selectedCliProfileId).toBe(codex.id);
  expect(mobile.selectedModel).toBeUndefined(); expect(api.getCliProfileMetadata).toHaveBeenCalledWith(codex.id);
});
test('mobile backend-only historical Antigravity never inherits the global Codex default', async () => {
  const saved = { ...conversation, cliProfileId: undefined, messages: [{ role: 'user', content: 'existing' }] };
  await renderMobile({ activeConversation: saved, settings: { ...settings, defaultCliProfileId: codex.id, defaultBackend: 'codex' } });
  await act(async () => mobile.hydrateSelectionFromConversation(saved));
  expect(mobile.selectedCliProfileId).toBeUndefined(); expect(mobile.selectedModel).toBe(savedModel); expect(mobile.selectedEffort).toBe(savedEffort);
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
});
test('mobile missing saved profile permits explicit repair but never discovers or silently substitutes a runnable default', async () => {
  const saved = { ...conversation, cliProfileId: 'deleted', messages: [{ role: 'user', content: 'existing' }] };
  await renderMobile({ activeConversation: saved, settings: { ...settings, cliProfiles: [codex], defaultCliProfileId: codex.id } });
  await act(async () => mobile.hydrateSelectionFromConversation(saved));
  expect(mobile.selectedCliProfileId).toBe('deleted'); expect(mobile.selectedModel).toBe(savedModel); expect(mobile.selectedEffort).toBe(savedEffort);
  expect(mobile.profileSelectionLocked).toBe(false); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await act(async () => mobile.chooseProfile(codex.id)); expect(mobile.selectedCliProfileId).toBe(codex.id);
});
test('mobile Antigravity profile identity denies goal, mode and speed controls despite a stale saved Codex backend', async () => {
  const saved = { ...conversation, backend: 'codex', messages: [{ role: 'user', content: 'existing' }] };
  await renderMobile({ activeConversation: saved }); await act(async () => mobile.hydrateSelectionFromConversation(saved));
  expect(mobile.selectedBackendID).toBe('antigravity'); expect(mobile.selectedBackendMetadata).toEqual(backend);
  expect(mobile.goalCapable).toBe(false); expect(mobile.claudeCodeModeEnabled).toBe(false); expect(mobile.serviceTierEnabled).toBe(false);
  expect(mobile.selectedModel).toBe(savedModel); expect(mobile.selectedEffort).toBe(savedEffort);
});
test('mobile ignores goal metadata for Antigravity and still allows explicit new profile choices', async () => {
  api.getCliProfileMetadata.mockResolvedValue({ ...backend, capabilities: { goals: true } });
  await renderMobile(); await act(async () => mobile.chooseProfile(profile.id));
  expect(mobile.runtimeImplemented).toBe(true); expect(mobile.goalCapable).toBe(false);
  expect(mobile.selectedModel).toBeUndefined(); expect(mobile.claudeCodeModeEnabled).toBe(false);
});
test('mobile retains explicitly saved legacy defaults without inferring them for an unsaved conversation', async () => {
  await renderMobile({ settings: null, activeConversation: null }); await act(async () => mobile.hydrateSelectionDefaults(settings));
  expectSavedMobile();
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await renderMobile({ activeConversation: null });
  expectSavedMobile(); expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id, savedModel);
  api.getCliProfileMetadata.mockClear();
  await act(async () => mobile.hydrateSelectionFromConversation({ id: 'unsaved', messages: [] }));
  expect(mobile.selectedCliProfileId).toBeUndefined(); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await act(async () => mobile.chooseProfile(profile.id)); expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id);
});

test('incomplete saved Antigravity configuration remains visible and skips discovery instead of using another profile', async () => {
  const incomplete = { ...profile, configDir: '/unsupported/isolation' };
  await render({ ...props, cliProfiles: [incomplete, codex] }); expectSavedDesktop();
  expect(select('CLI Profile').selectedOptions[0].disabled).toBe(true); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
  await renderMobile({ settings: { ...settings, cliProfiles: [incomplete, codex] } });
  await act(async () => mobile.hydrateSelectionFromConversation(conversation)); expectSavedMobile();
  expect(mobile.runtimeImplemented).toBe(false); expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
});
test.each(['claude-code', 'claude-code-interactive', 'codex', 'grok-build', 'cortex-code'])('mobile keeps %s model/effort behavior', async id => {
  const existing = { id: 'existing', name: 'Existing', harness: id === 'claude-code-interactive' ? 'claude-code' : id,
    protocol: id === 'claude-code-interactive' ? 'interactive' : undefined, cortexCode: { connection: 'fixture' } };
  const metadata = { ...backend, id, models: [{ id: 'current', supportedEffortLevels: ['high', 'xhigh'] }] };
  api.getCliProfileMetadata.mockResolvedValue(metadata);
  await renderMobile({ settings: { cliProfiles: [existing, profile] }, backends: [metadata] });
  await act(async () => mobile.hydrateSelectionFromConversation({ ...conversation, cliProfileId: existing.id, backend: id, model: 'current', effort: 'xhigh' }));
  expect(mobile.selectedModel).toBe('current'); expect(mobile.selectedEffort).toBe('xhigh');
  expect(mobile.claudeCodeModeEnabled).toBe(id.startsWith('claude-code')); expect(mobile.serviceTierEnabled).toBe(id === 'codex');
});
