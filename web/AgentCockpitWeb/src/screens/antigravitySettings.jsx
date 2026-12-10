import React from 'react';
import { profileModelCatalogKey, defaultEffortFor, defaultModelId, modelDisplayLabel } from '../profileCatalog.js';
import { cliProfileAuthStateLabel } from './cliProfileAuthState.js';
import { useCliProfileActionState } from './useCliProfileActionState.js';

const READINESS_GUIDANCE = {
  verified: 'A fresh login check succeeded. Select this profile explicitly; it is not an automatic default.',
  'executable-missing': 'Antigravity was not found. Install it manually on this server or correct the Command override.',
  'runtime-unsupported': 'This Antigravity runtime is not supported. Local support requires a standalone macOS arm64 binary.',
  'profile-unsupported': 'Use a self-configured profile with shared terminal login. Account isolation is not supported.',
  'helper-unavailable': 'The packaged process helper is unavailable. Repair the Agent Cockpit installation before checking again.',
  'authentication-required': 'Antigravity requires login. Sign in with Antigravity in a terminal on this server, then use Check login.',
  'configuration-unavailable': 'Native configuration or model catalog is unavailable. This does not prove you are signed out.',
  'request-failed': 'The native request failed. Login status is unknown; check the server runtime and try again explicitly.',
  'verification-failed': 'The fresh response did not verify login. Login status is unknown; try Check login again explicitly.',
  cancelled: 'The check was cancelled. Login status is unknown; start a new check explicitly.',
  'cleanup-failed': 'Native cleanup could not be verified. New work is blocked; login status is unknown. Restart the server before another check.',
};

/** Load the baseline catalog separately from each selected model's effort options. */
export function useSettingsModelCatalog(profile, model, load, enabled = true, baseline = true){
  const id = profile?.id;
  const harness = profile?.harness;
  const disabled = profile?.disabled;
  React.useEffect(() => {
    if (!enabled || !id || disabled || !load) return;
    if (baseline) load(id);
    if (harness === 'antigravity' && model) load(id, profileModelCatalogKey(id, model), false, model);
  }, [id, harness, disabled, model, load, enabled, baseline]);
}

export function settingsModelId(profile, saved, models){
  return saved || (profile?.harness === 'antigravity' ? '' : defaultModelId(models)) || '';
}
export function settingsEffortValue(profile, saved, levels){
  return saved || (profile?.harness === 'antigravity' ? '' : defaultEffortFor(levels)) || '';
}
export function effortAfterModelChange(profile, saved, levels){
  return profile?.harness === 'antigravity' ? saved : defaultEffortFor(levels);
}
export function SettingsModelFallback({ profile, model, models }){
  if (!model && profile?.harness === 'antigravity') return <option value="">Select a model</option>;
  return model && !models.some(item => item.id === model)
    ? <option value={model} disabled>{model} (unavailable)</option> : null;
}
export function SettingsEffortControl({ profile, modelAvailable, value, levels, onChange, Seg }){
  const antigravity = profile?.harness === 'antigravity';
  const available = !antigravity || modelAvailable;
  return <>
    {value && ((!modelAvailable && !levels.length) || (antigravity && (!available || !levels.includes(value)))) ? <select value={value} disabled>
      <option value={value} disabled>{value} (saved, unavailable)</option>
    </select> : null}
    {available && levels.length ? <Seg value={value} onChange={onChange} options={levels.map(id => ({ id, label: id }))}/> : null}
    {antigravity && value ? <button type="button" className="btn" onClick={() => onChange(undefined)}>Runtime default</button> : null}
    {antigravity && !available ? <span className="settings-field-hint">Select an available model to choose effort.</span>
      : antigravity && !levels.length ? <span className="settings-field-hint">Effort options are unavailable for the selected model.</span>
      : antigravity && !value ? <span className="settings-field-hint">Effort is unset; the selected model's native default applies.</span> : null}
  </>;
}

export function AntigravitySettings({ profile, authState, authBusy, saving, onCheck, onSave, api, normalize }){
  const catalog = useCliProfileActionState([profile], normalize);
  const catalogState = catalog.state(profile);
  const catalogBusy = catalog.busy(profile);
  const result = authState?.result;
  const nativeReason = result?.antigravity?.reason;
  const reason = nativeReason === 'verified' && (result.status !== 'ok' || result.authenticated !== true)
    || nativeReason === 'authentication-required' && (result.status !== 'not-authenticated' || result.authenticated !== false)
    ? null : nativeReason;
  const guidance = READINESS_GUIDANCE[reason] || (result
    ? 'Login status could not be verified. Use Check login again explicitly.'
    : 'Runtime availability, model discovery and login verification are separate checks.');
  const models = catalogState?.backend?.models || [];
  async function discover(){
    const owner = catalog.begin(profile, { status: 'running' });
    if (!owner) return;
    try {
      if (await onSave(null) !== true) {
        catalog.set(owner, { status: 'cancelled', message: 'Catalog discovery not run: save Settings successfully first.' });
        return;
      }
      if (!catalog.current(owner)) return;
      const backend = await api.getCliProfileMetadata(profile.id);
      if (!catalog.current(owner)) return;
      catalog.set(owner, backend ? { status: 'ok', backend } : { status: 'error' });
    } catch {
      catalog.set(owner, { status: 'error' });
    } finally {
      catalog.finish(owner);
    }
  }
  return <div className="antigravity-settings" role="region" aria-label="Antigravity model catalog">
    <div className="cli-auth-actions" style={{ marginTop: 10 }}>
      <button type="button" className="btn" disabled={saving || authBusy || catalogBusy || profile.disabled} onClick={() => onCheck(profile)}>Check login</button>
      <button type="button" className="btn" disabled={saving || authBusy || catalogBusy || profile.disabled} onClick={discover}>
        {catalogBusy ? 'Discovering models...' : 'Discover models'}
      </button>
      <span className="cli-auth-status">{cliProfileAuthStateLabel(authState)}</span>
    </div>
    <div className="settings-field-hint" role="status">{guidance}</div>
    {authState?.error ? <pre className="cli-auth-log">Login check failed. Login status is unknown.</pre>
      : result ? <pre className="cli-auth-log">{[result.error, result.output].filter(Boolean).join('\n')}</pre> : null}
    {result?.modelListError ? <div className="settings-field-hint u-err">Model catalog: {result.modelListError}</div> : null}
    <div className="settings-field-hint">Discover models reads native configuration without inference; it does not verify login.</div>
    {catalogState?.message ? <div className="settings-field-hint">{catalogState.message}</div> : null}
    {catalogState?.status === 'error' ? <div className="settings-field-hint u-err">Model catalog unavailable. Check the runtime and retry discovery explicitly; login status is unchanged.</div> : null}
    {catalogState?.status === 'ok' ? <div className="settings-field-hint">
      {models.length ? <>{models.length} model{models.length === 1 ? '' : 's'} available: {models.map(modelDisplayLabel).join(', ')}.</> : 'No models were returned by the native catalog.'}
    </div> : null}
  </div>;
}
