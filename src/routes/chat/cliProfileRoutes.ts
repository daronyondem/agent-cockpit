import express from 'express';
import { csrfGuard } from '../../middleware/csrf';
import type { BackendRegistry } from '../../services/backends/registry';
import type { ChatService } from '../../services/chatService';
import type { CliProfileAuthService } from '../../services/cliProfileAuthService';
import { validateCliProfileDraftRequest } from '../../contracts/chat';
import { backendForCliProfile, cliProtocolForBackend, cliHarnessForBackend } from '../../services/cliProfiles';
import type { CliProfile, CliHarness, Request, Response, Settings } from '../../types';
import { isCliProfileResolutionError, param, sendError } from './routeUtils';
import { GrokBillingCache } from '../../services/backends/grokBilling';
import type { GrokBillingResponse } from '../../contracts/grokBilling';
import { validateCortexConnectionCreate, validateCortexRedirect, validateCortexSetup } from '../../contracts/cortexAuth';
import type { CopilotQuotaResponse } from '../../contracts/copilotUsage';
import { CopilotAdapter } from '../../services/backends/copilot';
import { validateProfileMetadataModel } from '../../contracts/profileMetadata';
import { isContractValidationError } from '../../contracts/validation';

export interface CliProfileRoutesOptions {
  chatService: ChatService;
  backendRegistry: BackendRegistry;
  cliProfileAuth: CliProfileAuthService;
}

export function createCliProfileRouter(opts: CliProfileRoutesOptions): express.Router {
  const { chatService, backendRegistry, cliProfileAuth } = opts;
  const router = express.Router();
  const grokBilling = new GrokBillingCache();

  router.get('/cli-profiles/cortex-code/connections', async (_req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ connections: await cliProfileAuth.cortexAuth.connections.list(), job: cliProfileAuth.cortexAuth.activeJob() }); }
    catch (error) { sendError(res, 400, error); }
  });

  router.post('/cli-profiles/cortex-code/connections', csrfGuard, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ connections: await cliProfileAuth.cortexAuth.connections.create(validateCortexConnectionCreate(req.body)) }); }
    catch (error) { sendError(res, 400, error); }
  });

  router.post('/cli-profiles/auth-jobs/:jobId/redirect', csrfGuard, (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { generation, redirectUrl } = validateCortexRedirect(req.body);
      res.json({ job: cliProfileAuth.cortexAuth.redirect(param(req, 'jobId'), generation, redirectUrl) });
    } catch (error) { sendError(res, 400, error); }
  });

  router.get('/cli-profiles/:profileId/copilot-quota', async (req: Request, res: Response) => {
    try {
      const profileId = param(req, 'profileId');
      const runtime = await chatService.resolveCliProfileRuntime(profileId);
      if (runtime.backendId !== 'copilot') return res.status(400).json({ error: 'Copilot quota requires a Copilot profile' });
      const adapter = backendRegistry.get('copilot');
      if (!(adapter instanceof CopilotAdapter)) return res.status(503).json({ error: 'Copilot is unavailable' });
      const quota = await adapter.getQuota({ cliProfile: runtime.profile });
      const response: CopilotQuotaResponse = { profileId: runtime.cliProfileId || profileId, quota };
      res.json(response);
    } catch (error) {
      sendError(res, isCliProfileResolutionError(error) ? 400 : 503, error);
    }
  });

  router.get('/cli-profiles/:profileId/grok-billing', async (req: Request, res: Response) => {
    try {
      const profileId = param(req, 'profileId');
      const runtime = await chatService.resolveCliProfileRuntime(profileId);
      if (runtime.backendId !== 'grok-build') return res.status(400).json({ error: 'Grok billing requires a Grok Build profile' });
      const billing = await grokBilling.get(runtime.profile);
      const response: GrokBillingResponse = { profileId: runtime.cliProfileId || profileId, billing };
      res.json(response);
    } catch (error) {
      sendError(res, isCliProfileResolutionError(error) ? 400 : 503, error);
    }
  });

  router.get('/cli-profiles/:profileId/metadata', async (req: Request, res: Response) => {
    let antigravity = false;
    res.set('Cache-Control', 'no-store');
    try {
      const model = validateProfileMetadataModel(req.query.model);
      const profileId = param(req, 'profileId');
      const runtime = await chatService.resolveCliProfileRuntime(profileId);
      antigravity = runtime.backendId === 'antigravity';
      const adapter = backendRegistry.get(runtime.backendId);
      if (!adapter) {
        return res.status(500).json({ error: `CLI profile backend not registered: ${runtime.backendId}` });
      }
      const backend = await adapter.getMetadata({ cliProfile: runtime.profile, ...(model !== undefined ? { model } : {}) });
      res.json({
        profileId: runtime.cliProfileId || profileId,
        backend,
      });
    } catch (err: unknown) {
      if (isContractValidationError(err) || isCliProfileResolutionError(err)) return sendError(res, 400, err);
      if (antigravity) return res.status(503).json({ error: 'Antigravity native configuration discovery failed. Authentication is not established by discovery.' });
      sendError(res, 500, err);
    }
  });

  router.post('/cli-profiles/opencode/draft/metadata', csrfGuard, async (req: Request, res: Response) => {
    try {
      const { profile } = validateCliProfileDraftRequest(req.body);
      const draft = normalizeOpenCodeDraftProfile(profile);
      const adapter = backendRegistry.get('opencode');
      if (!adapter) {
        return res.status(500).json({ error: 'CLI profile backend not registered: opencode' });
      }
      const backend = await adapter.getMetadata({ cliProfile: draft });
      res.json({ profile: draft, backend });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.post('/cli-profiles/opencode/draft/test', csrfGuard, async (req: Request, res: Response) => {
    try {
      const { profile } = validateCliProfileDraftRequest(req.body);
      const draft = normalizeOpenCodeDraftProfile(profile);
      const result = await cliProfileAuth.checkProfile(draft);
      try {
        const adapter = backendRegistry.get('opencode');
        if (adapter) {
          const metadata = await adapter.getMetadata({ cliProfile: draft });
          const modelCount = Array.isArray(metadata.models) ? metadata.models.length : 0;
          result.modelsAvailable = modelCount > 0;
          result.modelCount = modelCount;
        }
      } catch (metadataErr: unknown) {
        result.modelListError = (metadataErr as Error).message || String(metadataErr);
      }
      res.json({ result, profile: draft });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.post('/cli-profiles/:id/test', csrfGuard, async (req: Request, res: Response) => {
    try {
      const settings = await chatService.getSettings();
      const prepared = prepareProfileForTest(cliProfileAuth, settings, param(req, 'id'));
      const savedSettings = prepared.changed
        ? await chatService.saveSettings(prepared.settings)
        : settings;
      const profile = savedSettings.cliProfiles?.find(candidate => candidate.id === prepared.profile.id) || prepared.profile;
      const result = await cliProfileAuth.checkProfile(profile);
      if (profile.harness !== 'antigravity') try {
        const runtime = await chatService.resolveCliProfileRuntime(profile.id);
        const adapter = backendRegistry.get(runtime.backendId);
        if (adapter) {
          const metadata = await adapter.getMetadata({ cliProfile: runtime.profile, ...(runtime.backendId === 'copilot' ? { refreshModels: true } : {}) });
          if (runtime.backendId !== 'copilot') {
            const modelCount = Array.isArray(metadata.models) ? metadata.models.length : 0;
            result.modelsAvailable = modelCount > 0;
            result.modelCount = modelCount;
          }
        }
      } catch (metadataErr: unknown) {
        result.modelListError = (metadataErr as Error).message || String(metadataErr);
      }
      res.json({
        result,
        profile,
        ...(prepared.changed ? { settings: savedSettings } : {}),
      });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.post('/cli-profiles/:id/auth/start', csrfGuard, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      const settings = await chatService.getSettings();
      const prepared = cliProfileAuth.profileWithAuthDefaults(settings, param(req, 'id'));
      const savedSettings = prepared.changed
        ? await chatService.saveSettings(prepared.settings)
        : settings;
      const profile = savedSettings.cliProfiles?.find(candidate => candidate.id === prepared.profile.id) || prepared.profile;
      const job = await cliProfileAuth.startAuth(profile);
      res.json({
        job,
        profile,
        ...(prepared.changed ? { settings: savedSettings } : {}),
      });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.post('/cli-profiles/setup-auth/:harness/test', csrfGuard, async (req: Request, res: Response) => {
    try {
      const harness = setupAuthHarness(param(req, 'harness'));
      const prepared = await prepareSetupAuthProfile(chatService, harness, req.body);
      const result = await cliProfileAuth.checkProfile(prepared.profile);
      try {
        const runtime = await chatService.resolveCliProfileRuntime(prepared.profile.id);
        const adapter = backendRegistry.get(runtime.backendId);
        if (adapter) {
          const metadata = await adapter.getMetadata({ cliProfile: runtime.profile });
          const modelCount = Array.isArray(metadata.models) ? metadata.models.length : 0;
          result.modelsAvailable = modelCount > 0;
          result.modelCount = modelCount;
        }
      } catch (metadataErr: unknown) {
        result.modelListError = (metadataErr as Error).message || String(metadataErr);
      }
      res.json({ result, profile: prepared.profile, settings: prepared.settings });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.post('/cli-profiles/setup-auth/:harness/start', csrfGuard, async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      const harness = setupAuthHarness(param(req, 'harness'));
      const prepared = await prepareSetupAuthProfile(chatService, harness, req.body);
      const job = await cliProfileAuth.startAuth(prepared.profile);
      res.json({ job, profile: prepared.profile, settings: prepared.settings });
    } catch (err: unknown) {
      sendError(res, 400, err);
    }
  });

  router.get('/cli-profiles/auth-jobs/:jobId', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const job = cliProfileAuth.getJob(param(req, 'jobId'));
    if (!job) {
      res.status(404).json({ error: 'Auth job not found' });
      return;
    }
    res.json({ job });
  });

  router.post('/cli-profiles/auth-jobs/:jobId/cancel', csrfGuard, async (req: Request, res: Response) => {
    try {
      res.json({ job: cliProfileAuth.cancelJob(param(req, 'jobId')) });
    } catch (err: unknown) {
      sendError(res, 404, err);
    }
  });

  return router;
}

type DraftCliProfile = CliProfile & { vendor?: CliHarness };

function normalizeOpenCodeDraftProfile(profile: CliProfile): CliProfile {
  const draftProfile = profile as DraftCliProfile;
  const harness = draftProfile?.harness || draftProfile?.vendor;
  if (!draftProfile || harness !== 'opencode') {
    throw new Error('OpenCode draft profile must use harness opencode.');
  }
  const now = new Date().toISOString();
  const id = String(draftProfile.id || 'draft-opencode').trim() || 'draft-opencode';
  const provider = typeof draftProfile.opencode?.provider === 'string' ? draftProfile.opencode.provider.trim() : '';
  const command = typeof draftProfile.command === 'string' ? draftProfile.command.trim() : '';
  return {
    id,
    name: String(draftProfile.name || 'OpenCode Profile').trim() || 'OpenCode Profile',
    harness: 'opencode',
    authMode: 'server-configured',
    ...(command ? { command } : {}),
    ...(provider ? { opencode: { provider } } : {}),
    createdAt: typeof draftProfile.createdAt === 'string' && draftProfile.createdAt ? draftProfile.createdAt : now,
    updatedAt: now,
    ...(draftProfile.disabled ? { disabled: true } : {}),
  };
}

function prepareProfileForTest(
  cliProfileAuth: CliProfileAuthService,
  settings: Settings,
  profileId: string,
): { settings: Settings; profile: CliProfile; changed: boolean } {
  const profile = settings.cliProfiles?.find(candidate => candidate.id === profileId);
  if (!profile) throw new Error(`CLI profile not found: ${profileId}`);
  if (profile.authMode === 'account' && (profile.harness === 'codex' || profile.harness === 'claude-code' || profile.harness === 'grok-build' || profile.harness === 'cortex-code')) {
    return cliProfileAuth.profileWithAuthDefaults(settings, profileId);
  }
  return { settings, profile, changed: false };
}

type SetupAuthHarness = Extract<CliHarness, 'codex' | 'claude-code' | 'grok-build' | 'cortex-code'>;

function setupAuthHarness(value: string): SetupAuthHarness {
  if (value === 'codex' || value === 'claude-code' || value === 'grok-build' || value === 'cortex-code') return value;
  if (value === 'kiro') throw new Error('Remote authentication is not supported for Kiro profiles yet.');
  throw new Error(`Unsupported setup authentication harness: ${value}`);
}

async function prepareSetupAuthProfile(
  chatService: ChatService,
  harness: SetupAuthHarness,
  body?: unknown,
): Promise<{ settings: Settings; profile: CliProfile }> {
  const settings = await chatService.getSettings();
  const connection = harness === 'cortex-code' ? validateCortexSetup(body).connection : undefined;
  const preparedProfile = setupAuthProfile(settings, harness, connection);
  const savedSettings = preparedProfile.changed
    ? await chatService.saveSettings(preparedProfile.settings)
    : settings;
  const profile = savedSettings.cliProfiles?.find(candidate => candidate.id === preparedProfile.profile.id) || preparedProfile.profile;
  return { settings: savedSettings, profile };
}

function setupAuthProfile(settings: Settings, harness: SetupAuthHarness, connection?: string): { settings: Settings; profile: CliProfile; changed: boolean } {
  const profiles = Array.isArray(settings.cliProfiles) ? settings.cliProfiles : [];
  const setupIdPrefix = `setup-${harness}-account`;
  const existingAccount = profiles.find(profile =>
    profile.harness === harness
    && profile.authMode === 'account'
    && !profile.disabled
    && (harness !== 'cortex-code' || profile.id.startsWith(setupIdPrefix))
    && (!hasSetupAuthHome(profile, harness) || profile.id.startsWith(setupIdPrefix))
  );
  if (existingAccount) {
    let profile = existingAccount.id.startsWith(setupIdPrefix)
      ? setupProfileWithoutAuthHome(existingAccount, harness)
      : existingAccount;
    if (connection && profile.cortexCode?.connection !== connection) profile = { ...profile, cortexCode: { connection }, updatedAt: new Date().toISOString() };
    const nextProfiles = profile === existingAccount
      ? profiles
      : profiles.map(candidate => candidate.id === profile.id ? profile : candidate);
    const baseSettings = nextProfiles === profiles ? settings : { ...settings, cliProfiles: nextProfiles };
    const promoted = maybePromoteSetupProfile(baseSettings, nextProfiles, profile, harness);
    return {
      settings: promoted || baseSettings,
      profile,
      changed: Boolean(promoted) || baseSettings !== settings,
    };
  }

  const now = new Date().toISOString();
  const profile: CliProfile = {
    id: uniqueSetupProfileId(profiles, `setup-${harness}-account`),
    name: harness === 'cortex-code' ? 'Cortex Code Account' : harness === 'codex' ? 'Codex Account' : harness === 'grok-build' ? 'Grok Build Account' : 'Claude Code Account',
    harness,
    authMode: 'account',
    createdAt: now,
    updatedAt: now,
    ...(connection ? { cortexCode: { connection } } : {}),
    ...(harness === 'claude-code' ? { protocol: cliProtocolForBackend(settings.defaultBackend, harness) || 'standard' } : {}),
  };
  const promoted = maybePromoteSetupProfile(settings, profiles, profile, harness);
  const baseSettings = promoted || settings;
  return {
    settings: {
      ...baseSettings,
      cliProfiles: [...profiles, profile],
    },
    profile,
    changed: true,
  };
}

function maybePromoteSetupProfile(
  settings: Settings,
  profiles: CliProfile[],
  profile: CliProfile,
  harness: SetupAuthHarness,
): Settings | null {
  const defaultProfile = settings.defaultCliProfileId
    ? profiles.find(candidate => candidate.id === settings.defaultCliProfileId)
    : undefined;
  const defaultHarness = cliHarnessForBackend(settings.defaultBackend);
  const shouldMakeDefault = !settings.defaultCliProfileId
    || (defaultHarness === harness && (!defaultProfile || defaultProfile.authMode === 'server-configured'));
  if (!shouldMakeDefault) return null;
  return {
    ...settings,
    defaultCliProfileId: profile.id,
    defaultBackend: backendForCliProfile(profile, settings.defaultBackend),
  };
}

function uniqueSetupProfileId(profiles: CliProfile[], baseId: string): string {
  const ids = new Set(profiles.map(profile => profile.id));
  if (!ids.has(baseId)) return baseId;
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${baseId}-${i}`;
    if (!ids.has(candidate)) return candidate;
  }
  return `${baseId}-${Date.now().toString(36)}`;
}

function setupProfileWithoutAuthHome(profile: CliProfile, harness: SetupAuthHarness): CliProfile {
  const { configDir: _configDir, env, ...rest } = profile;
  const nextEnv = stripSetupAuthHomeEnv(harness, env);
  const changed = Boolean(profile.configDir || nextEnv !== env);
  if (!changed) return profile;
  return {
    ...rest,
    ...(nextEnv && Object.keys(nextEnv).length > 0 ? { env: nextEnv } : {}),
    updatedAt: new Date().toISOString(),
  };
}

function hasSetupAuthHome(profile: CliProfile, harness: SetupAuthHarness): boolean {
  if (profile.configDir) return true;
  const key = harness === 'cortex-code' ? 'SNOWFLAKE_HOME' : harness === 'claude-code' ? 'CLAUDE_CONFIG_DIR' : harness === 'grok-build' ? 'GROK_HOME' : 'CODEX_HOME';
  return Boolean(Object.entries(profile.env || {}).some(([name, value]) =>
    name.toUpperCase() === key && String(value || '').trim().length > 0,
  ));
}

function stripSetupAuthHomeEnv(
  harness: SetupAuthHarness,
  env: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!env) return env;
  const key = harness === 'cortex-code' ? 'SNOWFLAKE_HOME' : harness === 'claude-code' ? 'CLAUDE_CONFIG_DIR' : harness === 'grok-build' ? 'GROK_HOME' : 'CODEX_HOME';
  const stripped: Record<string, string> = {};
  let changed = false;
  for (const [name, value] of Object.entries(env)) {
    if (name.toUpperCase() === key) {
      changed = true;
      continue;
    }
    stripped[name] = value;
  }
  if (!changed) return env;
  return Object.keys(stripped).length > 0 ? stripped : undefined;
}
