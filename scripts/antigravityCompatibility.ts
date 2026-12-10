export const ANTIGRAVITY_COMPAT_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
export const ANTIGRAVITY_COMPAT_GROUPS = ['primitive', 'application', 'workflow', 'browser', 'platform'] as const;
export type AntigravityCompatGroup = typeof ANTIGRAVITY_COMPAT_GROUPS[number];

export interface AntigravityCompatProbeSpec {
  readonly id: string;
  readonly group: AntigravityCompatGroup;
  readonly script: string;
  readonly env: Readonly<Record<string, string>>;
  readonly prompts: number;
  readonly timeoutMs: number;
  readonly savedAuthResearch?: boolean;
  readonly requiresAssetsReady?: boolean;
  readonly reportKind: 'dir-report' | 'file-compat';
  readonly reportPrefix: string;
}

export const ANTIGRAVITY_PROBES: readonly AntigravityCompatProbeSpec[] = [
  { id: 'anonymous', group: 'primitive', script: 'probe-antigravity-native.ts', env: { ANTIGRAVITY_NATIVE_PROBE: '1' }, prompts: 0, timeoutMs: 420_000, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-native-' },
  { id: 'updater', group: 'primitive', script: 'probe-antigravity-updater.ts', env: { ANTIGRAVITY_UPDATER_PROBE: '1' }, prompts: 0, timeoutMs: 420_000, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-update-' },
  { id: 'updater-lifecycle', group: 'primitive', script: 'probe-antigravity-updater-lifecycle.ts', env: { ANTIGRAVITY_UPDATER_LIFECYCLE_PROBE: '1' }, prompts: 0, timeoutMs: 420_000, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-update-lifecycle-' },
  { id: 'auth', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_INFERENCE_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'read', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_EVENT_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'usage', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_USAGE_PROBE: '1' }, prompts: 2, timeoutMs: 600_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'continuity', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_CONTINUITY_PROBE: '1' }, prompts: 2, timeoutMs: 600_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'mcp', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_MCP_PROBE: '1' }, prompts: 2, timeoutMs: 600_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'instructions', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_INSTRUCTIONS_PROBE: '1' }, prompts: 2, timeoutMs: 600_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'deny', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_PERMISSION_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'allow', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_PERMISSION_PROBE: '1', ANTIGRAVITY_PERMISSION_ALLOW_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'question', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_QUESTION_PROBE: '1', ANTIGRAVITY_QUESTION_ANSWER_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'stop', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_CONTAINMENT_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'root-crash', group: 'primitive', script: 'probe-antigravity-saved-auth.ts', env: { ANTIGRAVITY_CONTAINMENT_PROBE: '1', ANTIGRAVITY_ROOT_CRASH_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, savedAuthResearch: true, reportKind: 'dir-report', reportPrefix: 'cockpit-antigravity-saved-' },
  { id: 'packaging', group: 'application', script: 'probe-antigravity-packaging.ts', env: { ANTIGRAVITY_PACKAGING_PROBE: '1' }, prompts: 0, timeoutMs: 420_000, reportKind: 'dir-report', reportPrefix: 'agy-packaging-' },
  { id: 'install', group: 'application', script: 'probe-antigravity-install.ts', env: { ANTIGRAVITY_INSTALL_PROBE: '1' }, prompts: 0, timeoutMs: 780_000, reportKind: 'file-compat', reportPrefix: 'ag-install-' },
  { id: 'updates', group: 'application', script: 'probe-antigravity-updates.ts', env: { ANTIGRAVITY_UPDATE_PROBE: '1' }, prompts: 0, timeoutMs: 420_000, reportKind: 'file-compat', reportPrefix: 'ag-updates-' },
  { id: 'chat', group: 'application', script: 'probe-antigravity-chat.ts', env: { ANTIGRAVITY_CHAT_PROBE: '1', ANTIGRAVITY_CHAT_STOP_PROBE: '1' }, prompts: 5, timeoutMs: 600_000, reportKind: 'file-compat', reportPrefix: 'ag-chat-' },
  { id: 'artifacts', group: 'application', script: 'probe-antigravity-artifacts.ts', env: { ANTIGRAVITY_ARTIFACTS_PROBE: '1' }, prompts: 2, timeoutMs: 480_000, reportKind: 'file-compat', reportPrefix: 'ag-artifacts-' },
  { id: 'mcp-search', group: 'application', script: 'probe-antigravity-mcp-application.ts', env: { ANTIGRAVITY_MCP_APPLICATION_PROBE: '1', ANTIGRAVITY_MCP_SCOPE: 'search' }, prompts: 1, timeoutMs: 420_000, reportKind: 'file-compat', reportPrefix: 'ag-mcp-app-' },
  { id: 'mcp-governed', group: 'application', script: 'probe-antigravity-mcp-application.ts', env: { ANTIGRAVITY_MCP_APPLICATION_PROBE: '1', ANTIGRAVITY_MCP_SCOPE: 'governed' }, prompts: 2, timeoutMs: 600_000, reportKind: 'file-compat', reportPrefix: 'ag-mcp-gov-' },
  { id: 'processors', group: 'workflow', script: 'probe-antigravity-processors.ts', env: { ANTIGRAVITY_PROCESSORS_PROBE: '1' }, prompts: 9, timeoutMs: 600_000, reportKind: 'file-compat', reportPrefix: 'ag-processors-' },
  { id: 'kb', group: 'workflow', script: 'probe-antigravity-kb.ts', env: { ANTIGRAVITY_KB_PROBE: '1' }, prompts: 8, timeoutMs: 900_000, reportKind: 'file-compat', reportPrefix: 'ag-kb-' },
  { id: 'kb-visual', group: 'workflow', script: 'probe-antigravity-kb-visual.ts', env: { ANTIGRAVITY_KB_VISUAL_PROBE: '1' }, prompts: 7, timeoutMs: 900_000, reportKind: 'file-compat', reportPrefix: 'ag-kb-' },
  { id: 'context', group: 'workflow', script: 'probe-antigravity-context.ts', env: { ANTIGRAVITY_CONTEXT_PROBE: '1', ANTIGRAVITY_CONTEXT_EFFORT: 'high' }, prompts: 6, timeoutMs: 720_000, reportKind: 'file-compat', reportPrefix: 'ag-context-' },
  { id: 'routines', group: 'workflow', script: 'probe-antigravity-routines.ts', env: { ANTIGRAVITY_ROUTINES_PROBE: '1' }, prompts: 5, timeoutMs: 720_000, reportKind: 'file-compat', reportPrefix: 'ag-routine-' },
  { id: 'images', group: 'workflow', script: 'probe-antigravity-images.ts', env: { ANTIGRAVITY_IMAGE_PROBE: '1' }, prompts: 1, timeoutMs: 420_000, reportKind: 'file-compat', reportPrefix: 'ag-images-' },
  { id: 'imagegen', group: 'workflow', script: 'probe-antigravity-imagegen.ts', env: { ANTIGRAVITY_IMAGEGEN_PROBE: '1' }, prompts: 2, timeoutMs: 600_000, reportKind: 'file-compat', reportPrefix: 'ag-imagegen-' },
  { id: 'media', group: 'workflow', script: 'probe-antigravity-media.ts', env: { ANTIGRAVITY_MEDIA_PROBE: '1' }, prompts: 3, timeoutMs: 600_000, reportKind: 'file-compat', reportPrefix: 'ag-media-' },
  { id: 'ui-text', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'text' }, prompts: 2, timeoutMs: 600_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-catalog', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'catalog' }, prompts: 1, timeoutMs: 720_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-decisions', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'decisions' }, prompts: 6, timeoutMs: 960_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-lifecycle', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'lifecycle' }, prompts: 8, timeoutMs: 960_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-usage', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'usage' }, prompts: 4, timeoutMs: 960_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-media', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'media' }, prompts: 8, timeoutMs: 960_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'ui-history', group: 'browser', script: 'probe-antigravity-ui.ts', env: { ANTIGRAVITY_UI_PROBE: '1', ANTIGRAVITY_UI_SCOPE: 'history' }, prompts: 2, timeoutMs: 960_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-ui-' },
  { id: 'macos', group: 'platform', script: 'probe-antigravity-macos.ts', env: { ANTIGRAVITY_MACOS_PROBE: '1' }, prompts: 5, timeoutMs: 1_200_000, requiresAssetsReady: true, reportKind: 'file-compat', reportPrefix: 'ag-macos-' },
] as const;

export function antigravityProbeSpec(id: string): AntigravityCompatProbeSpec | undefined {
  return ANTIGRAVITY_PROBES.find(probe => probe.id === id);
}

export function antigravityProbeSelection(args: string[]): string[] {
  if (args.length === 1 && args[0] === '--all') return ANTIGRAVITY_PROBES.map(probe => probe.id);
  if (args.length === 2 && args[0] === '--group' && (ANTIGRAVITY_COMPAT_GROUPS as readonly string[]).includes(args[1])) {
    return ANTIGRAVITY_PROBES.filter(probe => probe.group === args[1]).map(probe => probe.id);
  }
  if (args.length >= 2 && args.length % 2 === 0) {
    const selected: string[] = [];
    for (let i = 0; i < args.length; i += 2) {
      if (args[i] !== '--probe') throw new Error('Use --list, --probe <id> [...], --group <group> or --all');
      const id = args[i + 1];
      if (!ANTIGRAVITY_PROBES.some(probe => probe.id === id)) throw new Error('Use --list, --probe <id> [...], --group <group> or --all');
      if (!selected.includes(id)) selected.push(id);
    }
    return selected;
  }
  throw new Error('Use --list, --probe <id> [...], --group <group> or --all');
}

export function extractAntigravityProbeReportPath(id: string, output: string): string | null {
  const spec = antigravityProbeSpec(id);
  if (!spec) return null;
  const escaped = spec.reportPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (spec.reportKind === 'dir-report') {
    const match = output.match(new RegExp(
      `Private (?:saved-auth research|scratch evidence|updater evidence|updater lifecycle evidence|packaging evidence): (\\/private\\/tmp\\/${escaped}[a-zA-Z0-9]+)\\s*$`,
    ));
    return match ? `${match[1]}/report.json` : null;
  }
  const match = output.match(new RegExp(`(\\/private\\/tmp\\/${escaped}[a-zA-Z0-9]+\\/compatibility-report\\.json)\\s*$`));
  return match ? match[1] : null;
}

const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const sha64 = (value: unknown): boolean => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const allTrue = (obj: Record<string, unknown>, keys: readonly string[]): boolean => keys.every(key => obj[key] === true);

const PROCESSOR_RECEIPTS = ['exactCopy', 'fileAccessReceipt', 'sequentialRecall', 'sameNativeSession',
  'failedToolRejected', 'questionRejected', 'callerAbortRejected', 'abortObservedProcessesGone',
  'abortMarkerAbsent', 'timeoutRejected', 'timeoutObservedProcessesGone', 'timeoutMarkerAbsent',
  'freshAfterCancellation', 'memoryLexicalSearch'] as const;
const KB_RECEIPTS = ['markdownIngested', 'dedupNoInference', 'officeTextIngested', 'pdfSafeTextExtracted',
  'digestGleanSameSession', 'entriesMaterialized', 'dreamTopicsMembershipsFiles', 'redreamRebuilt',
  'nativeConvertedAndEntryReads', 'nativeSearchEntries', 'nativeSearchTopics', 'tokenRevoked401',
  'realEntryVectors', 'realTopicVectors', 'cancelledDigestFailed', 'cancelNoEntryOutputs',
  'cancelNoRetry', 'cancelOwnerGone', 'freshAfterCancellation'] as const;
const CONTEXT_RECEIPTS = ['disabledZeroNative', 'zeroSourceCompleted', 'scanUploadWritten', 'nativeSourceReads',
  'nativeMaintenanceReads', 'overrideConfirmed', 'memoryFoldDeleted', 'inactiveRetained',
  'referencesAssetsExact', 'silentMemoryUpdate', 'expiredReportRemoved', 'cadenceSkipped',
  'scheduledScan', 'scheduledMaintenance', 'stopAcknowledged', 'stopPromiseDrained',
  'stoppedMemoryRetained', 'cancelOwnerGone', 'freshAfterStop', 'disabledAfterStop'] as const;
const ROUTINE_RECEIPTS = ['disabledZeroNative', 'proposalReadAndInstall', 'exactSelection',
  'manualFilesStateHistory', 'explorerRetention', 'notificationStubOnly', 'scheduledCountTwo',
  'duplicateRejected', 'minuteTimeout', 'timeoutPartialNoFinalNotify', 'timeoutCursorUnchanged',
  'timeoutPromiseDrained', 'timeoutOwnersGone', 'timeoutExecutingNearDeadline',
  'freshRoutineCountThree', 'disabledPreservesData'] as const;
const MEDIA_RECEIPTS = ['uploadOriginalExact', 'chatPixelNonceShapes', 'chatHttpWsHistory',
  'ocrPixelNonce', 'ocrSelectionInvocationOnly', 'kbPixelNonceShapes',
  'kbOriginalMediaExact', 'kbAiSourceNoRetry'] as const;

/** Validate fixed probe-specific outcomes; never publish private frames/catalogs/logs. */
export function antigravityProbePassed(id: string, value: unknown): boolean {
  const report = record(value);
  if (report.passed !== true) return false;
  if (id === 'packaging') {
    return report.modelPrompts === 0 && report.nativeAgyExecuted === false && report.packagedHashVerified === true
      && report.checkedPackagedTermKillDrain === true && report.modifiedPackagedHelperRejected === true
      && report.sourceCompilationAtStartup === false && report.escapedChildContainmentVerified === false;
  }
  if (id === 'context') {
    return report.scope === 'A36-workspace-context' && report.stage === 'complete' && report.cleanupVerified === true
      && typeof report.cliVersion === 'string' && report.cliVersion.length > 0 && sha64(report.helperSha256) && report.promptRetried === false
      && report.calls === 6 && report.prompts === 6 && report.nativeSessions === 7 && allTrue(report, CONTEXT_RECEIPTS);
  }
  if (id === 'images') {
    return report.scope === 'A40-PNG-primitive' && typeof report.cliVersion === 'string' && report.cliVersion.length > 0 && report.prompts === 1
      && report.pixelNonceRead === true && report.colorsShapesRead === true
      && report.exactImageBytes === true && report.cleanupVerified === true;
  }
  if (!sha64(report.executableSha256)) return false;
  switch (id) {
    case 'anonymous': return record(record(report.anonymousAcp).cleanup).ownedScopeDrained === true && report.executableUnchanged === true;
    case 'updater': return report.dynamicSuppressionBranchVerified === true && report.executableUnchanged === true && report.updaterStateUnchanged === true;
    case 'updater-lifecycle': return record(report.lifecycle).normalAcpVerified === true && record(report.lifecycle).idleWindows === 6
      && record(report.lifecycle).anonymousChecks === 6 && record(report.lifecycle).checkpoints === 7
      && typeof report.observedDurationMs === 'number' && Number.isFinite(report.observedDurationMs) && report.observedDurationMs >= 60000
      && report.testModeUsed === false && report.executableUnchanged === true && report.updaterStateUnchanged === true && report.cleanupVerified === true;
    case 'auth': return report.authenticatedInferenceVerified === true && report.cleanupVerified === true;
    case 'read': return record(report.nativeEvents).decoderVerified === true && report.cleanupVerified === true;
    case 'usage': return record(report.nativeUsage).contributionVerified === true && report.cleanupVerified === true;
    case 'instructions': {
      const instructions = record(report.nativeInstructions);
      return instructions.appendOnNewVerified === true && instructions.refreshedAppendOnResumeVerified === true
        && instructions.firstProcessDrainedBeforeReplacement === true && instructions.nonceInUserPrompt === false
        && instructions.toolsObserved === 0 && instructions.productionDecoderVerified === true && report.cleanupVerified === true;
    }
    case 'mcp': {
      const mcp = record(report.nativeMcp);
      return mcp.coldResumeVerified === true && mcp.refreshedTokensAndEndpointsVerified === true
        && mcp.refreshedWorkspaceInstructionsVerified === true && mcp.realCockpitShimsVerified === true
        && mcp.firstProcessDrainedBeforeReplacement === true && Array.isArray(mcp.turns) && mcp.turns.length === 2
        && mcp.turns.every(entry => {
          const turn = record(entry);
          return turn.realCockpitShimsVerified === true && turn.exactSyntheticAnswerVerified === true
            && turn.workspaceInstructionsVerified === true && turn.productionDecoderVerified === true
            && turn.completedMcpTools === 2 && turn.productionDecisionVerified === true && turn.permissionsAllowed === 2;
        }) && report.cleanupVerified === true;
    }
    case 'continuity': return record(report.nativeContinuity).coldResumeVerified === true && record(report.nativeContinuity).exactNonceRecallVerified === true
      && record(report.nativeContinuity).productionContinuityVerified === true && record(report.nativeContinuity).productionDecoderVerified === true
      && record(report.nativeContinuity).explicitSelectionReapplied === true && record(report.nativeContinuity).firstProcessDrainedBeforeReplacement === true
      && record(report.nativeContinuity).resumedUsageTurnLocal === true && record(report.nativeContinuity).promptReplayed === false && report.cleanupVerified === true;
    case 'deny': return record(report.nativePermission).productionDecisionVerified === true && record(report.nativePermission).permissionsDenied === 1 && record(report.nativePermission).nativeToolFailed === true && report.cleanupVerified === true;
    case 'allow': return record(report.nativePermission).productionDecisionVerified === true && record(report.nativePermission).permissionsAllowed === 1 && record(report.nativePermission).nativeToolCompleted === true && report.cleanupVerified === true;
    case 'question': return record(report.nativeQuestion).productionQuestionVerified === true && record(report.nativeQuestion).nativeQuestionCompleted === true && report.cleanupVerified === true;
    case 'stop': case 'root-crash': return record(report.nativeContainment).awaitedOwnedDrain === true && record(report.nativeContainment).observedNestedAncestry === true
      && record(report.nativeContainment).rootCrash === (id === 'root-crash') && report.cleanupVerified === true;
    case 'chat': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.exactText === true && report.coldResume === true
      && report.sameNativeSession === true && report.readWrite === true && report.renderedPermission === true
      && report.stopRequested === true && report.stoppedObservedProcesses === true
      && report.postStopMarkerAbsent === true && report.freshAfterStop === true && report.inferenceAttempts === 5;
    case 'mcp-search': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.inferenceAttempts === 1 && report.memorySearches === 1
      && report.kbSearches === 1 && report.permissionsAllowed === 2 && report.exactAnswer === true && report.memoryTokenRevoked === true;
    case 'mcp-governed': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.inferenceAttempts === 2 && report.separateProcessorCalls === 1
      && report.permissionsAllowed === 4 && allTrue(report, ['governedNotePersisted', 'kbDocumentIngested',
        'staleDecisionRejected', 'workspaceDisabledRejected', 'shutdownRevoked', 'restartRotated',
        'instructionsRefreshed', 'resetRevoked', 'archiveRevoked', 'deleteRevoked']);
    case 'processors': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.calls === 8 && report.prompts === 9 && report.nativeSessions === 8
      && report.memorySearches === 1 && allTrue(report, PROCESSOR_RECEIPTS);
    case 'kb': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.revokedStatus === 401
      && typeof report.calls === 'number' && report.calls > 0 && typeof report.prompts === 'number' && report.prompts > 0
      && typeof report.entryCount === 'number' && report.entryCount > 0 && typeof report.topicCount === 'number' && report.topicCount > 0
      && allTrue(report, KB_RECEIPTS);
    case 'routines': return report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.calls === 4 && report.prompts === 5 && report.nativeSessions === 6
      && report.commandStatusGap === false && allTrue(report, ROUTINE_RECEIPTS);
    case 'media': return report.cleanupVerified === true && sha64(report.helperSha256) && report.promptRetried === false
      && report.prompts === 3 && allTrue(report, MEDIA_RECEIPTS);
    case 'imagegen': return report.scope === 'native-generate-image-and-edit' && report.cleanupVerified === true
      && sha64(report.helperSha256) && report.promptRetried === false && report.inferenceAttempts === 2
      && allTrue(report, [
        'imageGenToolProjected',
        'textToImageArtifactEmitted',
        'textToImageDecodedValid',
        'priorTurnBrainIsolated',
        'referenceImageEditVerified',
        'crossConversationIsolated',
        'observedProcessesGone',
      ]);
    case 'ui-text': return report.selectedScope === 'text' && report.stage === 'complete' && report.cleanupVerified === true
      && sha64(report.helperSha256) && report.promptRetried === false && report.inferenceAttempts === 2
      && allTrue(report, ['desktopSelection', 'desktopReply', 'persistedReload', 'mobileSelectionHistory', 'mobileReply', 'unknownProfileRejected']);
    case 'ui-catalog': {
      const cat = record(report.catalogResults);
      return report.selectedScope === 'catalog' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && report.inferenceAttempts === 1 && cat.passed === true && cat.inferenceAttempts === 1
        && cat.checkLoginFreshInference === true && cat.checkLoginCatalogReused === true && cat.noPromptReplay === true;
    }
    case 'ui-decisions': {
      const sc = record(report.scopeResults);
      return report.selectedScope === 'decisions' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && report.decisionsCertified === true && sc.passed === true && sc.inferenceAttempts === 6
        && sc.desktop === true && sc.mobile === true && sc.deniedWriteAbsent === true && sc.noPromptReplay === true;
    }
    case 'ui-lifecycle': {
      const sc = record(report.scopeResults);
      return report.selectedScope === 'lifecycle' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && report.stopCertified === true && sc.passed === true && sc.inferenceAttempts === 8
        && sc.stoppedObservedChildren === true && sc.postStopMarkerAbsent === true && sc.noPromptReplay === true;
    }
    case 'ui-usage': {
      const sc = record(report.scopeResults);
      return report.selectedScope === 'usage' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && sc.passed === true && sc.inferenceAttempts === 4 && sc.cacheInclusiveUsage === true
        && sc.usageRestartStable === true && sc.ledgerReconciled === true && sc.noPromptReplay === true;
    }
    case 'ui-media': {
      const mr = record(report.mediaResults);
      return report.selectedScope === 'media' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && mr.passed === true && mr.inferenceAttempts === 8 && mr.ocrRequests === 2 && mr.messageRequests === 6
        && mr.nativeImageReplies === true && mr.noPromptReplay === true;
    }
    case 'ui-history': {
      const hr = record(report.historyResults);
      return report.selectedScope === 'history' && report.stage === 'complete' && report.cleanupVerified === true
        && sha64(report.helperSha256) && report.promptRetried === false && report.unknownProfileRejected === true
        && report.inferenceAttempts === 2 && hr.passed === true && hr.inferenceAttempts === 2
        && allTrue(hr, [
          'desktopResetPreservedDraftAndUpload',
          'desktopReadOnlyHistoryStrippedPathsAndPreviewed',
          'mobileSwitchPreservedDraftAndUpload',
          'mobileResetPreservedDraftAndUpload',
          'mobileReadOnlyHistoryNoPinAndPreviewed',
          'noPromptReplay',
        ]);
    }
    case 'artifacts': return report.scope === 'A41-native-explicit-artifacts' && report.cleanupVerified === true
      && sha64(report.helperSha256) && report.promptRetried === false && report.inferenceAttempts === 2
      && allTrue(report, [
        'noToolMarkerIgnoredWithoutArtifact',
        'renderedPermissionVerified',
        'explicitArtifactDeliveredAndStripped',
        'authenticatedDownloadExactBytes',
        'crossConversationIsolated',
        'observedProcessesGone',
      ]);
    case 'kb-visual': return report.scope === 'A35-production-visual-kb' && report.cleanupVerified === true
      && sha64(report.helperSha256) && report.promptRetried === false
      && allTrue(report, [
        'jpgAiConvertedAndOriginalRetained',
        'pdfVisualAiConverted',
        'docxVisualAiConverted',
        'pptxSlidesAiConverted',
        'dedupReusedWithoutExtraInference',
        'visualDigestAndGleanCompleted',
        'visualDreamTopicsMaterialized',
        'realOllamaVectorsVerified',
        'observedProcessesGone',
      ]);
    case 'install': return report.scope === 'A42-disposable-standalone-install' && report.cleanupVerified === true
      && report.promptRetried === false && report.prompts === 0 && report.authenticationCertified === false
      && allTrue(report, [
        'initiallyMissing',
        'installAndImmediateDetection',
        'verifiedBinarySha256',
        'overwriteBlockedOnceInstalled',
        'spacedCommandOverrideVerified',
        'noShellProfileChanges',
        'noCredentialsCreated',
        'hostBinaryUntouched',
        'disposableInstallationRemoved',
      ]);
    case 'updates': return report.scope === 'A43-disposable-cli-updates' && report.cleanupVerified === true
      && report.promptRetried === false && report.prompts === 0
      && allTrue(report, [
        'passiveCheckPreservedBinaryAndHome',
        'activeWorkBlockedUpdate',
        'failedUpdateDrainedRuntimeWithoutRetry',
        'liveSelfUpdateAndAcpInitializeVerified',
        'hostBinaryUntouched',
        'disposableInstallationRemoved',
      ]);
    case 'macos': return report.scope === 'packaged-macos-launchagent-private-pm2-shared-auth'
      && report.stage === 'complete' && report.cleanupVerified === true && sha64(report.helperSha256)
      && report.promptRetried === false && report.inferenceAttempts === 5
      && report.sourceCompilationAtInstallOrStartup === false && allTrue(report, [
        'localReleasePackageVerified', 'packagedHelperVerified', 'packagedInstallWithRealDependenciesAndSymlink',
        'currentUserLaunchAgentStartedPrivatePm2', 'exactPackageVersionHealth', 'packagedMobileAssetsServed',
        'remoteAuthWallRetained', 'sharedTerminalAuthCheckLoginVerified', 'modelScopedMetadataVerified',
        'desktopPermissionAllowAndWriteVerified', 'pm2RestartDrainedObservedProcesses',
        'coldSessionResumeAfterPm2RestartVerified', 'desktopStopDrainedLiveCommandWithoutReplay',
        'postStopTurnRecovered', 'launchAgentRemoved', 'observedProcessesGone',
        'normalExecutableUnchanged', 'normalServiceUntouched', 'disposableInstallationAndPm2StateRemoved',
      ]);
    default: return false;
  }
}

export interface AntigravityCompatibilityReportInput {
  platform: string;
  arch: string;
  os: string;
  node: string;
  revision: string;
  dirty: boolean;
  cliVersion?: string | null;
  executableSha256?: string | null;
  helperSha256: string | null;
  selected: readonly string[];
  probes: ReadonlyArray<{ id: string; group: AntigravityCompatGroup; passed: boolean }>;
  executableUnchanged: boolean;
  helperUnchanged: boolean;
  cleanupVerified: boolean;
  passed: boolean;
}

/** Strictly allowlisted metadata-only summary; raw logs and inner paths remain private. */
export function antigravityCompatibilityReport(input: AntigravityCompatibilityReportInput) {
  const groups = [...new Set(input.selected.map(id => antigravityProbeSpec(id)?.group).filter((g): g is AntigravityCompatGroup => Boolean(g)))];
  const fullCatalog = input.selected.length === ANTIGRAVITY_PROBES.length;
  const singleGroup = groups.length === 1
    && input.selected.length === ANTIGRAVITY_PROBES.filter(probe => probe.group === groups[0]).length
    ? groups[0]
    : undefined;
  return {
    schemaVersion: 1,
    platform: input.platform,
    arch: input.arch,
    os: input.os,
    node: input.node,
    revision: /^[a-f0-9]{40}$/.test(input.revision) ? input.revision : null,
    dirty: Boolean(input.dirty),
    cliVersion: typeof input.cliVersion === 'string' && input.cliVersion ? input.cliVersion : '1.5.9',
    executableSha256: sha64(input.executableSha256) ? input.executableSha256 : ANTIGRAVITY_COMPAT_SHA256,
    helperSha256: sha64(input.helperSha256) ? input.helperSha256 : null,
    scope: fullCatalog ? 'full-catalog' : singleGroup ? `group:${singleGroup}` : 'selected-probes',
    selected: [...input.selected],
    groups,
    adapterRegistered: true,
    completeIntegrationCertified: false,
    promptRetried: false,
    executableUnchanged: input.executableUnchanged,
    helperUnchanged: input.helperUnchanged,
    cleanupVerified: input.cleanupVerified,
    passed: input.passed,
    probes: input.probes.map(({ id, group, passed }) => ({ id, group, passed })),
  };
}
