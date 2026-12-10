import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import type { AntigravityCompatHostPins } from '../scripts/run-antigravity-compat';

const EXE_SHA = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';
const HELPER_SHA = '54c1a500a1ad62f40fbf7ee2cecc29b0777b85ef8bbfa2362febdcffd7e49003';

const child = () => Object.assign(new EventEmitter(), {
  stdin: new PassThrough(),
  stdout: new PassThrough(),
  stderr: new PassThrough(),
  exitCode: null as number | null,
  signalCode: null,
});

function makePins(overrides: Partial<{ executableUnchanged: boolean; helperUnchanged: boolean }> = {}): () => Promise<AntigravityCompatHostPins> {
  return async () => ({
    executable: { path: '/reviewed/agy', sha256: EXE_SHA, identity: 'exe-pin' },
    helper: { path: '/reviewed/helper', sha256: HELPER_SHA, identity: 'helper-pin' },
    async verifyPins() {
      return {
        executableUnchanged: overrides.executableUnchanged ?? true,
        helperUnchanged: overrides.helperUnchanged ?? true,
      };
    },
  });
}

describe('compatibility supervisor safety', () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  const version = Object.getOwnPropertyDescriptor(process, 'version')!;
  let fixture: ReturnType<typeof child>;
  let stop: jest.Mock;
  let unlink: jest.Mock;
  let fileRead: jest.Mock;
  let spawn: jest.Mock;
  const written: string[] = [];

  beforeEach(() => {
    jest.resetModules();
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    Object.defineProperty(process, 'arch', { value: 'arm64' });
    Object.defineProperty(process, 'version', { value: 'v26.0.0' });
    process.env.ANTIGRAVITY_E2E = '1';
    delete process.env.ANTIGRAVITY_COMPAT_ASSETS_READY;
    delete process.env.AUTO_UPDATER_TEST_MODE;
    fixture = child();
    written.length = 0;
    stop = jest.fn(async () => { fixture.exitCode = 1; fixture.emit('close'); });
    unlink = jest.fn(async () => {});
    fileRead = jest.fn(async (file: string) => file.endsWith('compat.lock')
      ? JSON.stringify({ pid: process.pid, root: '/private/tmp/agy-compat-fixture' })
      : JSON.stringify({
        passed: true,
        executableSha256: EXE_SHA,
        dynamicSuppressionBranchVerified: true,
        executableUnchanged: true,
        updaterStateUnchanged: true,
      }));
    spawn = jest.fn(() => {
      setTimeout(() => {
        fixture.exitCode = 0;
        setTimeout(() => {
          fixture.stdout.write('Private updater evidence: /private/tmp/cockpit-antigravity-update-Ab123z\n');
          fixture.emit('close');
        }, 50);
      }, 5);
      return fixture;
    });
    jest.doMock('fs/promises', () => ({
      __esModule: true,
      default: {
        realpath: async (value: string) => value,
        mkdtemp: async () => '/private/tmp/agy-compat-fixture',
        chmod: async () => {},
        open: async () => ({ writeFile: async () => {}, close: async () => {} }),
        readFile: fileRead,
        unlink,
        writeFile: async (_file: string, value: string) => { written.push(value); },
      },
    }));
    jest.doMock('child_process', () => ({ spawn, spawnSync: () => ({ stdout: '0123456789abcdef0123456789abcdef01234567' }) }));
    jest.doMock('../src/services/backends/antigravityProcess', () => ({
      ANTIGRAVITY_PROCESS_SCOPE_ENV: 'SCOPE',
      AntigravityProcessScope: jest.fn(() => ({ watch: jest.fn(), stop })),
    }));
    jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
    Object.defineProperty(process, 'version', version);
    delete process.env.ANTIGRAVITY_E2E;
    delete process.env.ANTIGRAVITY_COMPAT_ASSETS_READY;
    jest.restoreAllMocks();
    jest.dontMock('fs/promises');
    jest.dontMock('child_process');
    jest.dontMock('../src/services/backends/antigravityProcess');
    jest.resetModules();
  });

  test('waits final stdout close, validates required outcomes and removes only successful owner lock', async () => {
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await runAntigravityCompatibility(['--probe', 'updater'], makePins());
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(unlink).toHaveBeenCalledTimes(1);
    const report = JSON.parse(written[0]);
    expect(report).toMatchObject({
      passed: true,
      adapterRegistered: true,
      completeIntegrationCertified: false,
      executableUnchanged: true,
      helperUnchanged: true,
      cleanupVerified: true,
    });
    expect(spawn.mock.calls[0][2].env.ANTIGRAVITY_SAVED_AUTH_PROBE).toBeUndefined();
  });

  test('passes ANTIGRAVITY_SAVED_AUTH_PROBE and helper path only to saved-auth research probes and scrubs Cortex/PM2 env', async () => {
    const { buildAntigravityCompatChildEnv } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    const pins = await makePins()();
    const authEnv = buildAntigravityCompatChildEnv(
      { PATH: '/usr/bin', PM2_HOME: '/bad/pm2', COCKPIT_CORTEX_MCP_0_0: 'secret', AUTO_UPDATER_TEST_MODE: '1' },
      'auth',
      '/private/tmp/agy-compat-fixture',
      'token-1',
      pins,
    );
    expect(authEnv.ANTIGRAVITY_SAVED_AUTH_PROBE).toBe('1');
    expect(authEnv.ANTIGRAVITY_PROCESS_INSPECTOR).toBe('/reviewed/helper');
    expect(authEnv.PM2_HOME).toBeUndefined();
    expect(authEnv.COCKPIT_CORTEX_MCP_0_0).toBeUndefined();
    expect(authEnv.AUTO_UPDATER_TEST_MODE).toBeUndefined();

    expect(() => buildAntigravityCompatChildEnv({ PATH: '/usr/bin' }, 'macos', '/private/tmp/agy-compat-fixture', 'token-2', pins))
      .toThrow(/ANTIGRAVITY_COMPAT_ASSETS_READY=1/);
    const macosEnv = buildAntigravityCompatChildEnv(
      { PATH: '/usr/bin', ANTIGRAVITY_COMPAT_ASSETS_READY: '1' },
      'macos',
      '/private/tmp/agy-compat-fixture',
      'token-2',
      pins,
    );
    expect(macosEnv.ANTIGRAVITY_MACOS_ASSETS_READY).toBe('1');
    expect(macosEnv.ANTIGRAVITY_SAVED_AUTH_PROBE).toBeUndefined();
  });

  test.each(['native-failure', 'inner-unknown', 'cleanup-failure', 'pin-drift'])('retains lock on %s without retry', async kind => {
    if (kind === 'native-failure') spawn.mockImplementation(() => { setTimeout(() => { fixture.exitCode = 1; fixture.emit('close'); }, 5); return fixture; });
    if (kind === 'inner-unknown') fileRead.mockResolvedValue('{}');
    if (kind === 'cleanup-failure') stop.mockRejectedValue(new Error('private'));
    const pins = kind === 'pin-drift' ? makePins({ helperUnchanged: false }) : makePins();
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await expect(runAntigravityCompatibility(['--probe', 'updater'], pins)).rejects.toThrow();
    expect(unlink).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(written[0]).passed).toBe(false);
  });

  test('SIGTERM awaits active drain and preserves uncertain native ownership barrier', async () => {
    spawn.mockImplementation(() => { setTimeout(() => process.emit('SIGTERM'), 5); return fixture; });
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await expect(runAntigravityCompatibility(['--probe', 'updater'], makePins())).rejects.toThrow();
    expect(stop).toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  test.each(['report', 'cleanup'])('interrupt during asynchronous %s cannot publish successful catalog', async phase => {
    if (phase === 'report') {
      const prior = fileRead.getMockImplementation()!;
      fileRead.mockImplementation(async (file: string) => { if (!file.endsWith('compat.lock')) process.emit('SIGTERM'); return prior(file); });
    } else {
      let emitted = false;
      stop.mockImplementation(async () => { if (!emitted) { emitted = true; process.emit('SIGTERM'); } });
    }
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await expect(runAntigravityCompatibility(['--probe', 'updater'], makePins())).rejects.toThrow('interrupted');
    expect(JSON.parse(written[0]).passed).toBe(false);
    expect(unlink).not.toHaveBeenCalled();
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  test('listing catalog requires no native process, pin resolution or lock', async () => {
    delete process.env.ANTIGRAVITY_E2E;
    const pinSpy = jest.fn(makePins());
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await runAntigravityCompatibility(['--list'], pinSpy);
    expect(pinSpy).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(written).toEqual([]);
  });

  test('ingests registered-adapter compatibility-report.json paths as well as lifecycle report.json paths', async () => {
    fileRead.mockImplementation(async (file: string) => {
      if (file.endsWith('compat.lock')) return JSON.stringify({ pid: process.pid, root: '/private/tmp/agy-compat-fixture' });
      return JSON.stringify({
        passed: true, stage: 'complete', cleanupVerified: true, executableSha256: EXE_SHA,
        helperSha256: HELPER_SHA, promptRetried: false, inferenceAttempts: 1,
        memorySearches: 1, kbSearches: 1, permissionsAllowed: 2, exactAnswer: true, memoryTokenRevoked: true,
      });
    });
    spawn.mockImplementation(() => {
      setTimeout(() => {
        fixture.exitCode = 0;
        fixture.stdout.write('PASS native application MCP search probe. Private sanitized report: /private/tmp/ag-mcp-app-Ab123z/compatibility-report.json\n');
        fixture.emit('close');
      }, 5);
      return fixture;
    });
    const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
    await runAntigravityCompatibility(['--probe', 'mcp-search'], makePins());
    expect(fileRead.mock.calls.some(([file]) => file === '/private/tmp/ag-mcp-app-Ab123z/compatibility-report.json')).toBe(true);
    expect(unlink).toHaveBeenCalledTimes(1);
  });

  test('deadline expiry retires current probe and retains its uncertain cleanup lock', async () => {
    jest.useFakeTimers();
    spawn.mockImplementation(() => fixture);
    try {
      const { runAntigravityCompatibility } = require('../scripts/run-antigravity-compat') as typeof import('../scripts/run-antigravity-compat');
      const pending = runAntigravityCompatibility(['--probe', 'updater'], makePins());
      const rejected = expect(pending).rejects.toThrow();
      await jest.advanceTimersByTimeAsync(420_100);
      await rejected;
      expect(stop).toHaveBeenCalled();
      expect(unlink).not.toHaveBeenCalled();
      expect(spawn).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
