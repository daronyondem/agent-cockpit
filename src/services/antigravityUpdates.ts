import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AntigravityExecutablePin, CliProfile, CliUpdateStatus } from '../types';
import { antigravityDefaultBinaryPath, antigravityPassiveEnv } from './antigravityInstallation';
import {
  inspectAntigravityExecutable,
  verifyAntigravityExecutable,
} from './backends/antigravityRuntime';
import { isValidAntigravityVersion } from './backends/antigravityProtocol';

export const ANTIGRAVITY_DARWIN_ARM64_MANIFEST_URL = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/darwin_arm64.json';

export function isNewerAntigravityVersion(remote: string | null, local: string | null): boolean {
  if (!remote || !local) return false;
  const pattern = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  const r = remote.match(pattern);
  const l = local.match(pattern);
  if (!r || !l) return false;
  for (let i = 1; i <= 3; i += 1) {
    if (BigInt(r[i]) !== BigInt(l[i])) return BigInt(r[i]) > BigInt(l[i]);
  }
  if (!r[4] || !l[4]) return !r[4] && Boolean(l[4]);
  const rp = r[4].split('.');
  const lp = l[4].split('.');
  for (let i = 0; i < Math.max(rp.length, lp.length); i += 1) {
    if (rp[i] === undefined || lp[i] === undefined) return lp[i] === undefined;
    if (rp[i] === lp[i]) continue;
    const rn = /^\d+$/.test(rp[i]);
    const ln = /^\d+$/.test(lp[i]);
    if (rn && ln) return BigInt(rp[i]) > BigInt(lp[i]);
    if (rn !== ln) return !rn;
    return rp[i] > lp[i];
  }
  return false;
}

export function antigravityExplicitUpdateEnv(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  delete env.AGY_CLI_DISABLE_AUTO_UPDATE;
  delete env.AUTO_UPDATER_TEST_MODE;
  return env;
}

function safeRealpath(candidate: string): string | null {
  try {
    return fs.realpathSync(candidate);
  } catch {
    return null;
  }
}

/** Shared executable inspection never adopts profile auth homes, overrides or secrets. */
export function resolveAntigravityUpdateRuntime(profile: CliProfile, _cwd: string): { command: string; displayCommand?: string; env: NodeJS.ProcessEnv } {
  const searchPath = process.platform === 'win32'
    ? Object.entries(profile.env || {}).filter(([key]) => key.toUpperCase() === 'PATH').at(-1)?.[1]
    : profile.env?.PATH;
  const home = process.env.HOME || os.homedir();
  const env = antigravityPassiveEnv({
    PATH: searchPath || process.env.PATH || '',
    HOME: home,
    ...(process.env.ANTIGRAVITY_UPDATE_MANIFEST_URL ? { ANTIGRAVITY_UPDATE_MANIFEST_URL: process.env.ANTIGRAVITY_UPDATE_MANIFEST_URL } : {}),
  });
  const raw = profile.command?.trim() || (process.platform === 'darwin'
    ? antigravityDefaultBinaryPath(env)
    : process.platform === 'win32' ? 'agy.exe' : 'agy');
  if (raw.includes('\0') || (!path.isAbsolute(raw) && (raw.includes('/') || raw.includes('\\')))) {
    return { command: raw, displayCommand: raw, env };
  }
  if (path.isAbsolute(raw)) {
    return { command: path.resolve(raw), displayCommand: raw, env };
  }
  const executableName = process.platform === 'win32' && !/\.exe$/i.test(raw) ? `${raw}.exe` : raw;
  const candidates = [
    ...(process.platform === 'darwin' ? [antigravityDefaultBinaryPath(env)] : []),
    ...(env.PATH || '')
      .split(process.platform === 'win32' ? ';' : path.delimiter)
      .filter(dir => path.isAbsolute(dir))
      .map(dir => path.join(dir, executableName)),
  ];
  const resolved = candidates.find(candidate => {
    try {
      fs.lstatSync(candidate);
      return true;
    } catch {
      return false;
    }
  }) || (process.platform === 'darwin' ? antigravityDefaultBinaryPath(env) : raw);
  return { command: resolved, displayCommand: raw, env };
}

export function antigravityManifestUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.ANTIGRAVITY_UPDATE_MANIFEST_URL?.trim() || ANTIGRAVITY_DARWIN_ARM64_MANIFEST_URL;
  if (/[\r\n\0]/.test(raw)) throw new Error('Invalid Antigravity manifest URL.');
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Invalid Antigravity manifest URL.');
  }
  const isLocalHttp = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Antigravity manifest URL must use https:// (or loopback http:// in disposable tests).');
  }
  return parsed.href;
}

export async function antigravityLatestManifestVersion(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const url = antigravityManifestUrl(env);
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) {
    throw new Error(`Google Antigravity manifest check failed (HTTP ${response.status}).`);
  }
  const body = await response.json() as { version?: unknown };
  const version = typeof body?.version === 'string' ? body.version.trim() : '';
  if (!isValidAntigravityVersion(version)) {
    throw new Error('Google Antigravity manifest returned an invalid version.');
  }
  return version;
}

function parseAntigravityVersion(output: string): string | null {
  const line = output.split(/\r?\n/).find(Boolean)?.trim() || '';
  const match = line.match(/^v?(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?)$/);
  return match && isValidAntigravityVersion(match[1]) ? match[1] : null;
}

function isUserWritableStandalonePath(targetCommand: string, resolvedPath: string): boolean {
  if (/(?:^|\/)(?:Caskroom|Cellar)\//.test(targetCommand) || /(?:^|\/)(?:Caskroom|Cellar)\//.test(resolvedPath)) {
    return false;
  }
  try {
    fs.accessSync(resolvedPath, fs.constants.W_OK);
    fs.accessSync(path.dirname(resolvedPath), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export type AntigravityUpdateProbeFields = Pick<
  CliUpdateStatus,
  | 'resolvedPath'
  | 'installMethod'
  | 'currentVersion'
  | 'latestVersion'
  | 'updateAvailable'
  | 'updateSupported'
  | 'updateCommand'
  | 'lastCheckAt'
  | 'lastError'
  | 'updateCaution'
  | 'blocksAutoUpdate'
>;

export async function probeAntigravityUpdateInstallation(
  target: { command: string; env: NodeJS.ProcessEnv },
  execVersion: (command: string, args: string[]) => Promise<string>,
  deps: {
    inspect?: (command: string) => Promise<AntigravityExecutablePin>;
    verify?: (pin: AntigravityExecutablePin) => Promise<void>;
    fetchLatestVersion?: (env: NodeJS.ProcessEnv) => Promise<string>;
  } = {},
): Promise<AntigravityUpdateProbeFields> {
  const now = new Date().toISOString();
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    return {
      resolvedPath: null,
      installMethod: 'unknown',
      currentVersion: null,
      latestVersion: null,
      updateAvailable: false,
      updateSupported: false,
      updateCommand: null,
      lastCheckAt: now,
      lastError: 'Updating Google Antigravity from Agent Cockpit is currently supported only on macOS arm64.',
      updateCaution: null,
      blocksAutoUpdate: true,
    };
  }
  if (!path.isAbsolute(target.command)) {
    return {
      resolvedPath: null,
      installMethod: 'unknown',
      currentVersion: null,
      latestVersion: null,
      updateAvailable: false,
      updateSupported: false,
      updateCommand: null,
      lastCheckAt: now,
      lastError: 'Google Antigravity command must resolve to an absolute standalone executable path.',
      updateCaution: null,
      blocksAutoUpdate: true,
    };
  }
  try {
    fs.lstatSync(target.command);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') {
      return {
        resolvedPath: null,
        installMethod: 'missing',
        currentVersion: null,
        latestVersion: null,
        updateAvailable: false,
        updateSupported: false,
        updateCommand: null,
        lastCheckAt: now,
        lastError: 'Google Antigravity executable was not found. Use Install Doctor or install the standalone binary at ~/.local/bin/agy.',
        updateCaution: null,
        blocksAutoUpdate: true,
      };
    }
  }

  const inspector = deps.inspect ?? inspectAntigravityExecutable;
  const verifier = deps.verify ?? verifyAntigravityExecutable;
  const latestFetcher = deps.fetchLatestVersion ?? antigravityLatestManifestVersion;

  let pin: AntigravityExecutablePin;
  try {
    pin = await inspector(target.command);
  } catch {
    return {
      resolvedPath: safeRealpath(target.command),
      installMethod: 'unknown',
      currentVersion: null,
      latestVersion: null,
      updateAvailable: false,
      updateSupported: false,
      updateCommand: null,
      lastCheckAt: now,
      lastError: 'Google Antigravity target is not a standalone macOS arm64 binary; scripts and wrappers are never executed.',
      updateCaution: null,
      blocksAutoUpdate: true,
    };
  }

  const versionOut = await execVersion(pin.path, ['--version']);
  await verifier(pin);
  const currentVersion = parseAntigravityVersion(versionOut);
  if (!currentVersion) {
    return {
      resolvedPath: pin.path,
      installMethod: 'unknown',
      currentVersion: null,
      latestVersion: null,
      updateAvailable: false,
      updateSupported: false,
      updateCommand: null,
      lastCheckAt: now,
      lastError: 'Could not parse Google Antigravity version output.',
      updateCaution: null,
      blocksAutoUpdate: true,
    };
  }

  let latestVersion: string | null = null;
  let manifestError: string | null = null;
  try {
    latestVersion = await latestFetcher(target.env);
  } catch (error) {
    manifestError = (error as Error).message;
  }

  const updateAvailable = Boolean(latestVersion && isNewerAntigravityVersion(latestVersion, currentVersion));
  if (!isUserWritableStandalonePath(target.command, pin.path)) {
    return {
      resolvedPath: pin.path,
      installMethod: 'unknown',
      currentVersion,
      latestVersion,
      updateAvailable,
      updateSupported: false,
      updateCommand: null,
      lastCheckAt: now,
      lastError: manifestError,
      updateCaution: null,
      blocksAutoUpdate: false,
    };
  }

  return {
    resolvedPath: pin.path,
    installMethod: 'self-update',
    currentVersion,
    latestVersion,
    updateAvailable,
    updateSupported: true,
    updateCommand: [pin.path, 'update'],
    lastCheckAt: now,
    lastError: manifestError,
    updateCaution: null,
    blocksAutoUpdate: false,
  };
}

export async function antigravityPostUpdateVerified(
  status: CliUpdateStatus,
  expectedLatestVersion?: string | null,
  inspect: (command: string) => Promise<AntigravityExecutablePin> = inspectAntigravityExecutable,
): Promise<boolean> {
  if (!status.resolvedPath || !isValidAntigravityVersion(status.currentVersion)) return false;
  if (expectedLatestVersion && isValidAntigravityVersion(expectedLatestVersion)
    && isNewerAntigravityVersion(expectedLatestVersion, status.currentVersion)) {
    return false;
  }
  try {
    await inspect(status.resolvedPath);
    return true;
  } catch {
    return false;
  }
}
