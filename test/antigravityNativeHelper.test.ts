import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { resolveAntigravityNativeHelper } from '../src/services/backends/antigravityNativeHelper';

const { BINARY, SOURCE, inspectBundle, stageBundle } = require('../scripts/antigravity-native-bundle');
const { buildAntigravityNative } = require('../scripts/build-antigravity-native');
const digest = (bytes: Buffer | string) => crypto.createHash('sha256').update(bytes).digest('hex');
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!, arch = Object.getOwnPropertyDescriptor(process, 'arch')!;
const suite = process.platform === 'win32' ? describe.skip : describe;
suite('POSIX-filesystem packaged helper admission fixtures', () => {
let root: string;
beforeEach(async () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' }); Object.defineProperty(process, 'arch', { value: 'arm64' });
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-helper-test-'));
  await fs.mkdir(path.join(root, 'scripts'));
  await fs.writeFile(path.join(root, SOURCE), 'synthetic C source');
  await fs.mkdir(path.join(root, 'native/darwin-arm64'), { recursive: true });
  const bytes = Buffer.alloc(128); bytes.writeUInt32LE(0xfeedfacf); bytes.writeUInt32LE(0x0100000c, 4); bytes.writeUInt32LE(2, 12);
  await fs.writeFile(path.join(root, 'native', BINARY), bytes, { mode: 0o755 });
  await fs.writeFile(path.join(root, 'native/manifest.json'), JSON.stringify({ schemaVersion: 1, platform: 'darwin', arch: 'arm64',
    protocolVersion: 1, path: BINARY, source: SOURCE, sha256: digest(bytes), sourceSha256: digest('synthetic C source'), size: bytes.length }));
});
afterEach(async () => { Object.defineProperty(process, 'platform', platform); Object.defineProperty(process, 'arch', arch); await fs.rm(root, { recursive: true, force: true }); });

test('passively pins only release-local matching content/source without executing synthetic helper', async () => {
  const canonical = await fs.realpath(root), pin = await resolveAntigravityNativeHelper(root);
  expect(pin.path).toBe(path.join(canonical, 'native', BINARY)); expect(pin.sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(inspectBundle(path.join(root, 'native'), root).sha256).toBe(pin.sha256);
  const staged = path.join(root, 'staged'); stageBundle(path.join(root, 'native'), staged, root);
  expect(inspectBundle(staged, root).sha256).toBe(pin.sha256);
});

test.each(['hash', 'source', 'path', 'protocol', 'platform', 'arch', 'size', 'oversized', 'mode', 'symlink-file', 'symlink-dir'])('invalid bundle rejects without alternative search (%s)', async kind => {
  const file = path.join(root, 'native/manifest.json'), manifest = JSON.parse(await fs.readFile(file, 'utf8'));
  if (kind === 'hash') manifest.sha256 = '0'.repeat(64);
  if (kind === 'source') await fs.writeFile(path.join(root, SOURCE), 'changed');
  if (kind === 'path') manifest.path = '../outside';
  if (kind === 'protocol') manifest.protocolVersion = 2;
  if (kind === 'platform') manifest.platform = 'linux';
  if (kind === 'arch') manifest.arch = 'x64';
  if (kind === 'size') manifest.size++;
  await fs.writeFile(file, kind === 'oversized' ? ' '.repeat(16385) : JSON.stringify(manifest));
  if (kind === 'mode') await fs.chmod(path.join(root, 'native', BINARY), 0o777);
  if (kind === 'symlink-file') {
    const target = path.join(root, 'native', BINARY); await fs.rename(target, target + '-outside'); await fs.symlink(target + '-outside', target);
  }
  if (kind === 'symlink-dir') {
    const target = path.join(root, 'native/darwin-arm64'); await fs.rename(target, target + '-outside'); await fs.symlink(target + '-outside', target);
  }
  await expect(resolveAntigravityNativeHelper(root)).rejects.toThrow('packaged process helper is unavailable');
});

test.each(['linux', 'win32'])('unsupported platform %s never admits macOS helper', async value => {
  Object.defineProperty(process, 'platform', { value });
  await expect(resolveAntigravityNativeHelper(root)).rejects.toThrow('unavailable');
});

test('package rejects corrupted bytes before staging a compiled helper', async () => {
  await fs.appendFile(path.join(root, 'native', BINARY), 'changed');
  expect(() => inspectBundle(path.join(root, 'native'), root)).toThrow('Invalid native helper file');
});

test('source parent symlink is never admitted or staged as self-contained source', async () => {
  const scripts = path.join(root, 'scripts');
  await fs.rename(scripts, path.join(root, 'external-scripts')); await fs.symlink('external-scripts', scripts);
  await expect(resolveAntigravityNativeHelper(root)).rejects.toThrow('unavailable');
  expect(() => inspectBundle(path.join(root, 'native'), root)).toThrow('source directory');
});

test.each(['oversized-source', 'writable-binary', 'symlink-manifest'])('package inspector itself rejects %s', async kind => {
  if (kind === 'oversized-source') await fs.writeFile(path.join(root, SOURCE), 'x'.repeat(262145));
  if (kind === 'writable-binary') await fs.chmod(path.join(root, 'native', BINARY), 0o777);
  if (kind === 'symlink-manifest') {
    const manifest = path.join(root, 'native/manifest.json'); await fs.rename(manifest, manifest + '-other'); await fs.symlink(manifest + '-other', manifest);
  }
  expect(() => inspectBundle(path.join(root, 'native'), root)).toThrow();
});

test('build preflight never overwrites existing output and unsupported host sends no compilation', () => {
  expect(() => buildAntigravityNative({ root, outDir: root })).toThrow('new absolute');
  Object.defineProperty(process, 'platform', { value: 'linux' });
  expect(() => buildAntigravityNative({ root, outDir: path.join(root, 'new') })).toThrow('requires macOS arm64');
});

test('native bundle cannot stage through Windows archive modes while default release packaging stays supported', () => {
  Object.defineProperty(process, 'platform', { value: 'win32' });
  expect(() => stageBundle(path.join(root, 'native'), path.join(root, 'new'), root)).toThrow('POSIX archive modes');
});
});
