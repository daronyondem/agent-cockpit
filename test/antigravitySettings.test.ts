/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { loadFrontendModule } from './mobileModuleLoader';
import * as cliProfiles from '../src/contracts/cliProfiles';

const loadProfileBackend = jest.fn();
const catalogProjection = require('../web/AgentCockpitWeb/src/profileCatalog.js');
let profileCatalogs: Record<string, unknown>;
const api = { getCliProfileMetadata: jest.fn(), kb: { pandocStatus: jest.fn(), libreOfficeStatus: jest.fn() }, settings: {
  get: jest.fn(), backends: jest.fn(), save: jest.fn(), testCliProfile: jest.fn(), startCliProfileAuth: jest.fn(),
  getOpenCodeDraftProfileMetadata: jest.fn(), cortexConnections: jest.fn(),
} };
const metadata = { id: 'antigravity', models: [{ id: 'cached-model', supportedEffortLevels: ['cached-effort'] }] };
const antigravitySettings = loadFrontendModule('web/AgentCockpitWeb/src/screens/antigravitySettings.jsx', {
  react: require('react'), 'react/jsx-runtime': require('react/jsx-runtime'), '../profileCatalog.js': catalogProjection,
  './cliProfileAuthState.js': require('../web/AgentCockpitWeb/src/screens/cliProfileAuthState.js'),
  './useCliProfileActionState.js': require('../web/AgentCockpitWeb/src/screens/useCliProfileActionState.js'),
});
const { SettingsScreen } = loadFrontendModule('web/AgentCockpitWeb/src/screens/settingsScreen.jsx', {
  react: { ...require('react'), lazy: () => () => null }, 'react/jsx-runtime': require('react/jsx-runtime'),
  '../profileCatalog.js': require('../web/AgentCockpitWeb/src/profileCatalog.js'),
  './processorProfiles': require('../web/AgentCockpitWeb/src/screens/processorProfiles'),
  './cliProfileConfigDir.js': require('../web/AgentCockpitWeb/src/screens/cliProfileConfigDir.js'),
  './cliProfileAuthState.js': require('../web/AgentCockpitWeb/src/screens/cliProfileAuthState.js'),
  './antigravitySettings.jsx': antigravitySettings,
  './useCliProfileActionState.js': require('../web/AgentCockpitWeb/src/screens/useCliProfileActionState.js'),
  './usageStats.js': require('../web/AgentCockpitWeb/src/screens/usageStats.js'),
  '../../../../src/contracts/usagePresentation': require('../src/contracts/usagePresentation'),
  '../../../../src/contracts/cliProfiles': cliProfiles,
  '../useProfileBackends.js': { useProfileBackends: () => [profileCatalogs, loadProfileBackend] },
  '../api.js': { AgentApi: api }, '../icons.jsx': { Ico: new Proxy({}, { get: () => () => null }) },
  '../tooltip.jsx': { Tip: ({ children }: any) => children }, '../dialog.jsx': { useDialog: () => ({ alert: jest.fn() }) },
  '../toast.jsx': { useToasts: () => ({ success: jest.fn() }) }, '../cliUpdateStore.js': { CliUpdateStore: {
    get: () => null, subscribe: () => () => {}, ensureFresh: () => Promise.resolve(),
  } },
}, { window, document, localStorage, setInterval, clearInterval });

const profile = {
  id: 'saved', name: 'Imported Antigravity', harness: 'antigravity', authMode: 'server-configured',
  command: '/saved/ag y', configDir: '/saved/native-home', env: { SAVED_VALUE: 'retained' },
};
const codex = { id: 'codex-profile', name: 'Working Codex', harness: 'codex', authMode: 'server-configured' };
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  profileCatalogs = { saved: metadata };
  api.getCliProfileMetadata.mockReset().mockResolvedValue(metadata);
  api.kb.pandocStatus.mockResolvedValue({ available: false });
  api.kb.libreOfficeStatus.mockResolvedValue({ available: false });
  api.settings.get.mockResolvedValue({ cliProfiles: [profile, codex], theme: 'system' });
  api.settings.backends.mockResolvedValue({ backends: [
    { id: 'codex', models: [{ id: 'codex-model', supportedEffortLevels: ['high'] }] },
    { id: 'antigravity', models: [{ id: 'fallback-model', supportedEffortLevels: ['fallback-effort'] }] },
  ] });
  api.settings.save.mockImplementation(settings => Promise.resolve(settings));
  api.settings.testCliProfile.mockResolvedValue({ profile: { ...profile, authMode: 'server-configured', configDir: undefined, env: undefined }, result: { status: 'ok', output: 'Login checked' } });
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const field = (label: string) => Array.from(container.querySelectorAll('label')).find(node => node.querySelector('.settings-field-label')?.textContent === label)!;
const button = (label: string) => Array.from(container.querySelectorAll('button')).find(node => node.textContent?.trim() === label)!;
async function change(input: HTMLInputElement | HTMLSelectElement, value: string){
  await act(async () => {
    Object.getOwnPropertyDescriptor(input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
async function render(tab: string){ await act(async () => root.render(createElement(SettingsScreen, { initialTab: tab }))); }
function expectNoRuntimeActions(){
  expect(api.settings.testCliProfile).not.toHaveBeenCalled();
  expect(api.settings.startCliProfileAuth).not.toHaveBeenCalled();
  expect(api.settings.getOpenCodeDraftProfileMetadata).not.toHaveBeenCalled();
  expect(api.settings.cortexConnections).not.toHaveBeenCalled();
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled();
}

test.each([false, true])('General retains only the exact legacy Antigravity default without admitting automatic defaults (disabled=%s)', async disabled => {
  api.settings.get.mockResolvedValue({
    cliProfiles: [{ ...profile, disabled }, { ...profile, id: 'not-default', name: 'Not the saved default' }, codex],
    defaultCliProfileId: profile.id, defaultBackend: 'antigravity', defaultModel: 'saved-model', defaultEffort: 'saved-effort',
  });
  await render('general');
  const profiles = field('Default CLI profile').querySelector('select')!;
  expect(profiles.value).toBe(profile.id);
  expect(profiles.selectedOptions[0].disabled).toBe(true);
  expect(profiles.selectedOptions[0].textContent).toContain(disabled ? 'unavailable' : 'explicit selection only');
  expect(Array.from(profiles.options).map(option => option.value)).toEqual([profile.id, codex.id]);
  for (const [label, value] of [['Default model', 'saved-model'], ['Default effort', 'saved-effort']]) {
    const select = field(label).querySelector('select')!;
    expect(select.disabled).toBe(label === 'Default effort' || disabled); expect(select.value).toBe(value);
    expect(select.selectedOptions[0].disabled).toBe(true);
    expect(select.selectedOptions[0].textContent).toContain(label === 'Default effort' ? 'saved' : 'unavailable');
  }
  if (disabled) expect(container.textContent).not.toMatch(/cached-model|cached-effort|fallback-model|fallback-effort|codex-model/);
  await change(profiles, profile.id);
  expect(field('Default model').querySelector('select')!.value).toBe('saved-model');
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[0][0]).toMatchObject({
    defaultCliProfileId: profile.id, defaultModel: 'saved-model', defaultEffort: 'saved-effort',
  });
  expect(api.settings.testCliProfile).not.toHaveBeenCalled(); expect(api.settings.startCliProfileAuth).not.toHaveBeenCalled();
  expect(loadProfileBackend).toHaveBeenCalledTimes(disabled ? 0 : 2);
});

test('General excludes Antigravity from new default selection, even a retained legacy default', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile, codex], defaultCliProfileId: profile.id, defaultBackend: 'antigravity' });
  await render('general');
  const select = field('Default CLI profile').querySelector('select')!;
  await change(select, codex.id);
  expect(select.value).toBe(codex.id);
  expect(Array.from(select.options).map(option => option.value)).toEqual([codex.id]);
  await act(async () => {
    const unavailableOption = document.createElement('option'); unavailableOption.value = profile.id; select.add(unavailableOption);
  });
  await change(select, profile.id);
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[0][0]).toMatchObject({
    defaultCliProfileId: codex.id, defaultBackend: 'codex', defaultModel: 'codex-model', defaultEffort: 'high',
  });
  expect(loadProfileBackend).toHaveBeenCalledWith(codex.id);
  expectNoRuntimeActions();
});

test('General with no runnable or saved default profile does not offer Antigravity or its fallback catalog', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], defaultBackend: 'antigravity' });
  await render('general');
  const select = field('Default CLI profile').querySelector('select')!;
  expect(select.disabled).toBe(true); expect(select.options).toHaveLength(1);
  expect(select.options[0].value).toBe('');
  expect(field('Default model')).toBeUndefined(); expect(field('Default effort')).toBeUndefined();
  expect(container.textContent).not.toContain('fallback-model');
  expectNoRuntimeActions();
});

test.each(['account', 'server-configured'])('saved %s Antigravity cards expose self-configured shared login without Authenticate', async authMode => {
  api.settings.get.mockResolvedValue({ cliProfiles: [{ ...profile, authMode }] });
  await render('cli');
  const card = container.querySelector('.cli-card')!;
  const harness = field('Harness').querySelector('select')!;
  expect(harness.value).toBe('antigravity');
  expect(harness.selectedOptions[0].textContent).toBe('Google Antigravity');
  expect(harness.selectedOptions[0].disabled).toBe(false);
  expect(Array.from(harness.options).filter(option => option.value === 'antigravity')).toHaveLength(1);
  expect(card.textContent).toContain('Google Antigravity'); expect(card.textContent).toContain('Self-configured');
  expect(card.textContent).toContain('shared terminal login'); expect(card.textContent).toContain('account isolation is not supported');
  expect(card.textContent).toContain('PNG images and OCR require a supported Gemini vision model (such as gemini-4-neon, gemini-4-carbon, gemini-4-hydrogen, or gemini-3.8-flash) on macOS arm64');
  expect(card.textContent).not.toContain('media, goals and plans remain unavailable');
  expect(card.textContent).not.toContain('Account authentication');
  expect(field('Setup mode').querySelector('select')!.value).toBe('server-configured');
  expect(field('Setup mode').querySelector('select')!.disabled).toBe(true); expect(field('Config directory')).toBeUndefined();
  expect(field('Environment overrides')).toBeUndefined();
  expect(card.querySelector('.dot-ok')).toBeNull(); expect(card.querySelector('.cli-auth-box')).toBeNull();
  expect(button('Check login').disabled).toBe(false); expect(button('Authenticate')).toBeUndefined();
  const command = field('Command').querySelector('input')!;
  expect(command.placeholder).toBe('agy'); expect(command.value).toBe(profile.command); expect(command.disabled).toBe(false);
  expect(field('Name').querySelector('input')!.disabled).toBe(false);
  expect(card.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(false);
  expect(card.querySelector<HTMLButtonElement>('button[title="Delete profile"]')!.disabled).toBe(false);
  expectNoRuntimeActions();
});

test('renaming and unrelated saves retain Antigravity command but normalize unsupported isolated auth state', async () => {
  await render('cli');
  await change(field('Name').querySelector('input')!, 'Renamed Antigravity');
  await act(async () => button('Save').click());
  const { configDir: _configDir, env: _env, ...sharedProfile } = profile;
  const normalized = { ...sharedProfile, authMode: 'server-configured' };
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0]).toMatchObject({ ...normalized, name: 'Renamed Antigravity' });
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0].configDir).toBeUndefined();
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0].env).toBeUndefined();
  await act(async () => container.querySelector<HTMLInputElement>('.cli-card-head-side input[type="checkbox"]')!.click());
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[1][0].cliProfiles[0]).toMatchObject({ ...normalized, name: 'Renamed Antigravity', disabled: true });
  await act(async () => container.querySelector<HTMLInputElement>('.cli-card-head-side input[type="checkbox"]')!.click());
  await act(async () => button('General').click());
  await act(async () => button('Dark').click());
  await act(async () => button('Save').click());
  const saved = api.settings.save.mock.calls[2][0];
  expect(saved.theme).toBe('dark');
  expect(saved.cliProfiles[0]).toMatchObject({ ...normalized, name: 'Renamed Antigravity', disabled: false });
  expect(saved.cliProfiles[0].authMethod).toBeUndefined();
  expectNoRuntimeActions();
  await act(async () => button('CLI Profiles').click());
  await act(async () => container.querySelector<HTMLButtonElement>('button[title="Delete profile"]')!.click());
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[3][0].cliProfiles).toEqual([codex]);
});

test('new and implemented cards offer explicit Antigravity creation without invoking native APIs', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [codex] });
  await render('cli');
  const harness = field('Harness').querySelector('select')!;
  expect(Array.from(harness.options).some(option => option.value === 'antigravity')).toBe(true);
  await change(harness, 'antigravity');
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0]).toMatchObject({ id: codex.id, harness: 'antigravity', authMode: 'server-configured' });
  await act(async () => button('Add CLI profilename · harness · protocol · setup mode').click());
  const cards = container.querySelectorAll('.cli-card');
  const addedHarness = cards[cards.length - 1].querySelector<HTMLSelectElement>('select')!;
  expect(addedHarness.value).toBe('claude-code');
  expect(Array.from(addedHarness.options).some(option => option.value === 'antigravity')).toBe(true);
  expectNoRuntimeActions();
});

test('Check login saves the exact card before using its existing test endpoint and never starts interactive auth', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile] }); await render('cli');
  expect(api.settings.testCliProfile).not.toHaveBeenCalled();
  await change(field('Command').querySelector('input')!, '/reviewed/agy');
  await act(async () => button('Check login').click());
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0]).toMatchObject({ id: profile.id, command: '/reviewed/agy', authMode: 'server-configured' });
  expect(api.settings.testCliProfile).toHaveBeenCalledWith(profile.id);
  expect(api.settings.save.mock.invocationCallOrder[0]).toBeLessThan(api.settings.testCliProfile.mock.invocationCallOrder[0]);
  expect(api.settings.startCliProfileAuth).not.toHaveBeenCalled(); expect(button('Authenticate')).toBeUndefined();
  expect(container.textContent).toContain('Login checked');
});

function deferred<T>(){
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((resolveValue, rejectValue) => { resolve = resolveValue; reject = rejectValue; });
  return { promise, resolve, reject };
}

test('Check login stops after a failed save instead of checking the persisted old profile', async () => {
  api.settings.save.mockRejectedValueOnce(new Error('Save failed'));
  await render('cli');
  await change(field('Command').querySelector('input')!, '/unsaved/agy');
  await act(async () => button('Check login').click());
  expect(api.settings.testCliProfile).not.toHaveBeenCalled();
  expect(container.textContent).toContain('Check not run: save Settings successfully first.');
  expect(button('Check login').disabled).toBe(false);
});

test('Check login stops after validation rejects a save, which returns undefined', async () => {
  const invalidBedrock = { id: 'bedrock', name: 'Invalid Bedrock', harness: 'claude-code', authMode: 'server-configured', claudeCode: { provider: 'bedrock', bedrock: { inferenceProfiles: [] } } };
  api.settings.get.mockResolvedValue({ cliProfiles: [profile, invalidBedrock] });
  await render('cli');
  await act(async () => button('Check login').click());
  expect(api.settings.save).not.toHaveBeenCalled();
  expect(api.settings.testCliProfile).not.toHaveBeenCalled();
  expect(container.textContent).toContain('Check not run: save Settings successfully first.');
});

test.each(['edit', 'harness', 'remove'])('late login completion cannot restore a result or settings after same-ID %s', async mutation => {
  const pending = deferred<any>(); api.settings.testCliProfile.mockReturnValueOnce(pending.promise);
  await render('cli'); await act(async () => button('Check login').click());
  if (mutation === 'edit') await change(field('Command').querySelector('input')!, '/new/agy');
  if (mutation === 'harness') await change(field('Harness').querySelector('select')!, 'codex');
  if (mutation === 'remove') await act(async () => container.querySelector<HTMLButtonElement>('button[title="Delete profile"]')!.click());
  await act(async () => pending.resolve({ result: { status: 'ok', authenticated: true, output: 'STALE LOGIN' }, settings: { cliProfiles: [profile] } }));
  expect(container.textContent).not.toContain('STALE LOGIN');
  if (mutation === 'edit') expect(field('Command').querySelector('input')!.value).toBe('/new/agy');
  if (mutation === 'harness') expect(field('Harness').querySelector('select')!.value).toBe('codex');
  if (mutation === 'remove') expect(container.textContent).not.toContain(profile.name);
});

test('an edited same-ID card clears its previous successful check immediately', async () => {
  await render('cli'); await act(async () => button('Check login').click());
  expect(container.textContent).toContain('Login checked');
  await change(field('Name').querySelector('input')!, 'New draft name');
  expect(container.textContent).not.toContain('Login checked');
  expect(container.querySelector('.antigravity-settings .cli-auth-status')!.textContent).toBe('not checked');
});

test('an old completion cannot clear a newer same-ID login check', async () => {
  const old = deferred<any>(), fresh = deferred<any>();
  api.settings.testCliProfile.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  await render('cli'); await act(async () => button('Check login').click());
  await change(field('Command').querySelector('input')!, '/new/agy');
  await act(async () => button('Check login').click());
  await act(async () => old.resolve({ result: { status: 'ok', output: 'STALE' } }));
  expect(button('Check login').disabled).toBe(true); expect(container.textContent).not.toContain('STALE');
  await act(async () => fresh.resolve({ result: { status: 'ok', authenticated: true, antigravity: { reason: 'verified' }, output: 'FRESH' } }));
  expect(button('Check login').disabled).toBe(false); expect(container.textContent).toContain('FRESH');
});

test('Check login ignores late results after tab unmount', async () => {
  const pending = deferred<any>(); api.settings.testCliProfile.mockReturnValueOnce(pending.promise);
  await render('cli'); await act(async () => button('Check login').click());
  await act(async () => button('General').click());
  await act(async () => pending.resolve({ result: { status: 'ok', output: 'STALE' }, settings: { cliProfiles: [] } }));
  await act(async () => button('CLI Profiles').click());
  expect(container.textContent).toContain(profile.name); expect(container.textContent).not.toContain('STALE');
});

test.each([
  ['verified', 'ok', true, 'fresh login check succeeded'],
  ['executable-missing', 'unavailable', null, 'Install it manually'],
  ['runtime-unsupported', 'unsupported', null, 'standalone macOS arm64 binary'],
  ['profile-unsupported', 'unsupported', null, 'Account isolation is not supported'],
  ['helper-unavailable', 'unavailable', null, 'Repair the Agent Cockpit installation'],
  ['authentication-required', 'not-authenticated', false, 'Antigravity requires login'],
  ['configuration-unavailable', 'error', null, 'does not prove you are signed out'],
  ['request-failed', 'error', null, 'Login status is unknown'],
  ['verification-failed', 'error', null, 'fresh response did not verify login'],
  ['cancelled', 'error', null, 'check was cancelled'],
  ['cleanup-failed', 'error', null, 'New work is blocked'],
])('Antigravity %s projects readiness without conflating unknown failure and signed-out', async (reason, status, authenticated, guidance) => {
  api.settings.testCliProfile.mockResolvedValueOnce({ result: { status, authenticated, antigravity: { reason }, output: 'Sanitized check result', modelListError: 'Sanitized catalog error' } });
  await render('cli'); await act(async () => button('Check login').click());
  const card = container.querySelector('.antigravity-settings')!;
  expect(card.textContent).toContain(guidance); expect(card.textContent).toContain('Model catalog: Sanitized catalog error');
  expect(card.querySelector('.cli-auth-log')!.textContent).not.toContain('catalog error');
  if (authenticated === null) expect(card.querySelector('.cli-auth-status')!.textContent).not.toBe('not authenticated');
  expect(button('Authenticate')).toBeUndefined();
});

test('catalog discovery saves first and performs only a native metadata read, not a login check', async () => {
  await render('cli'); await change(field('Command').querySelector('input')!, '/catalog/agy');
  await act(async () => button('Discover models').click());
  expect(api.settings.save.mock.calls[0][0].cliProfiles[0]).toMatchObject({ command: '/catalog/agy' });
  expect(api.getCliProfileMetadata).toHaveBeenCalledWith(profile.id);
  expect(api.settings.save.mock.invocationCallOrder[0]).toBeLessThan(api.getCliProfileMetadata.mock.invocationCallOrder[0]);
  expect(api.settings.testCliProfile).not.toHaveBeenCalled(); expect(api.settings.startCliProfileAuth).not.toHaveBeenCalled();
  const card = container.querySelector('.antigravity-settings')!;
  expect(card.textContent).toContain('1 model available: cached-model');
  expect(card.textContent).toContain('without inference'); expect(card.querySelector('.cli-auth-status')!.textContent).toBe('not checked');
});

test('failed save prevents model discovery', async () => {
  api.settings.save.mockRejectedValueOnce(new Error('Save failed'));
  await render('cli'); await act(async () => button('Discover models').click());
  expect(api.getCliProfileMetadata).not.toHaveBeenCalled(); expect(container.textContent).toContain('Catalog discovery not run');
});

test('late catalog success and raw failures cannot replace the edited card catalog', async () => {
  const pending = deferred<any>(); api.getCliProfileMetadata.mockReturnValueOnce(pending.promise);
  await render('cli'); await act(async () => button('Discover models').click());
  await change(field('Command').querySelector('input')!, '/new/catalog/agy');
  await act(async () => pending.resolve({ id: 'antigravity', models: [{ id: 'STALE MODEL' }] }));
  expect(container.textContent).not.toContain('STALE MODEL');
  api.getCliProfileMetadata.mockRejectedValueOnce(new Error('secret raw transport error'));
  await act(async () => button('Discover models').click());
  expect(container.textContent).toContain('Model catalog unavailable'); expect(container.textContent).not.toContain('secret raw transport error');
  expect(container.querySelector('.antigravity-settings .cli-auth-status')!.textContent).toBe('not checked');
});

function modelCatalog(models: any[]){ return { id: 'antigravity', models }; }
function scopedCatalog(model: string, levels: string[]){ return modelCatalog([{ id: model, supportedEffortLevels: levels }]); }

test.each([
  ['general', { defaultCliProfileId: 'saved', defaultModel: 'second' }, 'Default'],
  ['memory', { memory: { cliProfileId: 'saved', cliModel: 'second' } }, 'Memory'],
  ['workspaceContext', { workspaceContext: { cliProfileId: 'saved', cliModel: 'second' } }, 'Workspace Context'],
])('%s loads baseline and model-specific effort metadata without choosing an unrelated default', async (tab, selection, label) => {
  profileCatalogs = { saved: modelCatalog([{ id: 'first', supportedEffortLevels: ['first-only'] }, { id: 'second' }]), [catalogProjection.profileModelCatalogKey('saved', 'second')]: scopedCatalog('second', ['second-low', 'second-high']) };
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], ...selection });
  await render(tab);
  expect(loadProfileBackend).toHaveBeenCalledWith('saved');
  expect(loadProfileBackend).toHaveBeenCalledWith('saved', catalogProjection.profileModelCatalogKey('saved', 'second'), false, 'second');
  expect(field(`${label} effort`).textContent).toContain('second-low'); expect(field(`${label} effort`).textContent).not.toContain('first-only');
  expect(field(`${label} effort`).querySelectorAll('button[aria-pressed="true"]')).toHaveLength(0);
  expect(field(`${label} effort`).textContent).toContain('native default applies');
});

test('KB three models load into distinct model keys and retain independent saved efforts', async () => {
  const models = [{ id: 'image', capabilities: { input: { image: true } } }, { id: 'digest' }, { id: 'dream' }];
  profileCatalogs = { saved: { ...modelCatalog(models), capabilities: { oneShotMediaInput: { image: ['path'] } } } };
  for (const model of ['image', 'digest', 'dream']) profileCatalogs[catalogProjection.profileModelCatalogKey('saved', model)] = scopedCatalog(model, [`${model}-effort`]);
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], knowledgeBase: { ingestionCliProfileId: 'saved', ingestionCliModel: 'image', ingestionCliEffort: 'image-effort', digestionCliProfileId: 'saved', digestionCliModel: 'digest', digestionCliEffort: 'digest-effort', dreamingCliProfileId: 'saved', dreamingCliModel: 'dream', dreamingCliEffort: 'dream-effort' } });
  await render('kb');
  expect(loadProfileBackend).toHaveBeenCalledWith('saved');
  for (const [model, label] of [['image', 'Ingestion'], ['digest', 'Digestion'], ['dream', 'Dreaming']]) {
    expect(loadProfileBackend).toHaveBeenCalledWith('saved', catalogProjection.profileModelCatalogKey('saved', model), false, model);
    expect(field(`${label} effort`).querySelector('button[aria-pressed="true"]')!.textContent).toBe(`${model}-effort`);
  }
  expect(loadProfileBackend.mock.calls.filter(call => call.length > 1).map(call => call[1])).toHaveLength(3);
  expect(field('Digestion model').querySelector('select')!.options).toHaveLength(3);
});

test('missing Antigravity model and effort stay visible, saved, and cannot silently switch selections', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], workspaceContext: { cliProfileId: 'saved', cliModel: 'missing-model', cliEffort: 'missing-effort' } });
  await render('workspaceContext');
  expect(field('Workspace Context model').querySelector('select')!.value).toBe('missing-model');
  expect(field('Workspace Context model').querySelector('option:checked')!.textContent).toContain('unavailable');
  expect(field('Workspace Context effort').querySelector('select')!.value).toBe('missing-effort');
  expect(field('Workspace Context effort').querySelector('button')!.textContent).toBe('Runtime default');
  await change(field('Workspace Context model').querySelector('select')!, 'cached-model');
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[0][0].workspaceContext).toMatchObject({ cliModel: 'cached-model', cliEffort: 'missing-effort' });
});

test('unset Antigravity selection requires an explicit model instead of using the catalog first model', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], workspaceContext: { cliProfileId: 'saved' } });
  await render('workspaceContext');
  expect(field('Workspace Context model').querySelector('select')!.value).toBe('');
  expect(field('Workspace Context model').textContent).toContain('Select a model');
  expect(loadProfileBackend.mock.calls.every(call => call.length === 1)).toBe(true);
  expect(field('Workspace Context effort').querySelector('button')).toBeNull();
});


test('profile normalization on save keeps the exact submitted check generation', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [{ ...profile, command: ' /native/agy ', name: ' Profile ', disabled: false }] });
  api.settings.save.mockImplementationOnce(settings => Promise.resolve({ ...settings, cliProfiles: [{ id: profile.id, name: 'Profile', harness: 'antigravity', authMode: 'server-configured', command: '/native/agy', createdAt: 'new timestamp', updatedAt: 'another timestamp' }] }));
  await render('cli'); await act(async () => button('Check login').click());
  expect(api.settings.testCliProfile).toHaveBeenCalledWith(profile.id);
  expect(container.textContent).toContain('Login checked');
});

test('editing during save retains the newer draft and prevents login check for the obsolete submission', async () => {
  const pending = deferred<any>(); let submitted: any;
  api.settings.save.mockImplementationOnce(settings => { submitted = settings; return pending.promise; });
  await render('cli'); await act(async () => button('Check login').click());
  await change(field('Command').querySelector('input')!, '/newer/draft/agy');
  await act(async () => pending.resolve(submitted));
  expect(field('Command').querySelector('input')!.value).toBe('/newer/draft/agy');
  expect(api.settings.testCliProfile).not.toHaveBeenCalled();
  expect(container.querySelector('.antigravity-settings .cli-auth-status')!.textContent).toBe('not checked');
});

test('duplicate Check login clicks share synchronous draft ownership', async () => {
  const pending = deferred<any>(); let submitted: any;
  api.settings.save.mockImplementationOnce(settings => { submitted = settings; return pending.promise; });
  await render('cli');
  const check = button('Check login');
  await act(async () => { check.click(); check.click(); });
  expect(api.settings.save).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve(submitted));
  expect(api.settings.testCliProfile).toHaveBeenCalledTimes(1);
});


test.each([
  ['memory', 'Memory', { memory: { cliProfileId: 'removed', cliBackend: 'antigravity', cliModel: 'missing-model', cliEffort: 'missing-effort' } }],
  ['workspaceContext', 'Workspace Context', { workspaceContext: { cliProfileId: 'removed', cliBackend: 'antigravity', cliModel: 'missing-model', cliEffort: 'missing-effort' } }],
])('%s missing saved Antigravity profile never borrows the default Codex model or effort catalog', async (tab, label, selection) => {
  api.settings.get.mockResolvedValue({ cliProfiles: [codex], defaultCliProfileId: codex.id, defaultBackend: 'codex', ...selection });
  await render(tab);
  expect(field(`${label} model`).querySelector('select')!.value).toBe('missing-model');
  expect(field(`${label} effort`).querySelector('select')!.value).toBe('missing-effort');
  expect(container.textContent).not.toContain('codex-model');
  expect(field(`${label} effort`).querySelector('button')).toBeNull();
});


test('contradictory native readiness never displays verified login or required sign-in', async () => {
  api.settings.testCliProfile.mockResolvedValueOnce({ result: { status: 'error', authenticated: null, antigravity: { reason: 'authentication-required' } } });
  await render('cli'); await act(async () => button('Check login').click());
  expect(container.querySelector('.antigravity-settings [role="status"]')!.textContent).toContain('could not be verified');
  api.settings.testCliProfile.mockResolvedValueOnce({ result: { status: 'error', authenticated: true, antigravity: { reason: 'verified' } } });
  await act(async () => button('Check login').click());
  expect(container.querySelector('.antigravity-settings [role="status"]')!.textContent).not.toContain('succeeded');
  expect(container.querySelector('.antigravity-settings .cli-auth-status')!.textContent).toBe('error');
});

test('Runtime default explicitly clears a saved Antigravity effort without selecting a catalog heuristic', async () => {
  api.settings.get.mockResolvedValue({ cliProfiles: [profile], workspaceContext: { cliProfileId: profile.id, cliModel: 'cached-model', cliEffort: 'high' } });
  await render('workspaceContext');
  await act(async () => field('Workspace Context effort').querySelector<HTMLButtonElement>('button.btn')!.click());
  await act(async () => button('Save').click());
  expect(api.settings.save.mock.calls[0][0].workspaceContext.cliEffort).toBeUndefined();
});
