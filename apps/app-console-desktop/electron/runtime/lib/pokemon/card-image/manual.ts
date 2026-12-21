import type {
  Format,
  ManualAction,
  ManualHistoryEntry,
  ManualHistoryItem,
  ManualImageResult,
} from '@tcg-cards/model/pokemon/card-image';

import { isCardImageFileReady } from './paths';
import type { AssetRecord } from './pipeline';
import {
  validateCardImageBytes,
  writeCardImageFile,
} from './source';

/** Formats accepted for manual card images; the actual decoded format decides the extension. */
const manualImageFormats: readonly Format[] = ['png', 'jpeg', 'webp', 'avif'];

/** Structured manual card-image failure with one stable diagnostic code. */
export class CardImageManualError extends Error {
  /** Builds one manual-image error shown to the maintainer. */
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CardImageManualError';
  }
}

/** Local file facts needed to check whether a stored image can still be displayed or restored. */
export interface StoredAsset {
  key:      string;
  format:   string;
  byteSize: number;
}

/** Target state read before one manual operation, including its active association fields. */
export interface ManualTargetState {
  id:                         string;
  active:                     boolean;
  printCardId:                string | null;
  printSet:                   string | null;
  printNumber:                string | null;
  printLang:                  string | null;
  sourceSetId:                string;
  sourceCardId:               string;
  sourceVariantId:            string;
  sourcePictureId:            string | null;
  manualAssetKey:             string | null;
  associationSourcePictureId: string | null;
}

/** Snapshot written to manual history with the target's Print and source locators. */
export interface ManualHistoryWrite {
  targetId:                string;
  action:                  ManualAction;
  printCardId:             string | null;
  printSet:                string | null;
  printNumber:             string | null;
  printLang:               string | null;
  sourceSetId:             string;
  sourceCardId:            string;
  sourceVariantId:         string;
  previousAssetKey:        string | null;
  previousManualAssetKey:  string | null;
  previousSourcePictureId: string | null;
  assetKey:                string | null;
  sourcePictureId:         string | null;
  createdAt:               Date;
}

/** Persistence boundary for manual image operations and deterministic tests. */
export interface ManualRepository {
  getTarget(targetId: string): Promise<ManualTargetState | null>;
  getSourceFileAsset(sourcePictureId: string): Promise<StoredAsset | null>;
  getAsset(key: string): Promise<StoredAsset | null>;
  listHistory(targetId: string): Promise<ManualHistoryEntry[]>;
  getHistory(targetId: string, historyId: string): Promise<ManualHistoryEntry | null>;
  saveManualImage(input: {
    targetId: string;
    asset:    AssetRecord;
    history:  ManualHistoryWrite;
  }): Promise<void>;
  saveSourceRestore(input: {
    targetId:        string;
    sourcePictureId: string;
    history:         ManualHistoryWrite;
  }): Promise<void>;
  saveHistoryRestore(input: {
    targetId:       string;
    manualAssetKey: string;
    history:        ManualHistoryWrite;
  }): Promise<void>;
}

/** Runtime context shared by manual image operations and tests. */
export interface ManualImageContext {
  repository: ManualRepository;
  imageRoot:  string | null;
  now?:       () => Date;
}

/** Reads the configured image root or reports the missing folder. */
function requireImageRoot(context: ManualImageContext): string {
  if (!context.imageRoot) {
    throw new CardImageManualError('ROOT_UNCONFIGURED', '请先在设置中配置图片根目录。');
  }
  return context.imageRoot;
}

/** Returns the current time from the injected clock. */
function currentTime(context: ManualImageContext): Date {
  return (context.now ?? (() => new Date()))();
}

/** Loads one target that can receive manual images or throws a stable error. */
async function requireActiveTarget(
  context: ManualImageContext,
  targetId: string,
): Promise<ManualTargetState> {
  const target = await context.repository.getTarget(targetId);
  if (!target || !target.active) {
    throw new CardImageManualError('TARGET_NOT_FOUND', '找不到要操作的卡图目标。');
  }
  return target;
}

/** Resolves the asset key currently displayed from the active association, if any. */
async function currentDisplayAssetKey(
  context: ManualImageContext,
  target: ManualTargetState,
): Promise<string | null> {
  if (target.manualAssetKey) {
    return target.manualAssetKey;
  }
  if (!target.associationSourcePictureId) {
    return null;
  }
  const sourceFile = await context.repository.getSourceFileAsset(target.associationSourcePictureId);
  return sourceFile?.key ?? null;
}

/** Builds one history snapshot copying both Print and source card/variant locators. */
function buildHistoryWrite(
  target: ManualTargetState,
  action: ManualAction,
  values: {
    previousAssetKey:        string | null;
    previousManualAssetKey:  string | null;
    previousSourcePictureId: string | null;
    assetKey:                string | null;
    sourcePictureId:         string | null;
    createdAt:               Date;
  },
): ManualHistoryWrite {
  return {
    targetId:        target.id,
    action,
    printCardId:     target.printCardId,
    printSet:        target.printSet,
    printNumber:     target.printNumber,
    printLang:       target.printLang,
    sourceSetId:     target.sourceSetId,
    sourceCardId:    target.sourceCardId,
    sourceVariantId: target.sourceVariantId,
    ...values,
  };
}

/**
 * Validates one uploaded image, stores its original bytes under the content-addressed
 * key for the decoded format, and binds it as the target's manual image. Existing
 * source mappings and other targets sharing the same file stay untouched; a validation
 * or write failure happens before persistence so the current displayed image survives.
 */
export async function uploadManualImage(
  context: ManualImageContext,
  targetId: string,
  bytes: Uint8Array,
): Promise<ManualImageResult> {
  const target = await requireActiveTarget(context, targetId);
  const validated = await validateCardImageBytes(bytes, manualImageFormats);
  const imageRoot = requireImageRoot(context);
  let written: { key: string, written: boolean };
  try {
    written = await writeCardImageFile({
      root:   imageRoot,
      sha256: validated.sha256,
      format: validated.format,
      bytes,
    });
  } catch {
    throw new CardImageManualError('WRITE_FAILED', '无法保存图片文件。');
  }

  const now = currentTime(context);
  const previousAssetKey = await currentDisplayAssetKey(context, target);
  const action: ManualAction = target.manualAssetKey ? 'replace' : 'upload';
  const history = buildHistoryWrite(target, action, {
    previousAssetKey,
    previousManualAssetKey:  target.manualAssetKey,
    previousSourcePictureId: target.associationSourcePictureId,
    assetKey:                written.key,
    sourcePictureId:         null,
    createdAt:               now,
  });

  await context.repository.saveManualImage({
    targetId,
    asset: {
      key:        written.key,
      format:     validated.format,
      source:     'manual',
      sha256:     validated.sha256,
      width:      validated.width,
      height:     validated.height,
      byteSize:   validated.byteSize,
      verifiedAt: now,
    },
    history,
  });

  return {
    targetId,
    action,
    assetKey:        written.key,
    sourcePictureId: null,
  };
}

/** Finds the first locally ready source image among the accepted and latest source ids. */
async function findReadySourcePictureId(
  context: ManualImageContext,
  target: ManualTargetState,
): Promise<string | null> {
  const imageRoot = requireImageRoot(context);
  // Prefer the latest projected source so a source update that already has a
  // ready file is not bypassed in favor of the older accepted source.
  const candidates: string[] = [];
  if (target.sourcePictureId) {
    candidates.push(target.sourcePictureId);
  }
  if (target.associationSourcePictureId && !candidates.includes(target.associationSourcePictureId)) {
    candidates.push(target.associationSourcePictureId);
  }
  for (const sourcePictureId of candidates) {
    const sourceFile = await context.repository.getSourceFileAsset(sourcePictureId);
    if (!sourceFile) {
      continue;
    }
    if (await isCardImageFileReady(imageRoot, sourceFile.key, sourceFile.byteSize)) {
      return sourcePictureId;
    }
  }
  return null;
}

/**
 * Removes the active manual override and returns the target to a ready source image.
 * The manual history keeps the previous manual key so the maintainer can restore it
 * later while its file remains.
 */
export async function restoreSourceImage(
  context: ManualImageContext,
  targetId: string,
): Promise<ManualImageResult> {
  const target = await requireActiveTarget(context, targetId);
  if (!target.manualAssetKey) {
    throw new CardImageManualError('NO_MANUAL_IMAGE', '当前卡图没有人工覆盖，无需恢复来源图。');
  }
  const sourcePictureId = await findReadySourcePictureId(context, target);
  if (!sourcePictureId) {
    throw new CardImageManualError('SOURCE_UNAVAILABLE', '来源卡图尚未下载或文件不存在，无法恢复。');
  }

  const now = currentTime(context);
  const history = buildHistoryWrite(target, 'restore_source', {
    previousAssetKey:        target.manualAssetKey,
    previousManualAssetKey:  target.manualAssetKey,
    previousSourcePictureId: target.associationSourcePictureId,
    assetKey:                null,
    sourcePictureId,
    createdAt:               now,
  });

  await context.repository.saveSourceRestore({ targetId, sourcePictureId, history });

  return {
    targetId,
    action:   'restore_source',
    assetKey: null,
    sourcePictureId,
  };
}

/**
 * Re-applies one historical manual image to its target when the file and ledger row
 * are still present. Cleaned history rows stay visible but fail without altering the
 * current association.
 */
export async function restoreHistoryImage(
  context: ManualImageContext,
  targetId: string,
  historyId: string,
): Promise<ManualImageResult> {
  const target = await requireActiveTarget(context, targetId);
  const entry = await context.repository.getHistory(targetId, historyId);
  if (!entry) {
    throw new CardImageManualError('HISTORY_NOT_FOUND', '找不到这条操作记录。');
  }
  if (!entry.assetKey) {
    throw new CardImageManualError('NO_HISTORY_IMAGE', '这条记录没有可恢复的人工图片。');
  }

  const imageRoot = requireImageRoot(context);
  const asset = await context.repository.getAsset(entry.assetKey);
  if (!asset || !await isCardImageFileReady(imageRoot, asset.key, asset.byteSize)) {
    throw new CardImageManualError('FILE_CLEANED', '历史图片文件已清理，无法恢复。');
  }

  const now = currentTime(context);
  const previousAssetKey = await currentDisplayAssetKey(context, target);
  const history = buildHistoryWrite(target, 'restore_history', {
    previousAssetKey,
    previousManualAssetKey:  target.manualAssetKey,
    previousSourcePictureId: target.associationSourcePictureId,
    assetKey:                asset.key,
    sourcePictureId:         null,
    createdAt:               now,
  });

  await context.repository.saveHistoryRestore({ targetId, manualAssetKey: asset.key, history });

  return {
    targetId,
    action:          'restore_history',
    assetKey:        asset.key,
    sourcePictureId: null,
  };
}

/** Lists one target's manual history newest first, marking cleaned files unavailable. */
export async function listManualHistory(
  context: ManualImageContext,
  targetId: string,
): Promise<ManualHistoryItem[]> {
  const entries = await context.repository.listHistory(targetId);
  const availabilityByKey = new Map<string, boolean>();
  const result: ManualHistoryItem[] = [];

  for (const entry of entries) {
    let assetAvailable = false;
    if (entry.assetKey) {
      const cached = availabilityByKey.get(entry.assetKey);
      if (cached != null) {
        assetAvailable = cached;
      } else {
        const asset = await context.repository.getAsset(entry.assetKey);
        assetAvailable = Boolean(
          asset
          && context.imageRoot
          && await isCardImageFileReady(context.imageRoot, asset.key, asset.byteSize),
        );
        availabilityByKey.set(entry.assetKey, assetAvailable);
      }
    }
    result.push({ ...entry, assetAvailable });
  }

  return result;
}
