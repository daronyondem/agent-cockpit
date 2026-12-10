import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { CliProfile } from '../src/types';
import * as runtimeModule from '../src/services/backends/antigravityRuntime';
import * as helperModule from '../src/services/backends/antigravityNativeHelper';
import {
  ANTIGRAVITY_MIGRATION_WARNING,
  checkAntigravityMigrationProfile,
  isAntigravityMigrationRuntimePath,
} from '../src/services/antigravityMigration';

let root: string;
let profile: CliProfile;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity migration '));
  const command = path.join(root, 'agy command');
  // Executing an imported command during passive post-import checks would create this sentinel.
  await fs.writeFile(command, `#!/bin/sh\ntouch '${root}/executed'\n`, { mode: 0o700 });
  profile = {
    id: 'fixture-antigravity',
    name: 'Fixture Antigravity',
    harness: 'antigravity',
    authMode: 'account',
    command,
    createdAt: '',
    updatedAt: '',
  };
});

afterEach(async () => {
  jest.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

test('verified 1.5.9 executable and helper still report an unchecked-auth warning without claiming login', async () => {
  jest.spyOn(runtimeModule, 'resolveAntigravityChatRuntime').mockResolvedValueOnce({
    command: '/reviewed/agy',
    args: ['acp', '--stdio'],
    cwd: root,
    env: {},
    executable: { path: '/reviewed/agy', sha256: 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a', identity: 'pin' },
    fingerprint: 'fp',
    launchPolicy: 'local-reviewed-chat',
  });
  jest.spyOn(helperModule, 'resolveAntigravityNativeHelper').mockResolvedValueOnce({
    path: '/reviewed/helper',
    sha256: '54c1a500a1ad62f40fbf7ee2cecc29b0777b85ef8bbfa2362febdcffd7e49003',
    identity: 'helper-pin',
  });
  const result = await checkAntigravityMigrationProfile(profile, root);
  expect(result).toEqual({
    status: 'warning',
    message: expect.stringContaining('standalone Antigravity executable and packaged process helper are present'),
  });
  expect(result.message).toContain('Authentication has not been checked; run Check login');
  expect(ANTIGRAVITY_MIGRATION_WARNING).toContain('Check login');
});

test('never executes an imported script or unreviewed binary during post-import checks', async () => {
  const result = await checkAntigravityMigrationProfile(profile, root);
  expect(result).toMatchObject({
    status: 'warning',
    message: expect.stringContaining('executable or host platform is unsupported'),
  });
  await expect(fs.stat(path.join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' });
});

test('reports a missing executable without falling back to another command or running anything', async () => {
  profile.command = path.join(root, 'missing-agy');
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  Object.defineProperty(process, 'arch', { value: 'arm64' });
  try {
    const result = await checkAntigravityMigrationProfile(profile, root);
    expect(result.message).toContain('executable was not found');
    expect(result.message).toContain('Check login');
  } finally {
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
  }
});

test('reports unsupported host platform without executing the imported command', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  Object.defineProperty(process, 'arch', { value: 'x64' });
  try {
    const result = await checkAntigravityMigrationProfile(profile, root);
    expect(result.message).toContain('executable or host platform is unsupported');
  } finally {
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
  }
  await expect(fs.stat(path.join(root, 'executed'))).rejects.toMatchObject({ code: 'ENOENT' });
});

test.each([
  ['darwin', 'arm64'],
  ['linux', 'x64'],
  ['win32', 'x64'],
] as const)('rejects configDir and forbidden auth/home overrides on %s/%s without leaking environment secret values', async (hostPlatform, hostArch) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
  Object.defineProperty(process, 'platform', { value: hostPlatform });
  Object.defineProperty(process, 'arch', { value: hostArch });
  try {
    profile.configDir = path.join(root, 'custom-home');
    const withConfigDir = await checkAntigravityMigrationProfile(profile, root);
    expect(withConfigDir).toMatchObject({
      status: 'warning',
      detail: profile.configDir,
      message: expect.stringContaining('shared terminal authentication without a separate configDir'),
    });

    delete profile.configDir;
    profile.env = { GEMINI_API_KEY: 'super-secret-private-token' };
    const withEnv = await checkAntigravityMigrationProfile(profile, root);
    expect(withEnv.detail).toBeUndefined();
    expect(withEnv.message).toContain('shared terminal authentication');
    expect(JSON.stringify(withEnv)).not.toContain('super-secret-private-token');
  } finally {
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
  }
});

test('reports unavailable packaged helper when appRoot lacks verified native helper manifest', async () => {
  jest.spyOn(runtimeModule, 'resolveAntigravityChatRuntime').mockResolvedValueOnce({
    command: '/reviewed/agy',
    args: ['acp', '--stdio'],
    cwd: root,
    env: {},
    executable: { path: '/reviewed/agy', sha256: 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a', identity: 'pin' },
    fingerprint: 'fp',
    launchPolicy: 'local-reviewed-chat',
  });
  const result = await checkAntigravityMigrationProfile(profile, root, root);
  expect(result.message).toContain('packaged process helper is unavailable');
});

test('recognizes only reserved Antigravity mkdtemp folder segments', () => {
  const reserved = [
    'agent-cockpit-antigravity-check-Ab123z',
    'cockpit-antigravity-native-Ab123z',
    'cockpit-antigravity-saved-Ab123z',
    'cockpit-antigravity-fork-boundary-Ab123z',
    'cockpit-antigravity-update-Ab123z',
    'cockpit-antigravity-update-lifecycle-Ab123z',
    'ag-artifacts-Ab123z',
    'ag-chat-Ab123z',
    'ag-context-Ab123z',
    'ag-images-Ab123z',
    'ag-install-Ab123z',
    'ag-kb-Ab123z',
    'ag-macos-Ab123z',
    'ag-mcp-app-Ab123z',
    'ag-mcp-gov-Ab123z',
    'ag-media-Ab123z',
    'ag-processors-Ab123z',
    'ag-restricted-Ab123z',
    'ag-routine-Ab123z',
    'ag-ui-Ab123z',
    'ag-updates-Ab123z',
    'agy-compat-Ab123z',
    'agy-packaging-Ab123z',
  ];
  for (const folder of reserved) {
    expect(isAntigravityMigrationRuntimePath(`nested/${folder}/compatibility-report.json`)).toBe(true);
    expect(isAntigravityMigrationRuntimePath(folder)).toBe(true);
  }
  for (const safe of [
    'chat/settings.json',
    'notes/agent-cockpit-antigravity-check-guide.md',
    'ag-chat-Ab123z.md',
    'ag-unknown-Ab123z/file.txt',
    'antigravity/profile.json',
  ]) {
    expect(isAntigravityMigrationRuntimePath(safe)).toBe(false);
  }
});
