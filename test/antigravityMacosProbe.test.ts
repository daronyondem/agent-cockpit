import {
  ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256,
  ANTIGRAVITY_MACOS_SHA256,
  antigravityMacosLaunchEnv,
  antigravityMacosReport,
  emptyAntigravityMacosResults,
  validateAntigravityMacosProbe,
  type AntigravityMacosResults,
} from '../scripts/probe-antigravity-macos';

const HELPER_SHA = '54c1a500a1ad62f40fbf7ee2cecc29b0777b85ef8bbfa2362febdcffd7e49003';
const REVISION = '0123456789abcdef0123456789abcdef01234567';

function passingResults(): AntigravityMacosResults {
  return {
    stage: 'complete',
    passed: true,
    inferenceAttempts: 5,
    localReleasePackageVerified: true,
    packagedHelperVerified: true,
    sourceCompilationAtInstallOrStartup: false,
    packagedInstallWithRealDependenciesAndSymlink: true,
    currentUserLaunchAgentStartedPrivatePm2: true,
    exactPackageVersionHealth: true,
    packagedMobileAssetsServed: true,
    remoteAuthWallRetained: true,
    sharedTerminalAuthCheckLoginVerified: true,
    modelScopedMetadataVerified: true,
    desktopPermissionAllowAndWriteVerified: true,
    observedPinnedAgyDescendants: 1,
    pm2RestartDrainedObservedProcesses: true,
    coldSessionResumeAfterPm2RestartVerified: true,
    desktopStopDrainedLiveCommandWithoutReplay: true,
    postStopTurnRecovered: true,
    cleanupVerified: true,
    launchAgentRemoved: true,
    observedProcessesGone: true,
    normalExecutableUnchanged: true,
    normalServiceUntouched: true,
    disposableInstallationAndPm2StateRemoved: true,
  };
}

describe('Antigravity packaged macOS probe contracts', () => {
  test('enforces opt-in, assets-ready, darwin arm64, Node 26, and no test updater mode', () => {
    const validEnv = { ANTIGRAVITY_MACOS_PROBE: '1', ANTIGRAVITY_MACOS_ASSETS_READY: '1' };
    expect(() => validateAntigravityMacosProbe(validEnv, 'darwin', 'arm64', 'v26.0.0')).not.toThrow();

    expect(() => validateAntigravityMacosProbe({ ANTIGRAVITY_MACOS_ASSETS_READY: '1' }, 'darwin', 'arm64', 'v26.0.0'))
      .toThrow(/ANTIGRAVITY_MACOS_PROBE=1/);
    expect(() => validateAntigravityMacosProbe({ ANTIGRAVITY_MACOS_PROBE: '1' }, 'darwin', 'arm64', 'v26.0.0'))
      .toThrow(/ANTIGRAVITY_MACOS_ASSETS_READY=1/);
    expect(() => validateAntigravityMacosProbe(validEnv, 'linux', 'arm64', 'v26.0.0'))
      .toThrow(/darwin/);
    expect(() => validateAntigravityMacosProbe(validEnv, 'darwin', 'x64', 'v26.0.0'))
      .toThrow(/arm64/);
    expect(() => validateAntigravityMacosProbe(validEnv, 'darwin', 'arm64', 'v22.14.0'))
      .toThrow(/Node 26/);
    expect(() => validateAntigravityMacosProbe(
      { ...validEnv, AUTO_UPDATER_TEST_MODE: '1' },
      'darwin',
      'arm64',
      'v26.0.0',
    )).toThrow(/updater/i);
  });

  test('retains shared terminal HOME while isolating PM2_HOME inside /tmp/ag-macos-*', () => {
    expect(antigravityMacosLaunchEnv('/Users/fixture', '/private/tmp/ag-macos-Ab123z/pm2')).toEqual({
      PM2_HOME: '/private/tmp/ag-macos-Ab123z/pm2',
      HOME: '/Users/fixture',
      LANG: 'en_US.UTF-8',
    });
    expect(() => antigravityMacosLaunchEnv('relative/home', '/private/tmp/ag-macos-Ab123z/pm2')).toThrow(/HOME/);
    expect(() => antigravityMacosLaunchEnv('/Users/fixture', '/Users/fixture/.pm2')).toThrow(/PM2_HOME/);
  });

  test('projects sanitized allowlisted fields and preserves explicit non-claims', () => {
    const report = antigravityMacosReport(passingResults(), {
      packageVersion: '0.4.175',
      helperSha256: HELPER_SHA,
      macOS: '26.2',
      revision: REVISION,
      dirty: true,
    });
    expect(report).toMatchObject({
      schemaVersion: 1,
      scope: 'packaged-macos-launchagent-private-pm2-shared-auth',
      cliVersion: '1.5.9',
      packageVersion: '0.4.175',
      executableSha256: ANTIGRAVITY_MACOS_SHA256,
      helperSha256: HELPER_SHA,
      helperSourceSha256: ANTIGRAVITY_MACOS_HELPER_SOURCE_SHA256,
      passed: true,
      stage: 'complete',
      inferenceAttempts: 5,
      promptRetried: false,
      realAdapter: true,
      sharedTerminalAuth: true,
      publicReleaseDownloadCertified: false,
      privateNodeBootstrapCertified: false,
      newUserLoginTriggerCertified: false,
      macosX64Certified: false,
      linuxCertified: false,
      windowsCertified: false,
      accountIsolationCertified: false,
      escapedChildContainmentCertified: false,
    });
  });

  test('rejects incomplete, retried, or uncleaned runs claiming passed=true and sanitizes unknown failure stages', () => {
    expect(() => antigravityMacosReport({ ...passingResults(), inferenceAttempts: 6 }, {
      packageVersion: '0.4.175',
      helperSha256: HELPER_SHA,
    })).toThrow(/5/);
    expect(() => antigravityMacosReport({ ...passingResults(), sourceCompilationAtInstallOrStartup: true }, {
      packageVersion: '0.4.175',
      helperSha256: HELPER_SHA,
    })).toThrow();
    expect(() => antigravityMacosReport({ ...passingResults(), cleanupVerified: false }, {
      packageVersion: '0.4.175',
      helperSha256: HELPER_SHA,
    })).toThrow();

    const failed = antigravityMacosReport(
      { ...emptyAntigravityMacosResults(), stage: '/Users/private/secret/path' },
      { packageVersion: '0.4.175', revision: 'not-a-sha' },
    );
    expect(failed.passed).toBe(false);
    expect(failed.stage).toBe('unknown');
    expect(failed.revision).toBeNull();
    expect(JSON.stringify(failed)).not.toContain('/Users/private');
  });
});
