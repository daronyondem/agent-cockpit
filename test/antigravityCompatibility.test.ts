import {
  ANTIGRAVITY_COMPAT_GROUPS,
  ANTIGRAVITY_COMPAT_SHA256,
  ANTIGRAVITY_PROBES,
  antigravityCompatibilityReport,
  antigravityProbePassed,
  antigravityProbeSelection,
  extractAntigravityProbeReportPath,
} from '../scripts/antigravityCompatibility';

const HELPER_SHA = '54c1a500a1ad62f40fbf7ee2cecc29b0777b85ef8bbfa2362febdcffd7e49003';
const base = { passed: true, executableSha256: ANTIGRAVITY_COMPAT_SHA256, cleanupVerified: true };

const proof: Record<string, Record<string, unknown>> = {
  anonymous: { executableUnchanged: true, anonymousAcp: { cleanup: { ownedScopeDrained: true } } },
  updater: { dynamicSuppressionBranchVerified: true, executableUnchanged: true, updaterStateUnchanged: true },
  'updater-lifecycle': {
    lifecycle: { normalAcpVerified: true, idleWindows: 6, anonymousChecks: 6, checkpoints: 7 },
    observedDurationMs: 60000, testModeUsed: false, executableUnchanged: true, updaterStateUnchanged: true,
  },
  auth: { authenticatedInferenceVerified: true },
  read: { nativeEvents: { decoderVerified: true } },
  usage: { nativeUsage: { contributionVerified: true } },
  instructions: {
    nativeInstructions: {
      appendOnNewVerified: true, refreshedAppendOnResumeVerified: true,
      firstProcessDrainedBeforeReplacement: true, nonceInUserPrompt: false, toolsObserved: 0, productionDecoderVerified: true,
    },
  },
  mcp: {
    nativeMcp: {
      coldResumeVerified: true, refreshedTokensAndEndpointsVerified: true,
      refreshedWorkspaceInstructionsVerified: true, realCockpitShimsVerified: true, firstProcessDrainedBeforeReplacement: true,
      turns: Array.from({ length: 2 }, () => ({
        realCockpitShimsVerified: true, exactSyntheticAnswerVerified: true,
        workspaceInstructionsVerified: true, productionDecoderVerified: true, completedMcpTools: 2,
        productionDecisionVerified: true, permissionsAllowed: 2,
      })),
    },
  },
  continuity: {
    nativeContinuity: {
      coldResumeVerified: true, exactNonceRecallVerified: true, productionContinuityVerified: true,
      productionDecoderVerified: true, explicitSelectionReapplied: true, firstProcessDrainedBeforeReplacement: true,
      resumedUsageTurnLocal: true, promptReplayed: false,
    },
  },
  deny: { nativePermission: { productionDecisionVerified: true, permissionsDenied: 1, nativeToolFailed: true } },
  allow: { nativePermission: { productionDecisionVerified: true, permissionsAllowed: 1, nativeToolCompleted: true } },
  question: { nativeQuestion: { productionQuestionVerified: true, nativeQuestionCompleted: true } },
  stop: { nativeContainment: { awaitedOwnedDrain: true, observedNestedAncestry: true, rootCrash: false } },
  'root-crash': { nativeContainment: { awaitedOwnedDrain: true, observedNestedAncestry: true, rootCrash: true } },
  packaging: {
    modelPrompts: 0, nativeAgyExecuted: false, packagedHashVerified: true,
    checkedPackagedTermKillDrain: true, modifiedPackagedHelperRejected: true,
    sourceCompilationAtStartup: false, escapedChildContainmentVerified: false,
  },
  install: {
    scope: 'A42-disposable-standalone-install', promptRetried: false, prompts: 0, authenticationCertified: false,
    initiallyMissing: true, installAndImmediateDetection: true, verifiedBinarySha256: true,
    overwriteBlockedOnceInstalled: true, spacedCommandOverrideVerified: true, noShellProfileChanges: true,
    noCredentialsCreated: true, hostBinaryUntouched: true, disposableInstallationRemoved: true,
  },
  updates: {
    scope: 'A43-disposable-cli-updates', promptRetried: false, prompts: 0,
    passiveCheckPreservedBinaryAndHome: true, activeWorkBlockedUpdate: true,
    failedUpdateDrainedRuntimeWithoutRetry: true, liveSelfUpdateAndAcpInitializeVerified: true,
    hostBinaryUntouched: true, disposableInstallationRemoved: true,
  },
  chat: {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 5,
    exactText: true, coldResume: true, sameNativeSession: true, readWrite: true,
    renderedPermission: true, stopRequested: true, stoppedObservedProcesses: true,
    postStopMarkerAbsent: true, freshAfterStop: true,
  },
  artifacts: {
    scope: 'A41-native-explicit-artifacts', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 2,
    noToolMarkerIgnoredWithoutArtifact: true, renderedPermissionVerified: true,
    explicitArtifactDeliveredAndStripped: true, authenticatedDownloadExactBytes: true,
    crossConversationIsolated: true, observedProcessesGone: true,
  },
  'mcp-search': {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 1,
    memorySearches: 1, kbSearches: 1, permissionsAllowed: 2, exactAnswer: true, memoryTokenRevoked: true,
  },
  'mcp-governed': {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 2,
    separateProcessorCalls: 1, permissionsAllowed: 4, governedNotePersisted: true, kbDocumentIngested: true,
    staleDecisionRejected: true, workspaceDisabledRejected: true, shutdownRevoked: true, restartRotated: true,
    instructionsRefreshed: true, resetRevoked: true, archiveRevoked: true, deleteRevoked: true,
  },
  processors: {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, calls: 8, prompts: 9, nativeSessions: 8, memorySearches: 1,
    exactCopy: true, fileAccessReceipt: true, sequentialRecall: true, sameNativeSession: true,
    failedToolRejected: true, questionRejected: true, callerAbortRejected: true, abortObservedProcessesGone: true,
    abortMarkerAbsent: true, timeoutRejected: true, timeoutObservedProcessesGone: true, timeoutMarkerAbsent: true,
    freshAfterCancellation: true, memoryLexicalSearch: true,
  },
  kb: {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, revokedStatus: 401,
    calls: 7, prompts: 8, entryCount: 4, topicCount: 2,
    markdownIngested: true, dedupNoInference: true, officeTextIngested: true, pdfSafeTextExtracted: true,
    digestGleanSameSession: true, entriesMaterialized: true, dreamTopicsMembershipsFiles: true, redreamRebuilt: true,
    nativeConvertedAndEntryReads: true, nativeSearchEntries: true, nativeSearchTopics: true, tokenRevoked401: true,
    realEntryVectors: true, realTopicVectors: true, cancelledDigestFailed: true, cancelNoEntryOutputs: true,
    cancelNoRetry: true, cancelOwnerGone: true, freshAfterCancellation: true,
  },
  context: {
    scope: 'A36-workspace-context', stage: 'complete', cliVersion: '1.5.9', helperSha256: HELPER_SHA,
    promptRetried: false, calls: 6, prompts: 6, nativeSessions: 7,
    disabledZeroNative: true, zeroSourceCompleted: true, scanUploadWritten: true, nativeSourceReads: true,
    nativeMaintenanceReads: true, overrideConfirmed: true, memoryFoldDeleted: true, inactiveRetained: true,
    referencesAssetsExact: true, silentMemoryUpdate: true, expiredReportRemoved: true, cadenceSkipped: true,
    scheduledScan: true, scheduledMaintenance: true, stopAcknowledged: true, stopPromiseDrained: true,
    stoppedMemoryRetained: true, cancelOwnerGone: true, freshAfterStop: true, disabledAfterStop: true,
  },
  routines: {
    stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, calls: 4, prompts: 5, nativeSessions: 6, commandStatusGap: false,
    disabledZeroNative: true, proposalReadAndInstall: true, exactSelection: true, manualFilesStateHistory: true,
    explorerRetention: true, notificationStubOnly: true, scheduledCountTwo: true, duplicateRejected: true,
    minuteTimeout: true, timeoutPartialNoFinalNotify: true, timeoutCursorUnchanged: true, timeoutPromiseDrained: true,
    timeoutOwnersGone: true, timeoutExecutingNearDeadline: true, freshRoutineCountThree: true, disabledPreservesData: true,
  },
  images: {
    scope: 'A40-PNG-primitive', cliVersion: '1.5.9', prompts: 1,
    pixelNonceRead: true, colorsShapesRead: true, exactImageBytes: true,
  },
  media: {
    helperSha256: HELPER_SHA, promptRetried: false, prompts: 3,
    uploadOriginalExact: true, chatPixelNonceShapes: true, chatHttpWsHistory: true,
    ocrPixelNonce: true, ocrSelectionInvocationOnly: true, kbPixelNonceShapes: true,
    kbOriginalMediaExact: true, kbAiSourceNoRetry: true,
  },
  'ui-text': {
    selectedScope: 'text', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 2,
    desktopSelection: true, desktopReply: true, persistedReload: true, mobileSelectionHistory: true, mobileReply: true, unknownProfileRejected: true,
  },
  'ui-catalog': {
    selectedScope: 'catalog', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true, inferenceAttempts: 1,
    catalogResults: { passed: true, inferenceAttempts: 1, checkLoginFreshInference: true, checkLoginCatalogReused: true, noPromptReplay: true },
  },
  'ui-decisions': {
    selectedScope: 'decisions', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true, decisionsCertified: true,
    scopeResults: { passed: true, inferenceAttempts: 6, desktop: true, mobile: true, deniedWriteAbsent: true, noPromptReplay: true },
  },
  'ui-lifecycle': {
    selectedScope: 'lifecycle', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true, stopCertified: true,
    scopeResults: { passed: true, inferenceAttempts: 8, stoppedObservedChildren: true, postStopMarkerAbsent: true, noPromptReplay: true },
  },
  'ui-usage': {
    selectedScope: 'usage', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true,
    scopeResults: { passed: true, inferenceAttempts: 4, cacheInclusiveUsage: true, usageRestartStable: true, ledgerReconciled: true, noPromptReplay: true },
  },
  'ui-media': {
    selectedScope: 'media', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true,
    mediaResults: {
      passed: true, inferenceAttempts: 8, ocrRequests: 2, messageRequests: 6,
      nativeImageReplies: true, noPromptReplay: true,
    },
  },
  'ui-history': {
    selectedScope: 'history', stage: 'complete', helperSha256: HELPER_SHA, promptRetried: false,
    unknownProfileRejected: true, inferenceAttempts: 2,
    historyResults: {
      passed: true, inferenceAttempts: 2,
      desktopResetPreservedDraftAndUpload: true,
      desktopReadOnlyHistoryStrippedPathsAndPreviewed: true,
      mobileSwitchPreservedDraftAndUpload: true,
      mobileResetPreservedDraftAndUpload: true,
      mobileReadOnlyHistoryNoPinAndPreviewed: true,
      noPromptReplay: true,
    },
  },
  'kb-visual': {
    scope: 'A35-production-visual-kb', helperSha256: HELPER_SHA, promptRetried: false,
    jpgAiConvertedAndOriginalRetained: true, pdfVisualAiConverted: true,
    docxVisualAiConverted: true, pptxSlidesAiConverted: true,
    dedupReusedWithoutExtraInference: true, visualDigestAndGleanCompleted: true,
    visualDreamTopicsMaterialized: true, realOllamaVectorsVerified: true,
    observedProcessesGone: true,
  },
  imagegen: {
    scope: 'native-generate-image-and-edit', helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 2,
    imageGenToolProjected: true, textToImageArtifactEmitted: true, textToImageDecodedValid: true,
    priorTurnBrainIsolated: true, referenceImageEditVerified: true, crossConversationIsolated: true,
    observedProcessesGone: true,
  },
  macos: {
    scope: 'packaged-macos-launchagent-private-pm2-shared-auth', stage: 'complete', helperSha256: HELPER_SHA,
    promptRetried: false, inferenceAttempts: 5, sourceCompilationAtInstallOrStartup: false,
    localReleasePackageVerified: true, packagedHelperVerified: true, packagedInstallWithRealDependenciesAndSymlink: true,
    currentUserLaunchAgentStartedPrivatePm2: true, exactPackageVersionHealth: true, packagedMobileAssetsServed: true,
    remoteAuthWallRetained: true, sharedTerminalAuthCheckLoginVerified: true, modelScopedMetadataVerified: true,
    desktopPermissionAllowAndWriteVerified: true, pm2RestartDrainedObservedProcesses: true,
    coldSessionResumeAfterPm2RestartVerified: true, desktopStopDrainedLiveCommandWithoutReplay: true,
    postStopTurnRecovered: true, launchAgentRemoved: true, observedProcessesGone: true,
    normalExecutableUnchanged: true, normalServiceUntouched: true, disposableInstallationAndPm2StateRemoved: true,
  },
};

test('catalog contains unique grouped probes and supports --all, --group, and repeatable --probe selection', () => {
  expect(new Set(ANTIGRAVITY_PROBES.map(probe => probe.id)).size).toBe(ANTIGRAVITY_PROBES.length);
  for (const group of ANTIGRAVITY_COMPAT_GROUPS) {
    const groupIds = antigravityProbeSelection(['--group', group]);
    expect(groupIds.length).toBeGreaterThan(0);
    expect(groupIds).toEqual(ANTIGRAVITY_PROBES.filter(p => p.group === group).map(p => p.id));
  }
  expect(antigravityProbeSelection(['--all'])).toEqual(ANTIGRAVITY_PROBES.map(probe => probe.id));
  expect(antigravityProbeSelection(['--probe', 'updater', '--probe', 'chat', '--probe', 'updater'])).toEqual(['updater', 'chat']);
  for (const args of [[], ['--probe'], ['--probe', 'unknown'], ['--group', 'unknown'], ['--all', 'junk'], ['--probe', 'auth', '--all']]) {
    expect(() => antigravityProbeSelection(args)).toThrow();
  }
});

test.each(ANTIGRAVITY_PROBES.map(probe => probe.id))('%s must have fixed native outcomes rather than a bare passed flag', id => {
  expect(antigravityProbePassed(id, base)).toBe(false);
  expect(antigravityProbePassed(id, { ...base, ...proof[id] })).toBe(true);
  expect(antigravityProbePassed(id, { ...base, ...proof[id], passed: false })).toBe(false);
  if (!['packaging', 'context', 'images'].includes(id)) {
    expect(antigravityProbePassed(id, { ...base, ...proof[id], executableSha256: 'changed' })).toBe(false);
  }
});

test('extracts exact probe-scoped report paths and rejects mismatched prefixes', () => {
  expect(extractAntigravityProbeReportPath('updater', 'Private updater evidence: /private/tmp/cockpit-antigravity-update-Ab123z\n'))
    .toBe('/private/tmp/cockpit-antigravity-update-Ab123z/report.json');
  expect(extractAntigravityProbeReportPath('packaging', 'Private packaging evidence: /private/tmp/agy-packaging-Ab123z\n'))
    .toBe('/private/tmp/agy-packaging-Ab123z/report.json');
  expect(extractAntigravityProbeReportPath('macos', 'PASS Antigravity macOS packaged acceptance: /private/tmp/ag-macos-Bx22AE/compatibility-report.json\n'))
    .toBe('/private/tmp/ag-macos-Bx22AE/compatibility-report.json');
  expect(extractAntigravityProbeReportPath('macos', 'PASS isolated native chat probe. Private sanitized report: /private/tmp/ag-chat-NfSIha/compatibility-report.json\n'))
    .toBeNull();
  expect(extractAntigravityProbeReportPath('unknown', 'anything')).toBeNull();
});

test('projects metadata-only compatibility reports with adapterRegistered=true and completeIntegrationCertified=false', () => {
  const primitiveIds = antigravityProbeSelection(['--group', 'primitive']);
  const groupReport = antigravityCompatibilityReport({
    platform: 'darwin', arch: 'arm64', os: '27.2.1', node: 'v26.0.0',
    revision: '0123456789abcdef0123456789abcdef01234567', dirty: false, helperSha256: HELPER_SHA,
    selected: primitiveIds,
    probes: primitiveIds.map(id => ({ id, group: 'primitive', passed: true })),
    executableUnchanged: true, helperUnchanged: true, cleanupVerified: true, passed: true,
  });
  expect(groupReport).toMatchObject({
    schemaVersion: 1, scope: 'group:primitive', adapterRegistered: true,
    completeIntegrationCertified: false, promptRetried: false,
    executableUnchanged: true, helperUnchanged: true, cleanupVerified: true, passed: true,
  });
  const customReport = antigravityCompatibilityReport({
    platform: 'darwin', arch: 'arm64', os: '27.2.1', node: 'v26.0.0',
    revision: 'bad', dirty: true, helperSha256: 'bad',
    selected: ['packaging', 'mcp-search'],
    probes: [{ id: 'packaging', group: 'application', passed: true }, { id: 'mcp-search', group: 'application', passed: true }],
    executableUnchanged: true, helperUnchanged: true, cleanupVerified: true, passed: true,
  });
  expect(customReport.scope).toBe('selected-probes');
  expect(customReport.revision).toBeNull();
  expect(customReport.helperSha256).toBeNull();
});

test('Stop result cannot substitute for a root-crash outcome and arbitrary IDs never certify', () => {
  expect(antigravityProbePassed('root-crash', { ...base, ...proof.stop })).toBe(false);
  expect(antigravityProbePassed('constructor', { ...base, ...proof.stop })).toBe(false);
});

test.each(['coldResumeVerified', 'exactNonceRecallVerified', 'productionContinuityVerified', 'productionDecoderVerified',
  'explicitSelectionReapplied', 'firstProcessDrainedBeforeReplacement', 'resumedUsageTurnLocal'])('continuity requires independent %s receipt', key => {
  const nativeContinuity = proof.continuity.nativeContinuity as Record<string, unknown>;
  expect(antigravityProbePassed('continuity', { ...base, nativeContinuity: { ...nativeContinuity, [key]: false } })).toBe(false);
});

test.each([{ observedDurationMs: 59999 }, { observedDurationMs: NaN }, { observedDurationMs: Infinity }, { testModeUsed: true }, { cleanupVerified: false },
  { updaterStateUnchanged: false }, { lifecycle: { normalAcpVerified: true, idleWindows: 5, anonymousChecks: 6, checkpoints: 7 } }])('updater lifecycle cannot certify partial evidence (%j)', change => {
  expect(antigravityProbePassed('updater-lifecycle', { ...base, ...proof['updater-lifecycle'], ...change })).toBe(false);
});

test.each(['coldResumeVerified', 'refreshedTokensAndEndpointsVerified', 'refreshedWorkspaceInstructionsVerified',
  'realCockpitShimsVerified', 'firstProcessDrainedBeforeReplacement'])('MCP acceptance requires %s (%s)', key => {
  const nativeMcp = proof.mcp.nativeMcp as Record<string, unknown>;
  expect(antigravityProbePassed('mcp', { ...base, nativeMcp: { ...nativeMcp, [key]: false } })).toBe(false);
});

test.each(['realCockpitShimsVerified', 'exactSyntheticAnswerVerified', 'workspaceInstructionsVerified', 'productionDecoderVerified',
  'completedMcpTools', 'productionDecisionVerified', 'permissionsAllowed'])('MCP acceptance cannot substitute one successful turn for another (%s)', key => {
  const nativeMcp = proof.mcp.nativeMcp as { turns: Record<string, unknown>[] };
  expect(antigravityProbePassed('mcp', { ...base, nativeMcp: { ...nativeMcp,
    turns: [nativeMcp.turns[0], { ...nativeMcp.turns[1], [key]: false }] } })).toBe(false);
  expect(antigravityProbePassed('mcp', { ...base, nativeMcp: { ...nativeMcp, turns: [nativeMcp.turns[0]] } })).toBe(false);
});

test.each(['appendOnNewVerified', 'refreshedAppendOnResumeVerified', 'firstProcessDrainedBeforeReplacement', 'productionDecoderVerified'])('instruction acceptance requires %s', key => {
  const nativeInstructions = proof.instructions.nativeInstructions as Record<string, unknown>;
  expect(antigravityProbePassed('instructions', { ...base, nativeInstructions: { ...nativeInstructions, [key]: false } })).toBe(false);
});
