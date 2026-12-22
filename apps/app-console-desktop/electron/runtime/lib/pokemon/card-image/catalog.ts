import { and, eq, inArray, notInArray } from 'drizzle-orm';

import type { ReviewCandidate } from '@tcg-cards/model/pokemon/card-image';
import {
  CardImageAssociation,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';
import type {
  DesiredCardImagePrintTarget,
  DesiredCardImageSourceVariant,
} from '../projection/project';
import type { LocalDb } from '../../local-db';
import {
  buildDesiredTargetRows,
  desiredTargetKey,
  planCardImageAssociations,
  sourceLocatorKey,
  type DesiredTargetFacts,
  type ExistingTargetFacts,
} from './association';
import { resolvePokemonCardImageRoot } from './paths';
import {
  syncPrintImageResources,
  targetPrintLocator,
  type PrintImageLocator,
} from './print-resources';
import {
  reconcileSourceTransitions,
  type SourceTransition,
} from './source-changes';
import { createSourceChangeRepository } from './source-changes-repository';

type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;

const batchSize = 500;

/** Splits large row arrays into bounded write batches. */
function batches<T>(rows: readonly T[], size = batchSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    result.push(rows.slice(index, index + size));
  }
  return result;
}

/** Reports whether the existing target row already matches every desired field. */
function targetMatches(existing: ExistingTargetFacts, desired: DesiredTargetFacts): boolean {
  return existing.sourceSetId === desired.sourceSetId
    && existing.sourceCardId === desired.sourceCardId
    && existing.sourceVariantId === desired.sourceVariantId
    && existing.slotKind === desired.slotKind
    && existing.finish === desired.finish
    && existing.printCardId === desired.printCardId
    && existing.printSet === desired.printSet
    && existing.printNumber === desired.printNumber
    && existing.printLang === desired.printLang
    && existing.sourcePictureId === desired.sourcePictureId
    && existing.active;
}

/** Reports whether one existing target points at the same projected Print slot. */
function samePrintSlot(existing: ExistingTargetFacts, desired: DesiredTargetFacts | undefined): boolean {
  if (existing.printCardId == null) {
    return desired?.printCardId == null;
  }
  if (desired?.printCardId == null) return false;
  return existing.printCardId === desired.printCardId
    && existing.printSet === desired.printSet
    && existing.printNumber === desired.printNumber
    && existing.printLang === desired.printLang
    && existing.slotKind === desired.slotKind
    && existing.finish === desired.finish;
}

/** Builds the target-row write values for one desired target. */
function targetWriteValues(desired: DesiredTargetFacts, now: Date) {
  return {
    sourceSetId:     desired.sourceSetId,
    sourceCardId:    desired.sourceCardId,
    sourceVariantId: desired.sourceVariantId,
    slotKind:        desired.slotKind,
    finish:          desired.finish,
    printCardId:     desired.printCardId,
    printSet:        desired.printSet,
    printNumber:     desired.printNumber,
    printLang:       desired.printLang as typeof CardImageTarget.$inferInsert.printLang,
    sourcePictureId: desired.sourcePictureId,
    active:          true,
    updatedAt:       now,
  };
}

/** Builds one review candidate snapshot from a desired print target row. */
function reviewCandidate(
  desired: DesiredTargetFacts,
  targetId: string | null,
): ReviewCandidate {
  return {
    targetId,
    printCardId: desired.printCardId,
    printSet:    desired.printSet,
    printNumber: desired.printNumber,
    printLang:   desired.printLang as ReviewCandidate['printLang'],
    slotKind:    desired.slotKind,
    finish:      desired.finish,
  };
}

/** Supersedes pending reviews on the given targets, keeping explicitly preserved rows. */
async function supersedePendingReviewsExcept(
  executor: DbExecutor,
  targetIds: readonly string[],
  keepReviewIds: readonly string[],
  now: Date,
): Promise<void> {
  if (targetIds.length === 0) return;
  const conditions = [
    inArray(CardImageReview.targetId, [...new Set(targetIds)]),
    eq(CardImageReview.status, 'pending'),
  ];
  if (keepReviewIds.length > 0) {
    conditions.push(notInArray(CardImageReview.id, [...new Set(keepReviewIds)]));
  }
  await executor.update(CardImageReview)
    .set({ status: 'superseded', updatedAt: now })
    .where(and(...conditions));
}

/** Optional overrides letting tests control local source-file readiness checks. */
export interface SyncCardImageCatalogOptions {
  imageRoot?:   string | null;
  isFileReady?: (assetKey: string, byteSize: number) => Promise<boolean>;
}

/**
 * Rebuilds the projected card-image source inventory and Print target locators
 * inside the formal projection transaction. Target ids stay stable when a
 * source locator is unchanged or uniquely re-associated across renumbering,
 * splitting or merging using previous Print and variant facts; ambiguous image
 * targets wait for maintainer confirmation instead of guessing. Latest source
 * changes are reconciled into associations and pending reviews without
 * downloading files.
 */
export async function syncCardImageCatalog(
  executor: DbExecutor,
  variants: readonly DesiredCardImageSourceVariant[],
  printTargets: readonly DesiredCardImagePrintTarget[],
  now: Date,
  options: SyncCardImageCatalogOptions = {},
): Promise<void> {
  const existingVariants = await executor.select().from(CardImageSourceVariant);
  const existingVariantByKey = new Map(
    existingVariants.map(row => [sourceLocatorKey(row.sourceSetId, row.sourceCardId, row.variantId), row]),
  );
  const desiredVariantByKey = new Map(
    variants.map(row => [sourceLocatorKey(row.sourceSetId, row.sourceCardId, row.variantId), row]),
  );

  const desiredRows = buildDesiredTargetRows(variants, printTargets);
  const desiredRowByKey = new Map(
    desiredRows.map(row => [desiredTargetKey(row), row]),
  );

  const existingTargetRows = await executor.select({
    id:                         CardImageTarget.id,
    active:                     CardImageTarget.active,
    sourceSetId:                CardImageTarget.sourceSetId,
    sourceCardId:               CardImageTarget.sourceCardId,
    sourceVariantId:            CardImageTarget.sourceVariantId,
    slotKind:                   CardImageTarget.slotKind,
    finish:                     CardImageTarget.finish,
    printCardId:                CardImageTarget.printCardId,
    printSet:                   CardImageTarget.printSet,
    printNumber:                CardImageTarget.printNumber,
    printLang:                  CardImageTarget.printLang,
    sourcePictureId:            CardImageTarget.sourcePictureId,
    manualAssetKey:             CardImageAssociation.manualAssetKey,
    associationSourcePictureId: CardImageAssociation.sourcePictureId,
  }).from(CardImageTarget)
    .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id));

  const historyRows = await executor.selectDistinct({
    targetId: CardImageManualHistory.targetId,
  }).from(CardImageManualHistory);
  const historyTargetIds = new Set(historyRows.map(row => row.targetId));

  const pendingAmbiguityReviews = await executor.select().from(CardImageReview)
    .where(and(
      eq(CardImageReview.kind, 'association_ambiguous'),
      eq(CardImageReview.status, 'pending'),
    ));
  const pendingAmbiguityByTarget = new Map<string, typeof pendingAmbiguityReviews>();
  for (const review of pendingAmbiguityReviews) {
    const list = pendingAmbiguityByTarget.get(review.targetId) ?? [];
    list.push(review);
    pendingAmbiguityByTarget.set(review.targetId, list);
  }

  const existingTargetFacts: ExistingTargetFacts[] = existingTargetRows.map(row => ({
    id:                         row.id,
    active:                     row.active,
    sourceSetId:                row.sourceSetId,
    sourceCardId:               row.sourceCardId,
    sourceVariantId:            row.sourceVariantId,
    slotKind:                   row.slotKind,
    finish:                     row.finish,
    printCardId:                row.printCardId,
    printSet:                   row.printSet,
    printNumber:                row.printNumber,
    printLang:                  row.printLang,
    sourcePictureId:            row.sourcePictureId,
    manualAssetKey:             row.manualAssetKey ?? null,
    associationSourcePictureId: row.associationSourcePictureId ?? null,
    hasHistory:                 historyTargetIds.has(row.id),
    hasPendingAmbiguityReview:  pendingAmbiguityByTarget.has(row.id),
  }));

  const plan = planCardImageAssociations({
    desiredVariants: variants,
    desiredTargets:  desiredRows,
    existingVariants,
    existingTargets: existingTargetFacts,
  });
  const reviewRepository = createSourceChangeRepository(executor);
  const affectedPrintLocators: PrintImageLocator[] = [];
  /** Adds one target's current Print locator when it belongs to a printable slot. */
  const addPrintLocator = (target: DesiredTargetFacts) => {
    const locator = targetPrintLocator(target);
    if (locator) {
      affectedPrintLocators.push(locator);
    }
  };
  for (const target of plan.matched) {
    if (targetMatches(target.existing, target.desired)) {
      continue;
    }
    addPrintLocator(target.existing);
    addPrintLocator(target.desired);
  }
  for (const target of plan.reassigned) {
    addPrintLocator(target.existing);
    addPrintLocator(target.desired);
  }
  for (const target of plan.deactivated) {
    addPrintLocator(target);
  }
  for (const target of plan.ambiguous) {
    addPrintLocator(target.existing);
  }
  for (const target of plan.inserted) {
    addPrintLocator(target);
  }

  // Persist the desired source variant inventory before writing target rows so
  // the materialized facts stay in lockstep with the catalog snapshot.
  const variantsToInsert: DesiredCardImageSourceVariant[] = [];
  for (const desired of variants) {
    const key = sourceLocatorKey(desired.sourceSetId, desired.sourceCardId, desired.variantId);
    const existing = existingVariantByKey.get(key);
    if (!existing) {
      variantsToInsert.push(desired);
      continue;
    }
    if (existing.language !== desired.language
      || existing.finish !== desired.finish
      || existing.isDefaultVariant !== desired.isDefaultVariant
      || existing.splitKey !== desired.splitKey
      || existing.pictureStatus !== desired.pictureStatus
      || existing.sourcePictureId !== desired.sourcePictureId) {
      await executor.update(CardImageSourceVariant)
        .set({
          language:         desired.language,
          finish:           desired.finish,
          isDefaultVariant: desired.isDefaultVariant,
          splitKey:         desired.splitKey,
          pictureStatus:    desired.pictureStatus,
          sourcePictureId:  desired.sourcePictureId,
          updatedAt:        now,
        })
        .where(and(
          eq(CardImageSourceVariant.sourceSetId, desired.sourceSetId),
          eq(CardImageSourceVariant.sourceCardId, desired.sourceCardId),
          eq(CardImageSourceVariant.variantId, desired.variantId),
        ));
    }
  }
  for (const batch of batches(variantsToInsert)) {
    await executor.insert(CardImageSourceVariant).values(batch.map(row => ({ ...row, updatedAt: now })));
  }
  for (const existing of existingVariants) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.variantId);
    if (desiredVariantByKey.has(key)) continue;
    await executor.delete(CardImageSourceVariant).where(and(
      eq(CardImageSourceVariant.sourceSetId, existing.sourceSetId),
      eq(CardImageSourceVariant.sourceCardId, existing.sourceCardId),
      eq(CardImageSourceVariant.variantId, existing.variantId),
    ));
  }

  // Release print slots before reassignment so target updates can move between
  // unique print-slot indexes without transient collisions.
  const clearPrintSlot = async (targetId: string): Promise<void> => {
    await executor.update(CardImageTarget)
      .set({
        slotKind:    'source',
        finish:      null,
        printCardId: null,
        printSet:    null,
        printNumber: null,
        printLang:   null,
        updatedAt:   now,
      })
      .where(eq(CardImageTarget.id, targetId));
  };

  for (const target of plan.matched) {
    if (!samePrintSlot(target.existing, target.desired)) {
      await clearPrintSlot(target.targetId);
    }
  }
  for (const target of plan.reassigned) {
    if (!samePrintSlot(target.existing, target.desired)) {
      await clearPrintSlot(target.targetId);
    }
  }
  for (const target of plan.deactivated) {
    if (target.printCardId != null || target.slotKind !== 'source') {
      await clearPrintSlot(target.id);
    }
  }
  for (const target of plan.ambiguous) {
    if (target.existing.printCardId != null || target.existing.slotKind !== 'source') {
      await clearPrintSlot(target.existing.id);
    }
  }

  // Ambiguous image targets must not remain visible on a guessed Print slot.
  const supersededAmbiguityIds = pendingAmbiguityReviews
    .filter(review => !plan.ambiguous.some(target => target.targetId === review.targetId))
    .map(review => review.id);
  if (supersededAmbiguityIds.length > 0) {
    await executor.update(CardImageReview)
      .set({ status: 'superseded', updatedAt: now })
      .where(inArray(CardImageReview.id, supersededAmbiguityIds));
  }
  await supersedePendingReviewsExcept(
    executor,
    plan.reassigned.map(target => target.targetId),
    [],
    now,
  );
  const preservedAmbiguityReviewIds = plan.ambiguous.flatMap(target => (
    target.preserveExistingReview
      ? (pendingAmbiguityByTarget.get(target.targetId) ?? []).map(review => review.id)
      : []
  ));
  await supersedePendingReviewsExcept(
    executor,
    plan.ambiguous.map(target => target.targetId),
    preservedAmbiguityReviewIds,
    now,
  );

  const transitions: SourceTransition[] = [];
  const desiredTargetIdByKey = new Map<string, string>();

  for (const target of [...plan.matched, ...plan.reassigned]) {
    const desiredKey = desiredTargetKey(target.desired);
    desiredTargetIdByKey.set(desiredKey, target.targetId);
    if (targetMatches(target.existing, target.desired)) continue;
    await executor.update(CardImageTarget)
      .set(targetWriteValues(target.desired, now))
      .where(eq(CardImageTarget.id, target.targetId));
    if (target.existing.sourcePictureId !== target.desired.sourcePictureId) {
      transitions.push({
        targetId:                target.targetId,
        previousSourcePictureId: target.existing.sourcePictureId,
        nextSourcePictureId:     target.desired.sourcePictureId,
      });
    }
  }

  for (const target of plan.deactivated) {
    if (target.active || target.sourcePictureId != null) {
      await executor.update(CardImageTarget)
        .set({ active: false, sourcePictureId: null, updatedAt: now })
        .where(eq(CardImageTarget.id, target.id));
      if (target.sourcePictureId != null) {
        transitions.push({
          targetId:                target.id,
          previousSourcePictureId: target.sourcePictureId,
          nextSourcePictureId:     null,
        });
      }
    }
  }

  for (const target of plan.ambiguous) {
    if (target.existing.active || target.existing.sourcePictureId != null) {
      await executor.update(CardImageTarget)
        .set({
          active:          false,
          sourcePictureId: null,
          slotKind:        'source',
          finish:          null,
          printCardId:     null,
          printSet:        null,
          printNumber:     null,
          printLang:       null,
          updatedAt:       now,
        })
        .where(eq(CardImageTarget.id, target.targetId));
    }
  }

  for (const batch of batches(plan.inserted)) {
    const inserted = await executor.insert(CardImageTarget)
      .values(batch.map(row => targetWriteValues(row, now)))
      .returning({
        id:              CardImageTarget.id,
        sourceSetId:     CardImageTarget.sourceSetId,
        sourceCardId:    CardImageTarget.sourceCardId,
        sourceVariantId: CardImageTarget.sourceVariantId,
      });
    for (const row of inserted) {
      const key = sourceLocatorKey(row.sourceSetId, row.sourceCardId, row.sourceVariantId);
      desiredTargetIdByKey.set(key, row.id);
      const desired = desiredRowByKey.get(key);
      if (desired?.sourcePictureId != null) {
        transitions.push({
          targetId:                row.id,
          previousSourcePictureId: null,
          nextSourcePictureId:     desired.sourcePictureId,
        });
      }
    }
  }

  if (transitions.length > 0) {
    const imageRoot = options.imageRoot !== undefined
      ? options.imageRoot
      : resolvePokemonCardImageRoot();
    await reconcileSourceTransitions({
      repository:  reviewRepository,
      imageRoot,
      isFileReady: options.isFileReady,
    }, transitions, now);
  }

  for (const target of plan.ambiguous) {
    if (target.preserveExistingReview) {
      continue;
    }
    const candidates = target.candidates.map(candidate => (
      reviewCandidate(
        candidate,
        desiredTargetIdByKey.get(desiredTargetKey(candidate)) ?? null,
      )
    ));
    await reviewRepository.insertReview({
      targetId:                 target.targetId,
      kind:                     'association_ambiguous',
      currentAssetKey:          target.existing.manualAssetKey,
      currentSourcePictureId:   target.existing.associationSourcePictureId ?? target.existing.sourcePictureId,
      candidateSourcePictureId: null,
      candidateAssetKey:        null,
      candidates,
      at:                       now,
    });
  }

  if (affectedPrintLocators.length > 0) {
    await syncPrintImageResources(executor, affectedPrintLocators, now);
  }
}
