/** @jest-environment jsdom */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { execFileSync } from 'child_process';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  ANTIGRAVITY_INSTALL_DOCS,
  ANTIGRAVITY_INSTALL_MANIFEST_DEFAULT_URL,
  ANTIGRAVITY_MACOS_ARM64_ARCHIVE_SHA256,
  antigravityDefaultBinaryPath,
  antigravityInstallArchiveUrl,
  antigravityInstallCommand,
  antigravityInstallManifestUrl,
  antigravityPassiveEnv,
  antigravityVersionMatchesReviewed,
  discoverAntigravityCommand,
  parseAntigravityCliVersion,
} from '../src/services/antigravityInstallation';
import { ANTIGRAVITY_REVIEWED_SHA256, ANTIGRAVITY_REVIEWED_VERSION } from '../src/services/backends/antigravityRuntime';
import { InstallDoctorService } from '../src/services/installDoctorService';
import { loadFrontendModule } from './mobileModuleLoader';

describe('Antigravity optional standalone installation and doctor discovery (A42)', () => {
  let root: string;
  const originalEnv = process.env;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag install space '));
    process.env = { ...originalEnv, HOME: root, PATH: '/usr/bin:/bin', AUTO_UPDATER_TEST_MODE: 'true' };
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    Object.defineProperty(process, 'arch', { value: 'arm64' });
  });

  afterEach(() => {
    process.env = originalEnv;
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
    fs.rmSync(root, { recursive: true, force: true });
  });

  const binary = () => antigravityDefaultBinaryPath();

  function writePlaceholderBinary(target = binary()): void {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'placeholder-macho-binary', { mode: 0o755 });
  }

  function makeDoctor(opts: {
    installRunner?: jest.Mock;
    versionOutput?: string;
    sha256?: string;
    inspectorError?: Error;
  } = {}) {
    const commandRunner = jest.fn(async (command: string, args: string[], options?: { env?: NodeJS.ProcessEnv }) => {
      if (command === binary() || command.endsWith('/agy')) {
        expect(args).toEqual(['--version']);
        expect(options?.env?.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true');
        expect(options?.env?.AUTO_UPDATER_TEST_MODE).toBeUndefined();
        return fs.existsSync(command)
          ? { ok: true, stdout: opts.versionOutput ?? ANTIGRAVITY_REVIEWED_VERSION, stderr: '' }
          : { ok: false, stdout: '', stderr: '', error: 'not found' };
      }
      return { ok: true, stdout: command.endsWith('cortex') ? 'Cortex Code v1.2.35' : '1.0.0', stderr: '' };
    });
    const installRunner = opts.installRunner ?? jest.fn().mockResolvedValue({ ok: true, stdout: 'installed', stderr: '' });
    const inspectAntigravity = jest.fn(async (command: string) => {
      if (opts.inspectorError) throw opts.inspectorError;
      return { path: fs.realpathSync(command), sha256: opts.sha256 ?? ANTIGRAVITY_REVIEWED_SHA256, identity: '["1"]' };
    });
    const service = new InstallDoctorService({
      appRoot: root,
      dataRoot: path.join(root, 'data'),
      installStateService: { getStatus: () => ({ channel: 'dev', appDir: root }) } as any,
      commandRunner,
      installRunner,
      inspectAntigravity,
      detectHomebrew: async () => false,
      detectPandoc: async () => ({ available: false, binaryPath: null, version: null, checkedAt: '' }),
      detectLibreOffice: async () => ({ available: false, binaryPath: null, checkedAt: '' }),
    });
    return { service, commandRunner, installRunner, inspectAntigravity };
  }

  test('missing CLI is optional, exposes manifest-backed standalone install + docs without npm, and discovers ~/.local/bin/agy across CLI versions without PATH edits', async () => {
    const { service } = makeDoctor({
      versionOutput: '1.5.28',
      sha256: crypto.createHash('sha256').update('1.5.28').digest('hex'),
    });
    const missing = (await service.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    expect(missing).toMatchObject({ status: 'warning', required: false, summary: 'Google Antigravity CLI is not ready.' });
    expect(missing.installActions?.map(item => item.id)).toEqual(['antigravity-cli:official-install', 'antigravity-cli:docs']);
    const installCmd = missing.installActions?.find(item => item.id === 'antigravity-cli:official-install')?.command?.join('\n') || '';
    expect(installCmd).not.toContain('npm');
    expect(installCmd).not.toContain(' install');
    expect(installCmd).toContain(ANTIGRAVITY_INSTALL_MANIFEST_DEFAULT_URL);
    expect(installCmd).toContain('expected_sha512');

    writePlaceholderBinary();
    const ready = (await service.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    expect(ready).toMatchObject({ status: 'ok', required: false });
    expect(ready.summary).toContain('1.5.28 responded');
    expect(ready.summary).toContain('Login has not been checked.');
    expect(ready.installActions).toBeUndefined();
    expect(process.env.PATH).toBe('/usr/bin:/bin');
  });

  test('runs standalone install when absent, verifies detection, and refuses overwrite when a binary already exists', async () => {
    const install = jest.fn(async () => {
      writePlaceholderBinary();
      return { ok: true, stdout: 'installed', stderr: '' };
    });
    const { service, commandRunner } = makeDoctor({ installRunner: install, versionOutput: '1.5.28' });
    const result = await service.runInstallAction('antigravity-cli:official-install');
    expect(result.success).toBe(true);
    expect(commandRunner).toHaveBeenCalledWith(fs.realpathSync(binary()), ['--version'], expect.objectContaining({
      env: expect.objectContaining({ AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }),
    }));
    expect(result.doctor?.checks.find(item => item.id === 'antigravity-cli')?.status).toBe('ok');

    // Once present, the install action is no longer offered.
    const secondAttempt = await service.runInstallAction('antigravity-cli:official-install');
    expect(secondAttempt.success).toBe(false);
    expect(secondAttempt.error).toBe('Install action not found.');
  });

  test('warns without offering overwrite when an existing file is a script wrapper or reports an invalid version', async () => {
    writePlaceholderBinary();
    const wrapperDoctor = makeDoctor({ inspectorError: new Error('Not native') });
    const wrapperCheck = (await wrapperDoctor.service.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    expect(wrapperCheck.status).toBe('warning');
    expect(wrapperCheck.summary).toContain('not a standalone macOS arm64 binary');
    expect(wrapperCheck.installActions?.map(item => item.id)).toEqual(['antigravity-cli:docs']);

    const badVersionDoctor = makeDoctor({ versionOutput: 'invalid-version-output' });
    const badVersionCheck = (await badVersionDoctor.service.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    expect(badVersionCheck.status).toBe('warning');
    expect(badVersionCheck.summary).toContain('did not report a valid version');
    expect(badVersionCheck.installActions?.map(item => item.id)).toEqual(['antigravity-cli:docs']);
  });

  test('fails closed if installer exits 0 without a responding binary or if manifest/archive checksum mismatches and cleans temp staging', async () => {
    const { service } = makeDoctor();
    const noBinary = await service.runInstallAction('antigravity-cli:official-install');
    expect(noBinary.success).toBe(false);
    expect(noBinary.error).toContain('refreshed standalone binary and version verification');

    const badArchive = path.join(root, 'bad.tar.gz');
    fs.writeFileSync(badArchive, 'corrupted-archive');
    const tempDir = path.join(root, 'tmp');
    fs.mkdirSync(tempDir);

    // Explicit archive URL override path with SHA-256 verification.
    const explicitArchiveCmd = antigravityInstallCommand({
      ...process.env,
      ANTIGRAVITY_INSTALL_ARCHIVE_URL: pathToFileURL(badArchive).href,
    })!;
    expect(explicitArchiveCmd.join('\n')).toContain(ANTIGRAVITY_MACOS_ARM64_ARCHIVE_SHA256);
    expect(() => execFileSync(explicitArchiveCmd[0], explicitArchiveCmd.slice(1), {
      env: { ...process.env, HOME: root, TMPDIR: tempDir },
      stdio: 'pipe',
    })).toThrow();
    expect(fs.readdirSync(tempDir)).toEqual([]);
    expect(fs.existsSync(binary())).toBe(false);

    // Manifest URL path with SHA-512 verification.
    const badManifest = path.join(root, 'darwin_arm64.json');
    fs.writeFileSync(badManifest, JSON.stringify({
      version: '1.5.28',
      url: pathToFileURL(badArchive).href,
      sha512: 'f'.repeat(128),
    }));
    const manifestCmd = antigravityInstallCommand({
      ...process.env,
      ANTIGRAVITY_INSTALL_MANIFEST_URL: pathToFileURL(badManifest).href,
    })!;
    expect(() => execFileSync(manifestCmd[0], manifestCmd.slice(1), {
      env: { ...process.env, HOME: root, TMPDIR: tempDir },
      stdio: 'pipe',
    })).toThrow();
    expect(fs.readdirSync(tempDir)).toEqual([]);
    expect(fs.existsSync(binary())).toBe(false);
  });

  test.each([['darwin', 'x64'], ['linux', 'x64'], ['win32', 'x64']])('keeps %s/%s documentation-only without running binary checks', async (target, cpu) => {
    Object.defineProperty(process, 'platform', { value: target });
    Object.defineProperty(process, 'arch', { value: cpu });
    expect(antigravityInstallCommand()).toBeNull();
    const { service, commandRunner } = makeDoctor();
    const check = (await service.getStatus()).checks.find(item => item.id === 'antigravity-cli')!;
    expect(check).toMatchObject({ status: 'warning', required: false });
    expect(check.installActions).toEqual([{ id: 'antigravity-cli:docs', kind: 'link', label: 'Open docs', href: ANTIGRAVITY_INSTALL_DOCS }]);
    expect(commandRunner.mock.calls.some(([cmd]) => String(cmd).includes('agy'))).toBe(false);
  });

  test('validates archive/manifest URL format, version helpers, PATH discovery, and passive env scrubbing', () => {
    expect(() => antigravityInstallArchiveUrl({ ANTIGRAVITY_INSTALL_ARCHIVE_URL: 'http://insecure.example/agy.tar.gz' })).toThrow(/https:\/\/ or file:\/\//);
    expect(() => antigravityInstallArchiveUrl({ ANTIGRAVITY_INSTALL_ARCHIVE_URL: 'https://bad.example/a\nb' })).toThrow(/https:\/\/ or file:\/\//);
    expect(() => antigravityInstallArchiveUrl({ ANTIGRAVITY_INSTALL_ARCHIVE_URL: 'not a valid url' })).toThrow(/https:\/\/ or file:\/\//);
    expect(() => antigravityInstallManifestUrl({ ANTIGRAVITY_INSTALL_MANIFEST_URL: 'http://insecure.example/manifest.json' })).toThrow(/https:\/\/, file:\/\/, or loopback http:\/\//);
    expect(() => antigravityInstallManifestUrl({ ANTIGRAVITY_INSTALL_MANIFEST_URL: 'https://bad.example/a\nb' })).toThrow(/https:\/\/, file:\/\/, or loopback http:\/\//);
    expect(() => antigravityInstallManifestUrl({ ANTIGRAVITY_INSTALL_MANIFEST_URL: 'not a valid url' })).toThrow(/https:\/\/, file:\/\/, or loopback http:\/\//);
    expect(antigravityInstallManifestUrl({ ANTIGRAVITY_INSTALL_MANIFEST_URL: 'http://127.0.0.1:41111/darwin_arm64.json' })).toBe('http://127.0.0.1:41111/darwin_arm64.json');
    expect(() => antigravityInstallCommand({
      ANTIGRAVITY_INSTALL_ARCHIVE_URL: 'https://example.com/agy.tar.gz',
      ANTIGRAVITY_INSTALL_ARCHIVE_SHA256: 'short',
    })).toThrow(/64-character hex/);
    expect(parseAntigravityCliVersion('v1.5.28\n')).toBe('1.5.28');
    expect(parseAntigravityCliVersion('not-a-version')).toBeNull();
    expect(antigravityVersionMatchesReviewed('1.5.9\n')).toBe(true);
    expect(antigravityVersionMatchesReviewed('1.5.28\n')).toBe(false);

    const customBin = path.join(root, 'custom bin');
    fs.mkdirSync(customBin, { recursive: true });
    fs.writeFileSync(path.join(customBin, 'agy'), 'x', { mode: 0o755 });
    expect(discoverAntigravityCommand({ HOME: path.join(root, 'empty'), PATH: `./relative:${customBin}` })).toBe(path.join(customBin, 'agy'));
    expect(antigravityPassiveEnv({ AUTO_UPDATER_TEST_MODE: 'true', HOME: root })).toEqual({
      HOME: root,
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    });
  });

  test('WelcomeScreen renders Antigravity CLI row without guided Authenticate controls', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const customApi = {
      getInstallStatus: jest.fn().mockResolvedValue({ channel: 'dev' }),
      auth: { status: jest.fn().mockResolvedValue({}) },
      getInstallDoctor: jest.fn().mockResolvedValue({
        overallStatus: 'warning',
        checks: [{
          id: 'antigravity-cli',
          label: 'Google Antigravity CLI',
          required: false,
          status: 'warning',
          summary: 'Google Antigravity CLI is not ready.',
          installActions: [
            { id: 'antigravity-cli:official-install', kind: 'command', label: 'Install Google Antigravity' },
            { id: 'antigravity-cli:docs', kind: 'link', label: 'Open docs', href: ANTIGRAVITY_INSTALL_DOCS },
          ],
        }],
      }),
      runInstallAction: jest.fn().mockResolvedValue({
        success: true,
        steps: [],
        doctor: {
          checks: [{
            id: 'antigravity-cli',
            label: 'Google Antigravity CLI',
            required: false,
            status: 'ok',
            summary: 'Google Antigravity CLI 1.5.28 responded. Login has not been checked.',
          }],
        },
      }),
    };
    const { WelcomeScreen: IsolatedWelcome } = loadFrontendModule('web/AgentCockpitWeb/src/welcomeScreen.jsx', {
      react: require('react'),
      'react/jsx-runtime': require('react/jsx-runtime'),
      './api.js': { AgentApi: customApi },
      './icons.jsx': { Ico: new Proxy({}, { get: () => () => null }) },
      './shellState.jsx': { ScreenLoading: () => null },
      './cortexSetup.jsx': { CortexSetup: () => null },
    }, { window });
    const container = document.createElement('div');
    document.body.append(container);
    const reactRoot: Root = createRoot(container);
    try {
      await act(async () => reactRoot.render(createElement(IsolatedWelcome, { onDone: jest.fn(), onOpenSettings: jest.fn() })));
      expect(container.textContent).toContain('Google Antigravity CLI is not ready.');
      expect(container.textContent).not.toContain('Authenticate');
      const installBtn = Array.from(container.querySelectorAll('button')).find(btn => btn.textContent?.includes('Install Google Antigravity'))!;
      expect(installBtn).toBeDefined();
      await act(async () => installBtn.click());
      expect(customApi.runInstallAction).toHaveBeenCalledWith('antigravity-cli:official-install');
      expect(container.textContent).toContain('Login has not been checked.');
    } finally {
      await act(async () => reactRoot.unmount());
      container.remove();
    }
  });
});
