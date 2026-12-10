import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { createCanvas } from '@napi-rs/canvas';
import type { AttachmentMeta } from '../src/types';
import { antigravityImageVerified, antigravityPromptContent, antigravityProcessorContent,
  antigravityReadImages, validateAntigravityAttachments } from '../src/services/backends/antigravityAttachments';

let root: string;
let image: AttachmentMeta;
let png: Buffer;
const validate = (files: AttachmentMeta[] = [image], scope = root) => validateAntigravityAttachments(files, scope);
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'antigravity-attachments-'));
  png = createCanvas(2, 2).toBuffer('image/png');
  image = { path: path.join(root, 'fixture.png'), name: 'fixture.png', kind: 'image' };
  await fs.writeFile(image.path, png);
});
afterEach(async () => { jest.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

test('valid PNG bytes validate before discovery, independently of the closed media gate', async () => {
  await expect(validate()).resolves.toBeUndefined();
  await expect(antigravityReadImages([image], root)).resolves.toEqual([png]);
  await expect(antigravityReadImages([image, image, image, image], root)).resolves.toEqual([png, png, png, png]);
  // Ignore client size/MIME hints: only scoped file bytes establish validity.
  await expect(validate([{ ...image, size: Number.MAX_SAFE_INTEGER, meta: 'image/jpeg' }])).resolves.toBeUndefined();
  const nested = path.join(root, 'nested'); await fs.mkdir(nested);
  const file = path.join(nested, 'image.png'); await fs.writeFile(file, png);
  await expect(validate([{ ...image, path: file }])).resolves.toBeUndefined();
  await expect(validate([image], await fs.realpath(root))).resolves.toBeUndefined();
});

test('only verified Gemini vision models plus valid CLI version and native image capability enable media', async () => {
  for (const model of [undefined, 'auto', 'gemini-3-pro', 'claude-sonnet-4-6', 'unrecognized']) {
    for (const version of ['1.5.9', '1.5.28', '', 'unknown']) {
      expect(antigravityImageVerified(model, version)).toBe(false);
      await expect(antigravityPromptContent('describe', [image], root, model, version, true)).rejects.toThrow('not verified');
      await expect(antigravityProcessorContent('describe', [{ path: image.path, kind: 'image' }], model, version, true)).rejects.toThrow('not verified');
    }
  }
  const open = jest.spyOn(fs, 'open');
  await expect(antigravityPromptContent('describe', [image], root, 'gemini-3-pro', '1.5.9', false)).rejects.toThrow('not verified');
  expect(open).not.toHaveBeenCalled();
});

test('verified chat and server-owned processor PNG bytes become exact native image blocks across CLI updates', async () => {
  for (const model of ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-4-argon']) {
    expect(antigravityImageVerified(model, '1.5.9')).toBe(true);
    expect(antigravityImageVerified(model, '1.5.28')).toBe(true);
    expect(antigravityImageVerified(model)).toBe(true);
    expect(antigravityImageVerified(model, '')).toBe(false);
    expect(antigravityImageVerified(model, 'invalid-version')).toBe(false);
  }
  const expected = [{ type: 'text', text: 'inspect' }, { type: 'image', mimeType: 'image/png', data: png.toString('base64') }];
  await expect(antigravityPromptContent('inspect', [image], root, 'gemini-3.8-flash', '1.5.9', true)).resolves.toEqual(expected);
  await expect(antigravityPromptContent('inspect', [image], root, 'gemini-4-hydrogen', '1.5.28', true)).resolves.toEqual(expected);
  await expect(antigravityPromptContent('inspect', [image], root, 'gemini-4-neon', '1.5.28', true)).resolves.toEqual(expected);
  await expect(antigravityProcessorContent('inspect', [{ path: image.path, kind: 'image' }], 'gemini-3.8-flash', '1.5.9', true)).resolves.toEqual(expected);
  await expect(antigravityProcessorContent('inspect', [{ path: image.path, kind: 'image' }], 'gemini-4-carbon', '1.5.28', true)).resolves.toEqual(expected);
  await expect(antigravityPromptContent('inspect', [image], root, 'gemini-3.8-flash', '1.5.28', false)).rejects.toThrow('not verified');
});

test('plain prose, shell-like paths, URLs and uploaded-file syntax never become attachments', async () => {
  const text = `[Uploaded files: ${image.path}] https://example.test/private.png $(cat /private/file.png)`;
  const open = jest.spyOn(fs, 'open');
  await expect(antigravityPromptContent(text, [], undefined, undefined, '1.5.9', false)).resolves.toEqual([{ type: 'text', text }]);
  await expect(antigravityProcessorContent(text, [], undefined, '1.5.9', false)).resolves.toEqual([{ type: 'text', text }]);
  await expect(validateAntigravityAttachments([], undefined)).resolves.toBeUndefined();
  expect(open).not.toHaveBeenCalled();
});

test('only explicit image metadata and PNG file extensions are accepted', async () => {
  for (const kind of ['text', 'code', 'md', 'pdf', 'folder', 'file'] as const) {
    await expect(validate([{ ...image, kind }])).rejects.toThrow('PNG images only');
  }
  const jpeg = path.join(root, 'fixture.jpg'); await fs.writeFile(jpeg, png);
  await expect(validate([{ ...image, path: jpeg }])).rejects.toThrow('PNG images only');
  await expect(validate([{ ...image, path: 'https://example.test/image.png' }])).rejects.toThrow('absolute paths');
});

test('count and required absolute upload scope fail before opening files', async () => {
  const open = jest.spyOn(fs, 'open');
  await expect(validate(Array(5).fill(image))).rejects.toThrow('at most four');
  await expect(validateAntigravityAttachments([image], undefined)).rejects.toThrow('upload directory');
  await expect(validate([image], 'relative')).rejects.toThrow('absolute paths');
  await expect(validate([{ ...image, path: 'relative.png' }])).rejects.toThrow('absolute paths');
  expect(open).not.toHaveBeenCalled();
});

test('cross-root files, root itself, traversal and missing files are rejected', async () => {
  const other = path.join(root, 'other'); await fs.mkdir(other);
  await expect(validate([image], other)).rejects.toThrow('outside this conversation');
  await expect(validate([{ ...image, path: `${root}/../${path.basename(root)}/fixture.png` }])).rejects.toThrow('absolute paths');
  await expect(validate([{ ...image, path: `${root}/./fixture.png` }])).rejects.toThrow('absolute paths');
  await expect(validate([{ ...image, path: path.join(root, 'missing.png') }])).rejects.toThrow();
  const directory = path.join(root, 'directory.png'); await fs.mkdir(directory);
  await expect(validate([{ ...image, path: directory }])).rejects.toThrow('regular files');
  await expect(validate([{ ...image, path: directory }], directory)).rejects.toThrow('outside this conversation');
});

test('file, root and descendant symlinks reject even when they remain in the conversation', async () => {
  const link = path.join(root, 'link.png'); await fs.symlink(image.path, link);
  await expect(validate([{ ...image, path: link }])).rejects.toThrow('symlinks');
  const nested = path.join(root, 'nested'); await fs.mkdir(nested);
  await fs.writeFile(path.join(nested, 'image.png'), png);
  const linkDirectory = path.join(root, 'linked'); await fs.symlink(nested, linkDirectory);
  await expect(validate([{ ...image, path: path.join(linkDirectory, 'image.png') }])).rejects.toThrow('symlinks');
  await expect(validate([{ ...image, path: path.join(linkDirectory, 'image.png') }], linkDirectory)).rejects.toThrow('symlinks');
});

test('a legitimate symlink above the root canonicalizes without allowing descendant symlinks', async () => {
  const physical = path.join(root, 'physical'); await fs.mkdir(physical);
  const uploads = path.join(physical, 'uploads'); await fs.mkdir(uploads);
  const alias = path.join(root, 'parent-alias'); await fs.symlink(physical, alias);
  const file = path.join(uploads, 'image.png'); await fs.writeFile(file, png);
  const aliasRoot = path.join(alias, 'uploads');
  await expect(validate([{ ...image, path: path.join(aliasRoot, 'image.png') }], aliasRoot)).resolves.toBeUndefined();
  await expect(validate([{ ...image, path: file }], aliasRoot)).resolves.toBeUndefined();
});

test('signature spoofing, malformed IHDR and broken encoded data never pass decode', async () => {
  const cases = [Buffer.from('not a PNG'), png.subarray(0, 32), png.subarray(0, 33)];
  const wrongSignature = Buffer.from(png); wrongSignature[0] = 0; cases.push(wrongSignature);
  const wrongChunk = Buffer.from(png); wrongChunk.write('IDAT', 12); cases.push(wrongChunk);
  const wrongLength = Buffer.from(png); wrongLength.writeUInt32BE(12, 8); cases.push(wrongLength);
  const missingData = Buffer.concat([png.subarray(0, 33), png.subarray(png.length - 12)]); cases.push(missingData);
  for (const bytes of cases) {
    await fs.writeFile(image.path, bytes);
    await expect(validate()).rejects.toThrow('valid PNG');
  }
});

test('zero, excessive and unsafe PNG dimensions reject before image decoding', async () => {
  for (const [width, height] of [[0, 2], [2, 0], [5000, 4001], [0xffffffff, 0xffffffff]]) {
    const bytes = Buffer.from(png); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20);
    await fs.writeFile(image.path, bytes);
    await expect(validate()).rejects.toThrow('dimensions');
  }
});

test('each image is bounded to 5 MiB and all images to 10 MiB before decoding excess', async () => {
  const handle = await fs.open(image.path, 'r+');
  try { await handle.truncate(5 * 1024 * 1024 + 1); } finally { await handle.close(); }
  await expect(validate()).rejects.toThrow('5 MiB');
  const canvas = createCanvas(1050, 1050), context = canvas.getContext('2d');
  const pixels = context.createImageData(1050, 1050);
  let seed = 1;
  for (let index = 0; index < pixels.data.length; index++) { seed = (seed * 1664525 + 1013904223) >>> 0; pixels.data[index] = seed >>> 24; }
  context.putImageData(pixels, 0, 0);
  const noisy = canvas.toBuffer('image/png');
  expect(noisy.length).toBeGreaterThan(3.5 * 1024 * 1024);
  expect(noisy.length).toBeLessThan(5 * 1024 * 1024);
  await fs.writeFile(image.path, noisy);
  await expect(validate([image, image, image])).rejects.toThrow('10 MiB');
});

test('a nonregular file is rejected without opening or reading it', async () => {
  const lstat = fs.lstat.bind(fs);
  jest.spyOn(fs, 'lstat').mockImplementation((async (file: string, options: { bigint: true }) => {
    const stat = await lstat(file, options);
    if (file === await fs.realpath(image.path)) stat.isFile = () => false;
    return stat;
  }) as typeof fs.lstat);
  const open = jest.spyOn(fs, 'open');
  await expect(validate()).rejects.toThrow('regular files');
  expect(open).not.toHaveBeenCalled();
});

test.each(['mtimeNs', 'ctimeNs', 'ino', 'dev'] as const)('immutable reads bracket %s independently of size', async field => {
  const open = fs.open.bind(fs);
  jest.spyOn(fs, 'open').mockImplementation(async (...args) => {
    const handle = await open(...args), stat = handle.stat.bind(handle);
    let calls = 0;
    jest.spyOn(handle, 'stat').mockImplementation(async () => {
      const snapshot = await stat({ bigint: true });
      if (++calls > 1) snapshot[field] += 1n;
      return snapshot;
    });
    return handle;
  });
  await expect(validate()).rejects.toThrow('changed during validation');
});

test.each(['contents', 'replacement', 'symlink'] as const)('immutable file read rejects a raced %s change', async mode => {
  const open = fs.open.bind(fs);
  jest.spyOn(fs, 'open').mockImplementation(async (...args) => {
    const handle = await open(...args), read = handle.read.bind(handle);
    let changed = false;
    jest.spyOn(handle, 'read').mockImplementation(async (...readArgs: Parameters<typeof read>) => {
      const result = await read(...readArgs);
      if (!changed) {
        changed = true;
        if (mode === 'contents') await fs.appendFile(image.path, 'changed');
        else {
          await fs.rename(image.path, path.join(root, 'previous.png'));
          if (mode === 'replacement') await fs.writeFile(image.path, png);
          else await fs.symlink(path.join(root, 'previous.png'), image.path);
        }
      }
      return result;
    });
    return handle;
  });
  await expect(validate()).rejects.toThrow(mode === 'symlink' ? 'symlinks' : 'changed during validation');
});
