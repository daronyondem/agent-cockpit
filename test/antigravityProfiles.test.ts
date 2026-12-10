import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import childProcess from 'child_process';
import type { CliProfile, Settings } from '../src/types';
import { hasRequiredCliProfileConfig, isCliProfileAutomaticDefaultEligible, isCliProfileRuntimeImplemented } from '../src/contracts/cliProfiles';
import { checkBackendRoleEligibility, checkProcessorProfileEligibility, type BackendRoleRequest } from '../src/contracts/backendCapabilities';
import { validateSettingsRequest, validateCliProfileDraftRequest } from '../src/contracts/chat';
import { SettingsService } from '../src/services/settingsService';
import { backendForCliProfile, cliHarnessForBackend, createServerConfiguredCliProfile, ensureServerConfiguredCliProfiles, resolveCliProfileRuntime } from '../src/services/cliProfiles';
import { CliProfileAuthService } from '../src/services/cliProfileAuthService';
import { CliUpdateService } from '../src/services/cliUpdateService';
import { processorProfileChoices } from '../web/AgentCockpitWeb/src/screens/processorProfiles';
import { checkAntigravityProfile } from '../src/services/backends/antigravity';

jest.mock('../src/services/backends/antigravity', () => ({ checkAntigravityProfile: jest.fn() }));

const settings: Settings = { theme: 'system', sendBehavior: 'enter', systemPrompt: '' };
const profile = (): CliProfile => ({ id: 'saved-antigravity', name: 'Saved Antigravity', harness: 'antigravity',
  authMode: 'server-configured', createdAt: '', updatedAt: '' });

describe('Antigravity opt-in local chat profile policy', () => {
  let directory: string;
  let service: SettingsService;
  beforeEach(async () => { directory = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity-profiles-')); service = new SettingsService(directory); });
  afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

  test('recognizes explicit local chat without making it an automatic default', () => {
    const record = profile();
    expect(cliHarnessForBackend('antigravity')).toBe('antigravity');
    expect(backendForCliProfile(record)).toBe('antigravity');
    expect(validateSettingsRequest({ ...settings, cliProfiles: [record] }).cliProfiles?.[0].harness).toBe('antigravity');
    expect(validateCliProfileDraftRequest({ profile: record }).profile.harness).toBe('antigravity');
    expect(isCliProfileRuntimeImplemented(record)).toBe(true);
    expect(isCliProfileAutomaticDefaultEligible(record)).toBe(false);
    expect(isCliProfileAutomaticDefaultEligible({ harness: 'codex' })).toBe(true);
    expect(isCliProfileRuntimeImplemented({ harness: 'codex' })).toBe(true);
    expect(resolveCliProfileRuntime({ ...settings, cliProfiles: [record] }, record.id, 'claude-code').runtime)
      .toMatchObject({ backendId: 'antigravity', profile: record });
    expect(resolveCliProfileRuntime(settings, undefined, 'antigravity').runtime?.backendId).toBe('antigravity');
  });

  test('retains command/environment and strips unrelated provider/protocol fields on round trip', async () => {
    const record = { ...profile(), command: '/custom path/agy', env: { KEEP: 'fixture' }, protocol: 'interactive' as const,
      claudeCode: { provider: 'bedrock' as const } };
    await service.saveSettings({ ...settings, cliProfiles: [record] });
    const saved = (await service.getSettings()).cliProfiles?.[0];
    expect(saved).toMatchObject({ id: record.id, harness: 'antigravity', command: record.command, env: record.env });
    expect(saved?.protocol).toBeUndefined(); expect(saved?.claudeCode).toBeUndefined();
  });

  test('neither saved nor generated Antigravity profiles automatically become defaults', async () => {
    const record = profile();
    const only = await service.saveSettings({ ...settings, cliProfiles: [record] });
    expect(only.defaultCliProfileId).toBeUndefined(); expect(only.defaultBackend).toBeUndefined();
    const generated = ensureServerConfiguredCliProfiles({ ...settings, defaultBackend: 'antigravity' }, ['antigravity']);
    expect(generated.settings.cliProfiles?.[0]).toMatchObject({ id: 'server-configured-antigravity', name: 'Google Antigravity (Server Configured)' });
    expect(generated.settings.defaultCliProfileId).toBeUndefined();
    const old = createServerConfiguredCliProfile('codex');
    const mixed = await service.saveSettings({ ...settings, cliProfiles: [record, old] });
    expect(mixed.defaultCliProfileId).toBe(old.id); expect(mixed.defaultBackend).toBe('codex');
  });

  test('preserves an explicit Antigravity default and its saved model and effort', async () => {
    const record = profile();
    const other = createServerConfiguredCliProfile('codex');
    await service.saveSettings({ ...settings, cliProfiles: [record, other], defaultCliProfileId: record.id,
      defaultModel: 'saved-model', defaultEffort: 'high' });
    const loaded = await service.getSettings();
    expect(loaded).toMatchObject({ defaultCliProfileId: record.id, defaultBackend: 'antigravity', defaultModel: 'saved-model', defaultEffort: 'high' });
    expect(resolveCliProfileRuntime(loaded, undefined, undefined).runtime?.backendId).toBe('antigravity');
  });

  test.each([{ configDir: '/unavailable/home' }, { disabled: true }, { env: { HOME: '/unavailable/home' } }])(
    'preserves unavailable explicit selection without another provider receiving its model and effort: %j', async overrides => {
      const record = { ...profile(), ...overrides };
      await service.saveSettings({ ...settings, cliProfiles: [record, createServerConfiguredCliProfile('codex')],
        defaultCliProfileId: record.id, defaultModel: 'saved-model', defaultEffort: 'high' });
      const loaded = await service.getSettings();
      expect(loaded).toMatchObject({ defaultCliProfileId: record.id, defaultBackend: 'antigravity',
        defaultModel: 'saved-model', defaultEffort: 'high' });
      expect(resolveCliProfileRuntime(loaded, undefined, undefined).runtime).toBeUndefined();
    });

  test('keeps a missing saved Antigravity default instead of selecting another harness', async () => {
    await service.saveSettings({ ...settings, cliProfiles: [createServerConfiguredCliProfile('codex')],
      defaultCliProfileId: 'missing-antigravity', defaultBackend: 'antigravity', defaultModel: 'saved-model', defaultEffort: 'high' });
    const loaded = await service.getSettings();
    expect(loaded).toMatchObject({ defaultCliProfileId: 'missing-antigravity', defaultBackend: 'antigravity',
      defaultModel: 'saved-model', defaultEffort: 'high' });
    expect(resolveCliProfileRuntime(loaded, undefined, undefined).error).toBe('CLI profile not found: missing-antigravity');
  });

  test('retains an explicit legacy backend default without automatic profile promotion', async () => {
    const other = createServerConfiguredCliProfile('codex');
    await service.saveSettings({ ...settings, cliProfiles: [other], defaultBackend: 'antigravity', defaultModel: 'saved-model' });
    const loaded = await service.getSettings();
    expect(loaded.defaultBackend).toBe('antigravity'); expect(loaded.defaultCliProfileId).toBeUndefined();
    expect(loaded.defaultModel).toBe('saved-model');
    expect(resolveCliProfileRuntime(loaded, undefined, undefined).runtime?.backendId).toBe('antigravity');
  });

  test.each<Partial<CliProfile>>([{ configDir: '/private' }, { env: { home: '/private' } }, { env: { GEMINI_DIR: '/private' } },
    { env: { gemini_api_key: 'private' } }, { env: { AGY_HOME: '/private' } },
    { env: { agy_cli_disable_auto_update: 'false' } }, { env: { AUTO_UPDATER_TEST_MODE: '1' } }])('rejects auth overrides at explicit and legacy resolution: %j', overrides => {
    const record = { ...profile(), ...overrides };
    expect(hasRequiredCliProfileConfig(record)).toBe(false);
    expect(resolveCliProfileRuntime({ ...settings, cliProfiles: [record] }, record.id, 'codex').error)
      .toMatch(/shared terminal auth/);
    const legacy = { ...record, id: 'server-configured-antigravity' };
    expect(resolveCliProfileRuntime({ ...settings, cliProfiles: [legacy] }, undefined, 'antigravity').error)
      .toMatch(/shared terminal auth/);
    expect(hasRequiredCliProfileConfig({ ...profile(), authMode: 'account', env: { KEEP: 'yes' } })).toBe(true);
  });

  test('legacy identity and explicit processor choices survive read/save without a fallback', async () => {
    const record = { ...profile(), harness: undefined, vendor: 'antigravity' };
    await fs.writeFile(path.join(directory, 'settings.json'), JSON.stringify({ ...settings, cliProfiles: [record],
      memory: { cliProfileId: record.id, cliBackend: 'claude-code' },
      knowledgeBase: { ingestionCliProfileId: record.id, digestionCliProfileId: record.id, dreamingCliProfileId: record.id },
      workspaceContext: { cliProfileId: record.id } }));
    const loaded = await service.getSettings();
    expect(loaded.cliProfiles?.[0].harness).toBe('antigravity');
    expect(loaded.memory?.cliProfileId).toBe(record.id);
    expect(loaded.knowledgeBase).toMatchObject({ ingestionCliProfileId: record.id, digestionCliProfileId: record.id, dreamingCliProfileId: record.id });
    expect(loaded.workspaceContext?.cliProfileId).toBe(record.id);
    expect(loaded.defaultCliProfileId).toBeUndefined();
    expect(await fs.readFile(path.join(directory, 'settings.json'), 'utf8')).not.toContain('"vendor"');
  });

  test('chat and observed questions are distinct from deferred roles', () => {
    const metadata = { id: 'antigravity', label: 'Google Antigravity', capabilities: { userQuestions: true } };
    expect(checkBackendRoleEligibility(metadata, { role: 'chat' })).toEqual({ ok: true });
    expect(checkBackendRoleEligibility(metadata, { role: 'questionReply' })).toEqual({ ok: true });
    expect(checkBackendRoleEligibility({ ...metadata, capabilities: {} }, { role: 'questionReply' })).toMatchObject({ ok: false });
  });

  test.each(['planReply', 'planRevision', 'steering', 'restrictedText'] as const)(
    'rejects %s even with fabricated metadata or absent legacy oneShot fields', role => {
      const metadata = { id: 'antigravity', label: 'Google Antigravity', capabilities: { userQuestions: true, planMode: true,
        stdinInput: true, oneShot: { restrictedText: true, toolEnabled: true, sequential: true } } };
      const request: BackendRoleRequest = { role };
      expect(checkBackendRoleEligibility(metadata, request)).toMatchObject({ ok: false, reason: 'unsupported-role' });
      expect(checkBackendRoleEligibility({ ...metadata, capabilities: {} }, request)).toMatchObject({ ok: false });
    });

  test('retains an unavailable saved processor row without selecting another profile', () => {
    const record = profile();
    expect(checkProcessorProfileEligibility(record, { id: 'claude-code', label: 'Stale metadata' }, { role: 'restrictedText' }))
      .toMatchObject({ ok: false, reason: 'backend-unavailable' });
    expect(processorProfileChoices([record], () => null, 'restrictedText', null)).toEqual([]);
    expect(processorProfileChoices([record], () => null, 'restrictedText', record.id)[0])
      .toMatchObject({ profile: record, disabled: true, reason: 'CLI profile metadata is unavailable or out of date.' });
  });

  test('explicit tool-enabled processors require declared metadata and sequential support, never legacy fallback', () => {
    const metadata = { id: 'antigravity', label: 'Google Antigravity', capabilities: {
      oneShot: { restrictedText: false, toolEnabled: true, sequential: true },
    } };
    expect(checkBackendRoleEligibility(metadata, { role: 'toolEnabled' })).toEqual({ ok: true });
    expect(checkBackendRoleEligibility(metadata, { role: 'toolEnabled', sequential: true })).toEqual({ ok: true });
    expect(checkBackendRoleEligibility({ ...metadata, capabilities: {} }, { role: 'toolEnabled' })).toMatchObject({ ok: false });
    expect(checkBackendRoleEligibility({ ...metadata, capabilities: { oneShot: { restrictedText: false, toolEnabled: true, sequential: false } } },
      { role: 'toolEnabled', sequential: true })).toMatchObject({ ok: false, reason: 'unsupported-sequential' });
    expect(checkBackendRoleEligibility(metadata, { role: 'restrictedText' })).toMatchObject({ ok: false });
    expect(checkBackendRoleEligibility(metadata, { role: 'toolEnabled', modality: 'image' })).toMatchObject({ ok: false });
  });

  test('saved-auth checks delegate without creating auth homes or starting guided login', async () => {
    const spawn = jest.fn();
    const auth = new CliProfileAuthService(directory, { spawn });
    const record = { ...profile(), authMode: 'account' as const };
    try {
      const current = { ...settings, cliProfiles: [record] };
      expect(auth.profileWithAuthDefaults(current, record.id)).toEqual({ settings: current, profile: record, changed: false });
      const checked = { profileId: record.id, harness: 'antigravity' as const, command: 'agy', available: true,
        authenticated: true, status: 'ok' as const, output: 'Fresh nonce verified.' };
      jest.mocked(checkAntigravityProfile).mockResolvedValueOnce(checked);
      expect(await auth.checkProfile(record)).toEqual(checked);
      expect(checkAntigravityProfile).toHaveBeenCalledWith(record, expect.any(AbortSignal));
      await expect(auth.startAuth(record)).rejects.toThrow(/Use existing terminal agy login; guided login is not supported/);
      expect(spawn).not.toHaveBeenCalled(); expect(await fs.readdir(directory)).toEqual([]);
    } finally { await auth.shutdown(); }
  });

  test('passive CLI updates inspect Antigravity without executing missing or script targets', async () => {
    const previousHome = process.env.HOME;
    const previousPath = process.env.PATH;
    process.env.HOME = directory;
    process.env.PATH = '/usr/bin:/bin';
    const execute = jest.spyOn(childProcess, 'execFile');
    try {
      const updates = new CliUpdateService(directory);
      const result = await updates.checkNow(async () => ({ ...settings, cliProfiles: [profile()], defaultBackend: 'antigravity' }));
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        harness: 'antigravity',
        installMethod: process.platform === 'darwin' && process.arch === 'arm64' ? 'missing' : 'unknown',
        updateAvailable: false,
        updateSupported: false,
      });
      expect(execute).not.toHaveBeenCalled();
    } finally {
      process.env.HOME = previousHome;
      process.env.PATH = previousPath;
      execute.mockRestore();
    }
  });
});
