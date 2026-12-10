/** @jest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as cliProfiles from '../src/contracts/cliProfiles';
import { loadMobileModule } from './mobileModuleLoader';

const appModel = loadMobileModule('appModel.ts');
const { resolveRunResetSelection, useRunSelection } = loadMobileModule('useRunSelection.ts', {
  react: require('react'), './appModel': appModel,
  '../../../src/contracts/cliProfiles': cliProfiles,
});
const jsx = { 'react/jsx-runtime': require('react/jsx-runtime') };
const { RunSettingsModal } = loadMobileModule('mobileConversationModals.tsx', {
  ...jsx, react: require('react'), './appModel': appModel,
  '../../../src/contracts/cliProfiles': cliProfiles,
  './mobileIcons': loadMobileModule('mobileIcons.tsx', jsx),
  './mobilePrimitives': loadMobileModule('mobilePrimitives.tsx', jsx),
});

const unavailable = { id: 'saved-antigravity', name: 'Saved Antigravity', harness: 'antigravity', authMode: 'server-configured' };
const codex = { id: 'codex', name: 'Codex', harness: 'codex' };
const claude = { id: 'claude', name: 'Claude', harness: 'claude-code' };
const model = 'openrouter/exact-saved-model';
const effort = 'exact-saved-effort';
const conversation = { id: 'saved', cliProfileId: unavailable.id, backend: 'antigravity', model, effort, messages: [] };
const callbacks = {
  onClose: jest.fn(), onProfile: jest.fn(), onModel: jest.fn(), onEffort: jest.fn(),
  onClaudeCodeMode: jest.fn(), onServiceTier: jest.fn(),
};
const props = {
  profiles: [unavailable, codex], selectedProfile: unavailable, selectedCliProfileId: unavailable.id, runtimeImplemented: true,
  selectedModel: model, selectedEffort: effort, supportedEfforts: [], locked: false,
  claudeCodeModeEnabled: false, serviceTierEnabled: false, ...callbacks,
};
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
const render = async (value: Record<string, unknown> = props) => {
  await act(async () => root.render(createElement(RunSettingsModal, value)));
};
const button = (label: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === label)!;
const expectSavedRows = () => {
  for (const label of [unavailable.name, `${model} (saved)`, `${effort} (saved)`]) {
    expect(button(label).disabled).toBe(label !== unavailable.name);
    expect(button(label).classList.contains('selected')).toBe(true);
  }
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Antigravity model choices are unavailable');
};

test.each([false, true])('Run Settings renders saved Antigravity choices during empty discovery (locked=%s)', async locked => {
  await render({ ...props, locked });
  expect(button(`${model} (saved)`).disabled).toBe(true); expect(button(`${effort} (saved)`).disabled).toBe(true);
  expect(button(unavailable.name).disabled).toBe(locked);
  expect(button('Codex').disabled).toBe(locked);
  await act(async () => { button(`${model} (saved)`).click(); button(`${effort} (saved)`).click(); });
  for (const callback of Object.values(callbacks)) expect(callback).not.toHaveBeenCalled();
  await act(async () => button('Codex').click());
  expect(callbacks.onProfile).toHaveBeenCalledTimes(locked ? 0 : 1);
  if (!locked) expect(callbacks.onProfile).toHaveBeenCalledWith(codex.id);
  expect(callbacks.onModel).not.toHaveBeenCalled(); expect(callbacks.onEffort).not.toHaveBeenCalled();
});

test('Run Settings ignores stale catalog, effort, mode and speed metadata for a disabled saved profile', async () => {
  await render({ ...props, runtimeImplemented: false, profiles: [codex], selectedProfile: { ...unavailable, disabled: true },
    supportedEfforts: ['high', 'xhigh'], claudeCodeModeEnabled: true, serviceTierEnabled: true,
    selectedBackendMetadata: { id: 'codex', models: [{ id: 'invented-model' }], modelCatalog: { source: 'fallback', reason: 'stale catalog' } } });
  expect(button(`${unavailable.name} (unavailable)`).disabled).toBe(true); expect(button(model).disabled).toBe(true);
  expect(button(effort).disabled).toBe(true); expect(container.textContent).toContain('Saved CLI profile is disabled');
  expect(container.textContent).not.toContain('invented-model'); expect(container.textContent).not.toContain('Fallback models');
  expect(button('high')).toBeUndefined(); expect(button('Ultracode')).toBeUndefined(); expect(button('Fast')).toBeUndefined();
});

test('Run Settings keeps the saved rows with no available replacement or registered metadata', async () => {
  await render({ ...props, profiles: [unavailable] }); expectSavedRows();
  expect(container.querySelectorAll('.choice')).toHaveLength(4);
  expect(button('Runtime default').disabled).toBe(false);
});

test('Run Settings does not invent a model or effort for an empty unavailable saved selection', async () => {
  await render({ ...props, selectedModel: undefined, selectedEffort: undefined });
  expect(button(unavailable.name).disabled).toBe(false);
  expect(container.querySelectorAll('.choice')).toHaveLength(2);
  expect(container.textContent).not.toContain('Effort');
});

test('implemented Run Settings still renders current model, effort and speed controls', async () => {
  await render({ ...props, selectedProfile: codex, selectedCliProfileId: codex.id, runtimeImplemented: true,
    selectedBackendMetadata: { id: 'codex', models: [{ id: 'current' }] }, selectedModel: 'current', selectedEffort: 'high',
    supportedEfforts: ['high'], serviceTierEnabled: true });
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(button('current').disabled).toBe(false); expect(button('high').disabled).toBe(false);
  await act(async () => { button('current').click(); button('high').click(); button('Fast').click(); });
  expect(callbacks.onModel).toHaveBeenCalledWith('current'); expect(callbacks.onEffort).toHaveBeenCalledWith('high');
  expect(callbacks.onServiceTier).toHaveBeenCalledWith('fast');
});

test('hook and modal retain a disabled saved state until explicit replacement, including historical messages', async () => {
  const saved = { ...conversation, messages: [{ role: 'user', content: 'existing' }] };
  const savedProfile = { ...unavailable, disabled: true };
  const getCliProfileMetadata = jest.fn().mockResolvedValue({ id: 'codex', models: [{ id: 'current', supportedEffortLevels: ['high'] }] });
  const settings = { cliProfiles: [savedProfile, codex, { ...unavailable, id: 'another-disabled', disabled: true }] };
  let selection: any;
  function Harness() {
    selection = useRunSelection({ activeConversation: saved, settings, backends: [],
      clientRef: { current: { getCliProfileMetadata } }, onError: jest.fn() });
    return createElement(RunSettingsModal, { ...props,
      profiles: selection.availableProfiles, selectedProfile: selection.selectedProfile,
      runtimeImplemented: selection.runtimeImplemented, selectedCliProfileId: selection.selectedCliProfileId,
      selectedBackendMetadata: selection.selectedBackendMetadata, selectedModel: selection.selectedModel,
      selectedEffort: selection.selectedEffort, supportedEfforts: selection.supportedEfforts,
      locked: selection.profileSelectionLocked, onProfile: selection.chooseProfile,
    });
  }
  await act(async () => root.render(createElement(Harness)));
  await act(async () => selection.hydrateSelectionFromConversation(saved));
  expect(button(`${unavailable.name} (unavailable)`).disabled).toBe(true);
  expect(button(model).disabled).toBe(true); expect(button(effort).disabled).toBe(true); expect(button('Codex').disabled).toBe(false);
  expect(selection.selectedProfile).toEqual(savedProfile); expect(selection.profileSelectionLocked).toBe(false);
  expect(getCliProfileMetadata).not.toHaveBeenCalled();
  expect(resolveRunResetSelection(settings.cliProfiles, saved, selection.selectedCliProfileId).error).toContain('Choose a replacement CLI profile');
  await act(async () => button('Codex').click());
  expect(selection.selectedCliProfileId).toBe(codex.id); expect(selection.runtimeImplemented).toBe(true);
  expect(selection.selectedModel).toBeUndefined(); expect(selection.selectedEffort).toBeUndefined();
  expect(getCliProfileMetadata).toHaveBeenCalledWith(codex.id);
  expect(container.querySelector('[role="status"]')).toBeNull(); expect(button('current').disabled).toBe(false);
  expect(resolveRunResetSelection(settings.cliProfiles, saved, selection.selectedCliProfileId)).toEqual({ profile: codex, error: null });
  expect(saved.cliProfileId).toBe(unavailable.id); expect(saved.model).toBe(model); expect(saved.effort).toBe(effort);
});

test('implemented profiles keep their existing session lock and reject implicit replacement', async () => {
  const saved = { ...conversation, cliProfileId: codex.id, backend: 'codex', model: 'current', effort: 'high',
    messages: [{ role: 'user', content: 'existing' }] };
  const getCliProfileMetadata = jest.fn().mockResolvedValue({ id: 'codex', models: [{ id: 'current', supportedEffortLevels: ['high'] }] });
  let selection: any;
  function Harness() {
    selection = useRunSelection({ activeConversation: saved, settings: { cliProfiles: [unavailable, codex, claude] }, backends: [],
      clientRef: { current: { getCliProfileMetadata } }, onError: jest.fn() });
    return null;
  }
  await act(async () => root.render(createElement(Harness)));
  await act(async () => selection.hydrateSelectionFromConversation(saved));
  expect(selection.profileSelectionLocked).toBe(true);
  await act(async () => selection.chooseProfile(claude.id));
  expect(selection.selectedProfile).toEqual(codex); expect(selection.selectedModel).toBe('current');
  expect(selection.selectedEffort).toBe('high'); expect(getCliProfileMetadata).toHaveBeenCalledTimes(1);
  expect(getCliProfileMetadata).toHaveBeenCalledWith(codex.id);
});

test.each(['antigravity', 'codex'])('reset blocks a disabled %s profile instead of using a sole fallback', harness => {
  const profiles = [{ ...unavailable, harness, disabled: true }, codex];
  for (const selection of [undefined, unavailable.id, 'missing-selection']) {
    const decision = resolveRunResetSelection(profiles, conversation, selection);
    expect(decision.profile).toBeNull(); expect(decision.error).toContain('Choose a replacement CLI profile');
    expect(decision.error).toContain('Run Settings');
  }
});

test('reset requires an enabled configured explicit replacement for a disabled profile', () => {
  const disabled = { ...claude, disabled: true };
  const otherUnavailable = { ...unavailable, id: 'other-unavailable', configDir: '/unsupported/isolation' };
  const profiles = [{ ...unavailable, disabled: true }, codex, disabled, otherUnavailable];
  for (const selection of [disabled.id, otherUnavailable.id]) {
    expect(resolveRunResetSelection(profiles, conversation, selection).profile).toBeNull();
    expect(resolveRunResetSelection(profiles, conversation, selection).error).not.toBeNull();
  }
  expect(resolveRunResetSelection(profiles, conversation, codex.id)).toEqual({ profile: codex, error: null });
});

test('missing profiles require explicit replacement even with a backend match or sole available profile', () => {
  const missing = { ...conversation, cliProfileId: 'deleted', backend: 'codex' };
  expect(resolveRunResetSelection([unavailable, codex, claude], missing, claude.id)).toEqual({ profile: claude, error: null });
  expect(resolveRunResetSelection([unavailable, codex, claude], missing).profile).toBeNull();
  expect(resolveRunResetSelection([unavailable, claude], missing).profile).toBeNull();
  const ambiguous = resolveRunResetSelection([codex, claude], { ...missing, backend: 'missing-backend' });
  expect(ambiguous.profile).toBeNull(); expect(ambiguous.error).toContain('Choose a replacement CLI profile');
  expect(resolveRunResetSelection([unavailable], missing).profile).toBeNull();
});

test('existing implemented profiles and backend-only sessions reset without an implicit profile change', () => {
  expect(resolveRunResetSelection([unavailable, codex, claude], { ...conversation, cliProfileId: codex.id }, claude.id))
    .toEqual({ profile: null, error: null });
  expect(resolveRunResetSelection([unavailable, codex], { backend: 'codex' }, codex.id)).toEqual({ profile: null, error: null });
});

test.each([undefined, 'deleted'])('backend-only/deleted unavailable identity still requires explicit replacement (profile=%s)', cliProfileId => {
  const saved = { backend: 'antigravity', cliProfileId };
  expect(resolveRunResetSelection([codex], saved).error).toContain('Choose a replacement CLI profile');
  expect(resolveRunResetSelection([codex], saved).profile).toBeNull();
  expect(resolveRunResetSelection([codex], saved, codex.id)).toEqual({ profile: codex, error: null });
});

test('backend-only unavailable hydration never inherits another global provider as an explicit replacement', async () => {
  const saved = { ...conversation, cliProfileId: undefined, messages: [{ role: 'user', content: 'previous' }] };
  const getCliProfileMetadata = jest.fn();
  let selection: any;
  function Harness() {
    selection = useRunSelection({ activeConversation: saved, settings: { cliProfiles: [codex], defaultCliProfileId: codex.id,
      defaultBackend: 'codex' }, backends: [], clientRef: { current: { getCliProfileMetadata } }, onError: jest.fn() });
    return null;
  }
  await act(async () => root.render(createElement(Harness)));
  await act(async () => selection.hydrateSelectionFromConversation(saved));
  expect(selection.selectedCliProfileId).toBeUndefined(); expect(selection.selectedBackend).toBe('antigravity');
  expect(selection.selectedModel).toBe(model); expect(selection.selectedEffort).toBe(effort);
  expect(selection.runtimeImplemented).toBe(true); expect(getCliProfileMetadata).not.toHaveBeenCalled();
  expect(resolveRunResetSelection([codex], saved, selection.selectedCliProfileId).profile).toBeNull();
});

test('registered Antigravity reset retains the exact enabled profile and never adopts a different selection', () => {
  expect(resolveRunResetSelection([unavailable, codex], conversation, codex.id)).toEqual({ profile: null, error: null });
});
test('Antigravity model and effort choices are enabled only with current model metadata; saved effort remains visible', async () => {
  await render({ ...props, selectedBackendMetadata: { id: 'antigravity', models: [{ id: 'current', supportedEffortLevels: ['high'] }] } });
  expect(button(`${model} (saved)`).disabled).toBe(true); expect(button(`${effort} (saved)`).disabled).toBe(true);
  expect(button('current').disabled).toBe(false);
  await act(async () => button('current').click()); expect(callbacks.onModel).toHaveBeenCalledWith('current');
  await render({ ...props, selectedModel: 'current', selectedBackendMetadata: { id: 'antigravity', models: [{ id: 'current' }] }, supportedEfforts: ['high'] });
  expect(button(`${effort} (saved)`).disabled).toBe(true); expect(button('high').disabled).toBe(false);
  await act(async () => button('high').click()); expect(callbacks.onEffort).toHaveBeenCalledWith('high');
});

test('registered Antigravity never exposes Claude mode or Codex speed from stale role flags', async () => {
  await render({ ...props, claudeCodeModeEnabled: true, serviceTierEnabled: true });
  expect(button('Ultracode')).toBeUndefined(); expect(button('Fast')).toBeUndefined();
});
