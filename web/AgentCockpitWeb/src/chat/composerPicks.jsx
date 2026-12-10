import React from 'react';
import { ANTIGRAVITY_UNAVAILABLE_REASON, hasRequiredCliProfileConfig, isCliProfileAutomaticDefaultEligible, isCliProfileRuntimeImplemented } from '../../../../src/contracts/cliProfiles';
import { useProfileBackends } from '../useProfileBackends.js';
import { StreamStore } from '../streamStore.js';
import { Ico } from '../icons.jsx';
import { BackendInlineIcon, modelDisplayLabel } from '../shellState.jsx';
import { backendIdForProfile, cliHarnessForBackend, isClaudeBackend } from './chatHelpers.js';

/* Cascading pickers below the composer: Profile → Model → Effort → Speed.
   Values flush to the server with the next /message POST (see StreamStore.send).
   Each chip wraps a transparent native <select> so we get native dropdown
   UX, keyboard/a11y for free, and the chip's styled shell. */
export default function ComposerPicks({ convId, backends, cliProfiles, onProfileMetadata, composerCliProfileId, composerBackend, composerModel, composerEffort, composerClaudeCodeMode, composerServiceTier, profileLocked, disabled }){
  const activeProfiles = (cliProfiles || []).filter(p => p && (p.id === composerCliProfileId
    || (isCliProfileRuntimeImplemented(p) && !p.disabled && hasRequiredCliProfileConfig(p))));
  const exactProfile = activeProfiles.find(p => p.id === composerCliProfileId) || null;
  const invalidAntigravityProfile = exactProfile?.harness === 'antigravity' && !hasRequiredCliProfileConfig(exactProfile);
  const canRepairMissingProfile = profileLocked && !!composerCliProfileId && (!exactProfile || exactProfile.disabled || invalidAntigravityProfile);
  const canChangeProfile = !profileLocked || canRepairMissingProfile;
  const canInferProfile = canChangeProfile && !composerCliProfileId
    && isCliProfileAutomaticDefaultEligible({ harness: composerBackend });
  const inferredProfiles = activeProfiles.filter(isCliProfileAutomaticDefaultEligible);
  const selectedProfile = exactProfile
    || (canInferProfile && composerBackend ? inferredProfiles.find(p => p.harness === cliHarnessForBackend(composerBackend)) : null)
    || (canInferProfile && inferredProfiles.length === 1 ? inferredProfiles[0] : null)
    || null;
  const selectedProfileId = selectedProfile ? selectedProfile.id : null;
  const baselineProfileKey = JSON.stringify([selectedProfile, null]);
  const catalogModel = selectedProfile?.harness === 'antigravity' ? composerModel : undefined;
  const selectedProfileKey = JSON.stringify([selectedProfile, catalogModel || null]);
  const effectiveBackendId = selectedProfile
    ? backendIdForProfile(selectedProfile)
    : composerBackend;
  const runtimeImplemented = isCliProfileRuntimeImplemented(selectedProfile || { harness: effectiveBackendId })
    && !selectedProfile?.disabled && !invalidAntigravityProfile && !(composerCliProfileId && !exactProfile);
  const [catalogs, loadProfileBackend] = useProfileBackends();
  const discoveredBackend = runtimeImplemented ? catalogs[baselineProfileKey] : null;
  const profileBackend = effectiveBackendId === 'antigravity' && discoveredBackend?.id !== effectiveBackendId ? null : discoveredBackend;
  const effortBackend = catalogModel ? catalogs[selectedProfileKey] : profileBackend;
  React.useEffect(() => {
    if (!selectedProfileId || !runtimeImplemented) return;
    loadProfileBackend(selectedProfileId, baselineProfileKey);
    if (catalogModel) loadProfileBackend(selectedProfileId, selectedProfileKey, false, catalogModel);
    if (selectedProfile?.harness !== 'copilot') return;
    const refresh = () => loadProfileBackend(selectedProfileId, selectedProfileKey, true);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [selectedProfileId, baselineProfileKey, selectedProfileKey, catalogModel, selectedProfile?.harness, runtimeImplemented, loadProfileBackend]);
  React.useEffect(() => {
    onProfileMetadata?.({ profileId: selectedProfileId, backend: profileBackend || null });
  }, [selectedProfileId, profileBackend, onProfileMetadata]);
  React.useEffect(() => {
    if (!runtimeImplemented || !canChangeProfile || !selectedProfileId || !effectiveBackendId) return;
    if (composerCliProfileId !== selectedProfileId || composerBackend !== effectiveBackendId) {
      StreamStore.setComposerCliProfile(convId, selectedProfileId, effectiveBackendId);
    }
  }, [convId, canChangeProfile, selectedProfileId, effectiveBackendId, composerCliProfileId, composerBackend, runtimeImplemented]);

  const profileMetadataPending = runtimeImplemented && !!selectedProfileId && !Object.hasOwn(catalogs, baselineProfileKey);
  const effortMetadataPending = !!catalogModel && !Object.hasOwn(catalogs, selectedProfileKey);
  const backend = !runtimeImplemented ? null : (!profileMetadataPending && selectedProfile && profileBackend && profileBackend.id === effectiveBackendId)
    ? profileBackend
    : (effectiveBackendId === 'antigravity' ? null : (backends.find(b => b.id === effectiveBackendId) || null));
  const backendModels = (backend && Array.isArray(backend.models)) ? backend.models : [];
  const nativeCatalog = effectiveBackendId === 'cortex-code' || effectiveBackendId === 'antigravity';
  const nativeCatalogUnavailable = nativeCatalog && (profileMetadataPending || !backendModels.length);
  const modelFromCatalog = backendModels.find(m => m.id === composerModel) || null;
  const fallbackModel = profileMetadataPending
    ? null
    : (backendModels.find(m => m.default) || backendModels[0] || null);
  const unavailableModel = effectiveBackendId === 'copilot' && !profileMetadataPending && composerModel && !modelFromCatalog;
  const retainModel = !runtimeImplemented || profileMetadataPending || nativeCatalog || unavailableModel;
  const pendingModel = retainModel && composerModel
    ? { id: composerModel, label: composerModel + (unavailableModel ? ' (unavailable)' : '') }
    : null;
  const model = modelFromCatalog
    || pendingModel
    || fallbackModel
    || null;
  const modelOptions = !modelFromCatalog && pendingModel
    ? [{ value: pendingModel.id, label: runtimeImplemented ? modelDisplayLabel(pendingModel) : pendingModel.id, disabled: true }]
    : backendModels.map(m => ({ value: m.id, label: modelDisplayLabel(m) + costTierDot(m.costTier) }));
  if (!profileMetadataPending && pendingModel && !modelFromCatalog) modelOptions.push(...backendModels.map(m => ({ value: m.id, label: modelDisplayLabel(m) })));
  const backendId = backend ? backend.id : null;
  const modelId = model ? model.id : null;
  const effortModel = effectiveBackendId === 'antigravity'
    ? (effortBackend?.id === effectiveBackendId ? effortBackend.models?.find(m => m.id === modelId) : null)
    : model;
  const effortLevels = (effortModel && Array.isArray(effortModel.supportedEffortLevels)) ? effortModel.supportedEffortLevels : [];
  const nativeEffortUnavailable = nativeCatalog && (nativeCatalogUnavailable || !modelFromCatalog || effortMetadataPending || !effortModel);
  const savedEffort = (!runtimeImplemented || nativeCatalog) && composerEffort && !effortLevels.includes(composerEffort);
  const effort = effectiveBackendId === 'antigravity' || savedEffort || effortLevels.includes(composerEffort)
    ? composerEffort
    : (effortLevels.includes('high') ? 'high' : (effortLevels[0] || null));
  const claudeCodeModeSupported = isClaudeBackend(effectiveBackendId) && effortLevels.includes('xhigh');
  const claudeCodeMode = composerClaudeCodeMode === 'ultracode' ? 'ultracode' : 'default';
  const serviceTier = composerServiceTier === 'fast' ? 'fast' : 'default';

  /* If picker state drifted out of the backend's catalog (e.g. backend change
      invalidated the chosen model), push the reconciled value back down so
     the next send uses a valid pair. */
  React.useEffect(() => {
    if (!runtimeImplemented || profileMetadataPending || nativeCatalogUnavailable) return;
    if (backendId && modelId && composerModel !== modelId) {
      StreamStore.setComposerModel(convId, modelId);
    }
  }, [convId, backendId, modelId, composerModel, profileMetadataPending, nativeCatalogUnavailable, runtimeImplemented]);
  React.useEffect(() => {
    if (effectiveBackendId === 'antigravity' || !runtimeImplemented || profileMetadataPending || nativeEffortUnavailable || savedEffort) return;
    if (effort !== composerEffort) {
      StreamStore.setComposerEffort(convId, effort);
    }
  }, [convId, effort, composerEffort, profileMetadataPending, nativeEffortUnavailable, savedEffort, runtimeImplemented, effectiveBackendId]);
  React.useEffect(() => {
    if (!runtimeImplemented || profileMetadataPending) return;
    if (!claudeCodeModeSupported && composerClaudeCodeMode) {
      StreamStore.setComposerClaudeCodeMode(convId, null);
    }
  }, [convId, claudeCodeModeSupported, composerClaudeCodeMode, profileMetadataPending, runtimeImplemented]);

  if (backends.length === 0 && runtimeImplemented && !activeProfiles.length && !composerModel) return <span className="picks"/>;

  return (
    <span className="picks">
      {!runtimeImplemented ? <span role="status" className="u-dim">{selectedProfile?.disabled ? 'Saved CLI profile is disabled. Choose an enabled replacement.' : composerCliProfileId && !exactProfile ? 'Saved CLI profile is missing. Choose a replacement.' : invalidAntigravityProfile ? 'Saved Antigravity profile requires shared terminal login. Update it in Settings or choose a replacement.' : ANTIGRAVITY_UNAVAILABLE_REASON}</span> : null}
      {effectiveBackendId === 'cortex-code' && (profileMetadataPending || !backendModels.length) ? <span role="status" className="u-dim">{profileMetadataPending ? 'Loading CoCo models…' : 'CoCo models unavailable. Save the connection and check Cortex login in Settings.'}</span> : null}
      {runtimeImplemented && effectiveBackendId === 'antigravity' && nativeCatalogUnavailable ? <span role="status" className="u-dim">{profileMetadataPending ? 'Loading Antigravity models...' : 'Antigravity models unavailable. Check login in Settings. Runtime availability is verified on the server.'}</span> : null}
      {activeProfiles.length > 0 ? (
        <PickChip
          label="Profile"
          value={selectedProfile ? selectedProfile.name + (runtimeImplemented ? '' : ' (unavailable)') : 'Select profile'}
          disabled={disabled || !canChangeProfile}
          options={[
            ...(!selectedProfile ? [{ value: '', label: 'Select profile', disabled: true }] : []),
            ...activeProfiles.map(p => ({ value: p.id, label: p.name + (p.disabled || !isCliProfileRuntimeImplemented(p) ? ' (unavailable)' : ''), disabled: p.disabled || !isCliProfileRuntimeImplemented(p) || !hasRequiredCliProfileConfig(p) })),
          ]}
          currentValue={selectedProfile ? selectedProfile.id : ''}
          icon={selectedProfile ? <BackendInlineIcon backends={backends} backendId={effectiveBackendId}/> : null}
          onChange={v => {
            const profile = activeProfiles.find(p => p.id === v);
            if (profile && !profile.disabled && isCliProfileRuntimeImplemented(profile) && hasRequiredCliProfileConfig(profile)) {
              const nextBackend = backendIdForProfile(profile);
              StreamStore.setComposerCliProfile(convId, profile.id, nextBackend);
            }
          }}
          title={canRepairMissingProfile ? 'Select replacement CLI profile' : (profileLocked ? 'CLI profile locked for this session' : 'CLI Profile')}
        />
      ) : (
        <PickChip
          label="Backend"
          value={backend ? backend.label : (composerBackend || '—')}
          disabled={disabled || profileLocked || !runtimeImplemented}
          options={backends.map(b => ({ value: b.id, label: b.label }))}
          currentValue={backend ? backend.id : ''}
          icon={backend ? <BackendInlineIcon backends={backends} backendId={backend.id}/> : null}
          onChange={v => StreamStore.setComposerBackend(convId, v)}
          title={profileLocked ? 'Backend locked for this session' : 'Backend'}
        />
      )}
      {modelOptions.length > 0 ? (
        <PickChip
          label="Model"
          value={!runtimeImplemented ? composerModel : (model ? modelDisplayLabel(model) : (composerModel ? modelDisplayLabel(composerModel) : '—'))}
          disabled={disabled || !runtimeImplemented || (profileMetadataPending && !modelFromCatalog)}
          options={modelOptions}
          currentValue={model ? model.id : ''}
          onChange={v => StreamStore.setComposerModel(convId, v)}
          title="Model"
        />
      ) : null}
      {backend?.modelCatalog?.source === 'fallback' ? <span className="meta" title={backend.modelCatalog.reason}>Fallback models</span> : null}
      {effortLevels.length > 0 || savedEffort ? (
        <PickChip
          label="Effort"
          value={effort || (effectiveBackendId === 'antigravity' ? 'Runtime default' : '—')}
          disabled={disabled || !runtimeImplemented || nativeEffortUnavailable}
          options={[
            ...(effectiveBackendId === 'antigravity' ? [{ value: '', label: 'Runtime default' }] : []),
            ...(savedEffort ? [{ value: composerEffort, label: composerEffort + ' (saved)', disabled: true }] : []),
            ...effortLevels.map(lv => ({ value: lv, label: lv[0].toUpperCase() + lv.slice(1) })),
          ]}
          currentValue={effort || ''}
          onChange={v => StreamStore.setComposerEffort(convId, v)}
          title="Adaptive reasoning effort"
        />
      ) : null}
      {nativeCatalog && !nativeCatalogUnavailable && composerModel && !modelFromCatalog ? <span className="u-dim">Choose a current model to change effort.</span> : null}
      {claudeCodeModeSupported ? (
        <PickChip
          label="Mode"
          value={claudeCodeMode === 'ultracode' ? 'Ultracode' : 'Default'}
          disabled={disabled}
          options={[
            { value: 'default', label: 'Default' },
            { value: 'ultracode', label: 'Ultracode' },
          ]}
          currentValue={claudeCodeMode}
          onChange={v => StreamStore.setComposerClaudeCodeMode(convId, v)}
          title="Claude Code mode"
        />
      ) : null}
      {effectiveBackendId === 'codex' ? (
        <PickChip
          label="Speed"
          value={serviceTier === 'fast' ? 'Fast' : 'Default'}
          disabled={disabled}
          options={[
            { value: 'default', label: 'Default' },
            { value: 'fast', label: 'Fast' },
          ]}
          currentValue={serviceTier}
          onChange={v => StreamStore.setComposerServiceTier(convId, v)}
          title="Codex service tier"
        />
      ) : null}
    </span>
  );
}

function costTierDot(tier){
  if (tier === 'high') return ' \u25cf';  // ●
  if (tier === 'low')  return ' \u25cb';  // ○
  return '';
}

function PickChip({ label, value, options, currentValue, onChange, disabled, title, icon }){
  const accessibleLabel = title || label;
  return (
    <span className="pick" title={accessibleLabel} aria-disabled={disabled ? 'true' : 'false'}>
      {icon ? <span className="pick-icon">{icon}</span> : null}
      <b>{value}</b>
      <span className="chev">{Ico.chevD(10)}</span>
      <select
        className="pick-select"
        value={currentValue}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        aria-label={accessibleLabel}
      >
        {options.map(o => (
          <option key={o.value} value={o.value} disabled={!!o.disabled}>{o.label}</option>
        ))}
      </select>
    </span>
  );
}
