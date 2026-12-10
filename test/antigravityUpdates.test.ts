import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  antigravityExplicitUpdateEnv,
  antigravityLatestManifestVersion,
  antigravityManifestUrl,
  antigravityPostUpdateVerified,
  isNewerAntigravityVersion,
  probeAntigravityUpdateInstallation,
  resolveAntigravityUpdateRuntime,
} from '../src/services/antigravityUpdates';
import { ANTIGRAVITY_REVIEWED_SHA256 } from '../src/services/backends/antigravityRuntime';
import { AntigravityAdapter } from '../src/services/backends/antigravity';
import { AntigravitySessions } from '../src/services/backends/antigravitySessions';
import { CliUpdateService } from '../src/services/cliUpdateService';
import type { CliProfile, Settings } from '../src/types';

describe('Antigravity CLI update policy, passive checks, and active-work reservation (A43)', () => {
  let root: string;
  const originalEnv = process.env;
  const originalFetch = globalThis.fetch;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-updates-test-'));
    process.env = { ...originalEnv, HOME: root, PATH: '/usr/bin:/bin', AUTO_UPDATER_TEST_MODE: 'true' };
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    Object.defineProperty(process, 'arch', { value: 'arm64' });
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeFakeMachO(target: string, body = 'macho-fixture', mode = 0o755): void {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const header = Buffer.alloc(64);
    header.writeUInt32LE(0xfeedfacf, 0);
    header.writeUInt32LE(0x0100000c, 4);
    header.writeUInt32LE(2, 12);
    fs.writeFileSync(target, Buffer.concat([header, Buffer.from(body)]), { mode });
  }

  test('resolveAntigravityUpdateRuntime strips profile secrets/auth homes and explicit update env strips AGY_CLI_DISABLE_AUTO_UPDATE', () => {
    const profile: CliProfile = {
      id: 'ag-1',
      name: 'Antigravity',
      harness: 'antigravity',
      authMode: 'account',
      configDir: path.join(root, 'isolated'),
      env: {
        GEMINI_API_KEY: 'secret-value',
        AGY_CLI_DISABLE_AUTO_UPDATE: 'false',
        AUTO_UPDATER_TEST_MODE: 'true',
        PATH: '/custom/bin:/usr/bin',
      },
      createdAt: '',
      updatedAt: '',
    };
    const runtime = resolveAntigravityUpdateRuntime(profile, root);
    expect(runtime.command).toBe(path.join(root, '.local/bin/agy'));
    expect(runtime.env.GEMINI_API_KEY).toBeUndefined();
    expect(runtime.env.AUTO_UPDATER_TEST_MODE).toBeUndefined();
    expect(runtime.env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true');
    expect(runtime.env.HOME).toBe(root);
    expect(runtime.env.PATH).toBe('/custom/bin:/usr/bin');

    const explicitEnv = antigravityExplicitUpdateEnv(runtime.env);
    expect(explicitEnv.AGY_CLI_DISABLE_AUTO_UPDATE).toBeUndefined();
    expect(explicitEnv.AUTO_UPDATER_TEST_MODE).toBeUndefined();
    expect(explicitEnv.HOME).toBe(root);
  });

  test('enables Codex-style in-place updates without blocking cautions when upstream manifest is newer or equal', async () => {
    const targetPath = path.join(root, '.local/bin/agy');
    writeFakeMachO(targetPath);
    const execVersion = jest.fn(async () => '1.5.9\n');
    const verified = jest.fn(async () => {});
    const available = await probeAntigravityUpdateInstallation(
      { command: targetPath, env: { HOME: root, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } },
      execVersion,
      {
        inspect: async command => ({ path: command, sha256: ANTIGRAVITY_REVIEWED_SHA256, identity: '["1"]' }),
        verify: verified,
        fetchLatestVersion: async () => '1.5.28',
      },
    );
    expect(execVersion).toHaveBeenCalledWith(targetPath, ['--version']);
    expect(verified).toHaveBeenCalledTimes(1);
    expect(available).toMatchObject({
      installMethod: 'self-update',
      currentVersion: '1.5.9',
      latestVersion: '1.5.28',
      updateAvailable: true,
      updateSupported: true,
      updateCommand: [targetPath, 'update'],
      blocksAutoUpdate: false,
      lastError: null,
      updateCaution: null,
    });

    const current = await probeAntigravityUpdateInstallation(
      { command: targetPath, env: { HOME: root, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } },
      async () => '1.5.28\n',
      {
        inspect: async command => ({ path: command, sha256: 'b'.repeat(64), identity: '["2"]' }),
        verify: verified,
        fetchLatestVersion: async () => '1.5.28',
      },
    );
    expect(current).toMatchObject({
      installMethod: 'self-update',
      currentVersion: '1.5.28',
      latestVersion: '1.5.28',
      updateAvailable: false,
      updateSupported: true,
      updateCommand: [targetPath, 'update'],
      blocksAutoUpdate: false,
      lastError: null,
      updateCaution: null,
    });
  });

  test('never executes scripts or wrappers and reports Homebrew/non-writable installations as unknown method', async () => {
    const scriptPath = path.join(root, '.local/bin/agy');
    fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
    fs.writeFileSync(scriptPath, '#!/bin/sh\necho 1.5.9\n', { mode: 0o755 });
    const execVersion = jest.fn();
    const scriptStatus = await probeAntigravityUpdateInstallation(
      { command: scriptPath, env: { HOME: root } },
      execVersion,
    );
    expect(execVersion).not.toHaveBeenCalled();
    expect(scriptStatus.installMethod).toBe('unknown');
    expect(scriptStatus.updateSupported).toBe(false);
    expect(scriptStatus.lastError).toContain('scripts and wrappers are never executed');

    const caskBin = path.join(root, 'Caskroom/antigravity-cli/1.5.27/agy');
    writeFakeMachO(caskBin, 'homebrew-cask-binary');
    const caskStatus = await probeAntigravityUpdateInstallation(
      { command: caskBin, env: { HOME: root } },
      async () => '1.5.27',
      {
        inspect: async command => ({ path: command, sha256: 'c'.repeat(64), identity: '["3"]' }),
        verify: async () => {},
        fetchLatestVersion: async () => '1.5.28',
      },
    );
    expect(caskStatus).toMatchObject({
      installMethod: 'unknown',
      currentVersion: '1.5.27',
      latestVersion: '1.5.28',
      updateAvailable: true,
      updateSupported: false,
      updateCommand: null,
      blocksAutoUpdate: false,
      updateCaution: null,
    });
  });

  test('CliUpdateService enforces pre/post active-work reservation, strips AGY_CLI_DISABLE_AUTO_UPDATE on update, drains runtime, and verifies updated version', async () => {
    const targetPath = path.join(root, '.local/bin/agy');
    writeFakeMachO(targetPath, 'installed-1.5.9');
    let currentSha = ANTIGRAVITY_REVIEWED_SHA256;
    let currentVer = '1.5.9';
    const updatedSha = crypto.createHash('sha256').update('updated-1.5.28').digest('hex');

    const inspectSpy = jest.spyOn(require('../src/services/backends/antigravityRuntime'), 'inspectAntigravityExecutable')
      .mockImplementation(async (cmd: unknown) => ({
        path: fs.realpathSync(String(cmd)),
        sha256: currentSha,
        identity: `["${currentSha}"]`,
      }));
    const verifySpy = jest.spyOn(require('../src/services/backends/antigravityRuntime'), 'verifyAntigravityExecutable')
      .mockResolvedValue(undefined);

    globalThis.fetch = jest.fn(async () => new Response(JSON.stringify({ version: '1.5.28' }), { status: 200 })) as any;

    try {
      const profile: CliProfile = { id: 'ag-1', name: 'Antigravity', harness: 'antigravity', authMode: 'account', createdAt: '', updatedAt: '' };
      const settings: Settings = { theme: 'light', sendBehavior: 'enter', systemPrompt: '', cliProfiles: [profile] };
      const service = new CliUpdateService(root);
      const execCalls: Array<{ cmd: string; args: string[]; env: NodeJS.ProcessEnv }> = [];
      let failNextUpdate = true;

      (service as any)._exec = jest.fn(async (cmd: string, args: string[], env: NodeJS.ProcessEnv) => {
        execCalls.push({ cmd, args, env });
        if (args[0] === '--version') {
          expect(env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true');
          return `${currentVer}\n`;
        }
        if (args[0] === 'update') {
          expect(env.AGY_CLI_DISABLE_AUTO_UPDATE).toBeUndefined();
          if (failNextUpdate) {
            failNextUpdate = false;
            throw new Error('upstream download interrupted');
          }
          currentSha = updatedSha;
          currentVer = '1.5.28';
          return 'updated to 1.5.28\n';
        }
        throw new Error(`Unexpected args: ${args.join(' ')}`);
      });

      const checked = await service.checkNow(async () => settings);
      expect(checked.items).toHaveLength(1);
      const item = checked.items[0];
      expect(item).toMatchObject({
        currentVersion: '1.5.9',
        latestVersion: '1.5.28',
        updateAvailable: true,
        updateSupported: true,
        updateCaution: null,
        blocksAutoUpdate: false,
        updateCommand: [fs.realpathSync(targetPath), 'update'],
      });

      // Active work blocks before execution.
      const blocked = await service.triggerUpdate(item.id, {
        loadSettings: async () => settings,
        hasActiveStreams: () => true,
      });
      expect(blocked.success).toBe(false);
      expect(execCalls.some(call => call.args[0] === 'update')).toBe(false);

      // Single-attempt failure drains runtime and never retries automatically.
      const onUpdatedFailure = jest.fn(async () => {});
      const failed = await service.triggerUpdate(item.id, {
        loadSettings: async () => settings,
        hasActiveStreams: () => false,
        onUpdated: onUpdatedFailure,
      });
      expect(failed.success).toBe(false);
      expect(failed.error).toContain('upstream download interrupted');
      expect(onUpdatedFailure).toHaveBeenCalledTimes(1);
      expect(execCalls.filter(call => call.args[0] === 'update')).toHaveLength(1);

      // Explicit second call succeeds, drains runtime, and verifies updated 1.5.28 build.
      const onUpdatedSuccess = jest.fn(async () => {});
      const succeeded = await service.triggerUpdate(item.id, {
        loadSettings: async () => settings,
        hasActiveStreams: () => false,
        onUpdated: onUpdatedSuccess,
      });
      expect(succeeded.success).toBe(true);
      expect(onUpdatedSuccess).toHaveBeenCalledTimes(1);
      expect(succeeded.item).toMatchObject({
        currentVersion: '1.5.28',
        latestVersion: '1.5.28',
        updateAvailable: false,
        updateSupported: true,
        updateCaution: null,
      });
      expect(await antigravityPostUpdateVerified(succeeded.item!, '1.5.28')).toBe(true);
      expect(await antigravityPostUpdateVerified({ ...succeeded.item!, currentVersion: '1.5.9' }, '1.5.28')).toBe(false);
    } finally {
      inspectSpy.mockRestore();
      verifySpy.mockRestore();
    }
  });

  test('AntigravityAdapter.hasActiveWork, semver comparison, error branches, and non-macOS platform handling', async () => {
    expect(isNewerAntigravityVersion('1.5.28', '1.5.9')).toBe(true);
    expect(isNewerAntigravityVersion('1.5.9', '1.5.28')).toBe(false);
    expect(isNewerAntigravityVersion('1.5.28', '1.5.28')).toBe(false);
    expect(isNewerAntigravityVersion('1.5.28', '1.5.28-rc.1')).toBe(true);
    expect(isNewerAntigravityVersion('1.5.28-rc.2', '1.5.28-rc.1')).toBe(true);
    expect(isNewerAntigravityVersion(null, '1.5.9')).toBe(false);
    expect(isNewerAntigravityVersion('invalid', '1.5.9')).toBe(false);

    expect(() => antigravityManifestUrl({ ANTIGRAVITY_UPDATE_MANIFEST_URL: 'http://example.com/darwin_arm64.json' })).toThrow(/https:\/\//);
    expect(() => antigravityManifestUrl({ ANTIGRAVITY_UPDATE_MANIFEST_URL: 'https://bad.example/a\nb' })).toThrow(/Invalid/);
    expect(() => antigravityManifestUrl({ ANTIGRAVITY_UPDATE_MANIFEST_URL: ':::not-a-url' })).toThrow(/Invalid/);
    expect(antigravityManifestUrl({ ANTIGRAVITY_UPDATE_MANIFEST_URL: 'http://127.0.0.1:41234/darwin_arm64.json' })).toBe('http://127.0.0.1:41234/darwin_arm64.json');

    globalThis.fetch = jest.fn(async () => new Response('unavailable', { status: 503 })) as any;
    await expect(antigravityLatestManifestVersion()).rejects.toThrow(/HTTP 503/);

    globalThis.fetch = jest.fn(async () => new Response(JSON.stringify({ version: 'not-semver!' }), { status: 200 })) as any;
    await expect(antigravityLatestManifestVersion()).rejects.toThrow(/invalid version/);

    const relRuntime = resolveAntigravityUpdateRuntime({
      id: 'rel', name: 'rel', harness: 'antigravity', authMode: 'account', command: './relative/agy', createdAt: '', updatedAt: '',
    }, root);
    expect(relRuntime.command).toBe('./relative/agy');
    const relProbe = await probeAntigravityUpdateInstallation(relRuntime, async () => '1.5.9');
    expect(relProbe.installMethod).toBe('unknown');
    expect(relProbe.lastError).toContain('absolute standalone executable');

    const missingProbe = await probeAntigravityUpdateInstallation(
      { command: path.join(root, '.local/bin/missing-agy'), env: { HOME: root } },
      async () => '1.5.9',
    );
    expect(missingProbe.installMethod).toBe('missing');

    const targetPath = path.join(root, '.local/bin/agy');
    writeFakeMachO(targetPath);
    const unparseable = await probeAntigravityUpdateInstallation(
      { command: targetPath, env: { HOME: root } },
      async () => 'not-a-version-line',
      {
        inspect: async cmd => ({ path: cmd, sha256: ANTIGRAVITY_REVIEWED_SHA256, identity: '[]' }),
        verify: async () => {},
      },
    );
    expect(unparseable.installMethod).toBe('unknown');
    expect(unparseable.lastError).toContain('Could not parse');

    const manifestFailed = await probeAntigravityUpdateInstallation(
      { command: targetPath, env: { HOME: root } },
      async () => '1.5.9',
      {
        inspect: async cmd => ({ path: cmd, sha256: ANTIGRAVITY_REVIEWED_SHA256, identity: '[]' }),
        verify: async () => {},
        fetchLatestVersion: async () => { throw new Error('manifest offline'); },
      },
    );
    expect(manifestFailed.lastError).toBe('manifest offline');
    expect(manifestFailed.updateSupported).toBe(true);
    expect(manifestFailed.updateAvailable).toBe(false);

    expect(await antigravityPostUpdateVerified({ resolvedPath: null, currentVersion: '1.5.28' } as any)).toBe(false);
    expect(await antigravityPostUpdateVerified(
      { resolvedPath: '/nonexistent/agy', currentVersion: '1.5.28' } as any,
      '1.5.28',
      async () => { throw new Error('missing'); },
    )).toBe(false);

    Object.defineProperty(process, 'platform', { value: 'win32' });
    Object.defineProperty(process, 'arch', { value: 'x64' });
    const winRuntime = resolveAntigravityUpdateRuntime({
      id: 'win', name: 'win', harness: 'antigravity', authMode: 'account', env: { Path: 'C:\\Tools' }, createdAt: '', updatedAt: '',
    }, root);
    expect(winRuntime.command).toBe('agy.exe');
    const winProbe = await probeAntigravityUpdateInstallation({ command: 'C:\\agy.exe', env: {} }, async () => '1.5.9');
    expect(winProbe.updateSupported).toBe(false);
    expect(winProbe.blocksAutoUpdate).toBe(true);

    const sessions = new AntigravitySessions();
    const adapter = new AntigravityAdapter({ workingDir: root, sessions });
    expect(adapter.hasActiveWork()).toBe(false);
    await adapter.shutdown({ permanent: true });
  });
});
