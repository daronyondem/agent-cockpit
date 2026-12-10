import crypto from 'crypto';
import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import os from 'os';
import { AntigravityReadinessError } from './antigravityReadinessError';
import { isValidAntigravityVersion } from './antigravityProtocol';
import type { AntigravityExecutablePin, AntigravityRuntimeCandidate, AntigravityRuntimeOptions } from '../../types';
export type { AntigravityExecutablePin, AntigravityRuntimeCandidate, AntigravityRuntimeOptions } from '../../types';
export { isValidAntigravityVersion };

export const ANTIGRAVITY_REVIEWED_VERSION = '1.5.9';
export const ANTIGRAVITY_REVIEWED_SHA256 = 'fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a';

function nativeHeader(header: Buffer, size: bigint): boolean {
  if (process.platform === 'darwin') {
    // Only thin, little-endian 64-bit Mach-O distributions are inspected here.
    const cpu = process.arch === 'arm64' ? 0x0100000c : process.arch === 'x64' ? 0x01000007 : 0;
    return cpu !== 0 && header.readUInt32LE(0) === 0xfeedfacf && header.readUInt32LE(4) === cpu
      && header.readUInt32LE(12) === 2;
  }
  if (process.platform === 'linux') {
    const machine = process.arch === 'arm64' ? 183 : process.arch === 'x64' ? 62 : 0;
    return machine !== 0 && header.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
      && header[4] === 2 && header[5] === 1 && [2, 3].includes(header.readUInt16LE(16))
      && header.readUInt16LE(18) === machine && header.readUInt32LE(20) === 1
      && header.readBigUInt64LE(24) !== 0n && header.readBigUInt64LE(32) >= 64n
      && header.readUInt16LE(52) === 64 && header.readUInt16LE(54) === 56 && header.readUInt16LE(56) > 0
      && header.readBigUInt64LE(32) + BigInt(56 * header.readUInt16LE(56)) <= size;
  }
  // PE needs its signature/machine at a variable offset; checked by inspect().
  return process.platform === 'win32' && header[0] === 0x4d && header[1] === 0x5a;
}

/** Reads only files: never executes a version probe, installer, wrapper or shell. */
export async function inspectAntigravityExecutable(command: string): Promise<AntigravityExecutablePin> {
  return inspect(command);
}

async function inspect(command: string): Promise<AntigravityExecutablePin> {
  try {
    const resolved = await fs.realpath(command);
    if (process.platform === 'win32' && !/\.exe$/i.test(resolved)) throw new Error('Not standalone');
    await fs.access(resolved, constants.X_OK);
    const file = await fs.open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    try {
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.size < 64n || before.size > 1024n * 1024n * 1024n) throw new Error('Not executable');
      if (process.platform !== 'win32' && !(before.mode & 0o111n)) throw new Error('Not executable');
      const header = Buffer.alloc(64);
      const initial = await file.read(header, 0, header.length, 0);
      if (initial.bytesRead !== header.length || !nativeHeader(header, before.size)) throw new Error('Not native');
      if (process.platform === 'win32') {
        const offset = header.readUInt32LE(60);
        if (offset < 64 || BigInt(offset + 26) > before.size) throw new Error('Invalid PE');
        const pe = Buffer.alloc(26);
        const read = await file.read(pe, 0, pe.length, offset);
        const machine = process.arch === 'x64' ? 0x8664 : process.arch === 'arm64' ? 0xaa64 : 0;
        if (read.bytesRead !== pe.length || machine === 0 || pe.readUInt32LE(0) !== 0x00004550
          || pe.readUInt16LE(4) !== machine || !(pe.readUInt16LE(22) & 2)
          || pe.readUInt16LE(22) & 0x2000 || pe.readUInt16LE(24) !== 0x20b) throw new Error('Invalid PE');
      }
      const identity = (stat: typeof before) => JSON.stringify([
        stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.mode,
      ].map(value => value.toString()));
      const hash = crypto.createHash('sha256');
      const chunk = Buffer.alloc(1024 * 1024);
      let offset = 0;
      while (offset < Number(before.size)) {
        const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, Number(before.size) - offset), offset);
        if (!bytesRead) throw new Error('Executable changed');
        hash.update(chunk.subarray(0, bytesRead));
        offset += bytesRead;
      }
      const after = await file.stat({ bigint: true });
      await fs.access(resolved, constants.X_OK);
      const current = await fs.stat(resolved, { bigint: true });
      if (identity(before) !== identity(after) || identity(after) !== identity(current)
        || await fs.realpath(resolved) !== resolved) throw new Error('Executable changed');
      return Object.freeze({ path: resolved, sha256: hash.digest('hex'), identity: identity(after) });
    } finally { await file.close(); }
  } catch { throw new AntigravityReadinessError('runtime-unsupported', 'Antigravity standalone executable is unavailable or incompatible'); }
}

/** Recheck the retained target, not an activation symlink which may now differ. */
export async function verifyAntigravityExecutable(pin: AntigravityExecutablePin): Promise<void> {
  const current = await inspect(pin.path);
  if (current.path !== pin.path || current.sha256 !== pin.sha256 || current.identity !== pin.identity) {
    throw new Error('Antigravity pinned executable changed');
  }
}

export async function resolveAntigravityRuntime(options: AntigravityRuntimeOptions): Promise<AntigravityRuntimeCandidate> {
  const { profile } = options;
  if (profile.harness !== 'antigravity' || profile.disabled) throw new Error('An enabled Antigravity profile is required');
  const env: NodeJS.ProcessEnv = {};
  for (const layer of [options.baseEnv || process.env, profile.env || {}, options.managedEnv || {}]) {
    for (const [key, value] of Object.entries(layer)) env[process.platform === 'win32' ? key.toUpperCase() : key] = value;
  }
  // Exact lowercase value verified in official 1.5.9; not launch authority yet.
  env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
  const cwd = path.resolve(options.cwd);
  try { if (!(await fs.stat(cwd)).isDirectory()) throw new Error('Not a directory'); }
  catch { throw new Error('Antigravity workspace directory is unavailable'); }
  const command = profile.command?.trim() || (process.platform === 'win32' ? 'agy.exe' : 'agy');
  if (command.includes('\0')) throw new Error('Antigravity executable command is invalid');
  let candidates: string[];
  if (path.isAbsolute(command)) candidates = [command];
  else if (command.includes('/') || command.includes('\\')) {
    // Never resolve a relative executable against a conversation's worktree.
    throw new Error('Antigravity executable command must be absolute or a PATH name');
  } else {
    const name = process.platform === 'win32' && !/\.exe$/i.test(command) ? `${command}.exe` : command;
    candidates = (env.PATH || '').split(process.platform === 'win32' ? ';' : path.delimiter)
      .filter(directory => path.isAbsolute(directory)).map(directory => path.join(directory, name));
  }
  let selected: string | undefined;
  for (const candidate of candidates) {
    try { await fs.lstat(candidate); selected = candidate; break; }
    catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code || '')) {
        throw new Error('Antigravity executable discovery failed');
      }
    }
  }
  if (!selected) throw new AntigravityReadinessError('executable-missing', 'Antigravity executable was not found');
  const executable = await inspect(selected);
  const args = Object.freeze(['acp', '--stdio', '--disable-telemetry', '--include-default-customizations=false']);
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({
    executable, args, cwd, platform: process.platform, arch: process.arch,
    env: Object.entries(env).filter(([, value]) => value !== undefined).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0),
    profileId: profile.id, configDir: profile.configDir || '', workspaceId: options.workspaceId, contextKey: options.contextKey || '',
  })).digest('hex');
  return Object.freeze({ command: executable.path, args, cwd, env: Object.freeze(env), executable, fingerprint,
    launchPolicy: 'blocked-unverified-update-policy' });
}

/** Explicit local chat only. Passive pinning does not authorize another build/platform. */
export async function resolveAntigravityChatRuntime(options: AntigravityRuntimeOptions): Promise<AntigravityRuntimeCandidate> {
  const profile = options.profile;
  if (profile.configDir || profile.authMode !== 'account' && profile.authMode !== 'server-configured') {
    throw new AntigravityReadinessError('profile-unsupported', 'Antigravity local chat requires existing shared terminal login without a separate configuration home');
  }
  if (Object.keys(profile.env || {}).some(key => /^(HOME$|GEMINI_|AGY_HOME$|AGY_CLI_|AUTO_UPDATER_TEST_MODE$)/i.test(key))) {
    throw new AntigravityReadinessError('profile-unsupported', 'Antigravity profile cannot override shared authentication or managed runtime controls');
  }
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new AntigravityReadinessError('runtime-unsupported', 'Local Antigravity chat currently requires macOS arm64');
  const candidate = await resolveAntigravityRuntime({ ...options, profile: { ...profile,
    command: profile.command || path.join(os.homedir(), '.local/bin/agy') },
  managedEnv: { ...options.managedEnv, HOME: os.homedir(), AUTO_UPDATER_TEST_MODE: undefined } });
  return Object.freeze({ ...candidate, launchPolicy: 'local-reviewed-chat' as const });
}
