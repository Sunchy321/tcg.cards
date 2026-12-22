import type {
  Review,
  ReviewCandidate,
  ReviewKind,
  ReviewResolution,
  ReviewResolutionInput,
  ReviewStatus,
} from '@tcg-cards/model/pokemon/card-image';

import type { ManualHistoryWrite } from './manual';
import { isCardImageFileReady } from './paths';
import type { PrintImageLocator } from './print-resources';

/** Structured card-image review failure with one stable diagnostic code. */
export class CardImageReviewError extends Error {
  /** Builds one review error shown to the maintainer. */
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'CardImageReviewError';
  }
}

/** Local file facts for one source picture id used by readiness checks. */
export interface SourceAssetState {
  key:      string;
  byteSize: number;
}

/** One target row plus its active manual override and accepted source locator. */
export interface SourceTargetState {
  id:                         string;
  active:                     boolean;
  sourcePictureId:            string | null;
  slotKind:                   'source' | 'default' | 'finish';
  finish:                     string | null;
  printCardId:                string | null;
  printSet:                   string | null;
  printNumber:                string | null;
  printLang:                  string | null;
  sourceSetId:                string;
  sourceCardId:               string;
  sourceVariantId:            string;
  manualAssetKey:             string | null;
  associationSourcePictureId: string | null;
}

/** Values written when opening a new pending review row. */
export interface ReviewWrite {
  targetId:                 string;
  kind:                     ReviewKind;
  currentAssetKey:          string | null;
  currentSourcePictureId:   string | null;
  candidateSourcePictureId: string | null;
  candidateAssetKey:        string | null;
  candidates:               ReviewCandidate[];
  at:                       Date;
}

/** Partial update applied to one persisted review row. */
export interface ReviewUpdate {
  currentAssetKey?:        string | null;
  currentSourcePictureId?: string | null;
  candidateAssetKey?:      string | null;
  candidates?:             ReviewCandidate[];
  status?:                 ReviewStatus;
  resolution?:             ReviewResolution | null;
  resolutionDetail?:       Record<string, unknown>;
  resolvedAt?:             Date | null;
  updatedAt:               Date;
}

/** Values written when an ambiguous old target's image moves onto a chosen target. */
export interface AssignImageInput {
  fromTargetId:    string;
  toTargetId:      string;
  manualAssetKey:  string | null;
  sourcePictureId: string | null;
  reviewId:        string;
  at:              Date;
}

/** Values written when an association switches to a source image without a manual key. */
export interface AssociationWrite {
  targetId:        string;
  manualAssetKey:  string | null;
  sourcePictureId: string;
  at:              Date;
}

/** Persistence boundary for source-change reconciliation, binding and review resolution. */
export interface SourceChangeRepository {
  getTarget(targetId: string): Promise<SourceTargetState | null>;
  getTargets(targetIds: readonly string[]): Promise<SourceTargetState[]>;
  getSourceAssets(sourcePictureIds: readonly string[]): Promise<Map<string, SourceAssetState>>;
  getSourceAsset(sourcePictureId: string): Promise<SourceAssetState | null>;
  getReview(reviewId: string): Promise<Review | null>;
  listReviews(targetId: string): Promise<Review[]>;
  insertReview(write: ReviewWrite): Promise<Review>;
  updateReview(reviewId: string, update: ReviewUpdate): Promise<Review>;
  supersedePendingReviews(targetIds: readonly string[], at: Date): Promise<void>;
  setAssociationSource(targetId: string, sourcePictureId: string, at: Date): Promise<void>;
  setAssociationManualSource(input: AssociationWrite): Promise<void>;
  insertManualHistory(write: ManualHistoryWrite): Promise<void>;
  assignImageToTarget(input: AssignImageInput): Promise<void>;
  /** Refreshes derived Print image resources for the given Print locators. */
  syncPrintImages?(locators: readonly PrintImageLocator[], at: Date): Promise<void>;
}

/** Runtime context shared by source-change operations and deterministic tests. */
export interface SourceChangeContext {
  repository:   SourceChangeRepository;
  imageRoot:    string | null;
  now?:         () => Date;
  /** Overrides file readiness checks for deterministic tests. */
  isFileReady?: (assetKey: string, byteSize: number) => Promise<boolean>;
}

/** One target whose latest projected source id changed during catalog sync. */
export interface SourceTransition {
  targetId:                string;
  previousSourcePictureId: string | null;
  nextSourcePictureId:     string | null;
}

/** Returns the current time from the injected clock. */
function currentTime(context: SourceChangeContext): Date {
  return (context.now ?? (() => new Date()))();
}

/** Maps one source-change target's Print coordinates into a locator, or null for source-only targets. */
function printLocatorOfTarget(target: SourceTargetState): PrintImageLocator | null {
  if (
    target.printCardId == null
    || target.printSet == null
    || target.printNumber == null
    || target.printLang == null
  ) {
    return null;
  }
  return {
    cardId: target.printCardId,
    set:    target.printSet,
    number: target.printNumber,
    lang:   target.printLang,
  };
}

/** Reports whether one stored source asset file is locally usable. */
async function isStoredAssetReady(
  context: SourceChangeContext,
  asset: SourceAssetState,
): Promise<boolean> {
  if (context.isFileReady) {
    return await context.isFileReady(asset.key, asset.byteSize);
  }
  if (!context.imageRoot) {
    return false;
  }
  return await isCardImageFileReady(context.imageRoot, asset.key, asset.byteSize);
}

/** Builds the manual history snapshot recorded when a source image replaces a manual image. */
function buildRestoreSourceHistory(
  target: SourceTargetState,
  manualAssetKey: string,
  sourcePictureId: string,
  createdAt: Date,
): ManualHistoryWrite {
  return {
    targetId:                target.id,
    action:                  'restore_source',
    printCardId:             target.printCardId,
    printSet:                target.printSet,
    printNumber:             target.printNumber,
    printLang:               target.printLang,
    sourceSetId:             target.sourceSetId,
    sourceCardId:            target.sourceCardId,
    sourceVariantId:         target.sourceVariantId,
    previousAssetKey:        manualAssetKey,
    previousManualAssetKey:  manualAssetKey,
    previousSourcePictureId: target.associationSourcePictureId,
    assetKey:                null,
    sourcePictureId,
    createdAt,
  };
}

/**
 * Reconciles target image associations and pending reviews after projection
 * updates the latest source picture ids.
 *
 * Without a manual override, a ready replacement source switches immediately
 * while an unready or failed replacement leaves the previous accepted source
 * displayed. With a manual override, the manual image stays displayed and a
 * pending comparison review records the new source. A withdrawn source keeps
 * the current image and opens a withdrawal review whenever something is
 * currently displayed.
 */
export async function reconcileSourceTransitions(
  context: SourceChangeContext,
  transitions: readonly SourceTransition[],
  now: Date,
): Promise<void> {
  const uniqueTransitions = new Map<string, SourceTransition>();
  for (const transition of transitions) {
    if (transition.previousSourcePictureId === transition.nextSourcePictureId) {
      continue;
    }
    uniqueTransitions.set(transition.targetId, transition);
  }
  if (uniqueTransitions.size === 0) {
    return;
  }

  const targetIds = [...uniqueTransitions.keys()];
  const targetRows = await context.repository.getTargets(targetIds);
  const targetById = new Map(targetRows.map(target => [target.id, target]));

  const sourceIds = new Set<string>();
  for (const transition of uniqueTransitions.values()) {
    const target = targetById.get(transition.targetId);
    if (!target) {
      continue;
    }
    if (transition.nextSourcePictureId != null) {
      sourceIds.add(transition.nextSourcePictureId);
    }
    if (target.associationSourcePictureId != null) {
      sourceIds.add(target.associationSourcePictureId);
    }
  }
  const assets = await context.repository.getSourceAssets([...sourceIds]);
  const readiness = new Map<string, boolean>();

  /** Caches whether one source picture id has a locally ready file. */
  async function sourceReady(sourcePictureId: string): Promise<boolean> {
    const cached = readiness.get(sourcePictureId);
    if (cached != null) {
      return cached;
    }
    const asset = assets.get(sourcePictureId);
    const ready = asset != null && await isStoredAssetReady(context, asset);
    readiness.set(sourcePictureId, ready);
    return ready;
  }

  const supersedeTargetIds = new Set<string>();
  const reviewWrites: ReviewWrite[] = [];
  const associationBindings: { targetId: string, sourcePictureId: string }[] = [];

  for (const transition of uniqueTransitions.values()) {
    const target = targetById.get(transition.targetId);
    if (!target || target.sourcePictureId !== transition.nextSourcePictureId) {
      continue;
    }
    const nextSource = transition.nextSourcePictureId;
    const acceptedSource = target.associationSourcePictureId;
    const manualAssetKey = target.manualAssetKey;

    if (manualAssetKey != null || acceptedSource != null) {
      supersedeTargetIds.add(target.id);
    }

    if (nextSource != null) {
      if (manualAssetKey != null) {
        // Manual images keep display priority; the new source waits for an
        // explicit maintainer comparison instead of replacing the manual image.
        const candidateAsset = assets.get(nextSource) ?? null;
        reviewWrites.push({
          targetId:                 target.id,
          kind:                     'source_update_conflict',
          currentAssetKey:          manualAssetKey,
          currentSourcePictureId:   acceptedSource ?? transition.previousSourcePictureId,
          candidateSourcePictureId: nextSource,
          candidateAssetKey:        candidateAsset?.key ?? null,
          candidates:               [],
          at:                       now,
        });
        continue;
      }
      const candidateAsset = assets.get(nextSource);
      if (candidateAsset != null && await sourceReady(nextSource)) {
        associationBindings.push({ targetId: target.id, sourcePictureId: nextSource });
      }
      continue;
    }

    if (manualAssetKey != null || acceptedSource != null) {
      const currentAssetKey = manualAssetKey
        ?? (acceptedSource != null ? assets.get(acceptedSource)?.key ?? null : null);
      reviewWrites.push({
        targetId:                 target.id,
        kind:                     'source_withdrawn',
        currentAssetKey,
        currentSourcePictureId:   acceptedSource ?? transition.previousSourcePictureId,
        candidateSourcePictureId: null,
        candidateAssetKey:        null,
        candidates:               [],
        at:                       now,
      });
    }
  }

  if (supersedeTargetIds.size > 0) {
    await context.repository.supersedePendingReviews([...supersedeTargetIds], now);
  }
  for (const write of reviewWrites) {
    await context.repository.insertReview(write);
  }
  for (const binding of associationBindings) {
    await context.repository.setAssociationSource(binding.targetId, binding.sourcePictureId, now);
  }
  if (associationBindings.length > 0) {
    const locators = associationBindings
      .map(binding => targetById.get(binding.targetId))
      .filter((target): target is SourceTargetState => target != null)
      .map(printLocatorOfTarget)
      .filter((locator): locator is PrintImageLocator => locator != null);
    await context.repository.syncPrintImages?.(locators, now);
  }
}

/**
 * Binds one successfully downloaded source picture to the targets that still
 * point at it. Stale downloads for a source replaced by a newer projection
 * update are ignored, manual overrides stay displayed, and a pending update
 * review records the downloaded candidate so the maintainer can compare it.
 */
export async function bindDownloadedSource(
  context: SourceChangeContext,
  sourceId: string,
  targetIds: readonly string[],
  now: Date,
): Promise<number> {
  const ids = [...new Set(targetIds)];
  if (ids.length === 0) {
    return 0;
  }

  const targetRows = await context.repository.getTargets(ids);
  const targetById = new Map(targetRows.map(target => [target.id, target]));
  const asset = (await context.repository.getSourceAssets([sourceId])).get(sourceId) ?? null;
  const supersedeTargetIds = new Set<string>();
  const bindings: string[] = [];

  for (const targetId of ids) {
    const target = targetById.get(targetId);
    if (!target || !target.active || target.sourcePictureId !== sourceId) {
      continue;
    }

    const manualAssetKey = target.manualAssetKey;
    if (manualAssetKey != null) {
      if (target.associationSourcePictureId === sourceId) {
        continue;
      }
      const reviews = await context.repository.listReviews(target.id);
      const conflictReviews = reviews.filter(review => (
        review.kind === 'source_update_conflict'
        && review.candidateSourcePictureId === sourceId
      ));
      const pending = conflictReviews.find(review => review.status === 'pending');
      const resolved = conflictReviews.some(review => review.status === 'resolved');
      if (pending) {
        const candidateAssetKey = asset?.key ?? pending.candidateAssetKey;
        if (pending.candidateAssetKey !== candidateAssetKey
          || pending.currentAssetKey !== manualAssetKey
          || pending.currentSourcePictureId !== target.associationSourcePictureId) {
          await context.repository.updateReview(pending.id, {
            currentAssetKey:        manualAssetKey,
            currentSourcePictureId: target.associationSourcePictureId,
            candidateAssetKey,
            updatedAt:              now,
          });
        }
        continue;
      }
      if (resolved) {
        // A completed maintainer decision must survive late duplicate downloads.
        continue;
      }
      await context.repository.supersedePendingReviews([target.id], now);
      await context.repository.insertReview({
        targetId:                 target.id,
        kind:                     'source_update_conflict',
        currentAssetKey:          manualAssetKey,
        currentSourcePictureId:   target.associationSourcePictureId,
        candidateSourcePictureId: sourceId,
        candidateAssetKey:        asset?.key ?? null,
        candidates:               [],
        at:                       now,
      });
      continue;
    }

    supersedeTargetIds.add(target.id);
    if (target.associationSourcePictureId !== sourceId) {
      bindings.push(target.id);
    }
  }

  if (supersedeTargetIds.size > 0) {
    await context.repository.supersedePendingReviews([...supersedeTargetIds], now);
  }
  for (const targetId of bindings) {
    await context.repository.setAssociationSource(targetId, sourceId, now);
  }
  if (bindings.length > 0) {
    const locators = bindings
      .map(targetId => targetById.get(targetId))
      .filter((target): target is SourceTargetState => target != null)
      .map(printLocatorOfTarget)
      .filter((locator): locator is PrintImageLocator => locator != null);
    await context.repository.syncPrintImages?.(locators, now);
  }
  return bindings.length;
}

/**
 * Resolves one pending review under its current source state.
 *
 * Update conflicts require a locally ready candidate and let the maintainer
 * either keep the manual override while accepting the new source or switch to
 * the source image with a restore history entry. Withdrawn sources preserve
 * their current image. Any resolution whose target already moved to another
 * source is rejected without touching the newer choice.
 */
export async function resolveReview(
  context: SourceChangeContext,
  input: ReviewResolutionInput,
): Promise<Review> {
  const review = await context.repository.getReview(input.reviewId);
  if (!review) {
    throw new CardImageReviewError('REVIEW_NOT_FOUND', '找不到要处理的待确认事项。');
  }
  if (review.status !== 'pending') {
    throw new CardImageReviewError('REVIEW_NOT_PENDING', '这条待确认事项已处理或已过期。');
  }
  const target = await context.repository.getTarget(review.targetId);
  if (!target) {
    throw new CardImageReviewError('TARGET_NOT_FOUND', '找不到对应的卡图位置。');
  }
  const now = currentTime(context);

  if (review.kind === 'source_update_conflict') {
    if (input.resolution !== 'keep_manual' && input.resolution !== 'use_source') {
      throw new CardImageReviewError('INVALID_RESOLUTION', '该操作不适用于这条待确认事项。');
    }
    if (target.sourcePictureId !== review.candidateSourcePictureId) {
      throw new CardImageReviewError('REVIEW_STALE', '来源图片已经变化，请刷新后重试。');
    }
    const manualAssetKey = target.manualAssetKey;
    if (manualAssetKey == null) {
      throw new CardImageReviewError('REVIEW_STALE', '当前卡图已经变化，请刷新后重试。');
    }
    const candidateSourceId = review.candidateSourcePictureId;
    if (candidateSourceId == null) {
      throw new CardImageReviewError('REVIEW_STALE', '当前卡图已经变化，请刷新后重试。');
    }
    const candidateAsset = await context.repository.getSourceAsset(candidateSourceId);
    if (!candidateAsset || !await isStoredAssetReady(context, candidateAsset)) {
      throw new CardImageReviewError('SOURCE_NOT_READY', '来源图片尚未准备就绪，暂时无法比较。');
    }

    const resolutionDetail = {
      candidateSourcePictureId: candidateSourceId,
      candidateAssetKey:        candidateAsset.key,
      previousSourcePictureId:  target.associationSourcePictureId,
    };
    if (input.resolution === 'keep_manual') {
      await context.repository.setAssociationSource(target.id, candidateSourceId, now);
    } else {
      await context.repository.setAssociationManualSource({
        targetId:        target.id,
        manualAssetKey:  null,
        sourcePictureId: candidateSourceId,
        at:              now,
      });
      await context.repository.insertManualHistory(
        buildRestoreSourceHistory(target, manualAssetKey, candidateSourceId, now),
      );
    }
    const targetLocator = printLocatorOfTarget(target);
    if (targetLocator) {
      await context.repository.syncPrintImages?.([targetLocator], now);
    }
    return await context.repository.updateReview(review.id, {
      status:     'resolved',
      resolution: input.resolution,
      resolutionDetail,
      resolvedAt: now,
      updatedAt:  now,
    });
  }

  if (review.kind === 'source_withdrawn') {
    if (input.resolution !== 'keep_current') {
      throw new CardImageReviewError('INVALID_RESOLUTION', '该操作不适用于这条待确认事项。');
    }
    if (target.sourcePictureId != null) {
      throw new CardImageReviewError('REVIEW_STALE', '来源图片已经变化，请刷新后重试。');
    }
    return await context.repository.updateReview(review.id, {
      status:           'resolved',
      resolution:       'keep_current',
      resolutionDetail: {
        currentAssetKey:        review.currentAssetKey,
        currentSourcePictureId: review.currentSourcePictureId,
      },
      resolvedAt: now,
      updatedAt:  now,
    });
  }

  if (review.kind === 'association_ambiguous') {
    if (input.resolution !== 'assign_target') {
      throw new CardImageReviewError('INVALID_RESOLUTION', '该操作不适用于这条待确认事项。');
    }
    const candidateTargetId = input.candidateTargetId;
    if (!candidateTargetId) {
      throw new CardImageReviewError('CANDIDATE_REQUIRED', '请选择这张图片所属的印刷位置。');
    }
    const candidate = review.candidates.find(row => row.targetId === candidateTargetId);
    if (!candidate) {
      throw new CardImageReviewError('INVALID_CANDIDATE', '所选印刷位置不在待确认范围内。');
    }
    const chosen = await context.repository.getTarget(candidateTargetId);
    if (!chosen || !chosen.active) {
      throw new CardImageReviewError('REVIEW_STALE', '目标印刷位置已经变化，请刷新后重试。');
    }
    if (chosen.printCardId !== candidate.printCardId
      || chosen.printSet !== candidate.printSet
      || chosen.printNumber !== candidate.printNumber
      || chosen.printLang !== candidate.printLang
      || chosen.slotKind !== candidate.slotKind
      || (chosen.finish ?? null) !== (candidate.finish ?? null)) {
      throw new CardImageReviewError('REVIEW_STALE', '目标印刷位置已经变化，请刷新后重试。');
    }

    const manualAssetKey = target.manualAssetKey ?? chosen.manualAssetKey;
    const sourcePictureId = chosen.associationSourcePictureId ?? target.associationSourcePictureId;
    await context.repository.assignImageToTarget({
      fromTargetId: target.id,
      toTargetId:   chosen.id,
      manualAssetKey,
      sourcePictureId,
      reviewId:     review.id,
      at:           now,
    });
    const locators = [printLocatorOfTarget(target), printLocatorOfTarget(chosen)]
      .filter((locator): locator is PrintImageLocator => locator != null);
    await context.repository.syncPrintImages?.(locators, now);
    return await context.repository.updateReview(review.id, {
      status:           'resolved',
      resolution:       'assign_target',
      resolutionDetail: {
        candidateTargetId,
        previousTargetId: target.id,
        manualAssetKey,
        sourcePictureId,
        printCardId:      candidate.printCardId,
        printSet:         candidate.printSet,
        printNumber:      candidate.printNumber,
        printLang:        candidate.printLang,
        slotKind:         candidate.slotKind,
        finish:           candidate.finish,
      },
      resolvedAt: now,
      updatedAt:  now,
    });
  }

  throw new CardImageReviewError('INVALID_RESOLUTION', '该操作不适用于这条待确认事项。');
}
