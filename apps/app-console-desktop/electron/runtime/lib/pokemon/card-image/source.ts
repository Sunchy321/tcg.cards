import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import sharp from 'sharp';

import type { Format } from '@tcg-cards/model/pokemon/card-image';
import {
  cardCorpusImageWidth,
  cardCorpusPictureUrl,
  cardImageKey,
  cardImageMimeType,
} from '@tcg-cards/shared/pokemon/card-image';

import { cardImageFilePath } from './paths';

/** Minimal fetch interface accepted by source functions and deterministic tests. */
export type ImageFetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Additional retry facts attached to one structured source failure. */
export interface CardImageSourceErrorOptions {
  retryable?:    boolean;
  retryAfterMs?: number | null;
  httpStatus?:   number | null;
}

/** Structured card-image failure with one stable diagnostic code and retry facts. */
export class CardImageSourceError extends Error {
  readonly retryable:    boolean;
  readonly retryAfterMs: number | null;
  readonly httpStatus:   number | null;

  /** Builds one source-image error without retaining response bytes. */
  constructor(
    public readonly code: string,
    message: string,
    options: CardImageSourceErrorOptions = {},
  ) {
    super(message);
    this.name = 'CardImageSourceError';
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
    this.httpStatus = options.httpStatus ?? null;
  }
}

/** Parses a Retry-After header given in seconds or as an HTTP date. */
function parseRetryAfter(value: string | null): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.floor(seconds * 1000);
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, timestamp - Date.now());
}

/** Validated, decoded bytes and their content-addressed facts. */
export interface ValidatedCardImage {
  format:   Format;
  width:    number;
  height:   number;
  sha256:   string;
  byteSize: number;
}

/** One source response plus the exact URL requested for provenance. */
export interface FetchedCardImage {
  url:   string;
  bytes: Uint8Array;
}

/** Maps a sharp metadata record onto the supported card-image format set. */
function metadataFormat(metadata: { format?: string, compression?: string }): Format | null {
  switch (metadata.format) {
  case 'png': return 'png';
  case 'jpeg': return 'jpeg';
  case 'webp': return 'webp';
  case 'heif':
  case 'avif':
    return metadata.compression === 'av1' || metadata.format === 'avif' ? 'avif' : null;
  default:
    return null;
  }
}

/** Decodes the complete image and returns its format, dimensions and content digest. */
export async function validateCardImageBytes(
  bytes: Uint8Array,
  allowedFormats: readonly Format[] = ['avif'],
): Promise<ValidatedCardImage> {
  if (bytes.byteLength === 0) {
    throw new CardImageSourceError('EMPTY_IMAGE', '图片内容为空。');
  }
  const buffer = Buffer.from(bytes);
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer, { failOn: 'error' }).metadata();
  } catch {
    throw new CardImageSourceError('INVALID_IMAGE', '图片无法解码。');
  }
  const format = metadataFormat(metadata);
  if (!format || !allowedFormats.includes(format)) {
    throw new CardImageSourceError('UNSUPPORTED_IMAGE_FORMAT', '图片格式不受支持。');
  }
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new CardImageSourceError('INVALID_IMAGE_DIMENSIONS', '图片尺寸无效。');
  }
  try {
    // Full decode catches truncated or corrupt payloads that header-only probes miss.
    await sharp(buffer, { failOn: 'error' }).raw().toBuffer();
  } catch {
    throw new CardImageSourceError('INVALID_IMAGE', '图片无法解码。');
  }
  return {
    format,
    width,
    height,
    sha256:   createHash('sha256').update(bytes).digest('hex'),
    byteSize: bytes.byteLength,
  };
}

/** Downloads one 960-tier CardCorpus front image without transforming its bytes. */
export async function fetchCardCorpusImage(options: {
  sourcePictureId: string;
  template:        string;
  fetcher?:        ImageFetcher;
  timeoutMs?:      number;
}): Promise<FetchedCardImage> {
  let url: string;
  try {
    url = cardCorpusPictureUrl(options.template, options.sourcePictureId, cardCorpusImageWidth);
  } catch (error) {
    throw new CardImageSourceError(
      'INVALID_TEMPLATE',
      error instanceof Error ? error.message : 'CardCorpus picture URL template is invalid.',
    );
  }
  const fetcher = options.fetcher ?? fetch;
  let response: Response;
  try {
    response = await fetcher(url, {
      headers: { accept: 'image/avif' },
      signal:  AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new CardImageSourceError('DOWNLOAD_TIMEOUT', '下载超时。', { retryable: true });
    }
    throw new CardImageSourceError('DOWNLOAD_FAILED', '无法下载图片。', { retryable: true });
  }
  if (!response.ok) {
    // 429 and transient server errors are retryable; other 4xx responses mean the
    // source does not currently provide a usable image and must fail immediately.
    const retryable = response.status === 429 || response.status === 408 || response.status >= 500;
    throw new CardImageSourceError('DOWNLOAD_HTTP_ERROR', `下载失败（HTTP ${response.status}）。`, {
      retryable,
      retryAfterMs: retryable ? parseRetryAfter(response.headers.get('retry-after')) : null,
      httpStatus:   response.status,
    });
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new CardImageSourceError('EMPTY_RESPONSE', '下载响应为空。');
  }
  return { url, bytes };
}

/** Writes one validated image at its content-addressed path without duplicating identical bytes. */
export async function writeCardImageFile(options: {
  root:       string;
  sha256:     string;
  format:     Format;
  bytes:      Uint8Array;
  /** Rewrites an existing same-size file, used when replacing a corrupted copy. */
  overwrite?: boolean;
}): Promise<{ key: string, written: boolean }> {
  const key = cardImageKey(options.sha256, options.format);
  const path = cardImageFilePath(options.root, key);
  await mkdir(dirname(path), { recursive: true });

  const existing = await stat(path).catch(() => null);
  if (!options.overwrite
    && existing?.isFile()
    && existing.size === options.bytes.byteLength) {
    return { key, written: false };
  }

  const temporary = join(dirname(path), `.${options.sha256}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, options.bytes);
    try {
      await rename(temporary, path);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST' || code === 'EPERM') {
        await rm(path, { force: true });
        await rename(temporary, path);
      } else {
        throw error;
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
  return { key, written: true };
}

/** Reads one local card image as a data URL for desktop previews. */
export async function readCardImageDataUrl(root: string, key: string, format: Format): Promise<string | null> {
  try {
    const bytes = await readFile(cardImageFilePath(root, key));
    return `data:${cardImageMimeType(format)};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}
