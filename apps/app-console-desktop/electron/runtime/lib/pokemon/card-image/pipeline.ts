import type { Format, Source } from '@tcg-cards/model/pokemon/card-image';

import { isCardImageFileReady } from './paths';
import {
  CardImageSourceError,
  fetchCardCorpusImage,
  validateCardImageBytes,
  writeCardImageFile,
  type ImageFetcher,
} from './source';

/** Stored file facts for one source picture id, joined with its asset ledger row. */
export interface SourceFileRecord {
  sourcePictureId: string;
  assetKey:        string;
  format:          Format;
  sha256:          string;
  byteSize:        number;
  sourceUrl:       string;
}

/** Asset-ledger facts written after a validated local file is in place. */
export interface AssetRecord {
  key:        string;
  format:     Format;
  source:     Source;
  sha256:     string;
  width:      number;
  height:     number;
  byteSize:   number;
  verifiedAt: Date;
}

/** Mapping row written from one source picture id to a local file. */
export interface SourceFileWrite {
  sourcePictureId: string;
  assetKey:        string;
  format:          Format;
  sha256:          string;
  byteSize:        number;
  sourceUrl:       string;
  downloadedAt:    Date;
}

/** Persistence boundary used by the download pipeline and deterministic tests. */
export interface Repository {
  findSourceFile(sourcePictureId: string): Promise<SourceFileRecord | null>;
  saveSourceImage(asset: AssetRecord, sourceFile: SourceFileWrite): Promise<void>;
}

/** Outcome of one source-picture download or ready-file skip. */
export interface SourceDownloadResult {
  status:          'downloaded' | 'skipped';
  sourcePictureId: string;
  assetKey:        string;
  format:          Format;
  sha256:          string;
  byteSize:        number;
  sourceUrl:       string;
}

/** Options shared by pipeline operations and deterministic tests. */
export interface DownloadOptions {
  imageRoot:  string;
  template:   string;
  repository: Repository;
  fetcher?:   ImageFetcher;
  timeoutMs?: number;
  now?:       () => Date;
  /** Bypasses the skip check and overwrites the stored file, used for repairs. */
  force?:     boolean;
}

/**
 * Ensures one CardCorpus source picture id has a validated local file.
 *
 * A ready stored mapping is skipped without another request. New source ids
 * carrying identical bytes resolve to the same content-addressed file and
 * shared asset row. Every failure happens before persistence, leaving prior
 * usable mappings untouched.
 */
export async function downloadSourceImage(
  options: DownloadOptions,
  sourcePictureId: string,
): Promise<SourceDownloadResult> {
  if (!/^[0-9a-f]{32}$/.test(sourcePictureId)) {
    throw new CardImageSourceError('INVALID_SOURCE_ID', '来源图片标识无效。');
  }

  const existing = await options.repository.findSourceFile(sourcePictureId);
  if (!options.force
    && existing
    && await isCardImageFileReady(options.imageRoot, existing.assetKey, existing.byteSize)) {
    return {
      status:    'skipped',
      sourcePictureId,
      assetKey:  existing.assetKey,
      format:    existing.format,
      sha256:    existing.sha256,
      byteSize:  existing.byteSize,
      sourceUrl: existing.sourceUrl,
    };
  }

  const fetched = await fetchCardCorpusImage({
    sourcePictureId,
    template:  options.template,
    fetcher:   options.fetcher,
    timeoutMs: options.timeoutMs,
  });
  const validated = await validateCardImageBytes(fetched.bytes, ['avif']);
  let written: { key: string, written: boolean };
  try {
    written = await writeCardImageFile({
      root:      options.imageRoot,
      sha256:    validated.sha256,
      format:    validated.format,
      bytes:     fetched.bytes,
      overwrite: options.force === true,
    });
  } catch {
    throw new CardImageSourceError('WRITE_FAILED', '无法保存图片文件。');
  }

  const now = (options.now ?? (() => new Date()))();
  await options.repository.saveSourceImage({
    key:        written.key,
    format:     validated.format,
    source:     'cardcorpus',
    sha256:     validated.sha256,
    width:      validated.width,
    height:     validated.height,
    byteSize:   validated.byteSize,
    verifiedAt: now,
  }, {
    sourcePictureId,
    assetKey:     written.key,
    format:       validated.format,
    sha256:       validated.sha256,
    byteSize:     validated.byteSize,
    sourceUrl:    fetched.url,
    downloadedAt: now,
  });

  return {
    status:    'downloaded',
    sourcePictureId,
    assetKey:  written.key,
    format:    validated.format,
    sha256:    validated.sha256,
    byteSize:  validated.byteSize,
    sourceUrl: fetched.url,
  };
}
