import { createHash } from 'node:crypto';
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { desc, eq, inArray } from 'drizzle-orm';

import type {
  CleanupCandidate,
  CleanupHistoryEntry,
  CleanupInput,
  CleanupResult,
  CleanupScan,
  FileEntry,
  FileHealth,
  FileSummary,
  FileWorkspace,
  Format,
  Source,
  SourceRedownloadInput,
  SourceRedownloadResult,
} from '@tcg-cards/model/pokemon/card-image';
import {
  cardImageFormatFromExtension,
  cardImageKeySegments,
} from '@tcg-cards/shared/pokemon/card-image';
import {
  AssetImage,
  CardImageAssociation,
  CardImageCleanupHistory,
  CardImageReview,
  CardImageSourceFile,
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import { cardImageFilePath } from './paths';
import { downloadSourceImage } from './pipeline';
import { createCardImageRepository } from './repository';
import {
  CardImageSourceError,
  validateCardImageBytes,
  type ImageFetcher,
} from './source';
import { readCardCorpusPictureTemplate } from './workspace';

const queryChunkSize = 500;
const cleanupHistoryLimit = 50;

/** Structured card-image file-management failure with one stable diagnostic code. */
export class CardImageFileError extends Error {
  /** Builds one file-management error shown to the maintainer. */
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CardImageFileError';
  }
}

/** Runtime context shared by file checks, cleanup and source repair operations. */
export interface FileManagementOptions {
  db:        LocalDb;
  imageRoot: string | null;
  now?:      () => Date;
}

/** Extra request overrides used when redownloading one corrupted source image. */
export interface SourceRedownloadOptions extends FileManagementOptions {
  template?:  string;
  fetcher?:   ImageFetcher;
  timeoutMs?: number;
}

/** One valid content-addressed file found on disk. */
interface DiskFile {
  key:  string;
  size: number;
  path: string;
}

/** One asset ledger row loaded for inspection. */
interface LedgerAsset {
  key:        string;
  format:     Format;
  source:     Source;
  sha256:     string;
  byteSize:   number;
  verifiedAt: Date | null;
}

/** Parsed content-addressed key parts derived from a stored relative path. */
interface ParsedKey {
  sha256: string;
  format: Format;
}

/** Splits one list into bounded query chunks preserving order. */
function chunks<T>(items: readonly T[], size = queryChunkSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** Extracts the digest and format from one valid content-addressed key. */
function parseKey(key: string): ParsedKey | null {
  try {
    const [, filename] = cardImageKeySegments(key);
    const dot = filename!.lastIndexOf('.');
    const sha256 = filename!.slice(0, dot);
    const format = cardImageFormatFromExtension(filename!.slice(dot + 1));
    return format ? { sha256, format } : null;
  } catch {
    return null;
  }
}

/** Walks the card image root and maps every valid content-addressed file on disk. */
async function scanDiskFiles(root: string): Promise<Map<string, DiskFile>> {
  const files = new Map<string, DiskFile>();

  /** Recursively visits one directory, skipping files outside the managed key layout. */
  async function visit(directory: string, prefix: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(fullPath, relative);
        continue;
      }
      if (!entry.isFile() || !parseKey(relative)) {
        continue;
      }
      const info = await stat(fullPath).catch(() => null);
      if (!info?.isFile()) {
        continue;
      }
      files.set(relative, { key: relative, size: info.size, path: fullPath });
    }
  }

  await visit(root, '');
  return files;
}

/** Loads every asset ledger row keyed by its content-addressed path. */
async function loadLedgerAssets(db: LocalDb): Promise<Map<string, LedgerAsset>> {
  const rows = await db.select({
    key:        AssetImage.key,
    format:     AssetImage.format,
    source:     AssetImage.source,
    sha256:     AssetImage.sha256,
    byteSize:   AssetImage.byteSize,
    verifiedAt: AssetImage.verifiedAt,
  }).from(AssetImage);
  return new Map(rows.map(row => [row.key, {
    key:        row.key,
    format:     row.format as Format,
    source:     row.source as Source,
    sha256:     row.sha256,
    byteSize:   row.byteSize,
    verifiedAt: row.verifiedAt,
  }]));
}

/** Loads source picture ids mapped to the requested asset keys. */
async function loadSourcePictureIdsByAssetKey(
  db: LocalDb,
  keys: readonly string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  for (const batch of chunks([...new Set(keys)])) {
    if (batch.length === 0) {
      continue;
    }
    const rows = await db.select({
      sourcePictureId: CardImageSourceFile.sourcePictureId,
      assetKey:        CardImageSourceFile.assetKey,
    }).from(CardImageSourceFile)
      .where(inArray(CardImageSourceFile.assetKey, batch));
    for (const row of rows) {
      const list = result.get(row.assetKey) ?? [];
      list.push(row.sourcePictureId);
      result.set(row.assetKey, list);
    }
  }
  for (const list of result.values()) {
    list.sort();
  }
  return result;
}

/**
 * Collects every asset key that still has an active reference: displayed current
 * images, sources still referenced under manual overrides, unprojected source
 * variants and pending review images. Manual history deliberately never protects
 * a file, so only live application state appears here.
 */
async function loadProtectedAssetKeys(db: LocalDb): Promise<Set<string>> {
  const protectedKeys = new Set<string>();
  const sourceIds = new Set<string>();

  const associations = await db.select({
    manualAssetKey:  CardImageAssociation.manualAssetKey,
    sourcePictureId: CardImageAssociation.sourcePictureId,
  }).from(CardImageAssociation);
  for (const row of associations) {
    if (row.manualAssetKey) {
      protectedKeys.add(row.manualAssetKey);
    }
    if (row.sourcePictureId) {
      sourceIds.add(row.sourcePictureId);
    }
  }

  const targets = await db.select({
    sourcePictureId: CardImageTarget.sourcePictureId,
  }).from(CardImageTarget)
    .where(eq(CardImageTarget.active, true));
  for (const row of targets) {
    if (row.sourcePictureId) {
      sourceIds.add(row.sourcePictureId);
    }
  }

  const variants = await db.select({
    sourcePictureId: CardImageSourceVariant.sourcePictureId,
  }).from(CardImageSourceVariant);
  for (const row of variants) {
    if (row.sourcePictureId) {
      sourceIds.add(row.sourcePictureId);
    }
  }

  const pendingReviews = await db.select({
    currentAssetKey:          CardImageReview.currentAssetKey,
    candidateAssetKey:        CardImageReview.candidateAssetKey,
    currentSourcePictureId:   CardImageReview.currentSourcePictureId,
    candidateSourcePictureId: CardImageReview.candidateSourcePictureId,
  }).from(CardImageReview)
    .where(eq(CardImageReview.status, 'pending'));
  for (const row of pendingReviews) {
    if (row.currentAssetKey) {
      protectedKeys.add(row.currentAssetKey);
    }
    if (row.candidateAssetKey) {
      protectedKeys.add(row.candidateAssetKey);
    }
    if (row.currentSourcePictureId) {
      sourceIds.add(row.currentSourcePictureId);
    }
    if (row.candidateSourcePictureId) {
      sourceIds.add(row.candidateSourcePictureId);
    }
  }

  for (const batch of chunks([...sourceIds])) {
    if (batch.length === 0) {
      continue;
    }
    const rows = await db.select({
      sourcePictureId: CardImageSourceFile.sourcePictureId,
      assetKey:        CardImageSourceFile.assetKey,
    }).from(CardImageSourceFile)
      .where(inArray(CardImageSourceFile.sourcePictureId, batch));
    for (const row of rows) {
      protectedKeys.add(row.assetKey);
    }
  }

  return protectedKeys;
}

/** Reads the newest cleanup snapshots for display on the file management page. */
async function loadCleanupHistory(db: LocalDb): Promise<CleanupHistoryEntry[]> {
  const rows = await db.select().from(CardImageCleanupHistory)
    .orderBy(desc(CardImageCleanupHistory.cleanedAt), desc(CardImageCleanupHistory.id))
    .limit(cleanupHistoryLimit);
  return rows.map(row => ({
    id:        row.id,
    assetKey:  row.assetKey,
    sha256:    row.sha256,
    format:    row.format as Format,
    byteSize:  row.byteSize,
    cleanedAt: row.cleanedAt.toISOString(),
  }));
}

/** Reports whether one local file still matches its ledger size after a quick stat. */
function fastHealth(disk: DiskFile | undefined, asset: LedgerAsset | undefined): FileHealth {
  if (!disk) {
    return 'missing';
  }
  if (asset && disk.size !== asset.byteSize) {
    return 'size_mismatch';
  }
  return 'ok';
}

/** Hashes and fully decodes one file to confirm its content matches the ledger fact. */
async function fullHealth(
  disk: DiskFile | undefined,
  asset: LedgerAsset | undefined,
  sha256: string,
  format: Format,
): Promise<FileHealth> {
  const quick = fastHealth(disk, asset);
  if (quick !== 'ok') {
    return quick;
  }
  const bytes = await readFile(disk!.path).catch(() => null);
  if (!bytes) {
    return 'missing';
  }
  const actualSha = createHash('sha256').update(bytes).digest('hex');
  if (actualSha !== sha256) {
    return 'hash_mismatch';
  }
  try {
    const validated = await validateCardImageBytes(new Uint8Array(bytes), [format]);
    return validated.format === format ? 'ok' : 'decode_failed';
  } catch {
    return 'decode_failed';
  }
}

/** Builds an empty summary used when no image root is configured. */
function emptySummary(): FileSummary {
  return {
    totalFiles:          0,
    totalBytes:          0,
    trackedFiles:        0,
    untrackedFiles:      0,
    okFiles:             0,
    missingFiles:        0,
    sizeMismatchedFiles: 0,
    hashMismatchedFiles: 0,
    decodeFailedFiles:   0,
  };
}

/**
 * Checks every local card image file and returns usage counts plus abnormal
 * entries. The fast check stats file existence and size; the full check also
 * verifies SHA-256 and full decoding, recording the verification time for
 * healthy tracked assets.
 */
async function runFileCheck(
  options: FileManagementOptions,
  full: boolean,
): Promise<FileWorkspace> {
  const now = (options.now ?? (() => new Date()))();
  const cleanupHistory = await loadCleanupHistory(options.db);
  if (!options.imageRoot) {
    return {
      imageRootConfigured: false,
      checkedAt:           now.toISOString(),
      summary:             emptySummary(),
      issues:              [],
      cleanupHistory,
    };
  }

  const [disk, ledger, protectedKeys] = await Promise.all([
    scanDiskFiles(options.imageRoot),
    loadLedgerAssets(options.db),
    loadProtectedAssetKeys(options.db),
  ]);

  const keys = [...new Set([...disk.keys(), ...ledger.keys()])].sort();
  const entries: FileEntry[] = [];
  const verifiedKeys: string[] = [];
  const verifiedKeySet = new Set<string>();

  for (const key of keys) {
    const diskFile = disk.get(key);
    const asset = ledger.get(key);
    const parsed = parseKey(key);
    if (!parsed) {
      continue;
    }
    const format = asset?.format ?? parsed.format;
    const sha256 = asset?.sha256 ?? parsed.sha256;
    const byteSize = asset?.byteSize ?? diskFile!.size;
    const health = full
      ? await fullHealth(diskFile, asset, sha256, format)
      : fastHealth(diskFile, asset);
    if (full && health === 'ok' && asset) {
      verifiedKeys.push(key);
      verifiedKeySet.add(key);
    }
    entries.push({
      key,
      format,
      source:           asset?.source ?? null,
      sha256,
      byteSize:         byteSize > 0 ? byteSize : 1,
      actualByteSize:   diskFile?.size ?? null,
      tracked:          asset != null,
      protected:        protectedKeys.has(key),
      health,
      verifiedAt:       asset?.verifiedAt ? asset.verifiedAt.toISOString() : null,
      sourcePictureIds: [],
    });
  }

  if (verifiedKeys.length > 0) {
    for (const batch of chunks(verifiedKeys)) {
      await options.db.update(AssetImage)
        .set({ verifiedAt: now })
        .where(inArray(AssetImage.key, batch));
    }
    for (const entry of entries) {
      if (verifiedKeySet.has(entry.key)) {
        entry.verifiedAt = now.toISOString();
      }
    }
  }

  const summary: FileSummary = {
    totalFiles:          disk.size,
    totalBytes:          entries.reduce((sum, entry) => sum + (entry.actualByteSize ?? 0), 0),
    trackedFiles:        ledger.size,
    untrackedFiles:      entries.filter(entry => !entry.tracked && entry.actualByteSize != null).length,
    okFiles:             entries.filter(entry => entry.health === 'ok').length,
    missingFiles:        entries.filter(entry => entry.health === 'missing').length,
    sizeMismatchedFiles: entries.filter(entry => entry.health === 'size_mismatch').length,
    hashMismatchedFiles: entries.filter(entry => entry.health === 'hash_mismatch').length,
    decodeFailedFiles:   entries.filter(entry => entry.health === 'decode_failed').length,
  };

  const issues = entries.filter(entry => entry.health !== 'ok');
  if (issues.length > 0) {
    const sourceIds = await loadSourcePictureIdsByAssetKey(
      options.db,
      issues.map(issue => issue.key),
    );
    for (const issue of issues) {
      issue.sourcePictureIds = sourceIds.get(issue.key) ?? [];
    }
  }

  return {
    imageRootConfigured: true,
    checkedAt:           now.toISOString(),
    summary,
    issues,
    cleanupHistory,
  };
}

/** Runs the routine fast existence and size check for the file management page. */
export async function readCardImageFileWorkspace(
  options: FileManagementOptions,
): Promise<FileWorkspace> {
  return await runFileCheck(options, false);
}

/** Runs the manual full SHA-256 and decode check and records verification times. */
export async function runFullCardImageFileCheck(
  options: FileManagementOptions,
): Promise<FileWorkspace> {
  return await runFileCheck(options, true);
}

/**
 * Lists unreferenced local files as manual cleanup candidates together with the
 * actual bytes that removing existing files would free.
 */
export async function scanCardImageCleanup(
  options: FileManagementOptions,
): Promise<CleanupScan> {
  if (!options.imageRoot) {
    throw new CardImageFileError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  const now = (options.now ?? (() => new Date()))();
  const [disk, ledger, protectedKeys] = await Promise.all([
    scanDiskFiles(options.imageRoot),
    loadLedgerAssets(options.db),
    loadProtectedAssetKeys(options.db),
  ]);

  const keys = [...new Set([...disk.keys(), ...ledger.keys()])].sort();
  const candidates: CleanupCandidate[] = [];
  let reclaimableBytes = 0;

  for (const key of keys) {
    if (protectedKeys.has(key)) {
      continue;
    }
    const asset = ledger.get(key);
    const diskFile = disk.get(key);
    const parsed = parseKey(key);
    if (!asset && !diskFile) {
      continue;
    }
    if (!parsed) {
      continue;
    }
    const byteSize = asset?.byteSize ?? (diskFile!.size > 0 ? diskFile!.size : 1);
    candidates.push({
      key,
      format:         asset?.format ?? parsed.format,
      source:         asset?.source ?? null,
      sha256:         asset?.sha256 ?? parsed.sha256,
      byteSize,
      actualByteSize: diskFile?.size ?? null,
      tracked:        asset != null,
    });
    reclaimableBytes += diskFile?.size ?? 0;
  }

  return {
    scannedAt: now.toISOString(),
    candidates,
    reclaimableBytes,
  };
}

/**
 * Manually removes selected unreferenced local files. References are recomputed
 * immediately before each removal, so a file that gained a live reference after
 * the scan is skipped. Each cleaned file keeps a cleanup snapshot after its
 * ledger row and disk file disappear.
 */
export async function cleanupCardImageFiles(
  options: FileManagementOptions,
  input: CleanupInput,
): Promise<CleanupResult> {
  if (!options.imageRoot) {
    throw new CardImageFileError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  const keys = [...new Set(input.keys)];
  for (const key of keys) {
    if (!parseKey(key)) {
      throw new CardImageFileError('INVALID_KEY', '要清理的文件标识无效。');
    }
  }

  const now = (options.now ?? (() => new Date()))();
  const protectedKeys = await loadProtectedAssetKeys(options.db);
  const skippedKeys: string[] = [];
  let cleanedCount = 0;
  let cleanedBytes = 0;

  for (const key of keys) {
    if (protectedKeys.has(key)) {
      skippedKeys.push(key);
      continue;
    }
    const [asset] = await options.db.select({
      format:   AssetImage.format,
      sha256:   AssetImage.sha256,
      byteSize: AssetImage.byteSize,
    }).from(AssetImage)
      .where(eq(AssetImage.key, key))
      .limit(1);
    const path = cardImageFilePath(options.imageRoot, key);
    const info = await stat(path).catch(() => null);
    const diskSize = info?.isFile() ? info.size : null;
    if (!asset && diskSize == null) {
      skippedKeys.push(key);
      continue;
    }
    const parsed = parseKey(key)!;
    const format = (asset?.format ?? parsed.format) as Format;
    const sha256 = asset?.sha256 ?? parsed.sha256;
    const byteSize = asset?.byteSize ?? (diskSize != null && diskSize > 0 ? diskSize : 1);

    await options.db.transaction(async tx => {
      await tx.insert(CardImageCleanupHistory).values({
        assetKey:  key,
        sha256,
        format,
        byteSize,
        cleanedAt: now,
      });
      if (asset) {
        await tx.delete(AssetImage).where(eq(AssetImage.key, key));
      }
    });
    if (diskSize != null) {
      await rm(path, { force: true });
      cleanedBytes += diskSize;
    }
    cleanedCount += 1;
  }

  return {
    cleanedCount,
    cleanedBytes,
    skippedCount: skippedKeys.length,
    skippedKeys,
  };
}

/**
 * Redownloads one source image whose local file is missing or corrupted. The
 * stored mapping row must already exist; the forced download overwrites a
 * same-size corrupted file and keeps target associations pointing at the id.
 */
export async function redownloadCardImageSource(
  options: SourceRedownloadOptions,
  input: SourceRedownloadInput,
): Promise<SourceRedownloadResult> {
  if (!options.imageRoot) {
    throw new CardImageFileError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  const [mapping] = await options.db.select({
    sourcePictureId: CardImageSourceFile.sourcePictureId,
  }).from(CardImageSourceFile)
    .where(eq(CardImageSourceFile.sourcePictureId, input.sourcePictureId))
    .limit(1);
  if (!mapping) {
    throw new CardImageFileError('SOURCE_NOT_FOUND', '找不到要重新下载的来源图片记录。');
  }
  const template = options.template ?? await readCardCorpusPictureTemplate(options.db);
  if (!template) {
    throw new CardImageFileError('TEMPLATE_MISSING', '请先导入 CardCorpus 资料以获取图片地址。');
  }
  try {
    const result = await downloadSourceImage({
      imageRoot:  options.imageRoot,
      template,
      repository: createCardImageRepository(options.db),
      fetcher:    options.fetcher,
      timeoutMs:  options.timeoutMs,
      now:        options.now,
      force:      true,
    }, input.sourcePictureId);
    return {
      sourcePictureId: result.sourcePictureId,
      assetKey:        result.assetKey,
      status:          result.status,
    };
  } catch (error) {
    if (error instanceof CardImageSourceError) {
      throw new CardImageFileError(error.code, error.message);
    }
    throw error;
  }
}
