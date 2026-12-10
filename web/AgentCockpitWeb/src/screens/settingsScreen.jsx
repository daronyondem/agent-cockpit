import { totalsFor, aggregatePerModel } from './usageStats.js';
import { isUsageCostUnavailable, usageTokenTotal } from '../../../../src/contracts/usagePresentation';
import { backendIdForProfile, backendForProfile, modelsForProfile, modelDisplayLabel, effortLevelsForProfile, defaultEffortFor } from '../profileCatalog.js';
import { processorProfileForSetting as profileForSetting } from './processorProfiles';
import React from 'react';
import { AgentApi } from '../api.js';
import { Ico } from '../icons.jsx';
import { Tip } from '../tooltip.jsx';
import { useDialog } from '../dialog.jsx';
import { useToasts } from '../toast.jsx';
import { CliUpdateStore } from '../cliUpdateStore.js';
import { cliConfigDirField } from './cliProfileConfigDir.js';
import { useProfileBackends } from '../useProfileBackends.js';
import { useCliProfileActionState } from './useCliProfileActionState.js';
import { AntigravitySettings, useSettingsModelCatalog, settingsModelId, settingsEffortValue, effortAfterModelChange, SettingsModelFallback, SettingsEffortControl } from './antigravitySettings.jsx';
import { ANTIGRAVITY_UNAVAILABLE_REASON, hasRequiredCliProfileConfig, isCliProfileAutomaticDefaultEligible, isCliProfileRuntimeImplemented } from '../../../../src/contracts/cliProfiles';
const CortexSetup = React.lazy(() => import('../cortexSetup.jsx').then(mod => ({ default: mod.CortexSetup })));
const LazyProcessorProfileSelect = React.lazy(() => import('./memoryProcessorSelect.jsx').then(mod => ({ default: mod.ProcessorProfileSelect })));
function ProcessorProfileSelect(props){
  return <React.Suspense fallback={<select disabled><option>Loading profiles…</option></select>}>
    <LazyProcessorProfileSelect {...props}/>
  </React.Suspense>;
}
import { cliProfileAuthStateLabel as authStateLabel } from './cliProfileAuthState.js';

const MigrationTab = React.lazy(() => import('./settingsMigrationTab.jsx').then(mod => ({ default: mod.MigrationTab })));
const ArchivedWorkspacesPanel = React.lazy(() => import('./archivedWorkspaces.jsx').then(mod => ({ default: mod.ArchivedWorkspacesPanel })));

/* SettingsScreen — full-screen V2 app settings page.
   Mirrors the V1 layout (General / CLI Profiles / Memory / Knowledge Base /
   Workspace Context / Security / Usage & Cost / Archived Workspaces / Server)
   backed by `GET/PUT /settings` plus `GET /backends`,
   auth/security endpoints, `GET /usage-stats` (+ DELETE), and `POST /server/restart`.
   All form tabs share a single in-memory `settings` object; the top-bar Save
   button POSTs the full merged shape so changes across sections save together. */

const SETTINGS_TABS = [
  { id: 'general', label: 'General', icon: Ico.settings },
  { id: 'cli',     label: 'CLI Profiles', icon: Ico.terminal },
  { id: 'memory',  label: 'Memory', icon: Ico.reflect },
  { id: 'kb',      label: 'Knowledge Base', icon: Ico.book },
  { id: 'workspaceContext', label: 'Workspace Context', icon: Ico.graph },
  { id: 'integrations', label: 'Integrations', icon: Ico.message },
  { id: 'security', label: 'Security', icon: Ico.key },
  { id: 'usage',   label: 'Usage & Cost', icon: Ico.zap },
  { id: 'migration', label: 'Migration', icon: Ico.download },
  { id: 'archivedWorkspaces', label: 'Archived Workspaces', icon: Ico.archive },
  { id: 'server',  label: 'Server', icon: Ico.globe },
];

const CLI_HARNESS_OPTIONS = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'kiro', label: 'Kiro' },
  { id: 'opencode', label: 'OpenCode' },
  { id: 'grok-build', label: 'Grok Build' },
  { id: 'cortex-code', label: 'Cortex Code (CoCo)' },
  { id: 'copilot', label: 'GitHub Copilot' },
  { id: 'antigravity', label: 'Google Antigravity' },
];

function protocolLabel(profile){
  if (!profile || profile.harness !== 'claude-code') return null;
  return profile.protocol === 'interactive' ? 'Interactive' : 'Standard';
}

function cliHarnessLabel(harness){
  if (harness === 'antigravity') return 'Google Antigravity';
  const opt = CLI_HARNESS_OPTIONS.find(o => o.id === harness);
  return opt ? opt.label : (harness || 'CLI');
}

function isServerConfiguredProfile(profile){
  return !!(profile && typeof profile.id === 'string' && profile.id.startsWith('server-configured-'));
}

function normalizeUiProfile(profile){
  const next = { ...profile };
  if (!isCliProfileRuntimeImplemented(next)) return next;
  if (next.harness === 'claude-code') {
    next.protocol = next.protocol === 'interactive' ? 'interactive' : 'standard';
    next.claudeCode = normalizeClaudeCodeConfig(next.claudeCode);
  } else {
    delete next.protocol;
    delete next.claudeCode;
  }
  if (next.authMode !== 'account' && claudeProvider(next) !== 'bedrock') {
    delete next.configDir;
    delete next.env;
  }
  if (next.harness === 'kiro') {
    next.authMode = 'server-configured';
    delete next.command;
    delete next.configDir;
    delete next.env;
  }
  if (next.harness === 'opencode') {
    next.authMode = 'server-configured';
    delete next.configDir;
    delete next.env;
    next.opencode = next.opencode && next.opencode.provider
      ? { provider: next.opencode.provider }
      : undefined;
  } else {
    delete next.opencode;
  }
  if (next.harness !== 'cortex-code') delete next.cortexCode;
  if (next.harness === 'copilot') {
    next.authMode = 'server-configured';
    delete next.configDir;
    delete next.env;
  }
  if (next.harness === 'antigravity') {
    next.authMode = 'server-configured';
    delete next.configDir;
    delete next.env;
  }
  return next;
}

function claudeProvider(profile){
  return profile && profile.harness === 'claude-code' && profile.claudeCode && profile.claudeCode.provider === 'bedrock'
    ? 'bedrock'
    : 'anthropic';
}

function normalizeClaudeCodeConfig(config){
  const provider = config && config.provider === 'bedrock' ? 'bedrock' : 'anthropic';
  if (provider !== 'bedrock') return { provider };
  const inferenceProfiles = config && config.bedrock && Array.isArray(config.bedrock.inferenceProfiles)
    ? config.bedrock.inferenceProfiles
    : [];
  return {
    provider,
    bedrock: {
      inferenceProfiles: normalizeBedrockRows(inferenceProfiles),
    },
  };
}

function normalizeBedrockRows(rows){
  let defaultSeen = false;
  const normalized = (Array.isArray(rows) ? rows : []).map((row, index) => {
    const next = {
      id: String(row && row.id || '').trim() || `bedrock-${Date.now().toString(36)}-${index}`,
      name: String(row && row.name || ''),
      inferenceProfileId: String(row && row.inferenceProfileId || ''),
      baseModelId: String(row && row.baseModelId || '').trim() || undefined,
    };
    if (row && row.default === true && !defaultSeen) {
      next.default = true;
      defaultSeen = true;
    }
    return next;
  });
  if (!defaultSeen && normalized.length > 0) normalized[0].default = true;
  return normalized;
}

function claudeStaticModels(backends){
  const backend = (backends || []).find(b => b.id === 'claude-code');
  return backend && Array.isArray(backend.models) ? backend.models : [];
}

function bedrockValidationError(profiles){
  for (const profile of profiles || []) {
    if (!profile || profile.harness !== 'claude-code' || claudeProvider(profile) !== 'bedrock') continue;
    const rows = profile.claudeCode && profile.claudeCode.bedrock && Array.isArray(profile.claudeCode.bedrock.inferenceProfiles)
      ? profile.claudeCode.bedrock.inferenceProfiles
      : [];
    if (rows.length === 0) return `${profile.name || profile.id}: add at least one Bedrock inference profile.`;
    const names = new Set();
    const ids = new Set();
    for (const row of rows) {
      const name = String(row && row.name || '').trim();
      const inferenceProfileId = String(row && row.inferenceProfileId || '').trim();
      if (!name) return `${profile.name || profile.id}: Bedrock inference profile friendly name is required.`;
      if (!inferenceProfileId) return `${profile.name || profile.id}: Bedrock inference profile ID or ARN is required.`;
      const nameKey = name.toLowerCase();
      const idKey = inferenceProfileId.toLowerCase();
      if (names.has(nameKey)) return `${profile.name || profile.id}: Bedrock inference profile names must be unique.`;
      if (ids.has(idKey)) return `${profile.name || profile.id}: Bedrock inference profile IDs must be unique.`;
      names.add(nameKey);
      ids.add(idKey);
    }
  }
  return '';
}

function bedrockEnvWarning(profile){
  if (!profile || claudeProvider(profile) !== 'bedrock') return '';
  const env = profile.env || {};
  const useBedrock = String(env.CLAUDE_CODE_USE_BEDROCK || '').trim().toLowerCase();
  const hasUseBedrock = useBedrock === '1' || useBedrock === 'true';
  const hasRegion = !!String(env.AWS_REGION || env.AWS_DEFAULT_REGION || '').trim();
  if (!hasUseBedrock && !hasRegion) return 'Set CLAUDE_CODE_USE_BEDROCK and AWS_REGION or AWS_DEFAULT_REGION in Environment overrides before running this profile.';
  if (!hasUseBedrock) return 'Set CLAUDE_CODE_USE_BEDROCK to "1" or "true" in Environment overrides before running this profile.';
  if (!hasRegion) return 'Set AWS_REGION or AWS_DEFAULT_REGION in Environment overrides before running this profile.';
  return '';
}

function cliDefaultCommand(harness){
  return harness === 'codex' ? 'codex' : harness === 'kiro' ? 'kiro-cli' : harness === 'opencode' ? 'opencode' : harness === 'grok-build' ? 'grok' : harness === 'cortex-code' ? 'cortex' : harness === 'copilot' ? 'copilot' : harness === 'antigravity' ? 'agy' : 'claude';
}

function defaultCliProfileName(harness){
  return `${cliHarnessLabel(harness)} Profile`;
}

function usesGeneratedCliProfileName(profile){
  const name = String(profile && profile.name || '').trim();
  return !name || name === defaultCliProfileName(profile.harness);
}

function cliSelfConfiguredHome(harness){
  if (harness === 'codex') return '~/.codex';
  if (harness === 'claude-code') return '~/.claude';
  if (harness === 'opencode') return '~/.local/share/opencode and ~/.config/opencode';
  if (harness === 'grok-build') return '~/.grok';
  if (harness === 'cortex-code') return '~/.snowflake';
  if (harness === 'copilot') return '~/.copilot';
  return 'the server Kiro CLI account';
}

function parseEnvJson(text){
  const trimmed = (text || '').trim();
  if (!trimmed) return { env: undefined };
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return { error: err.message || 'Invalid JSON' };
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    return { error: 'Environment must be a JSON object.' };
  }
  const env = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!key || typeof value !== 'string') {
      return { error: 'Environment keys and values must be strings.' };
    }
    env[key] = value;
  }
  return { env };
}

/* Apply the chosen theme to the root element so the user sees a live preview
   while picking. 'system' resolves to the OS preference. The persistence
   round-trip happens on Save, but the visual is immediate. */
function applyThemePreview(theme){
  const root = document.getElementById('root');
  if (!root) return;
  let resolved;
  if (theme === 'system') {
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    resolved = dark ? 'dark' : 'light';
  } else {
    resolved = theme || 'light';
  }
  root.setAttribute('data-theme', resolved);
  const hljsLink = document.getElementById('hljs-theme');
  if (hljsLink) {
    const style = resolved === 'dark' ? 'github-dark' : 'github';
    hljsLink.href = 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/styles/' + style + '.min.css';
  }
}

/* Persist the theme choice to localStorage so the pre-paint inline script in
   index.html can apply it before React boots on the next load. Called from
   save() and from the settings-load reconcile — NOT from applyThemePreview
   so an unsaved preview doesn't linger across reloads. */
function persistThemeToLocalStorage(theme){
  try { localStorage.setItem('ac:v2:theme', theme || 'system'); } catch {}
}

/* Backend → models[] / model → effort[] lookups. Returns [] when missing so
   the calling components can branch on `length`. */
function modelsForBackend(backends, backendId){
  if (backendId === 'antigravity') return [];
  const b = (backends || []).find(b => b.id === backendId);
  return (b && Array.isArray(b.models)) ? b.models : [];
}

function effortLevelsForModel(backends, backendId, modelId){
  const models = modelsForBackend(backends, backendId);
  const m = models.find(x => x.id === modelId);
  if (!m || !Array.isArray(m.supportedEffortLevels)) return [];
  return m.supportedEffortLevels;
}
function backendIconFor(backends, backendId){
  const b = (backends || []).find(x => x.id === backendId);
  return (b && b.icon) || null;
}

function backendSupportsOneShotInput(backend, modality){
  const transports = backend && backend.capabilities && backend.capabilities.oneShotMediaInput
    ? backend.capabilities.oneShotMediaInput[modality]
    : null;
  return Array.isArray(transports) && transports.length > 0;
}
function modelSupportsInput(model, modality){
  return !!(model && model.capabilities && model.capabilities.input && model.capabilities.input[modality] === true);
}
function modelsForProfileInput(backends, profileBackends, profile, modality){
  const b = backendForProfile(backends, profileBackends, profile);
  if (!backendSupportsOneShotInput(b, modality)) return [];
  return ((b && Array.isArray(b.models)) ? b.models : []).filter(model => modelSupportsInput(model, modality));
}
function providerOptionsFromModels(models){
  const seen = new Map();
  for (const model of models || []) {
    const id = String(model && model.id || '');
    const provider = String(model && model.family || (id.includes('/') ? id.split('/')[0] : '')).trim();
    if (provider && !seen.has(provider)) seen.set(provider, { id: provider, label: provider });
  }
  return Array.from(seen.values());
}

function memoryProcessorStatusLabel(status){
  switch (status) {
    case 'last_succeeded': return 'Last succeeded';
    case 'authentication_failed': return 'Authentication failed';
    case 'unavailable': return 'Unavailable';
    case 'bad_output': return 'Bad output';
    case 'runtime_failed': return 'Runtime failed';
    default: return 'No status yet';
  }
}

function memoryProcessorStatusClass(status){
  return status === 'last_succeeded' ? 'ok' : status ? 'err' : '';
}

function memoryProcessorStatusMatches(status, selectedProfile, fallbackBackend){
  if (!status) return false;
  if (status.profileId) return !!(selectedProfile && selectedProfile.id === status.profileId);
  if (status.backendId) return status.backendId === ((selectedProfile && backendIdForProfile(selectedProfile)) || fallbackBackend);
  return true;
}

function SettingsHelpTooltip({ children }){
  return (
    <div className="tt-section settings-help-tooltip">
      <div className="tt-body-text">{children}</div>
    </div>
  );
}

/* Reusable labelled-row primitive used by every form tab. */
function Field({ label, hint, help, children }){
  return (
    <label className="settings-field">
      <span className="settings-field-label-row">
        <span className="settings-field-label">{label}</span>
        {help ? (
          <Tip variant="explain" rich={<SettingsHelpTooltip>{help}</SettingsHelpTooltip>}>
            <button
              type="button"
              className="settings-help-btn"
              aria-label={`${label} help`}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
            >?</button>
          </Tip>
        ) : null}
      </span>
      {children}
      {hint ? <span className="settings-field-hint u-dim">{hint}</span> : null}
    </label>
  );
}

/* Segmented horizontal picker: a row of pill buttons with `aria-pressed` on
   the active one. Accepts `options: [{ id, label }]` and resolves to the
   picked id. */
function Seg({ value, onChange, options }){
  return (
    <div className="seg seg-inline">
      {options.map(o => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange && onChange(o.id)}
        >{o.label}</button>
      ))}
    </div>
  );
}

/* Pill toggle switch using the shared `.toggle/.tgl` markup. */
function Toggle({ checked, onChange, label }){
  return (
    <label className="toggle">
      <input
        type="checkbox"
        checked={!!checked}
        onChange={(e) => onChange && onChange(e.target.checked)}
      />
      <span className="tgl"/>
      <span>{label}</span>
    </label>
  );
}

export function SettingsScreen({ onClose, initialTab, onOpenWorkspaceSettings }){
  const dialog = useDialog();
  const toast = useToasts();
  const [tab, setTab] = React.useState(() => SETTINGS_TABS.some(t => t.id === initialTab) ? initialTab : 'general');
  const [settings, setSettings] = React.useState(null);
  const [backends, setBackends] = React.useState([]);
  const [profileBackends, loadProfileBackend] = useProfileBackends();
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(null);
  const [saving, setSaving] = React.useState(false);
  const [cliValidationError, setCliValidationError] = React.useState('');

  React.useEffect(() => {
    let cancelled = false;
    Promise.all([AgentApi.settings.get(), AgentApi.settings.backends()])
      .then(([s, b]) => {
        if (cancelled) return;
        setSettings(s || {});
        setBackends((b && b.backends) || []);
        if (s && s.theme) persistThemeToLocalStorage(s.theme);
      })
      .catch(e => { if (!cancelled) setLoadError(e.message || String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  /* Live theme preview as the dropdown changes — Save persists. */
  const settingsTheme = settings ? settings.theme : null;
  React.useEffect(() => {
    if (settingsTheme) applyThemePreview(settingsTheme);
  }, [settingsTheme]);

  function patch(updater){
    setSettings(prev => {
      const u = (typeof updater === 'function') ? updater(prev) : updater;
      return { ...prev, ...u };
    });
  }

  const canSave = !!settings && !loading && !saving && !cliValidationError;

  async function save(anchor){
    if (!settings) return;
    if (cliValidationError) {
      await dialog.alert({ anchor, variant: 'error', title: 'Fix CLI profile settings', body: cliValidationError });
      return;
    }
    setSaving(true);
    try {
      const res = await AgentApi.settings.save(settings);
      setSettings(current => current === settings ? (res || settings) : current);
      const savedTheme = (res && res.theme) || settings.theme;
      if (savedTheme) persistThemeToLocalStorage(savedTheme);
      toast.success('Settings saved');
      return true;
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Save failed', body: err.message || String(err) });
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-shell settings-shell-global">
      <div className="settings-top">
        <div className="settings-title-block">
          <div className="settings-title">Settings</div>
          <div className="settings-subtitle u-dim">Global app preferences</div>
        </div>
        <div className="settings-top-actions">
          <button type="button" className="btn primary" disabled={!canSave} onClick={(e) => save(e.currentTarget)}>{saving ? 'Saving…' : 'Save'}</button>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
      <div className="settings-main-split">
        <nav className="settings-side-nav" aria-label="Settings sections">
          {SETTINGS_TABS.map(t => {
            const Icon = t.icon || Ico.settings;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={`settings-side-nav-item ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(t.id)}
              >
                <span className="settings-side-nav-icon">{Icon(13)}</span>
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="settings-body settings-body-global">
          {loading
            ? <div className="u-dim" style={{padding:'16px'}}>Loading…</div>
            : loadError
              ? <div className="u-err" style={{padding:'16px'}}>{loadError}</div>
              : tab === 'general' ? <GeneralTab settings={settings} backends={backends} profileBackends={profileBackends} loadProfileBackend={loadProfileBackend} onPatch={patch}/>
              : tab === 'cli'     ? <CliProfilesTab settings={settings} backends={backends} profileBackends={profileBackends} loadProfileBackend={loadProfileBackend} onPatch={patch} onSave={save} saving={saving} onValidationChange={setCliValidationError}/>
              : tab === 'memory'  ? <SettingsMemoryTab settings={settings} backends={backends} profileBackends={profileBackends} loadProfileBackend={loadProfileBackend} onPatch={patch}/>
              : tab === 'kb'      ? <SettingsKbTab settings={settings} backends={backends} profileBackends={profileBackends} loadProfileBackend={loadProfileBackend} onPatch={patch}/>
              : tab === 'workspaceContext' ? <SettingsWorkspaceContextTab settings={settings} backends={backends} profileBackends={profileBackends} loadProfileBackend={loadProfileBackend} onPatch={patch}/>
              : tab === 'integrations' ? <SettingsIntegrationsTab settings={settings} onPatch={patch}/>
              : tab === 'security' ? <SecurityTab/>
              : tab === 'usage'   ? <UsageTab/>
              : tab === 'migration' ? (
                <React.Suspense fallback={<div className="u-dim" style={{padding:'16px'}}>Loading migration...</div>}>
                  <MigrationTab/>
                </React.Suspense>
              )
              : tab === 'archivedWorkspaces' ? (
                <React.Suspense fallback={<div className="u-dim" style={{padding:'16px'}}>Loading archived workspaces...</div>}>
                  <ArchivedWorkspacesPanel onOpenWorkspaceSettings={onOpenWorkspaceSettings}/>
                </React.Suspense>
              )
              : tab === 'server'  ? <ServerTab/>
              : null}
        </div>
      </div>
    </div>
  );
}

/* ──────────────────── General tab ──────────────────── */

function GeneralTab({ settings, backends, profileBackends, loadProfileBackend, onPatch }){
  const profiles = (Array.isArray(settings.cliProfiles) ? settings.cliProfiles : []).filter(p => p && (
    (!p.disabled && isCliProfileAutomaticDefaultEligible(p)) || p.id === settings.defaultCliProfileId
  ));
  const selectedProfile = profiles.find(p => p.id === settings.defaultCliProfileId)
    || null;
  const backendId = (selectedProfile && backendIdForProfile(selectedProfile))
    || settings.defaultBackend
    || '';
  const runtimeUnavailable = !isCliProfileRuntimeImplemented(selectedProfile || { harness: backendId })
    || !!selectedProfile?.disabled || (!selectedProfile && backendId === 'antigravity');
  const models = runtimeUnavailable ? [] : selectedProfile
    ? modelsForProfile(backends, profileBackends, selectedProfile)
    : modelsForBackend(backends, backendId);
  const modelId = settingsModelId(selectedProfile, settings.defaultModel, models);
  useSettingsModelCatalog(selectedProfile, modelId, loadProfileBackend, !runtimeUnavailable);
  const efforts = runtimeUnavailable ? [] : selectedProfile
    ? effortLevelsForProfile(backends, profileBackends, selectedProfile, modelId)
    : effortLevelsForModel(backends, backendId, modelId);
  const effort = settingsEffortValue(selectedProfile, settings.defaultEffort, efforts);

  /* Switching profile/backend resets model + effort to that backend's defaults
     so we never carry a model id into a backend that doesn't support it. */
  function onProfileChange(v){
    const profile = profiles.find(p => p.id === v);
    if (!profile || profile.disabled || !isCliProfileAutomaticDefaultEligible(profile) || !hasRequiredCliProfileConfig(profile)) return;
    const nextBackend = backendIdForProfile(profile);
    const m = modelsForProfile(backends, profileBackends, profile);
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    onPatch({
      defaultCliProfileId: profile.id,
      defaultBackend: nextBackend,
      defaultModel: newModel,
      defaultEffort: defaultEffortFor(e),
      defaultServiceTier: nextBackend === 'codex' && settings.defaultServiceTier === 'fast' ? 'fast' : undefined,
    });
  }
  function onModelChange(v){
    if (runtimeUnavailable || (selectedProfile?.harness === 'antigravity' && !models.some(model => model.id === v))) return;
    const e = selectedProfile
      ? effortLevelsForProfile(backends, profileBackends, selectedProfile, v)
      : effortLevelsForModel(backends, backendId, v);
    onPatch({ defaultModel: v, defaultEffort: effortAfterModelChange(selectedProfile, settings.defaultEffort, e) });
  }

  return (
    <div className="settings-form settings-form-wide">
      <Field label="Theme" hint="System follows your OS appearance.">
        <Seg
          value={settings.theme || 'system'}
          onChange={(v) => onPatch({ theme: v })}
          options={[
            { id: 'system', label: 'System' },
            { id: 'light',  label: 'Light' },
            { id: 'dark',   label: 'Dark' },
          ]}
        />
      </Field>
      <Field label="Send behavior" hint="Shift+Enter always inserts a newline.">
        <Seg
          value={settings.sendBehavior || 'enter'}
          onChange={(v) => onPatch({ sendBehavior: v })}
          options={[
            { id: 'enter',     label: 'Enter to send' },
            { id: 'ctrlEnter', label: '⌘/Ctrl+Enter to send' },
          ]}
        />
      </Field>
      {profiles.length ? (
        <Field label="Default CLI profile">
          <select value={selectedProfile ? selectedProfile.id : ''} onChange={(e) => onProfileChange(e.target.value)}>
            {!selectedProfile ? <option value="">Select a profile</option> : null}
            {profiles.map(p => <option key={p.id} value={p.id} disabled={p.disabled || !isCliProfileAutomaticDefaultEligible(p) || !hasRequiredCliProfileConfig(p)}>{p.name}{p.disabled || !isCliProfileRuntimeImplemented(p) ? ' (unavailable)' : p.harness === 'antigravity' ? ' (explicit selection only)' : ''}</option>)}
          </select>
        </Field>
      ) : (
        <Field label="Default CLI profile" hint="Install and sign in to a CLI from Welcome or the CLI Profiles tab.">
          <select value="" disabled>
            <option value="">No CLI profiles configured</option>
          </select>
        </Field>
      )}
      {runtimeUnavailable ? <div className="settings-warning">{selectedProfile?.disabled ? 'Saved default CLI profile is disabled.' : backendId === 'antigravity' ? 'Select Antigravity explicitly for chat. It is not eligible as an automatic default.' : ANTIGRAVITY_UNAVAILABLE_REASON}</div> : null}
      {models.length || modelId || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Default model">
          <select value={modelId} disabled={runtimeUnavailable} onChange={(e) => onModelChange(e.target.value)}>
            <SettingsModelFallback profile={selectedProfile} model={modelId} models={models}/>
            {models.map(m => <option key={m.id} value={m.id}>{modelDisplayLabel(m)}</option>)}
          </select>
        </Field>
      ) : null}
      {efforts.length || effort || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Default effort">
          {!runtimeUnavailable && selectedProfile?.harness === 'antigravity' ? <SettingsEffortControl
            profile={selectedProfile} modelAvailable={models.some(model => model.id === modelId)} value={effort} levels={efforts}
            onChange={v => onPatch({ defaultEffort: v })} Seg={Seg}/> : runtimeUnavailable || !efforts.includes(effort) ? <select value={effort} disabled>
            <option value={effort} disabled>{effort} (saved)</option>
          </select> : <Seg
            value={effort}
            onChange={(v) => onPatch({ defaultEffort: v })}
            options={efforts.map(lv => ({ id: lv, label: lv }))}
          />}
        </Field>
      ) : null}
      {backendId === 'codex' ? (
        <Field label="Default speed" hint="Fast forces Codex Fast mode for new Codex conversations.">
          <Seg
            value={settings.defaultServiceTier === 'fast' ? 'fast' : 'default'}
            onChange={(v) => onPatch({ defaultServiceTier: v === 'fast' ? 'fast' : undefined })}
            options={[
              { id: 'default', label: 'Default' },
              { id: 'fast', label: 'Fast' },
            ]}
          />
        </Field>
      ) : null}
      <Field label="System prompt" hint="Prepended to every conversation. Leave blank for backend default.">
        <textarea
          rows={6}
          value={settings.systemPrompt || ''}
          placeholder="Optional system instruction…"
          onChange={(e) => onPatch({ systemPrompt: e.target.value })}
        />
      </Field>
    </div>
  );
}

/* ──────────────────── CLI Profiles tab ──────────────────── */

function CliUpdatesPanel(){
  const toast = useToasts();
  const dialog = useDialog();
  const [snapshot, setSnapshot] = React.useState(() => CliUpdateStore.get() || null);
  const [checking, setChecking] = React.useState(false);
  const [updatingId, setUpdatingId] = React.useState(null);

  React.useEffect(() => {
    const unsub = CliUpdateStore.subscribe(setSnapshot);
    const refresh = () => {
      CliUpdateStore.ensureFresh().catch(err => {
        console.warn('[settings] CLI update refresh failed:', err && err.message);
      });
    };
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
      unsub();
    };
  }, []);

  const items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : [];
  const updateCount = items.filter(item => item.updateAvailable).length;

  async function onCheck(anchor){
    setChecking(true);
    try {
      const data = await CliUpdateStore.check();
      setSnapshot(data);
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'CLI update check failed', body: err.message || String(err) });
    } finally {
      setChecking(false);
    }
  }

  async function onUpdate(item, anchor){
    setUpdatingId(item.id);
    try {
      const result = await CliUpdateStore.update(item.id);
      if (result && result.success) {
        toast.success(`${item.label} updated`);
      } else {
        await dialog.alert({ anchor, variant: 'error', title: 'CLI update failed', body: (result && result.error) || 'Update failed' });
      }
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'CLI update failed', body: err.message || String(err) });
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="cli-updates-panel">
      <div className="cli-updates-head">
        <div>
          <div className="settings-section-title">CLI updates</div>
          <p className="settings-desc u-dim">
            Detects local CLI versions used by configured profiles. Supported npm-installed and self-updating CLIs can be updated from the web UI when no conversation is running.
          </p>
        </div>
        <button type="button" className="btn" disabled={checking} onClick={(e) => onCheck(e.currentTarget)}>
          {checking ? 'Checking…' : 'Check now'}
        </button>
      </div>
      {items.length === 0 ? (
        <div className="settings-empty u-dim">No CLI update status has been collected yet.</div>
      ) : (
        <div className="cli-update-list">
          {items.map(item => {
            const canRunUpdate = item.updateSupported && (item.updateAvailable || item.installMethod === 'self-update');
            const buttonLabel = item.installMethod === 'self-update' && !item.updateAvailable ? 'Run updater' : 'Update';
            return (
              <div className={`cli-update-row ${item.updateAvailable ? 'has-update' : ''}`} key={item.id}>
                <div className="cli-update-main">
                  <div className="cli-update-title">
                    <b>{item.label}</b>
                    {item.updateAvailable ? <span className="cli-update-badge">Update available</span> : null}
                  </div>
                  <div className="cli-update-meta u-mono">
                    <span>{item.currentVersion || 'unknown'}</span>
                    {item.latestVersion ? <><span>→</span><span>{item.latestVersion}</span></> : null}
                    <span className="sep">·</span>
                    <span>{item.profileNames && item.profileNames.length ? item.profileNames.join(', ') : item.command}</span>
                  </div>
                  {item.updateCaution ? <div className="cli-update-error">{item.updateCaution}</div> : null}
                  {!item.updateCaution && Array.isArray(item.interactiveCompatibility) ? item.interactiveCompatibility.map(status => (
                    status && status.message ? (
                      <div className="cli-update-error" key={status.providerId}>
                        {status.message}
                      </div>
                    ) : null
                  )) : null}
                  {item.lastError ? <div className="cli-update-error">{item.lastError}</div> : null}
                </div>
                <div className="cli-update-side">
                  <span className="cli-update-method">{item.installMethod === 'npm-global' ? 'npm' : item.installMethod === 'self-update' ? 'self-update' : item.installMethod}</span>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!canRunUpdate || updatingId === item.id}
                    onClick={(e) => onUpdate(item, e.currentTarget)}
                    title={!item.updateSupported ? 'This install method cannot be updated from Agent Cockpit' : undefined}
                  >
                    {updatingId === item.id ? 'Updating…' : buttonLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="cli-updates-foot u-dim">
        {updateCount > 0 ? `${updateCount} update${updateCount === 1 ? '' : 's'} available.` : 'No CLI updates available.'}
      </div>
    </div>
  );
}

function CliProfilesTab({ settings, backends, onPatch, onSave, saving, onValidationChange }){
  const settingsCliProfiles = settings.cliProfiles;
  const profiles = React.useMemo(
    () => Array.isArray(settingsCliProfiles) ? settingsCliProfiles : [],
    [settingsCliProfiles]
  );
  const [expandedProfileId, setExpandedProfileId] = React.useState(() => (profiles[0] && profiles[0].id) || null);
  const [envTextById, setEnvTextById] = React.useState({});
  const [envErrorsById, setEnvErrorsById] = React.useState({});
  const authActions = useCliProfileActionState(profiles, normalizeUiProfile);
  const [opencodeCatalogById, setOpenCodeCatalogById] = React.useState({});
  const mountedRef = React.useRef(true);
  const hasEnvErrors = Object.values(envErrorsById).some(Boolean);
  const cliProfileValidationError = React.useMemo(() => bedrockValidationError(profiles), [profiles]);
  const enabledCount = profiles.filter(profile => profile && !profile.disabled).length;
  const profileIdsKey = profiles.map(p => p.id).join('|');

  React.useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  React.useEffect(() => {
    if (onValidationChange) {
      onValidationChange(hasEnvErrors ? 'Fix environment JSON before saving.' : cliProfileValidationError);
    }
  }, [hasEnvErrors, cliProfileValidationError, onValidationChange]);

  React.useEffect(() => {
    return () => {
      if (onValidationChange) onValidationChange('');
    };
  }, [onValidationChange]);

  React.useEffect(() => {
    setEnvTextById(prev => {
      const next = {};
      for (const profile of profiles) {
        next[profile.id] = prev[profile.id] !== undefined
          ? prev[profile.id]
          : profile.env ? JSON.stringify(profile.env, null, 2) : '';
      }
      return next;
    });
    setEnvErrorsById(prev => {
      const next = {};
      for (const profile of profiles) {
        if (prev[profile.id]) next[profile.id] = prev[profile.id];
      }
      return next;
    });
  }, [profileIdsKey, profiles]);

  React.useEffect(() => {
    setExpandedProfileId(current => {
      if (profiles.length === 0) return null;
      if (current && profiles.some(profile => profile.id === current)) return current;
      return profiles[0].id;
    });
  }, [profileIdsKey, profiles]);

  const expandedProfile = profiles.find(profile => profile.id === expandedProfileId);
  const expandedProfileIdKey = expandedProfile ? expandedProfile.id : null;
  const expandedProfileHarness = expandedProfile ? expandedProfile.harness : null;
  const expandedProfileCommand = expandedProfile ? expandedProfile.command : null;
  React.useEffect(() => {
    if (expandedProfile && expandedProfile.harness === 'opencode') {
      loadOpenCodeCatalog(expandedProfile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Catalog loading is keyed by the expanded profile fields; the loader reads that profile snapshot.
  }, [expandedProfileIdKey, expandedProfileHarness, expandedProfileCommand]);

  function patchProfile(id, updater){
    authActions.invalidate(id);
    onPatch(prev => {
      const list = Array.isArray(prev.cliProfiles) ? prev.cliProfiles : [];
      let changedProfile = null;
      const nextProfiles = list.map(profile => {
        if (profile.id !== id) return profile;
        const patch = typeof updater === 'function' ? updater(profile) : updater;
        changedProfile = normalizeUiProfile({
          ...profile,
          ...patch,
          updatedAt: new Date().toISOString(),
        });
        return changedProfile;
      });
      const next = { cliProfiles: nextProfiles };
      if (prev.defaultCliProfileId === id && changedProfile) {
        next.defaultBackend = backendIdForProfile(changedProfile);
        if (changedProfile.disabled) next.defaultCliProfileId = undefined;
      }
      return next;
    });
  }

  function addProfile(){
    const now = new Date().toISOString();
    const harness = 'claude-code';
    const id = `profile-${harness}-${Date.now().toString(36)}`;
    const profile = {
      id,
      name: defaultCliProfileName(harness),
      harness,
      protocol: 'standard',
      authMode: 'server-configured',
      createdAt: now,
      updatedAt: now,
    };
    onPatch(prev => ({
      cliProfiles: [...(Array.isArray(prev.cliProfiles) ? prev.cliProfiles : []), profile],
    }));
    setExpandedProfileId(id);
  }

  function deleteProfile(id){
    authActions.invalidate(id);
    onPatch(prev => {
      const profiles = Array.isArray(prev.cliProfiles) ? prev.cliProfiles : [];
      const deletedProfile = profiles.find(profile => profile.id === id);
      const next = {
        cliProfiles: profiles.filter(profile => profile.id !== id),
      };
      if (prev.defaultCliProfileId === id) {
        next.defaultCliProfileId = undefined;
        next.defaultBackend = undefined;
      } else if (!prev.defaultCliProfileId && deletedProfile && backendIdForProfile(deletedProfile) === prev.defaultBackend) {
        next.defaultBackend = undefined;
      }
      return next;
    });
  }

  function toggleExpanded(id){
    setExpandedProfileId(current => current === id ? null : id);
  }

  function onCardHeadKeyDown(event, id){
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    toggleExpanded(id);
  }

  function onHarnessChange(profile, harness){
    if (!isCliProfileRuntimeImplemented({ harness })) return;
    setEnvErrorsById(prev => ({ ...prev, [profile.id]: '' }));
    if (harness === 'kiro' || harness === 'opencode' || harness === 'copilot' || harness === 'antigravity') {
      setEnvTextById(prev => ({ ...prev, [profile.id]: '' }));
    }
    patchProfile(profile.id, current => {
      const next = {
        harness,
        name: usesGeneratedCliProfileName(current) ? defaultCliProfileName(harness) : current.name,
        protocol: harness === 'claude-code' ? (current.protocol || 'standard') : undefined,
        authMode: harness === 'cortex-code' ? 'account' : (harness === 'kiro' || harness === 'opencode' || harness === 'copilot' || harness === 'antigravity') ? 'server-configured' : current.authMode,
        opencode: harness === 'opencode' ? (current.opencode || {}) : undefined,
      };
      if (harness === 'kiro' || harness === 'opencode' || harness === 'copilot') {
        next.command = undefined;
        next.configDir = undefined;
        next.env = undefined;
      }
      if (harness === 'cortex-code') { next.configDir = undefined; next.env = undefined; }
      if (harness === 'antigravity') { next.command = undefined; next.configDir = undefined; next.env = undefined; }
      return next;
    });
  }

  function patchOpenCode(profile, patch){
    patchProfile(profile.id, current => ({
      opencode: {
        ...(current.opencode || {}),
        ...patch,
      },
    }));
  }

  function patchClaudeCode(profile, patch){
    patchProfile(profile.id, current => ({
      claudeCode: normalizeClaudeCodeConfig({
        ...(current.claudeCode || {}),
        ...patch,
      }),
    }));
  }

  function bedrockRows(profile){
    return profile && profile.claudeCode && profile.claudeCode.bedrock && Array.isArray(profile.claudeCode.bedrock.inferenceProfiles)
      ? profile.claudeCode.bedrock.inferenceProfiles
      : [];
  }

  function patchBedrockRows(profile, rows){
    patchClaudeCode(profile, {
      provider: 'bedrock',
      bedrock: {
        inferenceProfiles: rows,
      },
    });
  }

  function addBedrockInferenceProfile(profile){
    patchBedrockRows(profile, [
      ...bedrockRows(profile),
      {
        id: `bedrock-${Date.now().toString(36)}`,
        name: '',
        baseModelId: '',
        inferenceProfileId: '',
      },
    ]);
  }

  function updateBedrockInferenceProfile(profile, rowId, patch){
    patchBedrockRows(profile, bedrockRows(profile).map(row => (
      row.id === rowId ? { ...row, ...patch } : row
    )));
  }

  function removeBedrockInferenceProfile(profile, rowId){
    patchBedrockRows(profile, bedrockRows(profile).filter(row => row.id !== rowId));
  }

  function setDefaultBedrockInferenceProfile(profile, rowId){
    patchBedrockRows(profile, bedrockRows(profile).map(row => ({
      ...row,
      default: row.id === rowId,
    })));
  }

  function onSetupModeChange(profile, authMode){
    if (profile.harness === 'antigravity') return;
    if (authMode === 'server-configured') {
      setEnvTextById(prev => ({ ...prev, [profile.id]: '' }));
      setEnvErrorsById(prev => ({ ...prev, [profile.id]: '' }));
      patchProfile(profile.id, { authMode, configDir: undefined, env: undefined });
    } else {
      patchProfile(profile.id, { authMode });
    }
  }

  function onEnvChange(profile, text){
    authActions.invalidate(profile.id);
    setEnvTextById(prev => ({ ...prev, [profile.id]: text }));
    const parsed = parseEnvJson(text);
    setEnvErrorsById(prev => ({ ...prev, [profile.id]: parsed.error || '' }));
    if (!parsed.error) {
      patchProfile(profile.id, { env: parsed.env });
    }
  }

  function mergeSettingsFromAuthResponse(response){
    if (response && response.settings) onPatch(response.settings);
  }

  function openCodeDraftProfile(profile, includeProvider = true){
    const draft = normalizeUiProfile(profile);
    if (draft.harness !== 'opencode') return draft;
    const provider = includeProvider && draft.opencode && draft.opencode.provider
      ? String(draft.opencode.provider).trim()
      : '';
    return {
      ...draft,
      opencode: provider ? { provider } : undefined,
    };
  }

  async function loadOpenCodeCatalog(profile){
    if (!profile || profile.harness !== 'opencode') return;
    const profileId = profile.id;
    setOpenCodeCatalogById(prev => ({
      ...prev,
      [profileId]: {
        ...(prev[profileId] || {}),
        loading: true,
        error: '',
      },
    }));
    try {
      const backend = await AgentApi.settings.getOpenCodeDraftProfileMetadata(openCodeDraftProfile(profile, false));
      if (!mountedRef.current) return;
      setOpenCodeCatalogById(prev => ({
        ...prev,
        [profileId]: { loading: false, backend, error: '' },
      }));
    } catch (err) {
      if (!mountedRef.current) return;
      setOpenCodeCatalogById(prev => ({
        ...prev,
        [profileId]: { loading: false, backend: null, error: err.message || String(err) },
      }));
    }
  }

  async function checkProfileAuth(profile){
    if (!isCliProfileRuntimeImplemented(profile) || hasEnvErrors || saving || authActions.busy(profile)) return;
    const owner = authActions.begin(profile, { kind: 'check', status: 'running', message: 'Checking CLI status…' });
    if (!owner) return;
    try {
      if (profile.harness !== 'opencode' && await onSave(null) !== true) {
        authActions.set(owner, { kind: 'check', message: 'Check not run: save Settings successfully first.' });
        return;
      }
      if (!authActions.current(owner)) return;
      const response = profile.harness === 'opencode'
        ? await AgentApi.settings.testOpenCodeDraftProfile(openCodeDraftProfile(profile))
        : await AgentApi.settings.testCliProfile(profile.id);
      if (!authActions.current(owner)) return;
      mergeSettingsFromAuthResponse(response);
      authActions.set(owner, { kind: 'check', status: response.result.status, result: response.result });
    } catch (err) {
      authActions.set(owner, { kind: 'check', status: 'error', error: err.message || String(err) });
    } finally {
      authActions.finish(owner);
    }
  }

  async function startProfileAuth(profile){
    if (profile.harness === 'antigravity' || !isCliProfileRuntimeImplemented(profile) || hasEnvErrors || saving || authActions.busy(profile)) return;
    const owner = authActions.begin(profile, { kind: 'job', status: 'running', message: 'Starting authentication…' });
    if (!owner) return;
    try {
      if (await onSave(null) !== true) {
        authActions.set(owner, { kind: 'job', message: 'Authentication not started: save Settings successfully first.' });
        return;
      }
      if (!authActions.current(owner)) return;
      const response = await AgentApi.settings.startCliProfileAuth(profile.id);
      if (!authActions.current(owner)) return;
      mergeSettingsFromAuthResponse(response);
      authActions.set(owner, { kind: 'job', status: response.job.status, job: response.job });
      pollProfileAuthJob(owner, response.job.id);
    } catch (err) {
      authActions.set(owner, { kind: 'job', status: 'error', error: err.message || String(err) });
    } finally {
      authActions.finish(owner);
    }
  }

  async function pollProfileAuthJob(owner, jobId){
    if (!authActions.current(owner)) return;
    try {
      const response = await AgentApi.settings.getCliProfileAuthJob(jobId);
      if (!authActions.current(owner)) return;
      const job = response.job;
      authActions.set(owner, { kind: 'job', status: job.status, job });
      if (job.status === 'running') window.setTimeout(() => pollProfileAuthJob(owner, jobId), 1000);
    } catch (err) {
      authActions.set(owner, { kind: 'job', status: 'error', error: err.message || String(err) });
    }
  }

  async function cancelProfileAuth(profile){
    const state = authActions.state(profile);
    const jobId = state && state.job && state.job.id;
    if (!jobId) return;
    const owner = authActions.begin(profile, state);
    if (!owner) return;
    try {
      const response = await AgentApi.settings.cancelCliProfileAuth(jobId);
      authActions.set(owner, { kind: 'job', status: response.job.status, job: response.job });
    } catch (err) {
      authActions.set(owner, { kind: 'job', status: 'error', error: err.message || String(err) });
    } finally {
      authActions.finish(owner);
    }
  }

  function authStateText(state){
    if (!state) return '';
    if (state.error) return state.error;
    if (state.result) {
      return [state.result.error, state.result.output].filter(Boolean).join('\n').trim();
    }
    if (state.job) {
      return (state.job.events || [])
        .map(event => `[${event.type}] ${event.text}`)
        .join('\n')
        .trim();
    }
    return state.message || '';
  }

  return (
    <div className="settings-form settings-form-wide">
      <div className="cli-pane-head">
        <div>
          <h3 className="pane-title">CLI Profiles</h3>
          <p className="cli-blurb">
            Profiles are named CLI runtimes used by new conversations. <b>Self-configured</b> profiles use CLI state already present on this server; <b>account profiles</b> use the directory and environment you provide here.
          </p>
        </div>
        <div className="cli-counter u-mono">
          <span><b>{enabledCount}</b> enabled</span>
          <span className="sep">·</span>
          <span><b>{profiles.length}</b> total</span>
        </div>
      </div>

      <CliUpdatesPanel/>

      <div className="cli-list">
        {profiles.length === 0 ? (
          <div className="settings-empty u-dim">No CLI profiles are configured yet.</div>
        ) : profiles.map(profile => {
          const runtimeImplemented = isCliProfileRuntimeImplemented(profile);
          const isKiro = profile.harness === 'kiro';
          const isOpenCode = profile.harness === 'opencode';
          const isCopilot = profile.harness === 'copilot';
          const isAntigravity = profile.harness === 'antigravity';
          const isClaudeCode = profile.harness === 'claude-code';
          const claudeCodeProvider = claudeProvider(profile);
          const isClaudeBedrock = isClaudeCode && claudeCodeProvider === 'bedrock';
          const isServerProfile = isServerConfiguredProfile(profile);
          const isAccount = runtimeImplemented && !isKiro && !isOpenCode && !isCopilot && !isAntigravity && profile.authMode === 'account';
          const expanded = expandedProfileId === profile.id;
          const setupLabel = !runtimeImplemented ? 'Unavailable' : isAccount ? 'Account profile' : 'Self-configured';
          const envError = envErrorsById[profile.id];
          const authState = authActions.state(profile);
          const authBusy = authActions.busy(profile);
          const authRunning = !!(authState && authState.job && authState.job.status === 'running');
          const authText = authStateText(authState);
          const protocol = protocolLabel(profile);
          const opencodeProvider = (profile.opencode && profile.opencode.provider) || '';
          const opencodeProviderId = isOpenCode ? String(opencodeProvider).trim().toLowerCase() : '';
          const providerIconClass = opencodeProviderId === 'deepseek' || opencodeProviderId === 'ollama' || opencodeProviderId === 'opencode' || opencodeProviderId === 'openrouter'
            ? `cli-harness-icon cli-provider-icon cli-provider-${opencodeProviderId}`
            : null;
          const harnessIcon = providerIconClass ? null : backendIconFor(backends, backendIdForProfile(profile));
          const opencodeCatalog = isOpenCode ? (opencodeCatalogById[profile.id] || {}) : {};
          const opencodeCatalogModels = opencodeCatalog.backend && Array.isArray(opencodeCatalog.backend.models)
            ? opencodeCatalog.backend.models
            : [];
          const claudeModels = claudeStaticModels(backends);
          const bedrockProfiles = isClaudeBedrock ? bedrockRows(profile) : [];
          const bedrockWarning = bedrockEnvWarning(profile);
          const opencodeProviders = providerOptionsFromModels(opencodeCatalogModels);
          const opencodeProviderChoices = opencodeProvider && !opencodeProviders.some(provider => provider.id === opencodeProvider)
            ? [{ id: opencodeProvider, label: opencodeProvider }, ...opencodeProviders]
            : opencodeProviders;
          return (
            <div className={`cli-card ${expanded ? 'is-open' : ''} ${profile.disabled ? 'is-off' : ''}`} key={profile.id}>
              <div
                className="cli-card-head"
                role="button"
                tabIndex={0}
                aria-expanded={expanded ? 'true' : 'false'}
                onClick={() => toggleExpanded(profile.id)}
                onKeyDown={(e) => onCardHeadKeyDown(e, profile.id)}
              >
                <div className="cli-card-head-main">
                  <div className="cli-card-name">
                    <span className="chev" data-open={expanded ? 'true' : 'false'}>{Ico.chev(12)}</span>
                    {providerIconClass ? <span className={providerIconClass} aria-hidden="true"/> : harnessIcon ? <span className="cli-harness-icon" aria-hidden="true" dangerouslySetInnerHTML={{__html: harnessIcon}}/> : null}
                    <b>{profile.name || profile.id}</b>
                  </div>
                  <div className="cli-card-meta u-mono">
                    <span>{cliHarnessLabel(profile.harness)}</span>
                    {protocol ? (
                      <>
                        <span className="sep">·</span>
                        <span>{protocol}</span>
                      </>
                    ) : null}
                    <span className="sep">·</span>
                    <span>{setupLabel}</span>
                    {profile.command ? (
                      <>
                        <span className="sep">·</span>
                        <code>{profile.command}</code>
                      </>
                    ) : null}
                    {isOpenCode && opencodeProvider ? (
                      <>
                        <span className="sep">·</span>
                        <code>{opencodeProvider}</code>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="cli-card-head-side" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                  <label className="toggle">
                    <input
                      type="checkbox"
                      checked={!profile.disabled}
                      onChange={(e) => patchProfile(profile.id, { disabled: !e.target.checked })}
                    />
                    <span className="tgl"/>
                    <span className="tgl-lbl">{profile.disabled ? 'Disabled' : 'Enabled'}</span>
                  </label>
                  <button
                    type="button"
                    className="iconbtn-lg cli-del"
                    title="Delete profile"
                    onClick={() => deleteProfile(profile.id)}
                  >
                    {Ico.trash(13)}
                  </button>
                </div>
              </div>

              {expanded ? (
                <div className="cli-card-body">
                  <div className="cli-profile-grid">
                    <Field label="Name">
                      <input
                        className="inp"
                        value={profile.name || ''}
                        onChange={(e) => patchProfile(profile.id, { name: e.target.value })}
                      />
                    </Field>
                    <Field label="Harness">
                      <div className="settings-select-wrap">
                        <select
                          value={profile.harness}
                          disabled={isServerProfile}
                          onChange={(e) => onHarnessChange(profile, e.target.value)}
                        >
                          {!runtimeImplemented ? <option value={profile.harness} disabled>{cliHarnessLabel(profile.harness)} (unavailable)</option> : null}
                          {CLI_HARNESS_OPTIONS.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
                        </select>
                        {Ico.chevD(12)}
                      </div>
                    </Field>
                    {profile.harness === 'claude-code' ? (
                      <Field label="Protocol" hint="Choose how Agent Cockpit talks to the Claude Code CLI.">
                        <div className="settings-select-wrap">
                          <select
                            value={profile.protocol === 'interactive' ? 'interactive' : 'standard'}
                            onChange={(e) => patchProfile(profile.id, { protocol: e.target.value })}
                          >
                            <option value="standard">Standard</option>
                            <option value="interactive">Interactive</option>
                          </select>
                          {Ico.chevD(12)}
                        </div>
                      </Field>
                    ) : null}
                    {profile.harness === 'claude-code' ? (
                      <Field label="Provider" hint="Choose whether this Claude Code profile uses Anthropic or AWS Bedrock model routing.">
                        <div className="settings-select-wrap">
                          <select
                            value={claudeCodeProvider}
                            onChange={(e) => patchClaudeCode(profile, { provider: e.target.value })}
                          >
                            <option value="anthropic">Anthropic</option>
                            <option value="bedrock">AWS Bedrock</option>
                          </select>
                          {Ico.chevD(12)}
                        </div>
                      </Field>
                    ) : null}
                    {isOpenCode ? (
                      <Field label="Provider" hint="Discovered from opencode models on this server.">
                        {opencodeProviderChoices.length > 0 ? (
                          <div className="settings-select-wrap">
                            <select
                              value={opencodeProvider}
                              onChange={(e) => patchOpenCode(profile, { provider: e.target.value || undefined })}
                            >
                              <option value="">Choose provider</option>
                              {opencodeProviderChoices.map(provider => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
                            </select>
                            {Ico.chevD(12)}
                          </div>
                        ) : (
                          <input
                            className="inp u-mono"
                            value={opencodeProvider}
                            placeholder={opencodeCatalog.loading ? 'loading providers...' : 'deepseek'}
                            onChange={(e) => patchOpenCode(profile, { provider: e.target.value || undefined })}
                          />
                        )}
                        {opencodeCatalog.error ? <span className="settings-field-hint u-err">{opencodeCatalog.error}</span> : null}
                      </Field>
                    ) : null}
                  </div>
                  <div className="cli-profile-grid">
                    {runtimeImplemented ? <Field label="Setup mode" hint={isAntigravity ? 'Antigravity reuses shared terminal login on this server; account isolation is not supported.' : isKiro ? 'Kiro is self-configured only for now.' : isOpenCode ? 'OpenCode provider credentials are managed by OpenCode for now.' : isCopilot ? 'GitHub Copilot reuses the copilot CLI login already on this server.' : undefined}>
                      <div className="settings-select-wrap">
                        <select
                          value={(isKiro || isOpenCode || isCopilot || isAntigravity) ? 'server-configured' : (profile.authMode || 'server-configured')}
                          disabled={isKiro || isOpenCode || isCopilot || isAntigravity}
                          onChange={(e) => onSetupModeChange(profile, e.target.value)}
                        >
                          <option value="server-configured">Self-configured</option>
                          <option value="account">Account profile</option>
                        </select>
                        {Ico.chevD(12)}
                      </div>
                    </Field> : null}
                    {!isKiro ? (
                      <Field label="Command" hint="Optional executable override. Leave blank for the harness default.">
                        <input
                          className="inp u-mono"
                          value={profile.command || ''}
                          placeholder={cliDefaultCommand(profile.harness)}
                          disabled={!runtimeImplemented}
                          onChange={(e) => { if (runtimeImplemented) patchProfile(profile.id, { command: e.target.value || undefined }); }}
                        />
                      </Field>
                    ) : null}
                  </div>

                  {isClaudeBedrock ? (
                    <div className="bedrock-profile-box">
                      <div className="bedrock-profile-head">
                        <div>
                          <b>Bedrock Inference Profiles</b>
                          <span className="u-dim">Friendly names appear in chat. The inference profile ID or ARN is sent to Claude Code as the model.</span>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => addBedrockInferenceProfile(profile)}
                        >{Ico.plus(13)} Add Inference Profile</button>
                      </div>
                      {bedrockProfiles.length === 0 ? (
                        <div className="settings-warning">Add at least one Bedrock inference profile to use this Claude Code profile in chat.</div>
                      ) : (
                        <div className="bedrock-profile-table">
                          {bedrockProfiles.map(row => (
                            <div className="bedrock-profile-row" key={row.id}>
                              <input
                                className="inp"
                                value={row.name || ''}
                                placeholder="Fable 5 - Global"
                                aria-label="Friendly Name"
                                onChange={(e) => updateBedrockInferenceProfile(profile, row.id, { name: e.target.value })}
                              />
                              <div className="settings-select-wrap">
                                <select
                                  value={row.baseModelId || ''}
                                  aria-label="Base Model"
                                  onChange={(e) => updateBedrockInferenceProfile(profile, row.id, { baseModelId: e.target.value || undefined })}
                                >
                                  <option value="">Base model</option>
                                  {claudeModels.map(model => (
                                    <option key={model.id} value={model.id}>{model.label || model.id}</option>
                                  ))}
                                </select>
                                {Ico.chevD(12)}
                              </div>
                              <input
                                className="inp u-mono"
                                value={row.inferenceProfileId || ''}
                                placeholder="global.anthropic.claude-fable-5"
                                aria-label="Inference Profile ID or ARN"
                                onChange={(e) => updateBedrockInferenceProfile(profile, row.id, { inferenceProfileId: e.target.value })}
                              />
                              <label className="bedrock-default">
                                <input
                                  type="radio"
                                  name={`bedrock-default-${profile.id}`}
                                  checked={row.default === true}
                                  onChange={() => setDefaultBedrockInferenceProfile(profile, row.id)}
                                />
                                <span>Default</span>
                              </label>
                              <button
                                type="button"
                                className="iconbtn-lg"
                                title="Remove inference profile"
                                onClick={() => removeBedrockInferenceProfile(profile, row.id)}
                              >
                                {Ico.trash(13)}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {bedrockWarning ? <div className="settings-field-hint u-err">{bedrockWarning}</div> : null}
                    </div>
                  ) : null}

                  {!runtimeImplemented ? (
                    <div className="settings-warning">
                      <b>Unavailable</b>
                      <div>{ANTIGRAVITY_UNAVAILABLE_REASON}</div>
                    </div>
                  ) : isAccount ? (
                    <>
                      <Field label="Config directory" hint={cliConfigDirField(profile.harness).hint}>
                        <input
                          className="inp u-mono"
                          value={profile.configDir || ''}
                          placeholder={cliConfigDirField(profile.harness).placeholder}
                          onChange={(e) => patchProfile(profile.id, { configDir: e.target.value || undefined })}
                        />
                      </Field>
                      <Field label="Environment overrides" hint="Optional JSON object. Values must be strings.">
                        <textarea
                          className="ta"
                          rows={5}
                          value={envTextById[profile.id] || ''}
                          placeholder={'{\n  "EXAMPLE": "value"\n}'}
                          onChange={(e) => onEnvChange(profile, e.target.value)}
                        />
                        {envError ? <span className="settings-field-hint u-err">{envError}</span> : null}
                      </Field>
                      {profile.harness !== 'cortex-code' ? <div className="cli-auth-box">
                        <div className="cli-auth-head">
                          <div>
                            <b>Account authentication</b>
                            <span className="u-dim">Runs the harness login flow on the server with this profile's config directory.</span>
                          </div>
                          <span className={`cli-auth-status ${authRunning ? 'running' : ''}`}>{authStateLabel(authState)}</span>
                        </div>
                        <div className="cli-auth-actions">
                          <button
                            type="button"
                            className="btn"
                            disabled={saving || hasEnvErrors || authBusy || authRunning}
                            onClick={() => checkProfileAuth(profile)}
                          >Check CLI</button>
                          <button
                            type="button"
                            className="btn primary"
                            disabled={saving || hasEnvErrors || authBusy || authRunning}
                            onClick={() => startProfileAuth(profile)}
                          >Authenticate</button>
                          {authRunning ? (
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={authBusy}
                              onClick={() => cancelProfileAuth(profile)}
                            >Cancel</button>
                          ) : null}
                        </div>
                        {authText ? <pre className="cli-auth-log">{authText}</pre> : null}
                      </div> : null}
                    </>
                  ) : (
                    <>
                      {isClaudeBedrock ? (
                        <Field label="Environment overrides" hint="Optional JSON object for AWS/Claude runtime environment values. Inference profiles are configured separately above.">
                          <textarea
                            className="ta"
                            rows={5}
                            value={envTextById[profile.id] || ''}
                            placeholder={'{\n  "CLAUDE_CODE_USE_BEDROCK": "1",\n  "AWS_REGION": "us-west-2"\n}'}
                            onChange={(e) => onEnvChange(profile, e.target.value)}
                          />
                          {envError ? <span className="settings-field-hint u-err">{envError}</span> : null}
                        </Field>
                      ) : null}
                      <div className="cli-self-note">
                        {!isAntigravity ? <span className="dot-ok"/> : null}
                        <div>
                          <b>Uses CLI state already on this server.</b>
                          <div className="u-dim" style={{fontSize: 12, marginTop: 2}}>
                            {isAntigravity ? (
                  <>Sign in with Antigravity in a terminal on this server, then use Check login. Runtime availability is checked separately. Select this profile explicitly for chat or tool-enabled processors. PNG images and OCR require a supported Gemini vision model (such as gemini-4-neon, gemini-4-carbon, gemini-4-hydrogen, or gemini-3.8-flash) on macOS arm64; other direct chat media, tool-free Memory, goals and plans remain unavailable.</>
                            ) : isKiro ? (
                              <>Configure Kiro on the server and use this self-configured profile. Kiro does not expose a dedicated account/config directory override yet.</>
                            ) : isOpenCode ? (
                              <>Configure OpenCode on the server with <code>opencode auth login</code>. This profile selects the OpenCode provider.</>
                            ) : isCopilot ? (
                              <>Use Authenticate or run <code>copilot login</code> to sign in. All Copilot profiles share terminal auth. Environment tokens take precedence. Separate accounts per profile are not supported.</>
                            ) : isClaudeBedrock ? (
                              <>This Bedrock profile inherits the host's existing <code>{cliSelfConfiguredHome(profile.harness)}</code> directory and applies the environment overrides above at runtime.</>
                            ) : (
                              <>Self-configured profiles inherit the host's existing <code>{cliSelfConfiguredHome(profile.harness)}</code> directory and shell environment. No directory or env overrides needed.</>
                            )}
                          </div>
                          {isAntigravity ? <AntigravitySettings profile={profile} authState={authState} authBusy={authBusy}
                            saving={saving || hasEnvErrors} onCheck={checkProfileAuth} onSave={onSave}
                            api={AgentApi} normalize={normalizeUiProfile}/> : null}
                          {(isOpenCode || isCopilot) ? (
                            <div className="cli-auth-actions" style={{marginTop: 10}}>
                              <button
                                type="button"
                                className="btn"
                                disabled={saving || authBusy || authRunning}
                                onClick={() => checkProfileAuth(profile)}
                              >{isAntigravity ? 'Check login' : isCopilot ? 'Check GitHub Copilot' : 'Check OpenCode'}</button>
                              {isCopilot ? <>
                                <button type="button" className="btn primary"
                                  disabled={saving || authBusy || authRunning}
                                  onClick={() => startProfileAuth(profile)}
                                >Authenticate</button>
                                {authRunning ? <button type="button" className="btn ghost" disabled={authBusy}
                                  onClick={() => cancelProfileAuth(profile)}
                                >Cancel</button> : null}
                              </> : null}
                              <span className={`cli-auth-status ${authRunning ? 'running' : ''}`}>{authStateLabel(authState)}</span>
                            </div>
                          ) : null}
                          {(isOpenCode || isCopilot) && authText ? <pre className="cli-auth-log">{authText}</pre> : null}
                        </div>
                      </div>
                    </>
                  )}
                  {profile.harness === 'cortex-code' ? <React.Suspense fallback={null}>
                    <CortexSetup key={profile.id} profile={profile} disabled={saving || hasEnvErrors}
                      onConnectionChange={connection => patchProfile(profile.id, { cortexCode: connection ? { connection } : undefined })}
                      onSave={() => onSave(null)}/>
                  </React.Suspense> : null}
                </div>
              ) : null}
            </div>
          );
        })}

        <button type="button" className="cli-add" onClick={addProfile}>
          {Ico.plus(14)}
          <span>Add CLI profile</span>
          <span className="u-mono u-dim cli-add-hint">name · harness · protocol · setup mode</span>
        </button>
      </div>

      <div className="pane-foot">
        <span className="u-dim u-mono" style={{fontSize:11}}>stored in global settings</span>
        {hasEnvErrors ? <span className="settings-field-hint u-err">Fix environment JSON before saving.</span> : null}
      </div>
    </div>
  );
}

/* ──────────────────── Memory tab ──────────────────── */

function SettingsMemoryTab({ settings, backends, profileBackends, loadProfileBackend, onPatch }){
  const mem = settings.memory || {};
  const profiles = (settings.cliProfiles || []).filter(Boolean);
  const fallbackBackend = settings.defaultBackend || '';
  const selectedProfile = profileForSetting(profiles, mem.cliProfileId, mem.cliBackend, fallbackBackend, settings.defaultCliProfileId);
  const selectedProfileId = selectedProfile ? selectedProfile.id : null;
  const models = selectedProfile
    ? modelsForProfile(backends, profileBackends, selectedProfile)
    : mem.cliProfileId ? [] : modelsForBackend(backends, fallbackBackend);
  const modelId = settingsModelId(selectedProfile, mem.cliModel, models);
  useSettingsModelCatalog(selectedProfile, modelId, loadProfileBackend);
  const efforts = selectedProfile
    ? effortLevelsForProfile(backends, profileBackends, selectedProfile, modelId)
    : mem.cliProfileId ? [] : effortLevelsForModel(backends, fallbackBackend, modelId);
  const effort = settingsEffortValue(selectedProfile, mem.cliEffort, efforts);
  const processorStatus = mem.lastProcessorStatus || null;
  const statusMatches = memoryProcessorStatusMatches(processorStatus, selectedProfile, fallbackBackend);
  const visibleStatus = statusMatches ? processorStatus : null;
  const processorName = selectedProfile
    ? selectedProfile.name
    : (mem.cliBackend || settings.defaultBackend || fallbackBackend || 'Default profile');

  function patchMem(next){
    onPatch(prev => ({ memory: { ...(prev.memory || {}), ...next } }));
  }
  function onProfileChange(v){
    const profile = profiles.find(p => p.id === v);
    if (!profile) return;
    const m = modelsForProfile(backends, profileBackends, profile);
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    patchMem({
      cliProfileId: profile.id,
      cliBackend: backendIdForProfile(profile),
      cliModel: newModel,
      cliEffort: defaultEffortFor(e),
    });
  }
  function onModelChange(v){
    if (selectedProfile?.harness === 'antigravity' && !models.some(model => model.id === v)) return;
    const e = selectedProfile
      ? effortLevelsForProfile(backends, profileBackends, selectedProfile, v)
      : effortLevelsForModel(backends, fallbackBackend, v);
    patchMem({ cliModel: v, cliEffort: effortAfterModelChange(selectedProfile, mem.cliEffort, e) });
  }

  return (
    <div className="settings-form settings-form-wide">
      <p className="settings-desc u-dim">
        CLI profile used by the workspace memory helper when formatting and deduping captured notes.
        Falls back to the default profile when unset.
      </p>
      <div className="memory-processor-status">
        <div className="memory-processor-status-main">
          <div>
            <span className="u-dim">Memory processor</span>
            <b>{processorName}</b>
          </div>
          <span className={`settings-status-pill ${memoryProcessorStatusClass(visibleStatus && visibleStatus.status)}`}>
            {memoryProcessorStatusLabel(visibleStatus && visibleStatus.status)}
          </span>
        </div>
        {visibleStatus && visibleStatus.error ? (
          <div className="memory-processor-error">{visibleStatus.error}</div>
        ) : null}
        {visibleStatus && visibleStatus.status !== 'last_succeeded' && visibleStatus.chatProfileName && visibleStatus.differsFromChatProfile ? (
          <div className="memory-processor-meta u-dim">
            Last failure happened while chat used {visibleStatus.chatProfileName}.
          </div>
        ) : null}
        <div className="memory-processor-meta u-dim">
          Used only to process and dedupe Memory notes. This can be different from the chat profile.
        </div>
      </div>
      <Field label="Memory CLI profile">
        <ProcessorProfileSelect role="restrictedText" label="Memory" profiles={profiles} selectedId={mem.cliProfileId || selectedProfileId}
          metadataForProfile={profile => backendForProfile(backends, profileBackends, profile)} onChange={onProfileChange}/>
      </Field>
      {models.length || modelId || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Memory model">
          <select value={modelId} onChange={(e) => onModelChange(e.target.value)}>
            <SettingsModelFallback profile={selectedProfile} model={modelId} models={models}/>
            {models.map(m => <option key={m.id} value={m.id}>{modelDisplayLabel(m)}</option>)}
          </select>
        </Field>
      ) : null}
      {efforts.length || effort || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Memory effort">
          <SettingsEffortControl profile={selectedProfile} modelAvailable={models.some(model => model.id === modelId)}
            value={effort} levels={efforts} onChange={v => patchMem({ cliEffort: v })} Seg={Seg}/>
        </Field>
      ) : null}
    </div>
  );
}

/* ──────────────────── Knowledge Base tab ──────────────────── */

function SettingsKbTab({ settings, backends, profileBackends, loadProfileBackend, onPatch }){
  const kb = settings.knowledgeBase || {};
  const profiles = (settings.cliProfiles || []).filter(Boolean);
  const fallbackBackend = settings.defaultBackend || '';

  // Ingestion picks (vision-capable CLI for AI-assisted page/slide/image conversion)
  const igProfile = (kb.ingestionCliProfileId || kb.ingestionCliBackend)
    ? profileForSetting(profiles, kb.ingestionCliProfileId, kb.ingestionCliBackend, '')
    : null;
  const imageProfiles = profiles.filter(profile => modelsForProfileInput(backends, profileBackends, profile, 'image').length > 0);
  const igProfileOptions = igProfile && !imageProfiles.some(profile => profile.id === igProfile.id)
    ? [igProfile, ...imageProfiles]
    : imageProfiles;
  const igModels = igProfile ? modelsForProfileInput(backends, profileBackends, igProfile, 'image') : [];
  const igAllModels = igProfile ? modelsForProfile(backends, profileBackends, igProfile) : [];
  const igModel = settingsModelId(igProfile, kb.ingestionCliModel, igModels);
  useSettingsModelCatalog(igProfile, igModel, loadProfileBackend, true, false);
  const selectedIgModel = igAllModels.find(model => model.id === igModel) || null;
  const staleIgModel = !!(igModel && igAllModels.length > 0 && !selectedIgModel && !igModels.some(model => model.id === igModel));
  const igModelOptions = selectedIgModel && !igModels.some(model => model.id === selectedIgModel.id)
    ? [selectedIgModel, ...igModels]
    : staleIgModel
      ? [{ id: igModel, label: igModel, capabilities: { input: { image: false } } }, ...igModels]
      : igModels;
  const igProfileUnsupported = !!(igProfile && !imageProfiles.some(profile => profile.id === igProfile.id));
  const igModelUnsupported = staleIgModel || !!(selectedIgModel && !modelSupportsInput(selectedIgModel, 'image'));
  const igEfforts = igProfile ? effortLevelsForProfile(backends, profileBackends, igProfile, igModel) : [];
  const igEffort = settingsEffortValue(igProfile, kb.ingestionCliEffort, igEfforts);

  // Digestion picks
  const dgProfile = profileForSetting(profiles, kb.digestionCliProfileId, kb.digestionCliBackend, fallbackBackend, settings.defaultCliProfileId);
  const dgModels = dgProfile
    ? modelsForProfile(backends, profileBackends, dgProfile)
    : kb.digestionCliProfileId ? [] : modelsForBackend(backends, fallbackBackend);
  const dgModel = settingsModelId(dgProfile, kb.digestionCliModel, dgModels);
  useSettingsModelCatalog(dgProfile, dgModel, loadProfileBackend, true, false);
  const dgEfforts = dgProfile
    ? effortLevelsForProfile(backends, profileBackends, dgProfile, dgModel)
    : kb.digestionCliProfileId ? [] : effortLevelsForModel(backends, fallbackBackend, dgModel);
  const dgEffort = settingsEffortValue(dgProfile, kb.digestionCliEffort, dgEfforts);

  // Dreaming picks
  const drProfile = profileForSetting(profiles, kb.dreamingCliProfileId, kb.dreamingCliBackend, fallbackBackend, settings.defaultCliProfileId);
  const drModels = drProfile
    ? modelsForProfile(backends, profileBackends, drProfile)
    : kb.dreamingCliProfileId ? [] : modelsForBackend(backends, fallbackBackend);
  const drModel = settingsModelId(drProfile, kb.dreamingCliModel, drModels);
  useSettingsModelCatalog(drProfile, drModel, loadProfileBackend, true, false);
  const drEfforts = drProfile
    ? effortLevelsForProfile(backends, profileBackends, drProfile, drModel)
    : kb.dreamingCliProfileId ? [] : effortLevelsForModel(backends, fallbackBackend, drModel);
  const drEffort = settingsEffortValue(drProfile, kb.dreamingCliEffort, drEfforts);

  const concurrency = Number.isFinite(kb.cliConcurrency) ? kb.cliConcurrency : 2;
  const convertSlides = !!kb.convertSlidesToImages;
  const gleaningEnabled = !!kb.kbGleaningEnabled;

  const [pandoc, setPandoc] = React.useState(null);
  const [libreOffice, setLibreOffice] = React.useState(null);
  const [convertWarning, setConvertWarning] = React.useState(null);
  const profileIdsKey = profiles.map(profile => profile.id).join('|');
  const dgProfileId = dgProfile ? dgProfile.id : null;
  const drProfileId = drProfile ? drProfile.id : null;
  const kbProfileLoadKey = [profileIdsKey, dgProfileId || '', drProfileId || ''].join('|');

  React.useEffect(() => {
    AgentApi.kb.pandocStatus().then(setPandoc).catch(() => setPandoc({ available: false }));
    AgentApi.kb.libreOfficeStatus().then(setLibreOffice).catch(() => setLibreOffice({ available: false }));
  }, []);
  React.useEffect(() => {
    [...profiles, dgProfile, drProfile].forEach(profile => {
      if (profile && loadProfileBackend) loadProfileBackend(profile.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- KB metadata preload is keyed by profile ids; the profile snapshots only provide ids to the loader.
  }, [kbProfileLoadKey, loadProfileBackend]);

  function patchKb(next){
    onPatch(prev => ({ knowledgeBase: { ...(prev.knowledgeBase || {}), ...next } }));
  }
  function onIgProfile(v){
    if (!v) {
      patchKb({
        ingestionCliProfileId: undefined,
        ingestionCliBackend: undefined,
        ingestionCliModel: undefined,
        ingestionCliEffort: undefined,
      });
      return;
    }
    const profile = profiles.find(p => p.id === v);
    if (!profile) return;
    const m = modelsForProfileInput(backends, profileBackends, profile, 'image');
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    patchKb({ ingestionCliProfileId: profile.id, ingestionCliBackend: backendIdForProfile(profile), ingestionCliModel: newModel, ingestionCliEffort: defaultEffortFor(e) });
  }
  function onIgModel(v){
    if (igProfile?.harness === 'antigravity' && !igModels.some(model => model.id === v)) return;
    const e = igProfile ? effortLevelsForProfile(backends, profileBackends, igProfile, v) : [];
    patchKb({ ingestionCliModel: v, ingestionCliEffort: effortAfterModelChange(igProfile, kb.ingestionCliEffort, e) });
  }
  function onDgProfile(v){
    const profile = profiles.find(p => p.id === v);
    if (!profile) return;
    const m = modelsForProfile(backends, profileBackends, profile);
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    patchKb({ digestionCliProfileId: profile.id, digestionCliBackend: backendIdForProfile(profile), digestionCliModel: newModel, digestionCliEffort: defaultEffortFor(e) });
  }
  function onDgModel(v){
    if (dgProfile?.harness === 'antigravity' && !dgModels.some(model => model.id === v)) return;
    const e = dgProfile ? effortLevelsForProfile(backends, profileBackends, dgProfile, v) : effortLevelsForModel(backends, fallbackBackend, v);
    patchKb({ digestionCliModel: v, digestionCliEffort: effortAfterModelChange(dgProfile, kb.digestionCliEffort, e) });
  }
  function onDrProfile(v){
    const profile = profiles.find(p => p.id === v);
    if (!profile) return;
    const m = modelsForProfile(backends, profileBackends, profile);
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    patchKb({ dreamingCliProfileId: profile.id, dreamingCliBackend: backendIdForProfile(profile), dreamingCliModel: newModel, dreamingCliEffort: defaultEffortFor(e) });
  }
  function onDrModel(v){
    if (drProfile?.harness === 'antigravity' && !drModels.some(model => model.id === v)) return;
    const e = drProfile ? effortLevelsForProfile(backends, profileBackends, drProfile, v) : effortLevelsForModel(backends, fallbackBackend, v);
    patchKb({ dreamingCliModel: v, dreamingCliEffort: effortAfterModelChange(drProfile, kb.dreamingCliEffort, e) });
  }
  function onConcurrency(v){
    const n = parseInt(v, 10);
    if (!Number.isFinite(n)) return;
    patchKb({ cliConcurrency: Math.max(1, Math.min(10, n)) });
  }
  /* LibreOffice required for the PPTX→images conversion path; reject the
     toggle and surface a warning if the binary isn't on PATH so the user
     isn't silently saving an unrunnable preference. */
  function onConvertSlides(checked){
    if (checked && libreOffice && !libreOffice.available) {
      setConvertWarning('LibreOffice not detected. Install it and restart to enable PPTX→image conversion.');
      return;
    }
    setConvertWarning(null);
    patchKb({ convertSlidesToImages: checked });
  }

  return (
    <div className="settings-form settings-form-wide">
      <p className="settings-desc u-dim">
        Per-CLI defaults for the ingestion, digestion, and dreaming pipelines. Embedding
        configuration lives on each workspace's KB Settings tab.
      </p>

      <div className="settings-status-row">
        <span className={`settings-status-pill ${pandoc && pandoc.available ? 'ok' : 'err'}`}>
          {pandoc == null ? 'Pandoc: …'
            : pandoc.available ? `Pandoc: detected${pandoc.version ? ' ' + pandoc.version : ''}`
            : 'Pandoc: not installed'}
        </span>
        <span className={`settings-status-pill ${libreOffice && libreOffice.available ? 'ok' : 'err'}`}>
          {libreOffice == null ? 'LibreOffice: …'
            : libreOffice.available ? 'LibreOffice: detected'
            : 'LibreOffice: not installed'}
        </span>
      </div>

      <div className="settings-section-title">Ingestion</div>
      <p className="settings-desc u-dim">
        Optional vision-capable CLI used at ingest time to convert PDF pages with
        figures/tables, embedded DOCX images, PPTX slides with charts, and standalone
        uploaded images into clean Markdown. Leave blank to skip AI-assisted conversion;
        flagged content falls back to image-only references.
      </p>
      <Field label="Ingestion CLI profile">
        <ProcessorProfileSelect profiles={igProfileOptions} selectedId={kb.ingestionCliProfileId || (igProfile && igProfile.id)} label="KB image conversion" emptyLabel="— None (skip AI conversion) —"
          metadataForProfile={profile => backendForProfile(backends, profileBackends, profile)} onChange={onIgProfile}/>
      </Field>
      {igProfileUnsupported ? (
        <div className="settings-warning u-err">
          This profile cannot be used for KB image conversion because its backend/model metadata does not report image input support.
        </div>
      ) : null}
      {igProfile && (igModelOptions.length || igModel || igProfile.harness === 'antigravity') ? (
        <Field label="Ingestion model">
          <select value={igModel} onChange={(e) => onIgModel(e.target.value)}>
            <SettingsModelFallback profile={igProfile} model={igModel} models={igModelOptions}/>
            {igModelOptions.map(m => (
              <option key={m.id} value={m.id} disabled={igModelUnsupported && m.id === igModel}>
                {modelDisplayLabel(m)}{igModelUnsupported && m.id === igModel ? ' (no image input)' : ''}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {igModelUnsupported ? (
        <div className="settings-warning u-err">
          The selected ingestion model does not report image input support or is no longer in the profile model catalog. Pick an image-capable model or clear the ingestion profile.
        </div>
      ) : null}
      {igProfile && (igEfforts.length || igEffort || igProfile.harness === 'antigravity') ? (
        <Field label="Ingestion effort">
          <SettingsEffortControl profile={igProfile} modelAvailable={igModels.some(model => model.id === igModel)}
            value={igEffort} levels={igEfforts} onChange={v => patchKb({ ingestionCliEffort: v })} Seg={Seg}/>
        </Field>
      ) : null}

      <div className="settings-section-title">Digestion</div>
      <Field label="Digestion CLI profile">
        <ProcessorProfileSelect profiles={profiles} selectedId={kb.digestionCliProfileId || (dgProfile && dgProfile.id)} label="KB digestion" sequential={gleaningEnabled}
          metadataForProfile={profile => backendForProfile(backends, profileBackends, profile)} onChange={onDgProfile}/>
      </Field>
      {dgModels.length || dgModel || dgProfile?.harness === 'antigravity' ? (
        <Field label="Digestion model">
          <select value={dgModel} onChange={(e) => onDgModel(e.target.value)}>
            <SettingsModelFallback profile={dgProfile} model={dgModel} models={dgModels}/>
            {dgModels.map(m => <option key={m.id} value={m.id}>{modelDisplayLabel(m)}</option>)}
          </select>
        </Field>
      ) : null}
      {dgEfforts.length || dgEffort || dgProfile?.harness === 'antigravity' ? (
        <Field label="Digestion effort">
          <SettingsEffortControl profile={dgProfile} modelAvailable={dgModels.some(model => model.id === dgModel)}
            value={dgEffort} levels={dgEfforts} onChange={v => patchKb({ digestionCliEffort: v })} Seg={Seg}/>
        </Field>
      ) : null}

      <div className="settings-section-title">Dreaming</div>
      <Field label="Dreaming CLI profile">
        <ProcessorProfileSelect profiles={profiles} selectedId={kb.dreamingCliProfileId || (drProfile && drProfile.id)} label="KB dreaming"
          metadataForProfile={profile => backendForProfile(backends, profileBackends, profile)} onChange={onDrProfile}/>
      </Field>
      {drModels.length || drModel || drProfile?.harness === 'antigravity' ? (
        <Field label="Dreaming model">
          <select value={drModel} onChange={(e) => onDrModel(e.target.value)}>
            <SettingsModelFallback profile={drProfile} model={drModel} models={drModels}/>
            {drModels.map(m => <option key={m.id} value={m.id}>{modelDisplayLabel(m)}</option>)}
          </select>
        </Field>
      ) : null}
      {drEfforts.length || drEffort || drProfile?.harness === 'antigravity' ? (
        <Field label="Dreaming effort">
          <SettingsEffortControl profile={drProfile} modelAvailable={drModels.some(model => model.id === drModel)}
            value={drEffort} levels={drEfforts} onChange={v => patchKb({ dreamingCliEffort: v })} Seg={Seg}/>
        </Field>
      ) : null}

      <div className="settings-section-title">Pipeline</div>
      <Field
        label="CLI concurrency"
        hint="Documents processed in parallel by ingestion, digestion, and dreaming CLIs (1–10). Within a document, work stays sequential."
      >
        <input
          type="number"
          min={1}
          max={10}
          value={concurrency}
          onChange={(e) => onConcurrency(e.target.value)}
        />
      </Field>
      <Toggle
        checked={gleaningEnabled}
        onChange={(checked) => patchKb({ kbGleaningEnabled: checked })}
        label="Run a second digestion pass for missed entries"
      />

      <div className="settings-section-title">Conversion</div>
      <Toggle
        checked={convertSlides}
        onChange={onConvertSlides}
        label="Convert PPTX slides to images during ingestion"
      />
      {convertWarning ? <div className="settings-warning u-err">{convertWarning}</div> : null}

    </div>
  );
}

/* ──────────────────── Workspace Context tab ──────────────────── */

function SettingsWorkspaceContextTab({ settings, backends, profileBackends, loadProfileBackend, onPatch }){
  const workspaceContext = settings.workspaceContext || {};
  const profiles = (settings.cliProfiles || []).filter(Boolean);
  const fallbackBackend = settings.defaultBackend || '';
  const selectedProfile = profileForSetting(profiles, workspaceContext.cliProfileId, workspaceContext.cliBackend, fallbackBackend, settings.defaultCliProfileId);
  const selectedProfileId = selectedProfile ? selectedProfile.id : null;
  const models = selectedProfile
    ? modelsForProfile(backends, profileBackends, selectedProfile)
    : workspaceContext.cliProfileId ? [] : modelsForBackend(backends, fallbackBackend);
  const modelId = settingsModelId(selectedProfile, workspaceContext.cliModel, models);
  useSettingsModelCatalog(selectedProfile, modelId, loadProfileBackend);
  const efforts = selectedProfile
    ? effortLevelsForProfile(backends, profileBackends, selectedProfile, modelId)
    : workspaceContext.cliProfileId ? [] : effortLevelsForModel(backends, fallbackBackend, modelId);
  const effort = settingsEffortValue(selectedProfile, workspaceContext.cliEffort, efforts);
  const scanInterval = Number.isFinite(workspaceContext.scanIntervalMinutes) ? workspaceContext.scanIntervalMinutes : 5;
  const scanConcurrency = Number.isFinite(workspaceContext.cliConcurrency) ? workspaceContext.cliConcurrency : 1;
  const maintenanceInterval = Number.isFinite(workspaceContext.maintenanceIntervalHours) ? workspaceContext.maintenanceIntervalHours : 24;
  const maintenanceConcurrency = Number.isFinite(workspaceContext.maintenanceCliConcurrency) ? workspaceContext.maintenanceCliConcurrency : 1;

  function patchContext(next){
    onPatch(prev => ({ workspaceContext: { ...(prev.workspaceContext || {}), ...next } }));
  }
  function onProfileChange(v){
    const profile = profiles.find(p => p.id === v);
    if (!profile) return;
    const m = modelsForProfile(backends, profileBackends, profile);
    const newModel = settingsModelId(profile, undefined, m);
    const e = effortLevelsForProfile(backends, profileBackends, profile, newModel);
    patchContext({
      cliProfileId: profile.id,
      cliBackend: backendIdForProfile(profile),
      cliModel: newModel,
      cliEffort: defaultEffortFor(e),
    });
  }
  function onModelChange(v){
    if (selectedProfile?.harness === 'antigravity' && !models.some(model => model.id === v)) return;
    const e = selectedProfile
      ? effortLevelsForProfile(backends, profileBackends, selectedProfile, v)
      : effortLevelsForModel(backends, fallbackBackend, v);
    patchContext({ cliModel: v, cliEffort: effortAfterModelChange(selectedProfile, workspaceContext.cliEffort, e) });
  }
  function onScanInterval(v){
    const n = Number(v);
    if (!Number.isInteger(n)) return;
    patchContext({ scanIntervalMinutes: Math.max(1, Math.min(1440, n)) });
  }
  function onScanConcurrency(v){
    const n = Number(v);
    if (!Number.isInteger(n)) return;
    patchContext({ cliConcurrency: Math.max(1, Math.min(10, n)) });
  }
  function onMaintenanceInterval(v){
    const n = Number(v);
    if (!Number.isInteger(n)) return;
    patchContext({ maintenanceIntervalHours: Math.max(1, Math.min(8760, n)) });
  }
  function onMaintenanceConcurrency(v){
    const n = Number(v);
    if (!Number.isInteger(n)) return;
    patchContext({ maintenanceCliConcurrency: Math.max(1, Math.min(10, n)) });
  }
  return (
    <div className="settings-form settings-form-wide">
      <p className="settings-desc u-dim">
        Processor defaults used by workspaces that enable Workspace Context and keep the workspace processor mode set to global.
      </p>

      <div className="settings-section-title">Processor</div>
      <Field label="Workspace Context CLI profile">
        <ProcessorProfileSelect profiles={profiles} selectedId={workspaceContext.cliProfileId || selectedProfileId} label="Workspace Context"
          metadataForProfile={profile => backendForProfile(backends, profileBackends, profile)} onChange={onProfileChange}/>
      </Field>
      {models.length || modelId || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Workspace Context model">
          <select value={modelId} onChange={(e) => onModelChange(e.target.value)}>
            <SettingsModelFallback profile={selectedProfile} model={modelId} models={models}/>
            {models.map(m => <option key={m.id} value={m.id}>{modelDisplayLabel(m)}</option>)}
          </select>
        </Field>
      ) : null}
      {efforts.length || effort || selectedProfile?.harness === 'antigravity' ? (
        <Field label="Workspace Context effort">
          <SettingsEffortControl profile={selectedProfile} modelAvailable={models.some(model => model.id === modelId)}
            value={effort} levels={efforts} onChange={v => patchContext({ cliEffort: v })} Seg={Seg}/>
        </Field>
      ) : null}

      <div className="settings-section-title">Schedule</div>
      <Field
        label="Scan interval"
        hint="Minutes between background checks for enabled workspaces."
        help="Scanning reads recent workspace conversations and referenced attachments, then asks the Workspace Context processor to create, reorganize, or update context markdown from new source material. The scheduler checks this cadence in minutes."
      >
        <input
          type="number"
          min={1}
          max={1440}
          step={1}
          value={scanInterval}
          onChange={(e) => onScanInterval(e.target.value)}
        />
      </Field>
      <Field
        label="Concurrent workspace scans"
        help="How many workspaces Agent Cockpit may scan at the same time when multiple enabled workspaces are due. Most users should leave this at 1; raising it helps only when you actively use several workspaces and want their background scans to overlap."
      >
        <input
          type="number"
          min={1}
          max={10}
          step={1}
          value={scanConcurrency}
          onChange={(e) => onScanConcurrency(e.target.value)}
        />
      </Field>
      <Field
        label="Maintenance interval"
        hint="Hours between background maintenance checks for enabled workspaces."
        help="Maintenance reviews the existing Workspace Context markdown files, improves organization, merges duplicates, preserves temporal/as-of details, and does not ingest new conversations or external source files. Agent Cockpit checks hourly and starts maintenance only when this many whole hours have passed."
      >
        <input
          type="number"
          min={1}
          max={8760}
          step={1}
          value={maintenanceInterval}
          onChange={(e) => onMaintenanceInterval(e.target.value)}
        />
      </Field>
      <Field
        label="Concurrent workspace maintenance"
        help="How many workspaces Agent Cockpit may maintain at the same time when multiple enabled workspaces are due. This is separate from scan concurrency, but each individual workspace still runs only one Workspace Context job at a time."
      >
        <input
          type="number"
          min={1}
          max={10}
          step={1}
          value={maintenanceConcurrency}
          onChange={(e) => onMaintenanceConcurrency(e.target.value)}
        />
      </Field>

    </div>
  );
}

/* ──────────────────── Integrations tab ──────────────────── */

function SettingsIntegrationsTab({ settings, onPatch }){
  const integrations = settings.integrations || {};
  const telegram = integrations.telegram || {};
  const configured = !!telegram.configured && !telegram.clearBotToken;
  const clearing = telegram.clearBotToken === true;
  const draftToken = telegram.botToken || '';
  const statusLabel = clearing ? 'Disconnect on save' : configured ? 'Connected' : 'Not connected';
  const statusClass = clearing ? 'err' : configured ? 'ok' : '';
  const botLabel = telegram.botUsername
    ? `@${String(telegram.botUsername).replace(/^@/, '')}`
    : telegram.botFirstName || telegram.botId || 'Telegram bot';

  function patchTelegram(patch){
    onPatch(prev => ({
      integrations: {
        ...((prev && prev.integrations) || {}),
        telegram: {
          ...(((prev && prev.integrations) || {}).telegram || {}),
          ...patch,
        },
      },
    }));
  }

  return (
    <div className="settings-form settings-form-wide settings-integrations">
      <div className="settings-section-title">Outgoing</div>
      <section className="settings-integration-card" aria-label="Telegram integration">
        <div className="settings-integration-head">
          <div className="settings-integration-title">
            <span className="settings-integration-icon">{Ico.message(14)}</span>
            <div>
              <h3>Telegram</h3>
              <p className="u-dim">Shared bot used by routines and future outbound notifications.</p>
            </div>
          </div>
          <span className={`settings-status-pill ${statusClass}`}>{statusLabel}</span>
        </div>

        {configured ? (
          <div className="ws-muted-metadata">
            <span>Bot: {botLabel}</span>
            <span>Workspaces choose their own Telegram destination.</span>
          </div>
        ) : (
          <p className="settings-desc u-dim">
            Paste a Telegram bot token once here. Workspace routines can then send to whichever chat ID each workspace configures.
          </p>
        )}

        <Field
          label={configured ? 'Replace bot token' : 'Bot token'}
          hint={configured ? 'Leave blank to keep the saved token.' : 'Create a bot with BotFather, then paste the token here.'}
        >
          <input
            type="password"
            value={draftToken}
            placeholder={configured ? 'Saved token configured' : '123456789:ABC...'}
            onChange={(e) => patchTelegram({ botToken: e.target.value, clearBotToken: false })}
          />
        </Field>

        <div className="settings-inline-row settings-integration-actions">
          {configured || clearing ? (
            <button
              type="button"
              className="btn ghost danger"
              onClick={() => patchTelegram({ botToken: '', clearBotToken: true, configured: false })}
            >
              {Ico.trash(13)} Disconnect Telegram
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

/* ──────────────────── Security tab ──────────────────── */

function fmtDateTime(value){
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function recoveryCodeText(codes){
  return (codes || []).join('\n');
}

async function copySecurityText(text, toast, label){
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast.success((label || 'Value') + ' copied');
  } catch {
    toast.error('Copy failed');
  }
}

function webAuthnAvailable(){
  return !!(window.PublicKeyCredential && navigator.credentials);
}

function base64urlToBuffer(value){
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bufferToBase64url(buffer){
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodePasskeyRegistrationOptions(options){
  const next = { ...options };
  next.challenge = base64urlToBuffer(next.challenge);
  next.user = { ...next.user, id: base64urlToBuffer(next.user.id) };
  next.excludeCredentials = (next.excludeCredentials || []).map(credential => ({
    ...credential,
    id: base64urlToBuffer(credential.id),
  }));
  return next;
}

function encodePasskeyRegistrationCredential(credential){
  const response = credential.response;
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    response: {
      clientDataJSON: bufferToBase64url(response.clientDataJSON),
      attestationObject: bufferToBase64url(response.attestationObject),
      transports: response.getTransports ? response.getTransports() : undefined,
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}

function SecurityTab(){
  const dialog = useDialog();
  const toast = useToasts();
  const [status, setStatus] = React.useState(null);
  const [passkeys, setPasskeys] = React.useState([]);
  const [recoveryCodes, setRecoveryCodes] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(null);
  const [busy, setBusy] = React.useState('');

  React.useEffect(() => { reload(); }, []);

  async function reload(){
    setLoading(true);
    setError(null);
    try {
      const [nextStatus, nextPasskeys] = await Promise.all([
        AgentApi.auth.status(),
        AgentApi.auth.listPasskeys(),
      ]);
      setStatus(nextStatus || {});
      setPasskeys((nextPasskeys && nextPasskeys.passkeys) || []);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  async function regenerateRecoveryCodes(anchor){
    const ok = await dialog.confirm({
      anchor,
      destructive: true,
      title: 'Regenerate recovery codes?',
      body: 'Existing recovery codes will stop working. Store the new codes before leaving this screen.',
      confirmLabel: 'Regenerate',
    });
    if (!ok) return;
    setBusy('recovery');
    try {
      const res = await AgentApi.auth.regenerateRecoveryCodes();
      setRecoveryCodes((res && res.recoveryCodes) || []);
      if (res && res.recovery) {
        setStatus(prev => ({ ...(prev || {}), recovery: res.recovery }));
      }
      toast.success('Recovery codes regenerated');
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Regenerate failed', body: err.message || String(err) });
    } finally {
      setBusy('');
    }
  }

  async function updatePasskeyPolicy(required, anchor){
    if (required) {
      const ok = await dialog.confirm({
        anchor,
        title: 'Require passkeys?',
        body: 'Password login will be blocked until recovery login disables this policy.',
        confirmLabel: 'Require passkeys',
      });
      if (!ok) return;
    }
    setBusy('policy');
    try {
      const res = await AgentApi.auth.updatePolicy({ passkeyRequired: !!required });
      if (res && res.policy) {
        setStatus(prev => ({ ...(prev || {}), policy: res.policy }));
      }
      toast.success(required ? 'Passkey requirement enabled' : 'Passkey requirement disabled');
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Policy update failed', body: err.message || String(err) });
    } finally {
      setBusy('');
    }
  }

  function updatePasskeyState(nextPasskeys){
    setPasskeys(nextPasskeys || []);
    setStatus(prev => ({
      ...(prev || {}),
      passkeys: { registered: (nextPasskeys || []).length },
    }));
  }

  async function addPasskey(anchor){
    if (!webAuthnAvailable()) {
      await dialog.alert({
        anchor,
        variant: 'error',
        title: 'Passkeys unavailable',
        body: 'This browser does not expose WebAuthn passkey APIs.',
      });
      return;
    }
    const rawName = await dialog.prompt({
      anchor,
      title: 'Name this passkey',
      inputLabel: 'Passkey name',
      inputDefault: 'This device',
      confirmLabel: 'Continue',
    });
    const name = (rawName || '').trim();
    if (!name) return;
    setBusy('passkey');
    try {
      const options = await AgentApi.auth.startPasskeyRegistration(name);
      const credential = await navigator.credentials.create({
        publicKey: decodePasskeyRegistrationOptions(options),
      });
      if (!credential) throw new Error('Passkey registration was cancelled.');
      const res = await AgentApi.auth.verifyPasskeyRegistration(
        name,
        encodePasskeyRegistrationCredential(credential),
      );
      updatePasskeyState((res && res.passkeys) || []);
      toast.success('Passkey registered');
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Passkey registration failed', body: err.message || String(err) });
    } finally {
      setBusy('');
    }
  }

  async function renamePasskey(passkey, anchor){
    const rawName = await dialog.prompt({
      anchor,
      title: 'Rename passkey',
      inputLabel: 'Passkey name',
      inputDefault: passkey.name || '',
      confirmLabel: 'Rename',
    });
    const name = (rawName || '').trim();
    if (!name || name === passkey.name) return;
    setBusy('passkey:' + passkey.id);
    try {
      const res = await AgentApi.auth.renamePasskey(passkey.id, name);
      updatePasskeyState((res && res.passkeys) || []);
      toast.success('Passkey renamed');
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Rename failed', body: err.message || String(err) });
    } finally {
      setBusy('');
    }
  }

  async function deletePasskey(passkey, anchor){
    const ok = await dialog.confirm({
      anchor,
      destructive: true,
      title: 'Delete this passkey?',
      body: `${passkey.name || 'This passkey'} will no longer sign in to this backend.`,
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    setBusy('passkey:' + passkey.id);
    try {
      const res = await AgentApi.auth.deletePasskey(passkey.id);
      updatePasskeyState((res && res.passkeys) || []);
      toast.success('Passkey deleted');
    } catch (err) {
      await dialog.alert({ anchor, variant: 'error', title: 'Delete failed', body: err.message || String(err) });
    } finally {
      setBusy('');
    }
  }

  if (loading) return <div className="u-dim" style={{padding:'16px'}}>Loading...</div>;
  if (error) return <div className="u-err" style={{padding:'16px'}}>{error}</div>;

  const providers = (status && status.providers) || {};
  const recovery = (status && status.recovery) || {};
  const policy = (status && status.policy) || {};
  const passkeyAvailable = providers.passkey === true;
  const passkeyCount = passkeys.length || ((status && status.passkeys && status.passkeys.registered) || 0);
  const passkeyRequired = !!policy.passkeyRequired;
  const canEnablePasskeyRequired = passkeyAvailable && passkeyCount > 0 && (recovery.remaining || 0) > 0;
  const disablePolicyToggle = busy === 'policy' || (!passkeyRequired && !canEnablePasskeyRequired);
  const recoveryText = recoveryCodeText(recoveryCodes);

  return (
    <div className="settings-security settings-form-wide">
      <div className="pane-block">
        <div className="pane-block-head">
          <span>Owner login</span>
        </div>
        <div className="security-panel">
          <div className="security-kv">
            <div>
              <div className="lbl">Password login</div>
              <div className="val">{providers.password ? 'Enabled' : 'Disabled'}</div>
            </div>
            <div>
              <div className="lbl">Passkeys</div>
              <div className="val">{passkeyAvailable ? `${passkeyCount} registered` : 'Unavailable'}</div>
            </div>
            <div>
              <div className="lbl">Legacy OAuth</div>
              <div className="val">{providers.legacyOAuth ? 'Enabled' : 'Disabled'}</div>
            </div>
          </div>
          <div className="security-policy-row">
            <label className={`toggle ${disablePolicyToggle ? 'disabled' : ''}`}>
              <input
                type="checkbox"
                checked={passkeyRequired}
                disabled={disablePolicyToggle}
                onChange={(e) => updatePasskeyPolicy(e.target.checked, e.currentTarget)}
              />
              <span className="tgl"/>
              <span>Require passkey for login</span>
            </label>
            {!canEnablePasskeyRequired && !passkeyRequired ? (
              <span className="u-dim">Register a passkey and keep at least one recovery code before requiring passkeys.</span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="pane-block">
        <div className="pane-block-head">
          <span>Passkeys</span>
          <span className="spacer"/>
          <button
            type="button"
            className="btn ghost"
            disabled={busy === 'passkey'}
            onClick={(e) => addPasskey(e.currentTarget)}
          >{busy === 'passkey' ? 'Registering...' : 'Add passkey'}</button>
        </div>
        {passkeys.length === 0 ? (
          <div className="security-panel u-dim">No passkeys have been registered.</div>
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th>Name</th>
                <th>Created</th>
                <th>Last used</th>
                <th>Transports</th>
                <th className="r">Actions</th>
              </tr>
            </thead>
            <tbody>
              {passkeys.map(passkey => (
                <tr key={passkey.id}>
                  <td>{passkey.name || 'Passkey'}</td>
                  <td>{fmtDateTime(passkey.createdAt)}</td>
                  <td>{fmtDateTime(passkey.lastUsedAt)}</td>
                  <td>{(passkey.transports || []).join(', ') || '-'}</td>
                  <td className="r">
                    <span className="security-row-actions">
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={busy === 'passkey:' + passkey.id}
                        onClick={(e) => renamePasskey(passkey, e.currentTarget)}
                      >Rename</button>
                      <button
                        type="button"
                        className="btn ghost"
                        disabled={busy === 'passkey:' + passkey.id}
                        onClick={(e) => deletePasskey(passkey, e.currentTarget)}
                      >Delete</button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="pane-block">
        <div className="pane-block-head">
          <span>Recovery codes</span>
          <span className="spacer"/>
          <button
            type="button"
            className="btn ghost"
            disabled={busy === 'recovery'}
            onClick={(e) => regenerateRecoveryCodes(e.currentTarget)}
          >{busy === 'recovery' ? 'Regenerating...' : 'Regenerate'}</button>
        </div>
        <div className="security-panel">
          <div className="security-kv">
            <div>
              <div className="lbl">Status</div>
              <div className="val">{recovery.configured ? 'Configured' : 'Not configured'}</div>
            </div>
            <div>
              <div className="lbl">Remaining</div>
              <div className="val">{recovery.remaining || 0} / {recovery.total || 0}</div>
            </div>
            <div>
              <div className="lbl">Created</div>
              <div className="val">{fmtDateTime(recovery.createdAt)}</div>
            </div>
          </div>
          {recoveryCodes.length ? (
            <div className="security-secret-block">
              <div className="security-secret-head">
                <span>New recovery codes</span>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => copySecurityText(recoveryText, toast, 'Recovery codes')}
                >Copy</button>
              </div>
              <textarea className="ta" rows={Math.min(10, Math.max(4, recoveryCodes.length))} readOnly value={recoveryText}/>
            </div>
          ) : null}
        </div>
      </div>

    </div>
  );
}

/* ──────────────────── Usage tab ──────────────────── */

function fmtNum(n){ return Math.round(n || 0).toLocaleString(); }
function fmtTokensShort(n){
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000)      return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}
function fmtCost(n){ const v = Number(n) || 0; return `$${v.toFixed(4)}`; }
function fmtCostShort(n){ const v = Number(n) || 0; return v >= 100 ? `$${v.toFixed(0)}` : `$${v.toFixed(2)}`; }
function fmtEstimatedCost(n){
  const v = Number(n) || 0;
  return v > 0 ? `$${Math.ceil(v)}` : '$0';
}
function fmtEstimatedCostCell(n){
  return (Number(n) || 0) > 0 ? fmtEstimatedCost(n) : '—';
}

/* Pick the most-recent N days from the ledger (relative to the latest date
   present, not wallclock today — sparse data still aggregates sensibly). */
function trailingDays(days, n){
  if (!Array.isArray(days) || !days.length) return [];
  const sorted = days.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return n >= sorted.length ? sorted : sorted.slice(0, n);
}

function usageReportedCost(usage){ return Number(usage && usage.costUsd) || 0; }
function usageEstimatedCost(usage){ return Number(usage && usage.estimatedCostUsd) || 0; }
function usageRoundedEstimatedCost(usage){ const v = usageEstimatedCost(usage); return v > 0 ? Math.ceil(v) : 0; }
function fmtUsageDisplayCost(usage){
  const estimated = usageRoundedEstimatedCost(usage);
  const reported = usageReportedCost(usage);
  if (usage.hasUnpricedUsage && reported === 0 && estimated === 0) return 'n/a';
  const label = estimated > 0 ? `$${Math.ceil(reported + estimated)}` : fmtCostShort(reported);
  return usage.hasUnpricedUsage ? `${label} + unpriced usage` : label;
}

function UsageSummaryStat({ label, usage, tokens }){
  return <div className="stat">
    <div className="lbl">{label}</div>
    <div className="num">{fmtUsageDisplayCost(usage)}</div>
    <div className="sub u-dim">Cost {usage.hasUnpricedUsage && usage.costUsd === 0 ? 'n/a' : fmtCostShort(usage.costUsd)} · Estimated Cost {usage.hasUnpricedUsage && usage.estimatedCostUsd === 0 ? 'n/a' : fmtEstimatedCost(usage.estimatedCostUsd)}</div>
    <div className="sub u-dim">{tokens}</div>
  </div>;
}

/* Filter the raw `days` list to the selected range. Empty range returns an
   empty array — matches the "no data for this period" UX. */
function daysForRange(days, range){
  if (!Array.isArray(days) || !days.length) return [];
  if (range === 'all') return days;
  const now = new Date();
  const cutoff = new Date(now);
  if (range === 'today')      cutoff.setHours(0, 0, 0, 0);
  else if (range === 'week')  cutoff.setDate(cutoff.getDate() - 7);
  else if (range === 'month') cutoff.setDate(cutoff.getDate() - 30);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  return days.filter(d => (d.date || '') >= cutoffStr);
}

/* Flatten `days` into one row per (date, backend, model, pricing tier). Sorted by
   date descending so the most recent activity leads. Drives the
   "Daily breakdown" table ported from V1 main.js:1217-1230. */
function buildDailyRows(days){
  const rows = [];
  const sorted = (days || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  for (const d of sorted) {
    for (const r of (d.records || [])) {
      rows.push({
        date: d.date || '',
        backend: r.backend,
        model: r.model,
        pricingTier: r.pricingTier || '',
        usage: r.usage || {},
      });
    }
  }
  return rows;
}

/* Build the bar series for the "last 14 days" chart. Returns ascending
   (oldest → newest left → right) bars whose value is either total cost or
   total tokens for that day, depending on the selected metric. */
function buildBars(days, metric){
  const last14 = trailingDays(days, 14).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return last14.map(d => {
    let value = 0;
    for (const r of (d.records || [])) {
      const u = r.usage || {};
      if (metric === 'cost')       value += usageReportedCost(u);
      else if (metric === 'estimated') value += usageEstimatedCost(u);
      else                         value += usageTokenTotal(u);
    }
    return { date: d.date, value };
  });
}

function todayDateString(){ return new Date().toISOString().slice(0, 10); }
function safeRate(value){ const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; }
function optionalRate(value){
  if (value === '' || value === undefined || value === null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
function optionalPositiveRate(value){
  const n = optionalRate(value);
  return n && n > 0 ? n : undefined;
}
function cloneRates(rates){
  return rates ? { ...rates } : undefined;
}
function clonePricingOverride(entry){
  return {
    ...entry,
    ratesPerMillion: cloneRates(entry.ratesPerMillion),
    longContextRatesPerMillion: cloneRates(entry.longContextRatesPerMillion),
  };
}
function blankPricingOverride(){
  const date = todayDateString();
  return {
    id: `user-openai-${Date.now()}`,
    provider: 'openai',
    modelPattern: 'gpt-5.5',
    unit: 'tokens',
    sourceUrl: 'user',
    verifiedAt: date,
    effectiveDate: date,
    ratesPerMillion: { input: 0, output: 0 },
  };
}
function cleanPricingOverride(entry){
  const date = todayDateString();
  const base = {
    id: String(entry.id || '').trim() || `user-${Date.now()}`,
    provider: entry.provider || 'openai',
    modelPattern: String(entry.modelPattern || '').trim() || '*',
    unit: entry.unit === 'credits' ? 'credits' : 'tokens',
    sourceUrl: String(entry.sourceUrl || '').trim() || 'user',
    verifiedAt: String(entry.verifiedAt || '').trim() || date,
    effectiveDate: String(entry.effectiveDate || '').trim() || date,
  };
  const pricingTier = String(entry.pricingTier || '').trim();
  if (pricingTier) base.pricingTier = pricingTier;
  if (base.unit === 'credits') return { ...base, usdPerCredit: safeRate(entry.usdPerCredit) };
  const rates = entry.ratesPerMillion || {};
  const ratesPerMillion = {
    input: safeRate(rates.input),
    output: safeRate(rates.output),
  };
  const cachedInput = optionalRate(rates.cachedInput);
  const cacheWrite = optionalRate(rates.cacheWrite);
  if (cachedInput !== undefined) ratesPerMillion.cachedInput = cachedInput;
  if (cacheWrite !== undefined) ratesPerMillion.cacheWrite = cacheWrite;
  const cleaned = {
    ...base,
    ratesPerMillion,
  };
  const longContextThresholdTokens = optionalPositiveRate(entry.longContextThresholdTokens);
  if (longContextThresholdTokens !== undefined && entry.longContextRatesPerMillion) {
    const longRates = entry.longContextRatesPerMillion || {};
    cleaned.longContextThresholdTokens = longContextThresholdTokens;
    cleaned.longContextRatesPerMillion = {
      input: safeRate(longRates.input),
      output: safeRate(longRates.output),
    };
    const longCachedInput = optionalRate(longRates.cachedInput);
    const longCacheWrite = optionalRate(longRates.cacheWrite);
    if (longCachedInput !== undefined) cleaned.longContextRatesPerMillion.cachedInput = longCachedInput;
    if (longCacheWrite !== undefined) cleaned.longContextRatesPerMillion.cacheWrite = longCacheWrite;
  }
  return cleaned;
}

function UsageTab(){
  const dialog = useDialog();
  const [data, setData]   = React.useState(null);
  const [pricing, setPricing] = React.useState(null);
  const [pricingDraft, setPricingDraft] = React.useState([]);
  const [error, setError] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [savingPricing, setSavingPricing] = React.useState(false);
  const [metric, setMetric] = React.useState('cost');   // bars: 'cost' | 'estimated' | 'tokens'
  const [range, setRange] = React.useState('week');     // 'today' | 'week' | 'month' | 'all'

  React.useEffect(() => { reload(); }, []);

  async function reload(){
    setLoading(true); setError(null);
    try {
      const [res, pricingRes] = await Promise.all([
        AgentApi.settings.usageStats(),
        AgentApi.settings.usagePricing(),
      ]);
      setData(res || { days: [] });
      const totals = totalsFor((res && res.days) || []);
      setMetric(current => (current === 'cost' && totals.costUsd <= 0 && totals.estimatedCostUsd > 0 ? 'estimated' : current));
      setPricing(pricingRes || null);
      setPricingDraft(((pricingRes && pricingRes.overrides && pricingRes.overrides.entries) || []).map(clonePricingOverride));
    } catch (e) {
      setError(e.message || String(e));
    } finally { setLoading(false); }
  }

  async function onClear(anchor){
    const ok = await dialog.confirm({
      anchor, destructive: true,
      title: 'Clear all usage data?',
      body: 'Removes the entire local usage ledger. This is purely local — it does not affect any backend billing.',
      confirmLabel: 'Clear',
    });
    if (!ok) return;
    try {
      await AgentApi.settings.clearUsageStats();
      await reload();
    } catch (e) {
      await dialog.alert({ anchor, variant: 'error', title: 'Clear failed', body: e.message || String(e) });
    }
  }

  function updatePricingDraft(index, patch){
    setPricingDraft(rows => rows.map((row, i) => {
      if (i !== index) return row;
      const next = { ...row, ...patch };
      if (patch.unit === 'credits') {
        delete next.ratesPerMillion;
        if (next.usdPerCredit === undefined) next.usdPerCredit = 0;
      } else if (patch.unit === 'tokens') {
        delete next.usdPerCredit;
        next.ratesPerMillion = next.ratesPerMillion || { input: 0, output: 0 };
      }
      return next;
    }));
  }

  function updatePricingRate(index, key, value){
    setPricingDraft(rows => rows.map((row, i) => (
      i === index ? { ...row, ratesPerMillion: { ...(row.ratesPerMillion || {}), [key]: value } } : row
    )));
  }

  async function savePricing(anchor){
    setSavingPricing(true);
    try {
      const next = await AgentApi.settings.saveUsagePricingOverrides(pricingDraft.map(cleanPricingOverride));
      setPricing(next || null);
      setPricingDraft(((next && next.overrides && next.overrides.entries) || []).map(clonePricingOverride));
    } catch (e) {
      await dialog.alert({ anchor, variant: 'error', title: 'Save failed', body: e.message || String(e) });
    } finally {
      setSavingPricing(false);
    }
  }

  async function clearPricing(anchor){
    const ok = await dialog.confirm({
      anchor, destructive: true,
      title: 'Reset pricing overrides?',
      body: 'Built-in pricing defaults stay in place. Existing estimated usage keeps its stored historical value.',
      confirmLabel: 'Reset',
    });
    if (!ok) return;
    setSavingPricing(true);
    try {
      const next = await AgentApi.settings.clearUsagePricingOverrides();
      setPricing(next || null);
      setPricingDraft([]);
    } catch (e) {
      await dialog.alert({ anchor, variant: 'error', title: 'Reset failed', body: e.message || String(e) });
    } finally {
      setSavingPricing(false);
    }
  }

  if (loading) return <div className="u-dim" style={{padding:'16px'}}>Loading…</div>;
  if (error)   return <div className="u-err" style={{padding:'16px'}}>{error}</div>;

  const allDays = (data && data.days) || [];
  const today   = totalsFor(trailingDays(allDays, 1));
  const week    = totalsFor(trailingDays(allDays, 7));
  const month   = totalsFor(trailingDays(allDays, 30));
  const all     = totalsFor(allDays);
  const bars    = buildBars(allDays, metric);
  const maxBar  = bars.reduce((m, b) => Math.max(m, b.value), 0);
  const rangeDays = daysForRange(allDays, range);
  const summary = aggregatePerModel(rangeDays);
  const dailyRows = buildDailyRows(rangeDays);
  const builtinPricing = (pricing && pricing.builtin && pricing.builtin.entries) || [];

  return (
    <div className="settings-usage">
      <div className="stat-grid">
        <UsageSummaryStat label="Today" usage={today} tokens={`${fmtTokensShort(today.inputTokens)} in · ${fmtTokensShort(today.outputTokens)} out`}/>
        <UsageSummaryStat label="Last 7 days" usage={week} tokens={`${fmtTokensShort(usageTokenTotal(week))} tokens`}/>
        <UsageSummaryStat label="Last 30 days" usage={month} tokens={`${fmtTokensShort(usageTokenTotal(month))} tokens`}/>
        <UsageSummaryStat label="All time" usage={all} tokens={`${fmtTokensShort(usageTokenTotal(all))} tokens`}/>
      </div>

      {all.hasUnpricedUsage ? <p className="u-dim">Costs exclude usage with unavailable pricing. Token counts remain included.</p> : null}
      <div className="pane-block">
        <div className="pane-block-head">
          <span>Last 14 days</span>
          <span className="spacer"/>
          <Seg
            value={metric}
            onChange={setMetric}
            options={[{ id: 'cost', label: 'Cost' }, { id: 'estimated', label: 'Estimated Cost' }, { id: 'tokens', label: 'Tokens' }]}
          />
        </div>
        {bars.length === 0 || maxBar === 0 ? (
          <div className="u-dim" style={{padding:'24px',fontSize:12}}>{all.hasUnpricedUsage && metric !== 'tokens' ? 'No priced usage for this metric.' : 'No usage recorded yet.'}</div>
        ) : (
          <div className="bars">
            {bars.map((b, i) => (
              <div
                key={b.date || i}
                className="bar"
                style={{ height: `${(b.value / maxBar) * 100}%` }}
                title={`${b.date} · ${metric === 'tokens' ? fmtNum(b.value) + ' tokens' : metric === 'estimated' ? fmtEstimatedCost(b.value) : fmtCost(b.value)}`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="pane-block">
        <div className="pane-block-head">
          <span>By backend &amp; model</span>
          <span className="spacer"/>
          <Seg
            value={range}
            onChange={setRange}
            options={[
              { id: 'today', label: 'Today' },
              { id: 'week',  label: 'Week' },
              { id: 'month', label: 'Month' },
              { id: 'all',   label: 'All' },
            ]}
          />
        </div>
        {summary.length === 0 ? (
          <div className="u-dim" style={{padding:'24px',fontSize:12}}>No records for this period.</div>
        ) : (
          <div className="usage-table-scroll">
            <table className="tbl usage-summary-table">
              <thead>
                <tr>
                  <th>Backend</th><th>Model</th><th>Tier</th>
                  <th className="r">Input</th><th className="r">Output</th>
                  <th className="r">Cache R</th><th className="r">Cache W</th>
                  <th className="r">Cost</th><th className="r">Estimated Cost</th>
                </tr>
              </thead>
              <tbody>
                {summary.map(r => (
                  <tr key={`${r.backend}/${r.model}/${r.pricingTier || ''}`}>
                    <td>{r.backend}</td>
                    <td className="u-mono">{r.model}</td>
                    <td className="u-mono">{r.pricingTier || '—'}</td>
                    <td className="r">{fmtNum(r.inputTokens)}</td>
                    <td className="r">{fmtNum(r.outputTokens)}</td>
                    <td className="r">{fmtNum(r.cacheReadTokens)}</td>
                    <td className="r">{fmtNum(r.cacheWriteTokens)}</td>
                    <td className="r">{r.hasUnpricedUsage && r.costUsd === 0 ? 'n/a' : r.costUsd > 0 ? fmtCost(r.costUsd) : '—'}</td>
                    <td className="r">{r.hasUnpricedUsage && r.estimatedCostUsd === 0 ? 'n/a' : fmtEstimatedCostCell(r.estimatedCostUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dailyRows.length > 0 && rangeDays.length > 1 ? (
        <div className="pane-block">
          <div className="pane-block-head">
            <span>Daily breakdown</span>
            <span className="spacer"/>
            <span className="u-dim u-mono" style={{fontSize:10.5}}>{rangeDays.length} day{rangeDays.length === 1 ? '' : 's'}</span>
          </div>
          <div className="usage-table-scroll">
            <table className="tbl usage-daily-table">
              <thead>
                <tr>
                  <th>Date</th><th>Backend</th><th>Model</th><th>Tier</th>
                  <th className="r">Tokens</th><th className="r">Cost</th><th className="r">Estimated Cost</th>
                </tr>
              </thead>
              <tbody>
                {dailyRows.map((r, i) => {
                  const u = r.usage;
                  const tokens = usageTokenTotal(u);
                  return (
                    <tr key={`${r.date}/${r.backend}/${r.model}/${r.pricingTier || ''}/${i}`}>
                      <td className="u-mono">{r.date}</td>
                      <td>{r.backend}</td>
                      <td className="u-mono">{r.model}</td>
                      <td className="u-mono">{r.pricingTier || '—'}</td>
                      <td className="r">{fmtNum(tokens)}</td>
                      <td className="r">{isUsageCostUnavailable(u, r.backend) ? 'n/a' : usageReportedCost(u) > 0 ? fmtCost(usageReportedCost(u)) : '—'}</td>
                      <td className="r">{isUsageCostUnavailable(u, r.backend) ? 'n/a' : fmtEstimatedCostCell(usageEstimatedCost(u))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="pane-block usage-pricing-pane">
        <div className="pane-block-head">
          <span>Pricing</span>
          <span className="spacer"/>
          <span className="u-dim u-mono" style={{fontSize:10.5}}>{builtinPricing.length} defaults</span>
        </div>
        <div className="usage-table-scroll">
          <table className="tbl usage-pricing-table">
              <thead>
                <tr>
                  <th>ID</th><th>Provider</th><th>Model</th><th>Tier</th><th>Unit</th>
                  <th className="r">Input</th><th className="r">Cached</th><th className="r">Cache W</th><th className="r">Output</th><th className="r">Credit</th><th/>
                </tr>
              </thead>
              <tbody>
              {pricingDraft.length === 0 ? (
                <tr><td colSpan={11} className="u-dim">No user overrides</td></tr>
              ) : pricingDraft.map((row, index) => {
                const rates = row.ratesPerMillion || {};
                return (
                  <tr key={`${row.id || 'override'}-${index}`}>
                    <td><input className="inp u-mono usage-price-id" value={row.id || ''} onChange={e => updatePricingDraft(index, { id: e.target.value })}/></td>
                    <td>
                      <select className="sel usage-price-select" value={row.provider || 'openai'} onChange={e => updatePricingDraft(index, { provider: e.target.value })}>
                        <option value="openai">OpenAI</option>
                        <option value="anthropic">Anthropic</option>
                        <option value="kiro">Kiro</option>
                      </select>
                    </td>
                    <td><input className="inp u-mono usage-price-model" value={row.modelPattern || ''} onChange={e => updatePricingDraft(index, { modelPattern: e.target.value })}/></td>
                    <td><input className="inp u-mono usage-price-model" value={row.pricingTier || ''} placeholder="standard" onChange={e => updatePricingDraft(index, { pricingTier: e.target.value })}/></td>
                    <td>
                      <select className="sel usage-price-select" value={row.unit || 'tokens'} onChange={e => updatePricingDraft(index, { unit: e.target.value })}>
                        <option value="tokens">Tokens</option>
                        <option value="credits">Credits</option>
                      </select>
                    </td>
                    {row.unit === 'credits' ? (
                      <>
                        <td className="r">—</td><td className="r">—</td><td className="r">—</td><td className="r">—</td>
                        <td><input className="inp usage-price-num" type="number" min="0" step="0.0001" value={row.usdPerCredit ?? 0} onChange={e => updatePricingDraft(index, { usdPerCredit: e.target.value })}/></td>
                      </>
                    ) : (
                      <>
                        <td><input className="inp usage-price-num" type="number" min="0" step="0.0001" value={rates.input ?? 0} onChange={e => updatePricingRate(index, 'input', e.target.value)}/></td>
                        <td><input className="inp usage-price-num" type="number" min="0" step="0.0001" value={rates.cachedInput ?? ''} onChange={e => updatePricingRate(index, 'cachedInput', e.target.value)}/></td>
                        <td><input className="inp usage-price-num" type="number" min="0" step="0.0001" value={rates.cacheWrite ?? ''} onChange={e => updatePricingRate(index, 'cacheWrite', e.target.value)}/></td>
                        <td><input className="inp usage-price-num" type="number" min="0" step="0.0001" value={rates.output ?? 0} onChange={e => updatePricingRate(index, 'output', e.target.value)}/></td>
                        <td className="r">—</td>
                      </>
                    )}
                    <td className="r"><button className="btn ghost" type="button" onClick={() => setPricingDraft(rows => rows.filter((_, i) => i !== index))}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="usage-pricing-actions">
          <button className="btn" type="button" onClick={() => setPricingDraft(rows => [...rows, blankPricingOverride()])}>Add override</button>
          <span className="spacer"/>
          <button className="btn ghost" type="button" disabled={savingPricing} onClick={(e) => clearPricing(e.currentTarget)}>Reset overrides</button>
          <button className="btn primary" type="button" disabled={savingPricing} onClick={(e) => savePricing(e.currentTarget)}>{savingPricing ? 'Saving…' : 'Save pricing'}</button>
        </div>
      </div>

      <div className="settings-actions">
        <button className="btn ghost" onClick={(e) => onClear(e.currentTarget)}>Clear all usage data</button>
      </div>
    </div>
  );
}

/* ──────────────────── Server tab ──────────────────── */

function ServerTab(){
  const dialog = useDialog();
  const [restarting, setRestarting] = React.useState(false);
  const [status, setStatus] = React.useState(null);
  const [overlay, setOverlay] = React.useState(false);

  async function onRestart(anchor){
    const ok = await dialog.confirm({
      anchor, destructive: true,
      title: 'Restart the server?',
      body: 'pm2 will gracefully restart the process. Any active streams will be aborted.',
      confirmLabel: 'Restart',
    });
    if (!ok) return;
    setRestarting(true);
    setStatus('Requesting restart…');
    try {
      const res = await AgentApi.settings.restartServer();
      if (res && res.success === true) {
        setStatus('Restart launched. Reconnecting…');
        setTimeout(() => setOverlay(true), 500);
        setTimeout(() => window.location.reload(), 6000);
      } else {
        setStatus((res && res.message) || 'Restart blocked (active stream in progress).');
        setRestarting(false);
      }
    } catch (err) {
      /* The restart script sleeps briefly before killing pm2 so the fetch
         usually resolves cleanly, but if timing races and the process dies
         first a "Failed to fetch" TypeError is the expected outcome —
         treat it as success and reload. */
      if (err && (err.message === 'Failed to fetch' || err.name === 'TypeError')) {
        setOverlay(true);
        setTimeout(() => window.location.reload(), 5000);
        return;
      }
      const msg = err && err.status === 409
        ? 'Restart blocked: an active stream is in progress. Stop or wait for it, then try again.'
        : (err.message || String(err));
      setStatus('Failed: ' + msg);
      setRestarting(false);
    }
  }

  return (
    <div className="settings-form settings-form-wide">
      <p className="settings-desc u-dim">
        Restart the Agent Cockpit server process under pm2. Useful after upgrading or
        editing config files. Active conversation streams will be aborted.
      </p>
      <div className="settings-actions">
        <button className="btn" disabled={restarting} onClick={(e) => onRestart(e.currentTarget)}>
          {restarting ? 'Restarting…' : 'Restart server'}
        </button>
      </div>
      {status ? <div className="settings-status-line u-dim">{status}</div> : null}
      {overlay ? (
        <div className="restart-overlay" role="status" aria-live="polite">
          <div className="restart-dialog">
            <div className="restart-title">Restarting server…</div>
            <div className="restart-sub">The page will reload automatically.</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
