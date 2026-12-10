// ─── Per-image AI conversion + downscaling helper ──────────────────────────
// Two responsibilities:
//
//   1. `convertImageToMarkdown` — wraps a single Ingestion-CLI `runOneShot`
//      call that converts one image (PDF page render, slide render, embedded
//      DOCX figure, or standalone uploaded image) into clean Markdown. The
//      caller supplies the absolute image path; this function builds the
//      unified prompt, runs the CLI, and retries once on failed/empty output
//      only when the adapter permits automatic retries.
//
//   2. `ensureAiReadyImage` — write a downscaled PNG sibling next to an
//      oversized or format-normalized image and return the path used for both
//      the AI call AND the link in `text.md`. Handlers run this BEFORE
//      `convertImageToMarkdown` so the same downscaled file serves both
//      ingestion-time AI and digestion-time CLI reads. Decode failures fall
//      through to the original path — the CLI may handle formats that
//      `@napi-rs/canvas` cannot.

import path from 'path';
import { promises as fsp } from 'fs';
import * as napiCanvas from '@napi-rs/canvas';
import type {
  BaseBackendAdapter,
  RunOneShotOptions,
} from '../../backends/base';
import type { EffortLevel, CliProfile } from '../../../types';

/**
 * Unified prompt used by every AI conversion call site (PDF page, DOCX
 * embedded image, PPTX slide, passthrough image upload).  See
 * `docs/design-kb-ingestion-hybrid.md` §8 for the rationale — one prompt for
 * every visual input keeps quality consistent across formats.
 */
export const IMAGE_TO_MARKDOWN_PROMPT_TEMPLATE = (imageBasename: string): string =>
  `Read the image file \`${imageBasename}\` in the current working directory and convert it to clean Markdown.

- Preserve any tables as proper Markdown tables (\`| col | col |\`).
- For figures, charts, diagrams, photos, or other visual content: describe what they show in 1–3 sentences of prose. If they include data points or labels, capture those.
- Transcribe any visible text accurately.
- Preserve page-level structure: detect headings and use \`#\`, \`##\`, \`###\`. Detect lists and use \`-\` or \`1.\`.
- Include captions or labels that accompany figures/tables.
- Output Markdown only. No preamble, no explanation, no code fences around the result.`;

/** Default per-image timeout (10 min). Digestion uses an adaptive
 *  `max(30 min, pageCount × 10 min)` for whole-document calls. */
const DEFAULT_TIMEOUT_MS = 10 * 60_000;

/** Cap on the long edge (px) of images sent to a CLI's vision model. Token
 *  cost scales with pixel count and providers reject inputs over ~5 MB; 2576
 *  keeps each image under ~4,800 vision tokens for typical aspect ratios.
 *  Images above this threshold get a `.ai.png` sibling that handlers link to
 *  from `text.md` (so digestion-time CLI reads also stay under the cap). */
export const MAX_LONG_EDGE_PX = 2576;

/**
 * If the long edge exceeds `MAX_LONG_EDGE_PX` or PNG is explicitly required
 * for a non-PNG source, write a PNG sibling (without upscaling). Otherwise,
 * or if the source can't be decoded by `@napi-rs/canvas` (SVG, video,
 * unsupported codec), return `srcPath` unchanged with no write.
 *
 * The returned path is what the caller should hand to `convertImageToMarkdown`
 * AND embed as the markdown link in `text.md`. Re-encoding to PNG drops
 * EXIF/color-profile/animation metadata on the downscaled copy, but the
 * original at `srcPath` is never modified — KB Browser still serves the
 * full-fidelity file for human viewing.
 */
const MAX_PNG_BYTES = 5 * 1024 * 1024;
const MAX_PNG_PIXELS = 20_000_000;

export async function ensureAiReadyImage(
  srcPath: string,
  destPath: string,
  format?: 'png',
): Promise<string> {
  let img: Awaited<ReturnType<typeof napiCanvas.loadImage>>;
  try {
    img = await napiCanvas.loadImage(srcPath);
  } catch {
    return srcPath;
  }

  let srcSize = 0;
  if (format === 'png') {
    try {
      srcSize = (await fsp.stat(srcPath)).size;
    } catch {
      srcSize = 0;
    }
  }

  const longEdge = Math.max(img.width, img.height);
  const needsPngFormat = format === 'png' && (
    path.extname(srcPath).toLowerCase() !== '.png'
    || srcSize > MAX_PNG_BYTES
    || img.width * img.height > MAX_PNG_PIXELS
  );
  if (longEdge <= MAX_LONG_EDGE_PX && !needsPngFormat) {
    return srcPath;
  }

  let scale = Math.min(1, MAX_LONG_EDGE_PX / longEdge);
  if (format === 'png' && img.width * img.height * scale * scale > MAX_PNG_PIXELS) {
    scale = Math.min(scale, Math.sqrt(MAX_PNG_PIXELS / (img.width * img.height)));
  }

  let buffer: Buffer;
  let attempt = 0;
  while (true) {
    const newWidth = Math.max(1, Math.round(img.width * scale));
    const newHeight = Math.max(1, Math.round(img.height * scale));
    const canvas = napiCanvas.createCanvas(newWidth, newHeight);
    canvas.getContext('2d').drawImage(img, 0, 0, newWidth, newHeight);
    buffer = canvas.toBuffer('image/png');
    if (format !== 'png' || buffer.byteLength <= MAX_PNG_BYTES || attempt >= 6 || Math.max(newWidth, newHeight) <= 256) {
      break;
    }
    scale *= 0.75;
    attempt += 1;
  }

  await fsp.mkdir(path.dirname(destPath), { recursive: true });
  await fsp.writeFile(destPath, buffer);
  return destPath;
}

export interface ConvertImageOptions {
  /** Configured Ingestion CLI adapter. Required. */
  adapter: BaseBackendAdapter;
  /** Optional model override (must be vision-capable). */
  model?: string;
  /** Optional reasoning effort. */
  effort?: EffortLevel;
  /** Resolved CLI profile for account-isolated ingestion calls. */
  cliProfile?: CliProfile;
  /** Per-image hard timeout. Defaults to 10 min. */
  timeoutMs?: number;
}

export interface ConvertImageResult {
  /** The Markdown returned by the Ingestion CLI. */
  markdown: string;
  /** True iff the first attempt failed and the second attempt succeeded. */
  retried: boolean;
}

/**
 * Convert a single image to Markdown via the Ingestion CLI.
 *
 * The CLI reads the image via its filesystem `Read` tool (we set `workingDir`
 * to the image's parent directory and `allowTools: true`). The prompt
 * references the image by basename so it works regardless of absolute path.
 *
 * Retries once on failed/empty output only when the adapter permits it.
 * After the permitted attempts, throws the last error (handlers decide whether
 * to fall back to `source: image-only`).
 */
export async function convertImageToMarkdown(
  imagePath: string,
  opts: ConvertImageOptions,
): Promise<ConvertImageResult> {
  const basename = path.basename(imagePath);
  const workingDir = path.dirname(imagePath);
  const prompt = IMAGE_TO_MARKDOWN_PROMPT_TEMPLATE(basename);
  const runOptions: RunOneShotOptions = {
    model: opts.model,
    effort: opts.effort,
    timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    workingDir,
    allowTools: true,
    cliProfile: opts.cliProfile,
    attachments: [{ path: imagePath, kind: 'image', name: basename }],
  };

  let lastError: unknown = null;
  const attempts = opts.adapter.allowAutomaticOneShotRetry === false ? 1 : 2;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const output = await opts.adapter.runOneShot(prompt, runOptions);
      if (output && output.trim().length > 0) {
        return { markdown: output, retried: attempt > 0 };
      }
      lastError = new Error('ingestion CLI returned empty output');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(String(lastError));
}
