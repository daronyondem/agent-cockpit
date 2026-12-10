import fs, { type BigIntStats } from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { loadImage } from '@napi-rs/canvas';
import type { AttachmentMeta, RunOneShotAttachment } from '../../types';
import { isValidAntigravityVersion } from './antigravityProtocol';

type ContentBlock = { type: 'text'; text: string } | { type: 'image'; mimeType: 'image/png'; data: string };
const IMAGE_LIMIT = 5 * 1024 * 1024;
const TOTAL_LIMIT = 10 * 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export const ANTIGRAVITY_VERIFIED_IMAGE_MODELS: ReadonlySet<string> = new Set([
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-4-argon',
]);

/** Verified Gemini vision models for native PNG input across standalone Antigravity CLI versions. */
export function antigravityImageVerified(model: string | undefined, version?: string): boolean {
  return Boolean(
    model
    && ANTIGRAVITY_VERIFIED_IMAGE_MODELS.has(model)
    && (version === undefined || isValidAntigravityVersion(version)),
  );
}

export async function antigravityPromptContent(text: string, attachments: AttachmentMeta[], root: string | undefined,
  model: string | undefined, version: string, nativeImage: boolean): Promise<ContentBlock[]> {
  return content(text, attachments, attachments.map(() => root), model, version, nativeImage);
}

export function antigravityImageContent(text: string, images: readonly Buffer[], model: string | undefined, version: string, nativeImage: boolean): ContentBlock[] {
  if (images.length && (!nativeImage || !antigravityImageVerified(model, version))) throw new Error('Antigravity image input is not verified.');
  return [{ type: 'text', text }, ...images.map((image): ContentBlock => ({ type: 'image', mimeType: 'image/png', data: image.toString('base64') }))];
}

export async function antigravityProcessorContent(text: string, attachments: RunOneShotAttachment[],
  model: string | undefined, version: string, nativeImage: boolean): Promise<ContentBlock[]> {
  return content(text, attachments, attachments.map(file => path.dirname(file.path)), model, version, nativeImage);
}

export async function validateAntigravityProcessorAttachments(attachments: RunOneShotAttachment[]): Promise<void> {
  await readImages(attachments, attachments.map(file => path.dirname(file.path)));
}

export async function antigravityReadProcessorImages(attachments: RunOneShotAttachment[], signal?: AbortSignal): Promise<Buffer[]> {
  return readImages(attachments, attachments.map(file => path.dirname(file.path)), signal);
}

/** Route preflight validates trusted metadata/bytes independently of native discovery. */
export async function validateAntigravityAttachments(attachments: AttachmentMeta[], root: string | undefined): Promise<void> {
  await antigravityReadImages(attachments, root);
}

/** Byte validation alone is not a native capability claim. No paths are parsed from prose. */
export async function antigravityReadImages(attachments: AttachmentMeta[], root: string | undefined, signal?: AbortSignal): Promise<Buffer[]> {
  return readImages(attachments, attachments.map(() => root), signal);
}

async function content(text: string, attachments: Array<AttachmentMeta | RunOneShotAttachment>, roots: Array<string | undefined>,
  model: string | undefined, version: string, nativeImage: boolean): Promise<ContentBlock[]> {
  if (attachments.length && (!nativeImage || !antigravityImageVerified(model, version))) {
    throw new Error('Image input is not verified for this Antigravity model and CLI version.');
  }
  const bytes = await readImages(attachments, roots);
  return [{ type: 'text', text }, ...bytes.map((image): ContentBlock => ({ type: 'image', mimeType: 'image/png', data: image.toString('base64') }))];
}

function sameIdentity(before: BigIntStats, after: BigIntStats): boolean {
  return before.ino === after.ino && before.dev === after.dev;
}

function sameFile(before: BigIntStats, after: BigIntStats): boolean {
  return after.isFile() && sameIdentity(before, after) && before.size === after.size
    && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs;
}

function within(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function scopedPath(file: string, root: string | undefined): Promise<{ file: string; stats: BigIntStats[] }> {
  if (!root || !path.isAbsolute(root) || !path.isAbsolute(file) || file.split(path.sep).some(part => part === '.' || part === '..')) {
    throw new Error('Antigravity images require absolute paths inside a conversation upload directory or server-owned processor parent.');
  }
  // Canonicalize only the parent (e.g. macOS /tmp); never follow the root or descendants.
  const base = path.join(await fsp.realpath(path.dirname(root)), path.basename(root));
  const logicalRoot = path.resolve(root);
  let relative = within(logicalRoot, file) ? path.relative(logicalRoot, file) : within(base, file) ? path.relative(base, file) : undefined;
  // The metadata may use /tmp while the supplied root already uses /private/tmp.
  for (let ancestor = path.dirname(file); !relative && ancestor !== path.dirname(ancestor); ancestor = path.dirname(ancestor)) {
    if (path.basename(ancestor) === path.basename(base)
      && path.join(await fsp.realpath(path.dirname(ancestor)), path.basename(ancestor)) === base) relative = path.relative(ancestor, file);
  }
  if (!relative) throw new Error('Antigravity attachment is outside this conversation or server-owned parent.');
  const parts = relative.split(path.sep);
  const stats: BigIntStats[] = [];
  let current = base;
  for (let index = 0; index <= parts.length; index++) {
    if (index) current = path.join(current, parts[index - 1]);
    const stat = await fsp.lstat(current, { bigint: true });
    if (stat.isSymbolicLink()) throw new Error('Antigravity attachment paths must not contain symlinks.');
    if (index === parts.length ? !stat.isFile() : !stat.isDirectory()) throw new Error('Antigravity images must be regular files inside directories.');
    stats.push(stat);
  }
  return { file: current, stats };
}

async function readImages(attachments: Array<AttachmentMeta | RunOneShotAttachment>, roots: Array<string | undefined>, signal?: AbortSignal): Promise<Buffer[]> {
  const check = () => { if (signal?.aborted) throw new Error('Antigravity image preparation cancelled'); };
  check();
  if (attachments.length > 4) throw new Error('Antigravity accepts at most four images per turn.');
  const images: Buffer[] = [];
  let total = 0;
  for (const [index, attachment] of attachments.entries()) {
    check();
    if (attachment.kind !== 'image' || path.extname(attachment.path).toLowerCase() !== '.png') {
      throw new Error('Antigravity attachments currently require PNG images only.');
    }
    const before = await scopedPath(attachment.path, roots[index]);
    check();
    const original = before.stats[before.stats.length - 1];
    if (original.size > BigInt(IMAGE_LIMIT)) throw new Error('Antigravity images must be no larger than 5 MiB.');
    total += Number(original.size);
    if (total > TOTAL_LIMIT) throw new Error('Antigravity image input exceeds 10 MiB per turn.');
    // NONBLOCK prevents a raced FIFO replacement from hanging before fstat rejects it.
    const handle = await fsp.open(before.file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    let bytes: Buffer;
    try {
      check();
      if (!sameFile(original, await handle.stat({ bigint: true }))) throw new Error('Antigravity image changed during validation.');
      const buffer = Buffer.alloc(Number(original.size) + 1);
      let offset = 0;
      while (offset < buffer.length) {
        check();
        const read = await handle.read(buffer, offset, buffer.length - offset, null);
        check();
        if (!read.bytesRead) break;
        offset += read.bytesRead;
      }
      const after = await scopedPath(attachment.path, roots[index]);
      check();
      if (offset !== Number(original.size) || !sameFile(original, await handle.stat({ bigint: true }))
        || before.file !== after.file || before.stats.length !== after.stats.length
        || before.stats.some((stat, position) => !sameIdentity(stat, after.stats[position]))
        || !sameFile(original, after.stats[after.stats.length - 1])) {
        throw new Error('Antigravity image changed during validation.');
      }
      bytes = buffer.subarray(0, offset);
    } finally { await handle.close(); }
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.readUInt32BE(8) !== 13
      || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Antigravity image is not a valid PNG.');
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (!width || !height || !Number.isSafeInteger(width * height) || width * height > 20_000_000) {
      throw new Error('Antigravity PNG dimensions are invalid or exceed 20 million pixels.');
    }
    // Do not hand truncated chunks or header-only images to the native decoder.
    let offset = 8, hasData = false, ended = false;
    while (offset + 12 <= bytes.length) {
      const length = bytes.readUInt32BE(offset), kind = bytes.toString('ascii', offset + 4, offset + 8);
      if (length > bytes.length - offset - 12) break;
      if (kind === 'IDAT' && length) hasData = true;
      offset += length + 12;
      if (kind === 'IEND') { ended = length === 0 && offset === bytes.length; break; }
    }
    if (!hasData || !ended) throw new Error('Antigravity image is not a valid PNG.');
    try {
      check();
      const decoded = await loadImage(bytes);
      check();
      if (decoded.width !== width || decoded.height !== height) throw new Error('Mismatched PNG dimensions');
    } catch { throw new Error('Antigravity image is not a valid PNG.'); }
    images.push(bytes);
  }
  check();
  return images;
}
