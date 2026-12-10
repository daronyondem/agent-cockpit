import crypto from 'crypto';
import fs, { type BigIntStats } from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import type { AntigravityRpcMessage, ArtifactEvent } from '../../types';
import { awaitAntigravityImageSubagents, readTranscriptLines } from './antigravityImageSubagent';
import { antigravityRecord } from './antigravityProtocol';

const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;
const MAX_TURN_ARTIFACT_BYTES = 50 * 1024 * 1024;
const MAX_DELIVERIES = 10;
const MAX_BRAIN_SCAN_ENTRIES = 512;
const FORBIDDEN_WORKSPACE_SEGMENTS = new Set(['.git', '.gemini', '.antigravity', '.agy', '.cortex']);
const SAFE_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const GENERATED_IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|bmp|svg)$/i;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const MIME_BY_EXT: Record<string, string> = {
  '.bmp': 'image/bmp',
  '.csv': 'text/csv',
  '.gif': 'image/gif',
  '.html': 'text/html',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.tsv': 'text/tab-separated-values',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
};

const EXT_BY_MIME: Record<string, string> = {
  'application/json': '.json',
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'image/bmp': '.bmp',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'text/csv': '.csv',
  'text/html': '.html',
  'text/markdown': '.md',
  'text/plain': '.txt',
};

export function decodeAntigravityCanonicalBase64(raw: string, maxBytes = MAX_ARTIFACT_BYTES): Buffer | null {
  const compact = raw.replace(/\s+/g, '');
  if (!compact || compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  if (Math.floor((compact.length * 3) / 4) > maxBytes + 2) return null;
  const bytes = Buffer.from(compact, 'base64');
  if (!bytes.length || bytes.length > maxBytes) return null;
  if (bytes.toString('base64') !== compact) return null;
  return bytes;
}

export function sniffAntigravityImageMime(bytes: Buffer, ext: string): string | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_MAGIC)) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 6) {
    const head6 = bytes.subarray(0, 6).toString('ascii');
    if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  if (ext.toLowerCase() === '.svg' && !bytes.includes(0)) {
    const sample = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8');
    if (/<svg[\s>]/i.test(sample)) return 'image/svg+xml';
  }
  return null;
}

export function toAntigravitySnakeCase(raw: string): string {
  const withoutExt = raw.trim().replace(GENERATED_IMAGE_EXT, '');
  return withoutExt
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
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

async function scopedAuthorizedPath(
  candidate: string,
  root: string | undefined,
  forbidHiddenDirs: boolean,
): Promise<{ file: string; stats: BigIntStats[] } | null> {
  if (!root || !path.isAbsolute(root) || !path.isAbsolute(candidate) || candidate.includes('\0')) return null;
  if (candidate.split(path.sep).some(part => part === '.' || part === '..')) return null;
  let base: string;
  try {
    base = path.join(await fsp.realpath(path.dirname(root)), path.basename(root));
  } catch {
    return null;
  }
  const logicalRoot = path.resolve(root);
  let relative = within(logicalRoot, candidate)
    ? path.relative(logicalRoot, candidate)
    : within(base, candidate)
      ? path.relative(base, candidate)
      : undefined;
  for (let ancestor = path.dirname(candidate); !relative && ancestor !== path.dirname(ancestor); ancestor = path.dirname(ancestor)) {
    try {
      if (path.basename(ancestor) === path.basename(base)
        && path.join(await fsp.realpath(path.dirname(ancestor)), path.basename(ancestor)) === base) {
        relative = path.relative(ancestor, candidate);
      }
    } catch {
      break;
    }
  }
  if (!relative) return null;
  const parts = relative.split(path.sep);
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  if (forbidHiddenDirs && parts.some(part => FORBIDDEN_WORKSPACE_SEGMENTS.has(part.toLowerCase()))) return null;

  const stats: BigIntStats[] = [];
  let current = base;
  for (let index = 0; index <= parts.length; index++) {
    if (index) current = path.join(current, parts[index - 1]);
    let stat: BigIntStats;
    try {
      stat = await fsp.lstat(current, { bigint: true });
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) return null;
    if (index === parts.length ? !stat.isFile() : !stat.isDirectory()) return null;
    stats.push(stat);
  }
  return { file: current, stats };
}

function safeUriBasename(uri: unknown): string | null {
  if (typeof uri !== 'string' || !uri || uri.length > 2048) return null;
  try {
    const parsed = new URL(uri);
    const decoded = decodeURIComponent(parsed.pathname);
    const base = path.posix.basename(decoded).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
    return base && base !== '.' && base !== '..' ? base.slice(0, 120) : null;
  } catch {
    return null;
  }
}

function filenameForEmbedded(uri: unknown, name: unknown, mimeType: string, shaHex: string): string {
  const fromName = typeof name === 'string'
    ? path.basename(name).replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120)
    : '';
  const base = fromName || safeUriBasename(uri) || `antigravity-${shaHex.slice(0, 16)}`;
  const ext = EXT_BY_MIME[mimeType.toLowerCase()] || '';
  return path.extname(base) || !ext ? base : `${base}${ext}`;
}

function extractImageGeneratorSubagentSpec(call: Record<string, unknown>): Record<string, unknown> | null {
  const name = typeof call.name === 'string' ? call.name.toLowerCase() : '';
  if (name !== 'invoke_subagent' && call.title !== 'Run invoke_subagent') return null;
  const input = antigravityRecord(call.rawInput ?? call.args);
  if (input.TypeName === 'image-generator') return input;
  if (Array.isArray(input.Subagents)) {
    const found = input.Subagents.map(antigravityRecord).find(item => item.TypeName === 'image-generator');
    if (found) return found;
  }
  return null;
}

function isDirectImageGenerationTool(call: Record<string, unknown>): boolean {
  const name = typeof call.name === 'string' ? call.name.toLowerCase() : '';
  return name === 'generate_image' || call.title === 'Run generate_image';
}

function isImageGenerationTool(call: Record<string, unknown>): boolean {
  return isDirectImageGenerationTool(call) || extractImageGeneratorSubagentSpec(call) !== null;
}

function isAuthoredTool(call: Record<string, unknown>): boolean {
  const kind = typeof call.kind === 'string' ? call.kind : '';
  const name = typeof call.name === 'string' ? call.name.toLowerCase() : '';
  const title = typeof call.title === 'string' ? call.title.split(':')[0].trim().toLowerCase() : '';
  return kind === 'edit'
    || ['write', 'write_file', 'edit', 'edit_file', 'create_file'].includes(name)
    || ['write', 'edit'].includes(title);
}

function isOutputCapableTool(call: Record<string, unknown>): boolean {
  const kind = typeof call.kind === 'string' ? call.kind : '';
  const name = typeof call.name === 'string' ? call.name.toLowerCase() : '';
  return isAuthoredTool(call) || isImageGenerationTool(call) || kind === 'execute' || name === 'run_command';
}

function brainEntryFingerprint(entry: string, stat: BigIntStats): string {
  return `${entry}:${stat.ino.toString()}:${stat.size.toString()}:${stat.mtimeNs.toString()}`;
}

/**
 * Projects explicit binary tool resources, completed local file:// resource_links,
 * trajectory-scoped generate_image outputs, and assistant FILE_DELIVERY markers
 * into verified byte snapshots for ArtifactStore.
 */
export class AntigravityArtifacts {
  private readonly calls = new Map<string, Record<string, unknown>>();
  private readonly settledTools = new Set<string>();
  private readonly emittedHashes = new Set<string>();
  private readonly emittedFiles = new Set<string>();
  private readonly authored = new Map<string, string>();
  private readonly preTurnBrainFiles = new Set<string>();
  private readonly claimedBrainFiles = new Set<string>();
  private readonly pendingSubagentImageGens: Array<{ toolId: string; title?: string }> = [];
  private readonly turnSubagentIds = new Set<string>();
  private readonly subagentReportedPaths: string[] = [];
  private preTurnTranscriptLines = 0;
  private brainBaselineCaptured = false;
  private completedOutput = false;
  private totalBytes = 0;

  constructor(
    private readonly sessionId: string,
    private readonly generation: symbol,
    private readonly turnId: string,
    private readonly cwd: string,
    private readonly attachmentRoot?: string,
    private readonly brainRoot?: string,
  ) {}

  private scopedToolId(nativeId: string): string {
    return `antigravity:${encodeURIComponent(this.turnId)}:${encodeURIComponent(nativeId)}`;
  }

  get hasPendingSubagentImageGen(): boolean {
    return this.pendingSubagentImageGens.length > 0;
  }

  private sessionBrainDir(targetId = this.sessionId): string | undefined {
    if (!this.brainRoot || !path.isAbsolute(this.brainRoot) || !SAFE_SESSION_ID.test(targetId)) return undefined;
    return path.join(this.brainRoot, targetId);
  }

  private async verifiedBrainDir(targetId = this.sessionId): Promise<string | undefined> {
    const dir = this.sessionBrainDir(targetId);
    if (!dir || !this.brainRoot) return undefined;
    try {
      const rootStat = await fsp.lstat(this.brainRoot, { bigint: true });
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return undefined;
      const dirStat = await fsp.lstat(dir, { bigint: true });
      if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return undefined;
      return path.join(await fsp.realpath(path.dirname(this.brainRoot)), path.basename(this.brainRoot), targetId);
    } catch {
      return undefined;
    }
  }

  /** Captures existing files in <brainRoot>/<sessionId> before turn dispatch so prior turns never re-emit. */
  async prepareTurn(): Promise<void> {
    if (this.brainBaselineCaptured) return;
    this.brainBaselineCaptured = true;
    this.preTurnTranscriptLines = (await readTranscriptLines(this.brainRoot, this.sessionId)).length;
    const dir = await this.verifiedBrainDir();
    if (!dir) return;
    try {
      const entries = (await fsp.readdir(dir)).slice(0, MAX_BRAIN_SCAN_ENTRIES);
      for (const entry of entries) {
        const stat = await fsp.lstat(path.join(dir, entry), { bigint: true }).catch(() => null);
        if (!stat || stat.isSymbolicLink() || !stat.isFile()) continue;
        const fp = brainEntryFingerprint(entry, stat);
        this.preTurnBrainFiles.add(fp);
        this.claimedBrainFiles.add(fp);
      }
    } catch {
      // Missing brain directory before first image generation is expected.
    }
  }

  async awaitPendingSubagents(isCancelled: () => boolean, onActivity?: () => void): Promise<string> {
    if (!this.pendingSubagentImageGens.length || !this.brainRoot) return '';
    const outcome = await awaitAntigravityImageSubagents({
      brainRoot: this.brainRoot,
      sessionId: this.sessionId,
      preTurnLineCount: this.preTurnTranscriptLines,
      isCancelled,
      onActivity,
    });
    for (const subId of outcome.subagentIds) {
      if (SAFE_SESSION_ID.test(subId)) this.turnSubagentIds.add(subId);
    }
    for (const reported of outcome.reportedImagePaths) {
      if (!this.subagentReportedPaths.includes(reported)) this.subagentReportedPaths.push(reported);
    }
    return outcome.wakeUpText;
  }

  async collect(message: AntigravityRpcMessage, generation: symbol, history = false): Promise<ArtifactEvent[]> {
    if (generation !== this.generation || history || message.method !== 'session/update'
      || message.id !== undefined || message.params?.sessionId !== this.sessionId) {
      return [];
    }
    const update = antigravityRecord(message.params.update);
    if (!['tool_call', 'tool_call_update'].includes(String(update.sessionUpdate))
      || typeof update.toolCallId !== 'string' || !update.toolCallId) {
      return [];
    }
    const nativeId = update.toolCallId;
    if (this.settledTools.has(nativeId)) return [];
    const call = { ...this.calls.get(nativeId), ...update };
    this.calls.set(nativeId, call);
    const imageGen = isImageGenerationTool(call);
    if (imageGen && !this.brainBaselineCaptured && call.status !== 'completed') {
      await this.prepareTurn();
    }
    if (call.status === 'failed') {
      this.settledTools.add(nativeId);
      return [];
    }
    if (call.status !== 'completed') return [];
    this.settledTools.add(nativeId);

    const toolId = this.scopedToolId(nativeId);
    const authored = isAuthoredTool(call);
    const outputCapable = isOutputCapableTool(call);
    if (outputCapable) this.completedOutput = true;

    const blocks = Array.isArray(call.content) ? call.content.map(antigravityRecord) : [];
    if (authored) {
      const input = antigravityRecord(call.rawInput);
      const writtenCandidates: string[] = [];
      for (const key of ['Path', 'TargetFile', 'file_path', 'path']) {
        if (typeof input[key] === 'string') writtenCandidates.push(input[key]);
      }
      for (const block of blocks) {
        if (block.type === 'diff' && typeof block.path === 'string') writtenCandidates.push(block.path);
      }
      for (const rawPath of writtenCandidates) {
        const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(this.cwd, rawPath);
        const scoped = await this.resolveAuthorized(resolved, false);
        if (scoped) this.authored.set(scoped.file, toolId);
      }
    }

    const events: ArtifactEvent[] = [];
    const fileCandidates: Array<{ path: string; title?: string; mimeType?: string; allowBrain?: boolean; requireImageMagic?: boolean }> = [];

    for (const rawBlock of blocks) {
      const inner = rawBlock.type === 'content' ? antigravityRecord(rawBlock.content) : rawBlock;
      if (inner.type === 'image' && typeof inner.data === 'string') {
        const mimeType = typeof inner.mimeType === 'string' && inner.mimeType.trim() ? inner.mimeType.trim() : 'image/png';
        const embedded = this.buildEmbeddedArtifact(inner.data, undefined, undefined, mimeType, toolId);
        if (embedded) events.push(embedded);
        continue;
      }
      if (inner.type === 'resource') {
        const resource = antigravityRecord(inner.resource);
        if (typeof resource.blob === 'string') {
          const mimeType = typeof resource.mimeType === 'string' && resource.mimeType.trim()
            ? resource.mimeType.trim()
            : 'application/octet-stream';
          const embedded = this.buildEmbeddedArtifact(resource.blob, resource.uri, resource.name, mimeType, toolId);
          if (embedded) events.push(embedded);
        }
        continue;
      }
      if (outputCapable && inner.type === 'resource_link' && typeof inner.uri === 'string') {
        try {
          const parsed = new URL(inner.uri);
          if (parsed.protocol !== 'file:') continue;
          fileCandidates.push({
            path: fileURLToPath(parsed),
            title: typeof inner.name === 'string' && inner.name.trim() ? inner.name.trim().slice(0, 200) : undefined,
            mimeType: typeof inner.mimeType === 'string' && inner.mimeType.trim() ? inner.mimeType.trim() : undefined,
            allowBrain: imageGen,
            requireImageMagic: imageGen,
          });
        } catch {
          // Non-file or malformed URIs are never fetched or opened.
        }
      }
    }

    events.push(...await this.readFileCandidates(fileCandidates, toolId));
    if (imageGen && events.length === 0) {
      if (isDirectImageGenerationTool(call)) {
        const generated = await this.collectBrainGeneratedImage(call, toolId, false);
        if (generated) events.push(generated);
      } else {
        const spec = extractImageGeneratorSubagentSpec(call);
        const roleTitle = typeof spec?.Role === 'string' && spec.Role.trim() ? spec.Role.trim().slice(0, 200) : undefined;
        this.pendingSubagentImageGens.push({ toolId, title: roleTitle });
      }
    }
    return events;
  }

  async deliver(paths: readonly string[], generation: symbol): Promise<ArtifactEvent[]> {
    if (generation !== this.generation || !this.completedOutput) return [];
    const events: ArtifactEvent[] = [];
    const defaultSubagentToolId = this.pendingSubagentImageGens[0]?.toolId;
    if (paths.length) {
      const candidates = paths.slice(0, MAX_DELIVERIES).map(raw => ({
        path: path.isAbsolute(raw) ? raw : path.resolve(this.cwd, raw),
        allowBrain: true,
      }));
      events.push(...await this.readFileCandidates(candidates, defaultSubagentToolId));
    }
    if (this.pendingSubagentImageGens.length > 0) {
      const remainingSubagents = this.pendingSubagentImageGens.splice(0);
      if (events.length === 0 && this.subagentReportedPaths.length > 0) {
        // Use the final image path(s) explicitly reported by image-generator's send_message (last reported wins per subagent).
        const finalReported = this.subagentReportedPaths.slice(-remainingSubagents.length);
        events.push(...await this.readFileCandidates(
          finalReported.map(p => ({ path: p, allowBrain: true, requireImageMagic: true })),
          defaultSubagentToolId,
        ));
      }
      if (events.length === 0) {
        for (const pending of remainingSubagents) {
          const generated = await this.collectBrainGeneratedImage(
            pending.title ? { rawInput: { ImageName: pending.title } } : {},
            pending.toolId,
            true,
          );
          if (generated) events.push(generated);
        }
      }
      await this.markAllCurrentBrainFilesClaimed();
    }
    return events;
  }

  private async allowedBrainDirs(): Promise<string[]> {
    const dirs: string[] = [];
    for (const id of [this.sessionId, ...this.turnSubagentIds]) {
      const verified = await this.verifiedBrainDir(id);
      if (verified && !dirs.includes(verified)) dirs.push(verified);
    }
    return dirs;
  }

  private async markAllCurrentBrainFilesClaimed(): Promise<void> {
    for (const dir of await this.allowedBrainDirs()) {
      try {
        const entries = (await fsp.readdir(dir)).slice(0, MAX_BRAIN_SCAN_ENTRIES);
        for (const entry of entries) {
          const stat = await fsp.lstat(path.join(dir, entry), { bigint: true }).catch(() => null);
          if (stat && !stat.isSymbolicLink() && stat.isFile()) {
            this.claimedBrainFiles.add(brainEntryFingerprint(`${path.basename(dir)}/${entry}`, stat));
            this.claimedBrainFiles.add(brainEntryFingerprint(entry, stat));
          }
        }
      } catch {
        // Ignore missing brain directory.
      }
    }
  }

  private async collectBrainGeneratedImage(
    call: Record<string, unknown>,
    toolId: string,
    preferNewest: boolean,
  ): Promise<ArtifactEvent | null> {
    const dirs = await this.allowedBrainDirs();
    if (!dirs.length) return null;
    const input = antigravityRecord(call.rawInput ?? call.args);
    const rawName = typeof input.ImageName === 'string' ? input.ImageName.trim().slice(0, 200) : '';
    const snake = rawName ? toAntigravitySnakeCase(rawName) : '';

    const candidates: Array<{ entry: string; fullPath: string; fp: string; mtimeNs: bigint; nameMatch: number }> = [];
    for (const dir of dirs) {
      let entries: string[];
      try {
        entries = (await fsp.readdir(dir)).slice(0, MAX_BRAIN_SCAN_ENTRIES);
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!GENERATED_IMAGE_EXT.test(entry)) continue;
        const fullPath = path.join(dir, entry);
        const stat = await fsp.lstat(fullPath, { bigint: true }).catch(() => null);
        if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.size <= 0n) continue;
        const fp = brainEntryFingerprint(entry, stat);
        const scopedFp = brainEntryFingerprint(`${path.basename(dir)}/${entry}`, stat);
        if (this.claimedBrainFiles.has(fp) || this.claimedBrainFiles.has(scopedFp)) continue;
        const stem = entry.replace(GENERATED_IMAGE_EXT, '').toLowerCase();
        const exactStamped = snake && (stem === snake || stem.startsWith(`${snake}_`)) ? 0 : 1;
        candidates.push({ entry, fullPath, fp: scopedFp, mtimeNs: stat.mtimeNs, nameMatch: exactStamped });
      }
    }
    candidates.sort((a, b) => a.nameMatch - b.nameMatch
      || (preferNewest
        ? (a.mtimeNs > b.mtimeNs ? -1 : a.mtimeNs < b.mtimeNs ? 1 : a.entry.localeCompare(b.entry))
        : (a.mtimeNs < b.mtimeNs ? -1 : a.mtimeNs > b.mtimeNs ? 1 : a.entry.localeCompare(b.entry))));

    for (const item of candidates) {
      const produced = await this.readFileCandidates([{
        path: item.fullPath,
        title: rawName || item.entry,
        allowBrain: true,
        requireImageMagic: true,
      }], toolId);
      if (produced.length > 0) {
        this.claimedBrainFiles.add(item.fp);
        return produced[0];
      }
    }
    return null;
  }

  private buildEmbeddedArtifact(
    rawBase64: string,
    uri: unknown,
    name: unknown,
    mimeType: string,
    sourceToolId: string,
  ): ArtifactEvent | null {
    const remaining = MAX_TURN_ARTIFACT_BYTES - this.totalBytes;
    const cap = Math.min(MAX_ARTIFACT_BYTES, remaining);
    if (cap <= 0) return null;
    const bytes = decodeAntigravityCanonicalBase64(rawBase64, cap);
    if (!bytes) return null;
    const sha = crypto.createHash('sha256').update(bytes).digest('hex');
    if (this.emittedHashes.has(sha)) return null;
    this.emittedHashes.add(sha);
    this.totalBytes += bytes.length;
    const filename = filenameForEmbedded(uri, name, mimeType, sha);
    return {
      type: 'artifact',
      dataBase64: bytes.toString('base64'),
      filename,
      mimeType,
      title: typeof name === 'string' && name.trim() ? name.trim().slice(0, 200) : filename,
      sourceToolId,
    };
  }

  private async resolveAuthorized(
    candidate: string,
    allowBrain: boolean,
  ): Promise<{ file: string; stats: BigIntStats[]; root: string; forbidHidden: boolean; fromBrain: boolean } | null> {
    const inWorkspace = await scopedAuthorizedPath(candidate, this.cwd, true);
    if (inWorkspace) return { ...inWorkspace, root: this.cwd, forbidHidden: true, fromBrain: false };
    if (this.attachmentRoot) {
      const inUploads = await scopedAuthorizedPath(candidate, this.attachmentRoot, false);
      if (inUploads) return { ...inUploads, root: this.attachmentRoot, forbidHidden: false, fromBrain: false };
    }
    if (allowBrain) {
      for (const brainDir of await this.allowedBrainDirs()) {
        const inBrain = await scopedAuthorizedPath(candidate, brainDir, false);
        if (inBrain && path.dirname(inBrain.file) === brainDir) {
          const leafStat = inBrain.stats[inBrain.stats.length - 1];
          const fp = brainEntryFingerprint(path.basename(inBrain.file), leafStat);
          if (!this.preTurnBrainFiles.has(fp) && GENERATED_IMAGE_EXT.test(inBrain.file)) {
            return { ...inBrain, root: brainDir, forbidHidden: false, fromBrain: true };
          }
        }
      }
    }
    return null;
  }

  private async readFileCandidates(
    candidates: Array<{ path: string; title?: string; mimeType?: string; allowBrain?: boolean; requireImageMagic?: boolean }>,
    explicitToolId?: string,
  ): Promise<ArtifactEvent[]> {
    const events: ArtifactEvent[] = [];
    for (const candidate of candidates) {
      const before = await this.resolveAuthorized(candidate.path, Boolean(candidate.allowBrain));
      if (!before) continue;
      const leafStat = before.stats[before.stats.length - 1];
      if (leafStat.size <= 0n || leafStat.size > BigInt(MAX_ARTIFACT_BYTES)) continue;
      if (this.totalBytes + Number(leafStat.size) > MAX_TURN_ARTIFACT_BYTES) continue;
      const fileIdentity = `${before.file}:${leafStat.size.toString()}:${leafStat.mtimeNs.toString()}`;
      if (this.emittedFiles.has(fileIdentity)) continue;

      let handle: fsp.FileHandle | undefined;
      let bytes: Buffer | undefined;
      try {
        handle = await fsp.open(
          before.file,
          fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0),
        );
        if (!sameFile(leafStat, await handle.stat({ bigint: true }))) continue;
        const buffer = Buffer.alloc(Number(leafStat.size) + 1);
        let offset = 0;
        while (offset < buffer.length) {
          const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
          if (!bytesRead) break;
          offset += bytesRead;
        }
        const after = await scopedAuthorizedPath(candidate.path, before.root, before.forbidHidden);
        if (!after
          || offset !== Number(leafStat.size)
          || !sameFile(leafStat, await handle.stat({ bigint: true }))
          || before.file !== after.file
          || before.stats.length !== after.stats.length
          || before.stats.some((stat, idx) => !sameIdentity(stat, after.stats[idx]))
          || !sameFile(leafStat, after.stats[after.stats.length - 1])) {
          continue;
        }
        bytes = buffer.subarray(0, offset);
      } catch {
        continue;
      } finally {
        await handle?.close().catch(() => {});
      }
      if (!bytes) continue;
      const filename = path.basename(before.file);
      const ext = path.extname(filename).toLowerCase();
      const sniffedImageMime = (candidate.requireImageMagic || before.fromBrain)
        ? sniffAntigravityImageMime(bytes, ext)
        : null;
      if ((candidate.requireImageMagic || before.fromBrain) && !sniffedImageMime) continue;
      const sha = crypto.createHash('sha256').update(bytes).digest('hex');
      if (this.emittedHashes.has(sha)) {
        this.emittedFiles.add(fileIdentity);
        continue;
      }
      this.emittedFiles.add(fileIdentity);
      this.emittedHashes.add(sha);
      this.totalBytes += bytes.length;
      const mimeType = sniffedImageMime || candidate.mimeType || MIME_BY_EXT[ext] || 'application/octet-stream';
      events.push({
        type: 'artifact',
        dataBase64: bytes.toString('base64'),
        filename,
        mimeType,
        ...(candidate.title ? { title: candidate.title } : {}),
        sourceToolId: explicitToolId || this.authored.get(before.file) || null,
      });
    }
    return events;
  }
}
