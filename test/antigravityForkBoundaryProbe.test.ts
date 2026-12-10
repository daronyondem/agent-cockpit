describe('fork-boundary probe pins and private failure reports', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!, arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  const digest = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
  let resolve: jest.Mock, verify: jest.Mock, version: jest.Mock, anonymous: jest.Mock, write: jest.Mock;
  beforeEach(() => {
    jest.resetModules(); Object.defineProperty(process, 'platform', { value: 'darwin' }); Object.defineProperty(process, 'arch', { value: 'arm64' });
    process.env.ANTIGRAVITY_FORK_BOUNDARY_PROBE = '1';
    resolve = jest.fn(async (options: { profile: { command: string } }) => ({ command: options.profile.command, args: ['acp'], env: {},
      executable: { sha256: digest, path: options.profile.command, identity: 'synthetic' } }));
    verify = jest.fn(async () => {}); version = jest.fn(async () => {});
    anonymous = jest.fn(async () => ({ cleanup: { rootExited: true, ownedScopeDrained: true } }));
    write = jest.fn(async () => {});
    jest.doMock('fs/promises', () => ({ __esModule: true, default: { realpath: async (value: string) => value,
      mkdtemp: async () => '/private/tmp/cockpit-antigravity-fork-boundary-fixture', chmod: async () => {}, mkdir: async () => {}, copyFile: async () => {}, writeFile: write } }));
    jest.doMock('../src/services/backends/antigravityRuntime', () => ({ resolveAntigravityRuntime: resolve, verifyAntigravityExecutable: verify }));
    jest.doMock('../scripts/antigravityProbe', () => ({ nativeProbeSandbox: () => 'BASE', probeNativeVersion: version, runAnonymousProbeProcess: anonymous }));
    jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });
  afterEach(() => {
    Object.defineProperty(process, 'platform', platform); Object.defineProperty(process, 'arch', arch);
    delete process.env.ANTIGRAVITY_FORK_BOUNDARY_PROBE; process.exitCode = undefined;
    jest.restoreAllMocks(); jest.dontMock('fs/promises'); jest.dontMock('../src/services/backends/antigravityRuntime'); jest.dontMock('../scripts/antigravityProbe'); jest.resetModules();
  });
  const run = () => (require('../scripts/probe-antigravity-fork-boundary') as typeof import('../scripts/probe-antigravity-fork-boundary')).probeAntigravityForkBoundary();
  const report = () => JSON.parse(write.mock.calls.find(([file]: [string]) => file.endsWith('report.json'))[1]);
  test('reuses guarded anonymous EOF/drain helper and retains false production certification', async () => {
    await run(); expect(version).toHaveBeenCalledTimes(1); expect(anonymous).toHaveBeenCalledTimes(1);
    expect(anonymous.mock.calls[0][5]).toContain('(deny process-fork)');
    expect(report()).toMatchObject({ passed: true, modelPrompts: 0, sharedAuthRead: false, cleanupVerified: true,
      supportedProductionSandboxVerified: false, completeContainmentCertified: false, productionLaunchEnabled: false });
  });
  test('copy substitution rejects before any native version or ACP execution', async () => {
    resolve.mockResolvedValueOnce({ command: '/source', args: ['acp'], env: {}, executable: { sha256: digest } })
      .mockResolvedValueOnce({ command: '/copy', args: ['acp'], env: {}, executable: { sha256: 'changed' } });
    await run(); expect(version).not.toHaveBeenCalled(); expect(anonymous).not.toHaveBeenCalled();
    expect(report()).toMatchObject({ passed: false, failureCategory: 'preflight-unverified' });
  });
  test.each(['source', 'copy-after-version'])('failed %s pin recheck stops subsequent native invocation', async kind => {
    if (kind === 'source') verify.mockRejectedValueOnce(new Error('private diagnostic'));
    else verify.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('private diagnostic'));
    await run(); expect(version).toHaveBeenCalledTimes(kind === 'source' ? 0 : 1); expect(anonymous).not.toHaveBeenCalled();
    expect(report()).toMatchObject({ passed: false, failureCategory: kind === 'source' ? 'preflight-unverified' : 'version-or-pin-unverified' });
    expect(JSON.stringify(report())).not.toContain('private diagnostic');
  });
  test.each(['version', 'acp', 'cleanup'])('failure %s saves sanitized report and never retries', async kind => {
    if (kind === 'version') version.mockRejectedValue(new Error('private diagnostic'));
    else anonymous.mockRejectedValue(new Error(kind === 'cleanup' ? 'cleanup rejected private diagnostic' : 'late malformed private diagnostic'));
    await run(); expect(report().passed).toBe(false); expect(JSON.stringify(report())).not.toContain('private diagnostic');
    expect(report()).not.toHaveProperty('cleanupVerified'); expect(version).toHaveBeenCalledTimes(1);
    expect(anonymous).toHaveBeenCalledTimes(kind === 'version' ? 0 : 1); expect(process.exitCode).toBe(1);
  });
});
