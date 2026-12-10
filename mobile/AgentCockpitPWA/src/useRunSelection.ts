import { useEffect, useMemo, useState, type RefObject } from 'react';
import { hasRequiredCliProfileConfig, isCliProfileAutomaticDefaultEligible, isCliProfileRuntimeImplemented } from '../../../src/contracts/cliProfiles';
import {
  backendIdForProfile,
  chooseResetProfileRepair,
  goalCapabilityForBackend,
  isClaudeBackend,
  reconcileEffort,
} from './appModel';
import type { AgentCockpitAPI } from './api';
import type {
  BackendMetadata,
  ClaudeCodeMode,
  Conversation,
  EffortLevel,
  ServiceTier,
  Settings,
} from './types';

type UseRunSelectionOptions = {
  activeConversation: Conversation | null;
  backends: BackendMetadata[];
  clientRef: RefObject<AgentCockpitAPI>;
  settings: Settings | null;
  onError: (error: unknown) => void;
};

export function resolveRunResetSelection<T extends { id: string; harness: string; protocol?: string; disabled?: boolean }>(
  profiles: T[],
  conversation: Pick<Conversation, 'cliProfileId' | 'backend'>,
  selectedCliProfileId?: string,
): { profile: T | null; error: string | null } {
  const availableProfiles = profiles.filter(profile => profile.disabled !== true && isCliProfileRuntimeImplemented(profile) && hasRequiredCliProfileConfig(profile));
  const storedProfile = profiles.find(profile => profile.id === conversation.cliProfileId);
  const storedProfileMissing = !!conversation.cliProfileId
    && !availableProfiles.some(profile => profile.id === conversation.cliProfileId);
  if (storedProfileMissing
    || (!conversation.cliProfileId && conversation.backend === 'antigravity')
    || !isCliProfileRuntimeImplemented(storedProfile || { harness: conversation.backend })) {
    const replacement = conversation.cliProfileId
      ? chooseResetProfileRepair(availableProfiles, conversation, selectedCliProfileId)
      : availableProfiles.find(profile => profile.id === selectedCliProfileId);
    return replacement ? { profile: replacement, error: null } : {
      profile: null,
      error: 'Choose a replacement CLI profile in Run Settings before resetting this conversation.',
    };
  }
  return { profile: null, error: null };
}

export function useRunSelection(options: UseRunSelectionOptions) {
  const [profileMetadata, setProfileMetadata] = useState<Record<string, BackendMetadata>>({});
  const [selectedCliProfileId, setSelectedCliProfileId] = useState<string | undefined>();
  const [selectedBackend, setSelectedBackend] = useState<string | undefined>();
  const [selectedModel, setSelectedModel] = useState<string | undefined>();
  const [selectedEffort, setSelectedEffort] = useState<EffortLevel | undefined>();
  const [selectedClaudeCodeMode, setSelectedClaudeCodeMode] = useState<ClaudeCodeMode | 'default' | undefined>();
  const [selectedServiceTier, setSelectedServiceTier] = useState<ServiceTier | 'default' | undefined>();

  const enabledProfiles = useMemo(() => (options.settings?.cliProfiles || []).filter((profile) => profile.disabled !== true), [options.settings]);
  const availableProfiles = useMemo(() => enabledProfiles.filter(profile => isCliProfileRuntimeImplemented(profile) && hasRequiredCliProfileConfig(profile)), [enabledProfiles]);
  const selectedProfile = useMemo(
    () => options.settings?.cliProfiles?.find((profile) => profile.id === selectedCliProfileId),
    [options.settings, selectedCliProfileId],
  );
  const runtimeImplemented = isCliProfileRuntimeImplemented(selectedProfile || { harness: selectedBackend })
    && !selectedProfile?.disabled && !(selectedCliProfileId && !selectedProfile)
    && !(selectedProfile?.harness === 'antigravity' && !hasRequiredCliProfileConfig(selectedProfile));
  const selectedCatalogModel = selectedProfile?.harness === 'antigravity' ? selectedModel : undefined;
  const selectedProfileKey = JSON.stringify(selectedProfile?.harness === 'antigravity'
    ? { profile: selectedProfile, model: selectedCatalogModel ?? null }
    : selectedProfile || { id: selectedCliProfileId });
  const storedProfile = options.settings?.cliProfiles?.find(profile => profile.id === options.activeConversation?.cliProfileId);
  const storedProfileUnavailable = !isCliProfileRuntimeImplemented(storedProfile || { harness: options.activeConversation?.backend })
    || !!storedProfile?.disabled || (!!options.activeConversation?.cliProfileId && !storedProfile)
    || (storedProfile?.harness === 'antigravity' && !hasRequiredCliProfileConfig(storedProfile))
    || (!options.activeConversation?.cliProfileId && options.activeConversation?.backend === 'antigravity');
  const profileSelectionLocked = (options.activeConversation?.messages.length || 0) > 0 && !storedProfileUnavailable;
  const selectedProfileBackendID = selectedProfile ? backendIdForProfile(selectedProfile) : undefined;
  const selectedBackendMetadata = useMemo(() => {
    if (!runtimeImplemented) return undefined;
    if (selectedProfile) {
      const profileBackendID = profileSelectionLocked && selectedProfile.harness !== 'antigravity' ? selectedBackend : selectedProfileBackendID;
      const providerMetadata = options.backends.find((backend) => backend.id === profileBackendID);
      const selectedProfileMetadata = profileMetadata[selectedProfileKey];
      if (providerMetadata && selectedProfileMetadata && providerMetadata.id !== selectedProfileMetadata.id) {
        return {
          ...providerMetadata,
          models: selectedProfileMetadata.models || providerMetadata.models,
        };
      }
      return selectedProfileMetadata || (selectedProfile.harness === 'antigravity' ? undefined : providerMetadata);
    }
    if (selectedCliProfileId && profileMetadata[selectedProfileKey]) {
      return profileMetadata[selectedProfileKey];
    }
    return selectedBackend === 'antigravity' ? undefined : options.backends.find((backend) => backend.id === selectedBackend);
  }, [options.backends, profileMetadata, profileSelectionLocked, selectedBackend, selectedCliProfileId, selectedProfileKey, selectedProfile, selectedProfileBackendID, runtimeImplemented]);
  const selectedModelMetadata = useMemo(
    () => selectedBackendMetadata?.models?.find((model) => selectedModel
      ? model.id === selectedModel : selectedProfile?.harness === 'antigravity' && model.default),
    [selectedBackendMetadata, selectedModel, selectedProfile?.harness],
  );
  const supportedEfforts = useMemo(() => selectedModelMetadata?.supportedEffortLevels || [], [selectedModelMetadata]);
  const selectedBackendID = selectedProfile
    ? (profileSelectionLocked && selectedProfile.harness !== 'antigravity' ? selectedBackend : selectedProfileBackendID)
    : selectedBackendMetadata?.id || selectedBackend;
  const selectedGoalCapability = useMemo(
    () => runtimeImplemented && selectedBackendID !== 'antigravity' ? goalCapabilityForBackend(options.backends, selectedBackendID, selectedBackendMetadata) : goalCapabilityForBackend([]),
    [options.backends, selectedBackendID, selectedBackendMetadata, runtimeImplemented],
  );
  const goalCapable = selectedGoalCapability.set === true;
  const serviceTierEnabled = runtimeImplemented && selectedBackendID === 'codex';
  const claudeCodeModeEnabled = runtimeImplemented && isClaudeBackend(selectedBackendID) && supportedEfforts.includes('xhigh');
  const claudeCodeModeForRequest: ClaudeCodeMode | null | undefined = claudeCodeModeEnabled
    ? selectedClaudeCodeMode === 'ultracode'
      ? 'ultracode'
      : selectedClaudeCodeMode === 'default'
        ? null
        : undefined
    : undefined;
  const claudeCodeModeForSelection: ClaudeCodeMode | null | undefined = claudeCodeModeEnabled
    ? selectedClaudeCodeMode === 'ultracode'
      ? 'ultracode'
      : selectedClaudeCodeMode === 'default'
        ? null
        : undefined
    : undefined;

  useEffect(() => {
    if (runtimeImplemented && !profileSelectionLocked && selectedProfileBackendID && selectedBackend !== selectedProfileBackendID) {
      setSelectedBackend(selectedProfileBackendID);
    }
  }, [profileSelectionLocked, selectedBackend, selectedProfileBackendID, runtimeImplemented]);

  useEffect(() => {
    if (runtimeImplemented && !claudeCodeModeEnabled && selectedClaudeCodeMode) {
      setSelectedClaudeCodeMode(undefined);
    }
  }, [claudeCodeModeEnabled, selectedClaudeCodeMode, runtimeImplemented]);

  useEffect(() => {
    if (!selectedCliProfileId || !runtimeImplemented) return;
    let cancelled = false;
    let requestGeneration = 0;
    const load = async () => {
      const generation = ++requestGeneration;
      try {
        const metadata = await (selectedCatalogModel === undefined
          ? options.clientRef.current.getCliProfileMetadata(selectedCliProfileId)
          : options.clientRef.current.getCliProfileMetadata(selectedCliProfileId, selectedCatalogModel));
        if (!cancelled && generation === requestGeneration && metadata.id === selectedProfileBackendID) {
          setProfileMetadata(current => ({ ...current, [selectedProfileKey]: metadata }));
        }
      } catch (error) {
        if (cancelled || generation !== requestGeneration) return;
        if (selectedCatalogModel !== undefined) {
          try {
            const baseline = await options.clientRef.current.getCliProfileMetadata(selectedCliProfileId);
            if (!cancelled && generation === requestGeneration && baseline.id === selectedProfileBackendID) {
              // Baseline recovery offers replacement models, never effort from an unqueried model.
              const models = baseline.models?.map(({ supportedEffortLevels: _supportedEffortLevels, ...model }) => model);
              setProfileMetadata(current => ({ ...current, [selectedProfileKey]: { ...baseline, models } }));
            }
          } catch { /* Keep the selected-model failure as the error for this discovery owner. */ }
        }
        if (!cancelled && generation === requestGeneration) options.onError(error);
      }
    };
    void load();
    const refresh = selectedProfile?.harness === 'copilot';
    const refreshCatalog = () => { void load(); };
    const timer = refresh ? setInterval(refreshCatalog, 60_000) : null;
    if (refresh) window.addEventListener('focus', refreshCatalog);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (refresh) window.removeEventListener('focus', refreshCatalog);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Load on profile selection and refresh Copilot's expiring account catalog; exclude changing render callbacks to avoid repeated requests.
  }, [selectedCliProfileId, selectedProfileKey, selectedCatalogModel, selectedProfileBackendID, selectedProfile?.harness, runtimeImplemented]);

  useEffect(() => {
    if (!runtimeImplemented || selectedBackendID === 'antigravity') return;
    setSelectedEffort((current) => selectedBackendID === 'cortex-code' && (!supportedEfforts.length || (current && !supportedEfforts.includes(current)))
      ? current : reconcileEffort(current, supportedEfforts));
  }, [supportedEfforts, selectedBackendID, runtimeImplemented]);

  function hydrateSelectionDefaults(loadedSettings: Settings) {
    const profiles = loadedSettings.cliProfiles || [];
    const profileID = loadedSettings.defaultCliProfileId;
    const profile = profiles.find((item) => item.id === profileID);
    const backendID = loadedSettings.defaultBackend;
    setSelectedCliProfileId(profileID);
    setSelectedBackend(backendIdForProfile(profile) || backendID);
    setSelectedModel(loadedSettings.defaultModel);
    setSelectedEffort(loadedSettings.defaultEffort);
    setSelectedClaudeCodeMode(undefined);
    setSelectedServiceTier(loadedSettings.defaultBackend === 'codex' ? loadedSettings.defaultServiceTier : undefined);
  }

  function hydrateSelectionFromConversation(conversation: Conversation) {
    const defaultProfile = options.settings?.cliProfiles?.find(profile => profile.id === options.settings?.defaultCliProfileId);
    const conversationProfile = options.settings?.cliProfiles?.find(profile => profile.id === conversation.cliProfileId);
    const antigravitySelection = (conversationProfile?.harness || conversation.backend) === 'antigravity';
    setSelectedCliProfileId(conversation.cliProfileId || (isCliProfileAutomaticDefaultEligible({ harness: conversation.backend })
      && isCliProfileAutomaticDefaultEligible(defaultProfile || { harness: options.settings?.defaultBackend })
      ? options.settings?.defaultCliProfileId : undefined));
    setSelectedBackend(conversation.backend || options.settings?.defaultBackend);
    setSelectedModel(antigravitySelection ? conversation.model : conversation.model || options.settings?.defaultModel);
    setSelectedEffort(antigravitySelection ? conversation.effort : conversation.effort || options.settings?.defaultEffort);
    setSelectedClaudeCodeMode(conversation.claudeCodeMode || undefined);
    setSelectedServiceTier(conversation.backend === 'codex' ? (conversation.serviceTier || 'default') : undefined);
  }

  function chooseProfile(profileID: string) {
    if (profileSelectionLocked) {
      return;
    }
    const profile = availableProfiles.find((item) => item.id === profileID);
    if (!profile) return;
    setSelectedCliProfileId(profileID);
    setSelectedBackend(backendIdForProfile(profile));
    setSelectedModel(undefined);
    setSelectedEffort(undefined);
    setSelectedClaudeCodeMode(undefined);
    setSelectedServiceTier(profile?.harness === 'codex' ? (selectedServiceTier || options.settings?.defaultServiceTier) : undefined);
  }

  function getProfileMetadata(profileId?: string, model?: string): BackendMetadata | undefined {
    if (!profileId) return undefined;
    if (profileMetadata[profileId]) return profileMetadata[profileId];
    const matched = options.settings?.cliProfiles?.find((item) => item.id === profileId);
    const key = JSON.stringify(matched?.harness === 'antigravity'
      ? { profile: matched, model: model ?? null }
      : matched || { id: profileId });
    return profileMetadata[key];
  }

  return {
    availableProfiles,
    selectedProfile,
    runtimeImplemented,
    profileSelectionLocked,
    profileMetadata,
    getProfileMetadata,
    selectedCliProfileId,
    selectedBackend,
    selectedModel,
    selectedEffort,
    selectedClaudeCodeMode,
    selectedServiceTier,
    selectedBackendMetadata,
    selectedModelMetadata,
    supportedEfforts,
    selectedBackendID,
    selectedGoalCapability,
    goalCapable,
    serviceTierEnabled,
    claudeCodeModeEnabled,
    claudeCodeModeForRequest,
    claudeCodeModeForSelection,
    setSelectedModel,
    setSelectedEffort,
    setSelectedClaudeCodeMode,
    setSelectedServiceTier,
    hydrateSelectionDefaults,
    hydrateSelectionFromConversation,
    chooseProfile,
  };
}
