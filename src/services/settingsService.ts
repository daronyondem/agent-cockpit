import fsp from 'fs/promises';
import path from 'path';
import type { CliHarness, CliProfile, Settings } from '../types';
import { atomicWriteFile } from '../utils/atomicWrite';
import { logger } from '../utils/logger';
import { isCliProfileAutomaticDefaultEligible, isCliProfileRuntimeImplemented, parseCortexCodeProfileConfig } from '../contracts/cliProfiles';
import {
  backendForCliProfile,
  cliProtocolForBackend,
  cliHarnessForBackend,
  ensureServerConfiguredCliProfiles,
  isSetupAccountCliProfile,
  isCliHarness,
  hasRequiredCliProfileConfig,
  serverConfiguredCliProfileId,
} from './cliProfiles';
import {
  DEFAULT_WORKSPACE_CONTEXT_CLI_CONCURRENCY,
  DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_CLI_CONCURRENCY,
  DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_INTERVAL_HOURS,
  DEFAULT_WORKSPACE_CONTEXT_SCAN_INTERVAL_MINUTES,
} from './workspaceContext/defaults';

interface PersistedSettings extends Settings {
  customInstructions?: { aboutUser?: string; responseStyle?: string };
  contextMap?: Settings['workspaceContext'];
}

type PersistedCliProfile = Partial<Omit<CliProfile, 'harness'>> & {
  harness?: CliHarness;
  vendor?: CliHarness;
};

const log = logger.child({ module: 'settings' });

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  sendBehavior: 'enter',
  systemPrompt: '',
  workingDirectory: '',
  workspaceContext: {
    scanIntervalMinutes: DEFAULT_WORKSPACE_CONTEXT_SCAN_INTERVAL_MINUTES,
    cliConcurrency: DEFAULT_WORKSPACE_CONTEXT_CLI_CONCURRENCY,
    maintenanceIntervalHours: DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_INTERVAL_HOURS,
    maintenanceCliConcurrency: DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_CLI_CONCURRENCY,
  },
};

export function redactSettingsSecrets(settings: Settings): Settings {
  const telegram = settings.integrations?.telegram;
  if (!telegram) return settings;
  const { botToken: _botToken, clearBotToken: _clearBotToken, ...safeTelegram } = telegram;
  const configured = Boolean(typeof telegram.botToken === 'string' && telegram.botToken.trim());
  return {
    ...settings,
    integrations: {
      ...(settings.integrations || {}),
      telegram: {
        ...safeTelegram,
        configured,
      },
    },
  };
}

export function mergeSettingsSecretsForSave(incoming: Settings, current: Settings): Settings {
  const incomingTelegram = incoming.integrations?.telegram;
  if (!incomingTelegram) return incoming;

  const tokenInput = typeof incomingTelegram.botToken === 'string'
    ? incomingTelegram.botToken.trim()
    : undefined;
  const shouldClearToken = incomingTelegram.clearBotToken === true;
  const currentToken = current.integrations?.telegram?.botToken;
  const { configured: _configured, clearBotToken: _clearBotToken, ...nextTelegram } = incomingTelegram;

  if (shouldClearToken) {
    delete nextTelegram.botToken;
  } else if (tokenInput) {
    nextTelegram.botToken = tokenInput;
    nextTelegram.updatedAt = new Date().toISOString();
  } else if (currentToken) {
    nextTelegram.botToken = currentToken;
  } else {
    delete nextTelegram.botToken;
  }

  return {
    ...incoming,
    integrations: {
      ...(incoming.integrations || {}),
      telegram: nextTelegram,
    },
  };
}

export class SettingsService {
  private readonly _settingsFile: string;

  constructor(baseDir: string) {
    this._settingsFile = path.join(baseDir, 'settings.json');
  }

  async getSettings(): Promise<Settings> {
    try {
      const data = await fsp.readFile(this._settingsFile, 'utf8');
      const settings = JSON.parse(data) as PersistedSettings;
      repairPersistedCortexCodeConfigs(settings);

      if (settings.customInstructions && settings.systemPrompt === undefined) {
        const parts: string[] = [];
        if (settings.customInstructions.aboutUser) {
          parts.push(settings.customInstructions.aboutUser.trim());
        }
        if (settings.customInstructions.responseStyle) {
          parts.push(settings.customInstructions.responseStyle.trim());
        }
        settings.systemPrompt = parts.join('\n\n');
        delete settings.customInstructions;
        await this.saveSettings(settings);
      }

      const kb = settings.knowledgeBase;
      if (
        kb &&
        typeof kb.dreamingConcurrency === 'number' &&
        kb.cliConcurrency === undefined
      ) {
        kb.cliConcurrency = kb.dreamingConcurrency;
      }

      const harnessMigration = this._migrateLegacyCliProfileHarnesses(settings);
      if (harnessMigration.changed) {
        return this.saveSettings(harnessMigration.settings);
      }

      const setupAuthHomeMigration = this._stripSetupProfileAuthHomes(settings);
      if (setupAuthHomeMigration.changed) {
        return this.saveSettings(setupAuthHomeMigration.settings);
      }

      return this._normalizeSettings(this._withLegacyDefaultCliProfile(this._withWorkspaceContextDefaults(settings)));
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return this._normalizeSettings(this._withWorkspaceContextDefaults({ ...DEFAULT_SETTINGS }));
      }
      throw err;
    }
  }

  async saveSettings(settings: Settings): Promise<Settings> {
    const normalized = this._normalizeSettings(this._withWorkspaceContextDefaults(settings));
    await atomicWriteFile(this._settingsFile, JSON.stringify(normalized, null, 2));
    return normalized;
  }

  private _normalizeSettings(settings: Settings): Settings {
    return this._normalizeIntegrations(this._withValidDefaultServiceTier(this._withFirstAvailableCliProfileDefault(this._normalizeCliProfiles(settings))));
  }

  private _normalizeIntegrations(settings: Settings): Settings {
    const telegram = settings.integrations?.telegram;
    if (!telegram) return settings;
    const { configured: _configured, clearBotToken: _clearBotToken, botToken: rawBotToken, ...safeTelegram } = telegram;
    const botToken = typeof rawBotToken === 'string' ? rawBotToken.trim() : '';
    return {
      ...settings,
      integrations: {
        ...(settings.integrations || {}),
        telegram: {
          ...safeTelegram,
          ...(botToken ? { botToken } : {}),
        },
      },
    };
  }

  private _withLegacyDefaultCliProfile(settings: Settings): Settings {
    if (settings.defaultCliProfileId || !settings.defaultBackend) return settings;
    return ensureServerConfiguredCliProfiles(settings, [settings.defaultBackend]).settings;
  }

  private _withFirstAvailableCliProfileDefault(settings: Settings): Settings {
    if (!settings.defaultCliProfileId && !isCliProfileAutomaticDefaultEligible({ harness: settings.defaultBackend })) return settings;
    const savedDefault = settings.cliProfiles?.find(profile => profile.id === settings.defaultCliProfileId);
    // Explicit opt-in and unavailable choices must not fall back to another harness.
    if (savedDefault?.harness === 'antigravity'
      || (!savedDefault && settings.defaultBackend === 'antigravity')
      || (savedDefault && !savedDefault.disabled && !isCliProfileRuntimeImplemented(savedDefault))) return settings;
    const profiles = Array.isArray(settings.cliProfiles) ? settings.cliProfiles.filter((profile) => !profile.disabled && hasRequiredCliProfileConfig(profile) && isCliProfileAutomaticDefaultEligible(profile)) : [];
    if (profiles.length === 0) return settings;

    const current = settings.defaultCliProfileId
      ? profiles.find((profile) => profile.id === settings.defaultCliProfileId)
      : undefined;
    const defaultHarness = cliHarnessForBackend(settings.defaultBackend);
    const selected = current
      || (defaultHarness ? profiles.find((profile) => profile.harness === defaultHarness) : undefined)
      || profiles[0];
    if (!selected) return settings;

    return {
      ...settings,
      defaultCliProfileId: selected.id,
      defaultBackend: backendForCliProfile(selected, settings.defaultBackend),
    };
  }

  private _withValidDefaultServiceTier(settings: Settings): Settings {
    if (settings.defaultBackend === 'codex' && settings.defaultServiceTier === 'fast') {
      return settings;
    }
    const next = { ...settings };
    delete next.defaultServiceTier;
    return next;
  }

  private _withWorkspaceContextDefaults(settings: Settings): Settings {
    const persisted = settings as PersistedSettings;
    const workspaceContext = { ...(settings.workspaceContext || persisted.contextMap || {}) } as NonNullable<Settings['workspaceContext']> & {
      sources?: unknown;
      extractionConcurrency?: unknown;
      synthesisConcurrency?: unknown;
    };
    delete workspaceContext.sources;
    delete workspaceContext.extractionConcurrency;
    delete workspaceContext.synthesisConcurrency;
    const { contextMap: _oldContextMap, ...rest } = persisted;
    return {
      ...rest,
      workspaceContext: {
        scanIntervalMinutes: DEFAULT_WORKSPACE_CONTEXT_SCAN_INTERVAL_MINUTES,
        cliConcurrency: DEFAULT_WORKSPACE_CONTEXT_CLI_CONCURRENCY,
        maintenanceIntervalHours: DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_INTERVAL_HOURS,
        maintenanceCliConcurrency: DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_CLI_CONCURRENCY,
        ...workspaceContext,
      },
    };
  }

  private _migrateLegacyCliProfileHarnesses(settings: Settings): { settings: Settings; changed: boolean } {
    if (!Array.isArray(settings.cliProfiles)) return { settings, changed: false };
    let changed = false;
    const cliProfiles = (settings.cliProfiles as unknown as PersistedCliProfile[]).map((profile) => {
      if (!profile || typeof profile !== 'object') return profile;
      const harness = profile.harness || profile.vendor;
      const { vendor: _legacyVendor, ...rest } = profile;
      if (_legacyVendor !== undefined || harness !== profile.harness) changed = true;
      return harness ? { ...rest, harness } : rest;
    });
    return changed ? { settings: { ...settings, cliProfiles: cliProfiles as CliProfile[] }, changed } : { settings, changed: false };
  }

  private _normalizeCliProfiles(settings: Settings): Settings {
    const now = new Date().toISOString();
    const profiles = Array.isArray(settings.cliProfiles)
      ? (settings.cliProfiles as unknown as PersistedCliProfile[])
        .map((profile) => this._normalizeCliProfile(
          profile,
          now,
          profile.id === settings.defaultCliProfileId ? settings.defaultBackend : undefined,
        ))
        .filter((profile): profile is CliProfile => !!profile)
      : [];

    const defaultProfile = settings.defaultCliProfileId
      ? profiles.find((profile) => profile.id === settings.defaultCliProfileId
        && (profile.harness === 'antigravity' || (!profile.disabled && hasRequiredCliProfileConfig(profile))))
      : undefined;

    const next: Settings = {
      ...settings,
      cliProfiles: profiles,
      ...(defaultProfile
        ? {
            defaultBackend: backendForCliProfile(defaultProfile, settings.defaultBackend),
          }
        : {}),
    };
    if (settings.memory) {
      next.memory = this._normalizeMemorySettings(settings.memory, profiles);
    }
    if (settings.knowledgeBase) {
      next.knowledgeBase = this._normalizeKnowledgeBaseSettings(settings.knowledgeBase, profiles);
    }
    if (settings.workspaceContext) {
      next.workspaceContext = this._normalizeWorkspaceContextSettings(settings.workspaceContext, profiles);
    }
    if (settings.defaultCliProfileId && !defaultProfile && settings.defaultBackend !== 'antigravity') {
      delete next.defaultCliProfileId;
    }
    return next;
  }

  private _stripSetupProfileAuthHomes(settings: Settings): { settings: Settings; changed: boolean } {
    if (!Array.isArray(settings.cliProfiles)) return { settings, changed: false };
    let changed = false;
    const cliProfiles = settings.cliProfiles.map((profile) => {
      if (!profile || !isSetupAccountCliProfile(profile)) return profile;
      let next = profile;
      if (typeof profile.configDir === 'string' && profile.configDir.trim()) {
        const { configDir: _configDir, ...rest } = next;
        next = rest;
        changed = true;
      }
      if (next.env) {
        const env: Record<string, string> = {};
        let envChanged = false;
        for (const [key, value] of Object.entries(next.env)) {
          if (isCliAuthHomeEnvKey(next.harness, key)) {
            envChanged = true;
            continue;
          }
          env[key] = value;
        }
        if (envChanged) {
          const { env: _env, ...rest } = next;
          next = Object.keys(env).length > 0 ? { ...rest, env } : rest;
          changed = true;
        }
      }
      return next;
    });
    return changed ? { settings: { ...settings, cliProfiles }, changed } : { settings, changed: false };
  }

  private _normalizeMemorySettings(memory: NonNullable<Settings['memory']>, profiles: CliProfile[]): NonNullable<Settings['memory']> {
    const selection = this._normalizeProfileSelection(profiles, memory.cliProfileId, memory.cliBackend);
    const next = { ...memory };
    delete next.cliProfileId;
    if (selection.profileId) next.cliProfileId = selection.profileId;
    if (selection.backend) next.cliBackend = selection.backend;
    return next;
  }

  private _normalizeKnowledgeBaseSettings(
    kb: NonNullable<Settings['knowledgeBase']>,
    profiles: CliProfile[],
  ): NonNullable<Settings['knowledgeBase']> {
    const ingestion = this._normalizeProfileSelection(profiles, kb.ingestionCliProfileId, kb.ingestionCliBackend);
    const digestion = this._normalizeProfileSelection(profiles, kb.digestionCliProfileId, kb.digestionCliBackend);
    const dreaming = this._normalizeProfileSelection(profiles, kb.dreamingCliProfileId, kb.dreamingCliBackend);
    const next = { ...kb };
    delete next.ingestionCliProfileId;
    delete next.digestionCliProfileId;
    delete next.dreamingCliProfileId;
    if (ingestion.profileId) next.ingestionCliProfileId = ingestion.profileId;
    if (ingestion.backend) next.ingestionCliBackend = ingestion.backend;
    if (digestion.profileId) next.digestionCliProfileId = digestion.profileId;
    if (digestion.backend) next.digestionCliBackend = digestion.backend;
    if (dreaming.profileId) next.dreamingCliProfileId = dreaming.profileId;
    if (dreaming.backend) next.dreamingCliBackend = dreaming.backend;
    return next;
  }

  private _normalizeWorkspaceContextSettings(
    workspaceContext: NonNullable<Settings['workspaceContext']>,
    profiles: CliProfile[],
  ): NonNullable<Settings['workspaceContext']> {
    const selection = this._normalizeProfileSelection(profiles, workspaceContext.cliProfileId, workspaceContext.cliBackend);
    const next = { ...workspaceContext } as NonNullable<Settings['workspaceContext']> & {
      sources?: unknown;
      extractionConcurrency?: unknown;
      synthesisConcurrency?: unknown;
    };
    delete next.sources;
    delete next.extractionConcurrency;
    delete next.synthesisConcurrency;
    delete next.cliProfileId;
    if (selection.profileId) next.cliProfileId = selection.profileId;
    if (selection.backend) next.cliBackend = selection.backend;
    if (typeof next.scanIntervalMinutes === 'number' && Number.isFinite(next.scanIntervalMinutes)) {
      next.scanIntervalMinutes = Math.max(1, Math.min(1440, Math.round(next.scanIntervalMinutes)));
    } else if (next.scanIntervalMinutes !== undefined) {
      delete next.scanIntervalMinutes;
    }
    if (typeof next.cliConcurrency === 'number' && Number.isFinite(next.cliConcurrency)) {
      next.cliConcurrency = Math.max(1, Math.min(10, Math.round(next.cliConcurrency)));
    } else if (next.cliConcurrency !== undefined) {
      delete next.cliConcurrency;
    }
    if (typeof next.maintenanceIntervalHours === 'number' && Number.isFinite(next.maintenanceIntervalHours)) {
      next.maintenanceIntervalHours = Math.max(1, Math.min(8760, Math.round(next.maintenanceIntervalHours)));
    } else if (next.maintenanceIntervalHours !== undefined) {
      delete next.maintenanceIntervalHours;
    }
    if (typeof next.maintenanceCliConcurrency === 'number' && Number.isFinite(next.maintenanceCliConcurrency)) {
      next.maintenanceCliConcurrency = Math.max(1, Math.min(10, Math.round(next.maintenanceCliConcurrency)));
    } else if (next.maintenanceCliConcurrency !== undefined) {
      delete next.maintenanceCliConcurrency;
    }
    return next;
  }

  private _normalizeProfileSelection(
    profiles: CliProfile[],
    profileId: string | undefined,
    backend: string | undefined,
  ): { profileId?: string; backend?: string } {
    const selected = profileId
      ? profiles.find((profile) => profile.id === profileId)
      : undefined;
    if (selected) {
      return {
        profileId: selected.id,
        backend: backendForCliProfile(selected, backend),
      };
    }

    if (profileId && !selected) {
      return { profileId, backend };
    }

    const harness = cliHarnessForBackend(backend);
    if (harness) {
      const serverConfiguredId = serverConfiguredCliProfileId(harness);
      const legacyProfile = profiles.find((profile) => profile.id === serverConfiguredId && !profile.disabled)
        || profiles.find((profile) => profile.harness === harness && !profile.disabled);
      if (legacyProfile) {
        return { profileId: legacyProfile.id, backend };
      }
    }

    return { backend };
  }

  private _normalizeCliProfile(profile: PersistedCliProfile, now: string, defaultBackend?: string): CliProfile | null {
    const harness = profile?.harness || profile?.vendor;
    if (!profile || !isCliHarness(harness)) return null;

    const id = String(profile.id || '').trim();
    if (!id) return null;

    const normalized: CliProfile = {
      id,
      name: String(profile.name || '').trim() || id,
      harness,
      ...(harness === 'claude-code'
        ? { protocol: profile.protocol === 'interactive' ? 'interactive' : profile.protocol === 'standard' ? 'standard' : cliProtocolForBackend(defaultBackend, harness) || 'standard' }
        : {}),
      ...(harness === 'claude-code'
        ? { claudeCode: normalizeClaudeCodeProfileConfig(profile.claudeCode) }
        : {}),
      authMode: harness === 'kiro' || harness === 'opencode' || harness === 'copilot'
        ? 'server-configured'
        : profile.authMode === 'account' ? 'account' : 'server-configured',
      createdAt: typeof profile.createdAt === 'string' && profile.createdAt ? profile.createdAt : now,
      updatedAt: now,
    };

    const command = profile.command?.trim();
    if (command && harness !== 'kiro') normalized.command = command;

    if (harness === 'opencode' && profile.opencode && typeof profile.opencode === 'object') {
      const provider = typeof profile.opencode.provider === 'string' ? profile.opencode.provider.trim() : '';
      if (provider) {
        normalized.opencode = { provider };
      }
    }

    if (harness === 'cortex-code' && profile.cortexCode !== undefined) {
      normalized.cortexCode = parseCortexCodeProfileConfig(profile.cortexCode);
    }

    const isSetupAccount = isSetupAccountCliProfile(normalized);
    const configDir = profile.configDir?.trim();
    if (configDir && harness !== 'kiro' && harness !== 'opencode' && harness !== 'copilot' && !isSetupAccount) normalized.configDir = configDir;

    if (profile.env && harness !== 'kiro' && harness !== 'opencode' && harness !== 'copilot') {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(profile.env)) {
        if (!key || typeof value !== 'string') continue;
        if (isSetupAccount && isCliAuthHomeEnvKey(harness, key)) continue;
        env[key] = value;
      }
      if (Object.keys(env).length > 0) normalized.env = env;
    }

    if (profile.disabled) normalized.disabled = true;
    return normalized;
  }
}

function isCliAuthHomeEnvKey(harness: CliProfile['harness'], key: string): boolean {
  const normalized = key.toUpperCase();
  return (harness === 'claude-code' && normalized === 'CLAUDE_CONFIG_DIR')
    || (harness === 'codex' && normalized === 'CODEX_HOME')
    || (harness === 'grok-build' && normalized === 'GROK_HOME')
    || (harness === 'cortex-code' && normalized === 'SNOWFLAKE_HOME');
}

/**
 * Repairs stored CoCo configuration at the read boundary so one malformed
 * profile cannot fail every settings read: a valid connection is kept and
 * anything else leaves an unconfigured draft. Direct saves still reject.
 */
function repairPersistedCortexCodeConfigs(settings: PersistedSettings): void {
  if (!Array.isArray(settings.cliProfiles)) return;
  for (const profile of settings.cliProfiles as unknown as PersistedCliProfile[]) {
    if (!profile || profile.cortexCode === undefined) continue;
    try { parseCortexCodeProfileConfig(profile.cortexCode); continue; } catch { /* repaired below */ }
    const { connection } = (profile.cortexCode || {}) as { connection?: unknown };
    try { profile.cortexCode = parseCortexCodeProfileConfig({ connection }); } catch { delete profile.cortexCode; }
    log.warn('Repaired invalid stored Cortex Code profile configuration', { cliProfileId: profile.id, connectionRetained: Boolean(profile.cortexCode) });
  }
}

function normalizeClaudeCodeProfileConfig(value: unknown): NonNullable<CliProfile['claudeCode']> {
  const config = value && typeof value === 'object' ? value as NonNullable<CliProfile['claudeCode']> : {};
  const provider = config.provider === 'bedrock' ? 'bedrock' : 'anthropic';
  if (provider !== 'bedrock') return { provider };

  const inferenceProfiles = normalizeBedrockInferenceProfiles(config.bedrock?.inferenceProfiles);
  return {
    provider,
    bedrock: {
      inferenceProfiles,
    },
  };
}

function normalizeBedrockInferenceProfiles(value: unknown): NonNullable<NonNullable<NonNullable<CliProfile['claudeCode']>['bedrock']>['inferenceProfiles']> {
  if (!Array.isArray(value)) return [];
  const profiles: NonNullable<NonNullable<NonNullable<CliProfile['claudeCode']>['bedrock']>['inferenceProfiles']> = [];
  let defaultAssigned = false;

  value.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const candidate = row as Record<string, unknown>;
    const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
    const inferenceProfileId = typeof candidate.inferenceProfileId === 'string' ? candidate.inferenceProfileId.trim() : '';
    const baseModelId = typeof candidate.baseModelId === 'string' ? candidate.baseModelId.trim() : '';
    if (!name && !inferenceProfileId && !baseModelId) return;

    const normalized = {
      id: normalizeBedrockInferenceProfileId(candidate.id, name, inferenceProfileId, index),
      name,
      inferenceProfileId,
      ...(baseModelId ? { baseModelId } : {}),
      ...(candidate.default === true && !defaultAssigned ? { default: true } : {}),
    };
    if (normalized.default) defaultAssigned = true;
    profiles.push(normalized);
  });

  if (!defaultAssigned && profiles.length > 0) {
    profiles[0] = { ...profiles[0], default: true };
  }

  return profiles;
}

function normalizeBedrockInferenceProfileId(id: unknown, name: string, inferenceProfileId: string, index: number): string {
  const existing = typeof id === 'string' ? id.trim() : '';
  if (existing) return existing;
  const seed = inferenceProfileId || name || `profile-${index + 1}`;
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `bedrock-${slug || index + 1}`;
}
