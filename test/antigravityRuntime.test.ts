import crypto from 'crypto';
import childProcess from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { AntigravityRuntimeOptions, CliProfile } from '../src/types';
import { resolveAntigravityRuntime, verifyAntigravityExecutable } from '../src/services/backends/antigravityRuntime';

function executableHeader(platform = process.platform, arch = process.arch): Buffer {
  const bytes = Buffer.alloc(512);
  if (platform === 'darwin') {
    bytes.writeUInt32LE(0xfeedfacf);
    bytes.writeUInt32LE(arch === 'arm64' ? 0x0100000c : 0x01000007, 4);
    bytes.writeUInt32LE(2, 12);
  } else if (platform === 'linux') {
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]).copy(bytes);
    bytes.writeUInt16LE(3, 16);
    bytes.writeUInt16LE(arch === 'arm64' ? 183 : 62, 18);
    bytes.writeUInt32LE(1, 20); bytes.writeBigUInt64LE(128n, 24); bytes.writeBigUInt64LE(64n, 32);
    bytes.writeUInt16LE(64, 52); bytes.writeUInt16LE(56, 54); bytes.writeUInt16LE(1, 56);
  } else if (platform === 'win32') {
    bytes.write('MZ'); bytes.writeUInt32LE(128, 60);
    bytes.writeUInt32LE(0x00004550, 128);
    bytes.writeUInt16LE(arch === 'arm64' ? 0xaa64 : 0x8664, 132);
    bytes.writeUInt16LE(2, 150); bytes.writeUInt16LE(0x20b, 152);
  }
  return bytes;
}

describe('Antigravity passive standalone runtime preparation', () => {
  let dir: string;
  let command: string;
  let profile: CliProfile;
  let options: AntigravityRuntimeOptions;
  let spawn: jest.SpyInstance;
  let exec: jest.SpyInstance;
  let execFile: jest.SpyInstance;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  const arch = Object.getOwnPropertyDescriptor(process, 'arch')!;

  beforeEach(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity-passive-')));
    command = path.join(dir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    await fs.writeFile(command, executableHeader(), { mode: 0o700 });
    profile = { id: 'antigravity-a', name: 'Test', harness: 'antigravity', authMode: 'account', command,
      createdAt: '', updatedAt: '' };
    options = { profile, cwd: dir, workspaceId: 'workspace-a', baseEnv: {} };
    spawn = jest.spyOn(childProcess, 'spawn');
    exec = jest.spyOn(childProcess, 'exec');
    execFile = jest.spyOn(childProcess, 'execFile');
  });
  afterEach(async () => {
    Object.defineProperty(process, 'platform', platform);
    Object.defineProperty(process, 'arch', arch);
    expect(spawn).not.toHaveBeenCalled(); expect(exec).not.toHaveBeenCalled(); expect(execFile).not.toHaveBeenCalled();
    jest.restoreAllMocks();
    await fs.rm(dir, { recursive: true, force: true });
  });

  test('returns a frozen literal candidate with content pin, not a launchable native runtime', async () => {
    const literal = path.join(dir, process.platform === 'win32' ? 'agy spaced; $(not-a-command).exe' : 'agy "quoted"; $(not-a-command)');
    await fs.rename(command, literal); profile.command = literal;
    const candidate = await resolveAntigravityRuntime(options);
    expect(candidate.command).toBe(literal);
    expect(candidate.args).toEqual(['acp', '--stdio', '--disable-telemetry', '--include-default-customizations=false']);
    expect(candidate.launchPolicy).toBe('blocked-unverified-update-policy');
    expect(candidate.executable.sha256).toBe(crypto.createHash('sha256').update(executableHeader()).digest('hex'));
    expect(candidate.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    for (const value of [candidate, candidate.args, candidate.env, candidate.executable]) expect(Object.isFrozen(value)).toBe(true);
    await expect(verifyAntigravityExecutable(candidate.executable)).resolves.toBeUndefined();
  });

  test('resolves only absolute PATH entries and never discovers in cwd or configDir', async () => {
    const input = { ...options, profile: { ...profile, command: undefined, configDir: dir }, baseEnv: { PATH: ':.:relative' } };
    await expect(resolveAntigravityRuntime(input)).rejects.toThrow('was not found');
    const candidate = await resolveAntigravityRuntime({ ...input, baseEnv: { PATH: dir } });
    expect(candidate.command).toBe(command);
  });

  test('rejects relative paths, missing binaries and command lines without echoing input', async () => {
    for (const value of ['./agy', '../agy', 'folder\\agy', 'private\0value']) {
      await expect(resolveAntigravityRuntime({ ...options, profile: { ...profile, command: value } })).rejects.toThrow(/Antigravity executable command/);
    }
    for (const value of [path.join(dir, 'secret-not-found'), 'agy --secret=private-value']) {
      await expect(resolveAntigravityRuntime({ ...options, profile: { ...profile, command: value }, baseEnv: { PATH: dir } }))
        .rejects.toThrow('Antigravity executable was not found');
    }
  });

  test('validates enabled harness identity and existing workspace before discovery', async () => {
    for (const changed of [{ disabled: true }, { harness: 'codex' as const }]) {
      await expect(resolveAntigravityRuntime({ ...options, profile: { ...profile, ...changed } })).rejects.toThrow('enabled Antigravity profile');
    }
    for (const cwd of [command, path.join(dir, 'missing-secret-workspace')]) {
      await expect(resolveAntigravityRuntime({ ...options, cwd })).rejects.toThrow('Antigravity workspace directory is unavailable');
    }
  });

  test('does not skip an incompatible PATH winner to silently use a different binary', async () => {
    const earlier = path.join(dir, 'earlier'); await fs.mkdir(earlier);
    await fs.writeFile(path.join(earlier, path.basename(command)), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    await expect(resolveAntigravityRuntime({ ...options, profile: { ...profile, command: undefined },
      baseEnv: { PATH: [earlier, dir].join(path.delimiter) } })).rejects.toThrow('unavailable or incompatible');
  });

  test.each(['script', 'directory', 'short', 'wrong-machine', 'library', 'relocatable'])('rejects %s without executing it', async kind => {
    if (kind === 'directory') { await fs.unlink(command); await fs.mkdir(command); }
    else {
      const bytes = kind === 'script' ? Buffer.from('#!/usr/bin/env node\nthrow new Error("private")\n')
        : kind === 'short' ? Buffer.alloc(40) : executableHeader();
      if (kind === 'wrong-machine') bytes.fill(0, process.platform === 'darwin' ? 4 : process.platform === 'linux' ? 18 : 132,
        process.platform === 'darwin' ? 8 : process.platform === 'linux' ? 20 : 134);
      if (kind === 'library') {
        if (process.platform === 'darwin') bytes.writeUInt32LE(6, 12);
        else if (process.platform === 'linux') bytes.writeBigUInt64LE(0n, 24);
        else bytes.writeUInt16LE(0x2002, 150);
      }
      if (kind === 'relocatable') {
        if (process.platform === 'darwin') bytes.writeUInt32LE(1, 12);
        else if (process.platform === 'linux') bytes.writeUInt16LE(1, 16);
        else bytes.writeUInt16LE(0, 150);
      }
      await fs.writeFile(command, bytes);
    }
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
  });

  (process.platform === 'win32' ? test.skip : test)('rejects non-executable files and dangling symlinks', async () => {
    await fs.chmod(command, 0o600);
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
    await fs.unlink(command); await fs.symlink(path.join(dir, 'absent'), command);
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
  });

  (process.platform === 'win32' ? test.skip : test)('retains exact distribution when activation symlink moves', async () => {
    const alias = path.join(dir, 'activation'); const replacement = path.join(dir, 'other');
    await fs.symlink(command, alias);
    const first = await resolveAntigravityRuntime({ ...options, profile: { ...profile, command: alias } });
    const bytes = executableHeader(); bytes[400] = 1;
    await fs.writeFile(replacement, bytes, { mode: 0o700 });
    await fs.unlink(alias); await fs.symlink(replacement, alias);
    await expect(verifyAntigravityExecutable(first.executable)).resolves.toBeUndefined();
    const second = await resolveAntigravityRuntime({ ...options, profile: { ...profile, command: alias } });
    expect(first.command).toBe(command); expect(second.command).toBe(replacement);
    expect(second.fingerprint).not.toBe(first.fingerprint);
  });

  test('rejects content modification even when size and mtime are retained', async () => {
    const first = await resolveAntigravityRuntime(options); const previous = await fs.stat(command);
    const bytes = executableHeader(); bytes[400] = 1;
    await fs.writeFile(command, bytes); await fs.utimes(command, previous.atime, previous.mtime);
    await expect(verifyAntigravityExecutable(first.executable)).rejects.toThrow('pinned executable changed');
    expect((await resolveAntigravityRuntime(options)).fingerprint).not.toBe(first.fingerprint);
  });

  test('rejects target replacement and disappearance rather than rediscovering', async () => {
    const first = await resolveAntigravityRuntime(options);
    await fs.rename(command, command + '.old'); await fs.writeFile(command, executableHeader(), { mode: 0o700 });
    await expect(verifyAntigravityExecutable(first.executable)).rejects.toThrow('pinned executable changed');
    await fs.unlink(command);
    await expect(verifyAntigravityExecutable(first.executable)).rejects.toThrow('unavailable or incompatible');
  });

  test('hashes full multi-chunk contents rather than only the native header', async () => {
    const bytes = Buffer.concat([executableHeader(), Buffer.alloc(1024 * 1024 + 17, 1)]);
    await fs.writeFile(command, bytes);
    expect((await resolveAntigravityRuntime(options)).executable.sha256).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
  });

  test('fingerprints ownership, cwd, config and effective environment without exposing raw values', async () => {
    const baseline = await resolveAntigravityRuntime(options);
    const other = path.join(dir, 'other'); await fs.mkdir(other);
    for (const changed of [
      { ...options, cwd: other }, { ...options, workspaceId: 'b' }, { ...options, contextKey: 'new-instructions' },
      { ...options, profile: { ...profile, id: 'b' } }, { ...options, profile: { ...profile, configDir: '/private/auth' } },
      { ...options, baseEnv: { AUTH: 'private-base' } }, { ...options, profile: { ...profile, env: { AUTH: 'private-profile' } } },
      { ...options, managedEnv: { AUTH: 'private-managed' } },
    ]) expect((await resolveAntigravityRuntime(changed)).fingerprint).not.toBe(baseline.fingerprint);
    const envProfile = { ...profile, env: { AUTH: 'profile', RETAIN: 'original' } };
    const input = { ...options, profile: envProfile, baseEnv: { AUTH: 'base' }, managedEnv: { AUTH: 'managed' } };
    const prepared = await resolveAntigravityRuntime(input);
    expect(prepared.env).toEqual({ AUTH: 'managed', RETAIN: 'original', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
    expect(envProfile.env).toEqual({ AUTH: 'profile', RETAIN: 'original' });
    const reordered = await resolveAntigravityRuntime({ ...input, managedEnv: { RETAIN: 'original', AUTH: 'managed' } });
    expect(reordered.fingerprint).toBe(prepared.fingerprint);
    expect(await fs.readdir(dir)).toEqual(expect.not.arrayContaining(['.gemini']));
  });

  test.each(['darwin', 'linux', 'win32'] as const)('inspects simulated %s format without certifying native support', async simulated => {
    Object.defineProperty(process, 'platform', { value: simulated });
    for (const machine of ['arm64', 'x64'] as const) {
      Object.defineProperty(process, 'arch', { value: machine });
      const binary = path.join(dir, simulated === 'win32' ? 'standalone.exe' : 'standalone');
      await fs.writeFile(binary, executableHeader(simulated, machine), { mode: 0o700 });
      const input = { ...options, profile: { ...profile, command: binary } };
      expect((await resolveAntigravityRuntime(input)).command).toBe(binary);
      Object.defineProperty(process, 'arch', { value: 'ia32' });
      await expect(resolveAntigravityRuntime(input)).rejects.toThrow('unavailable or incompatible');
    }
  });

  test('normalizes case-insensitive Windows env before discovery and rejects wrapper extensions', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    Object.defineProperty(process, 'arch', { value: 'x64' });
    const binary = path.join(dir, 'agy.exe'); await fs.writeFile(binary, executableHeader(), { mode: 0o700 });
    const input = { ...options, profile: { ...profile, command: 'agy', env: { auth: 'profile' } }, baseEnv: { Path: dir, AUTH: 'base' }, managedEnv: { Auth: 'managed' } };
    const prepared = await resolveAntigravityRuntime(input);
    expect(prepared.command).toBe(binary);
    expect(prepared.env).toEqual({ PATH: dir, AUTH: 'managed', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' });
    const wrapper = path.join(dir, 'agy.cmd'); await fs.copyFile(binary, wrapper);
    await expect(resolveAntigravityRuntime({ ...input, profile: { ...profile, command: wrapper } })).rejects.toThrow('unavailable or incompatible');
  });

  test('rejects invalid PE offsets, optional headers, machines and signatures', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' }); Object.defineProperty(process, 'arch', { value: 'x64' });
    const binary = path.join(dir, 'invalid.exe');
    for (const mutate of [
      (bytes: Buffer) => bytes.writeUInt32LE(0, 60), (bytes: Buffer) => bytes.writeUInt32LE(4096, 60),
      (bytes: Buffer) => bytes.writeUInt32LE(0, 128), (bytes: Buffer) => bytes.writeUInt16LE(0, 132),
      (bytes: Buffer) => bytes.writeUInt16LE(0, 150), (bytes: Buffer) => bytes.writeUInt16LE(0x10b, 152),
    ]) {
      const bytes = executableHeader(); mutate(bytes); await fs.writeFile(binary, bytes, { mode: 0o700 });
      await expect(resolveAntigravityRuntime({ ...options, profile: { ...profile, command: binary } })).rejects.toThrow('unavailable or incompatible');
    }
  });

  test('rejects ELF shared-library entry and malformed program table while accepting executable and PIE headers', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' }); Object.defineProperty(process, 'arch', { value: 'x64' });
    for (const type of [2, 3]) {
      const bytes = executableHeader(); bytes.writeUInt16LE(type, 16); await fs.writeFile(command, bytes);
      await expect(resolveAntigravityRuntime(options)).resolves.toMatchObject({ command });
    }
    for (const mutate of [
      (bytes: Buffer) => bytes.writeBigUInt64LE(0n, 24), (bytes: Buffer) => bytes.writeBigUInt64LE(0n, 32),
      (bytes: Buffer) => bytes.writeUInt16LE(0, 56), (bytes: Buffer) => bytes.writeUInt16LE(0, 52),
      (bytes: Buffer) => bytes.writeUInt16LE(0, 54), (bytes: Buffer) => bytes.writeBigUInt64LE(4096n, 32),
      (bytes: Buffer) => bytes.writeUInt32LE(0, 20),
    ]) {
      const bytes = executableHeader(); mutate(bytes); await fs.writeFile(command, bytes);
      await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
    }
  });

  test.each(['false', '1', 'TRUE', ''])('forces exact update suppression despite caller value %s', async value => {
    const input = { ...options, baseEnv: { AGY_CLI_DISABLE_AUTO_UPDATE: value },
      profile: { ...profile, env: { AGY_CLI_DISABLE_AUTO_UPDATE: value } }, managedEnv: { AGY_CLI_DISABLE_AUTO_UPDATE: value } };
    const prepared = await resolveAntigravityRuntime(input);
    expect(prepared.env.AGY_CLI_DISABLE_AUTO_UPDATE).toBe('true');
    expect(input.managedEnv.AGY_CLI_DISABLE_AUTO_UPDATE).toBe(value);
    expect(prepared.fingerprint).toBe((await resolveAntigravityRuntime(options)).fingerprint);
  });

  (process.platform === 'win32' ? test.skip : test)('rejects executable-bit loss between access check and open', async () => {
    const access = fs.access;
    jest.spyOn(fs, 'access').mockImplementationOnce(async (filename, mode) => {
      await access(filename, mode); await fs.chmod(command, 0o600);
    });
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
  });

  test('bounds content inspection before allocating or reading enormous files', async () => {
    await fs.truncate(command, 1024 * 1024 * 1024 + 1);
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
  });

  test('rejects concurrent replacement during hash and closes the open descriptor', async () => {
    const open = fs.open;
    let closed = false;
    jest.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      const file = await open(...args);
      const read = file.read.bind(file); const close = file.close.bind(file);
      const reading = jest.spyOn(file, 'read');
      reading.mockImplementationOnce(read);
      if (process.platform === 'win32') reading.mockImplementationOnce(read);
      reading.mockImplementationOnce(async (...readArgs: Parameters<typeof file.read>) => {
        const result = await read(...readArgs);
        await fs.rename(command, command + '.old'); await fs.writeFile(command, executableHeader(), { mode: 0o700 });
        return result;
      });
      jest.spyOn(file, 'close').mockImplementation(async () => { closed = true; await close(); });
      return file;
    });
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
    expect(closed).toBe(true);
  });

  test('rejects discovery permission failure without disclosing the path', async () => {
    jest.spyOn(fs, 'lstat').mockRejectedValueOnce(Object.assign(new Error('private/path'), { code: 'EACCES' }));
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('Antigravity executable discovery failed');
  });

  test.each(['short-header', 'read-error', 'short-content'])('closes descriptor on %s', async failure => {
    const open = fs.open;
    let closed = false;
    jest.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      const file = await open(...args); const read = file.read.bind(file); const close = file.close.bind(file);
      const spy = jest.spyOn(file, 'read');
      if (failure === 'short-content') {
        spy.mockImplementationOnce(read);
        if (process.platform === 'win32') spy.mockImplementationOnce(read);
      }
      if (failure === 'read-error') spy.mockRejectedValueOnce(new Error('private read error'));
      else spy.mockResolvedValueOnce({ bytesRead: 0, buffer: Buffer.alloc(0) });
      jest.spyOn(file, 'close').mockImplementation(async () => { closed = true; await close(); });
      return file;
    });
    await expect(resolveAntigravityRuntime(options)).rejects.toThrow('unavailable or incompatible');
    expect(closed).toBe(true);
  });
});
