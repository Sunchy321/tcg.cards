import { and, eq } from 'drizzle-orm';

import {
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';
import type {
  DesiredCardImagePrintTarget,
  DesiredCardImageSourceVariant,
} from '../projection/project';
import type { LocalDb } from '../../local-db';
import { resolvePokemonCardImageRoot } from './paths';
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

/** Builds the stable locator key for one source variant or target. */
function sourceLocatorKey(setId: string, cardId: string, variantId: string): string {
  return `${setId}\u0000${cardId}\u0000${variantId}`;
}

interface DesiredTargetRow {
  sourceSetId:     string;
  sourceCardId:    string;
  sourceVariantId: string;
  slotKind:        'source' | 'default' | 'finish';
  finish:          string | null;
  printCardId:     string | null;
  printSet:        string | null;
  printNumber:     string | null;
  printLang:       DesiredCardImagePrintTarget['printLang'] | null;
  sourcePictureId: string | null;
  active:          boolean;
}

/** Builds the desired print target rows keyed by source locator. */
function desiredTargetRows(
  variants: readonly DesiredCardImageSourceVariant[],
  printTargets: readonly DesiredCardImagePrintTarget[],
): Map<string, DesiredTargetRow> {
  const bySource = new Map<string, DesiredCardImagePrintTarget>();
  for (const target of printTargets) {
    bySource.set(sourceLocatorKey(target.sourceSetId, target.sourceCardId, target.sourceVariantId), target);
  }

  const rows = new Map<string, DesiredTargetRow>();
  for (const variant of variants) {
    const key = sourceLocatorKey(variant.sourceSetId, variant.sourceCardId, variant.variantId);
    const mapped = bySource.get(key);
    rows.set(key, {
      sourceSetId:     variant.sourceSetId,
      sourceCardId:    variant.sourceCardId,
      sourceVariantId: variant.variantId,
      slotKind:        mapped?.slotKind ?? 'source',
      finish:          mapped?.finish ?? null,
      printCardId:     mapped?.printCardId ?? null,
      printSet:        mapped?.printSet ?? null,
      printNumber:     mapped?.printNumber ?? null,
      printLang:       mapped?.printLang ?? null,
      sourcePictureId: variant.sourcePictureId,
      active:          true,
    });
  }
  return rows;
}

/** Reports whether the existing target row already matches every desired field. */
function targetMatches(existing: typeof CardImageTarget.$inferSelect, desired: DesiredTargetRow): boolean {
  return existing.slotKind === desired.slotKind
    && existing.finish === desired.finish
    && existing.printCardId === desired.printCardId
    && existing.printSet === desired.printSet
    && existing.printNumber === desired.printNumber
    && existing.printLang === desired.printLang
    && existing.sourcePictureId === desired.sourcePictureId
    && existing.active === desired.active;
}

/** Reports whether one existing target points at the same projected Print slot. */
function samePrintSlot(existing: typeof CardImageTarget.$inferSelect, desired: DesiredTargetRow | undefined): boolean {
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

/** Optional overrides letting tests control local source-file readiness checks. */
export interface SyncCardImageCatalogOptions {
  imageRoot?:   string | null;
  isFileReady?: (assetKey: string, byteSize: number) => Promise<boolean>;
}

/**
 * Rebuilds the projected card-image source inventory and Print target locators
 * inside the formal projection transaction. Target ids stay stable when a
 * source variant keeps its source locator, so renumbering does not detach
 * manual images or history; print slots are released before reassignment to
 * avoid transient unique-index collisions. Latest source changes are
 * reconciled into associations and pending reviews without downloading files.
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

  const desiredTargets = desiredTargetRows(variants, printTargets);
  const existingTargets = await executor.select().from(CardImageTarget);
  const existingTargetByKey = new Map(
    existingTargets.map(row => [sourceLocatorKey(row.sourceSetId, row.sourceCardId, row.sourceVariantId), row]),
  );
  const clearedTargetIds = new Set<string>();
  const transitions: SourceTransition[] = [];

  for (const existing of existingTargets) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.sourceVariantId);
    const desired = desiredTargets.get(key);
    if (existing.printCardId != null && !samePrintSlot(existing, desired)) {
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
        .where(eq(CardImageTarget.id, existing.id));
      clearedTargetIds.add(existing.id);
    }
  }

  for (const existing of existingTargets) {
    const key = sourceLocatorKey(existing.sourceSetId, existing.sourceCardId, existing.sourceVariantId);
    if (!desiredTargets.has(key)) {
      if (existing.active || existing.sourcePictureId != null) {
        await executor.update(CardImageTarget)
          .set({ active: false, sourcePictureId: null, updatedAt: now })
          .where(eq(CardImageTarget.id, existing.id));
        if (existing.sourcePictureId != null) {
          transitions.push({
            targetId:                existing.id,
            previousSourcePictureId: existing.sourcePictureId,
            nextSourcePictureId:     null,
          });
        }
      }
    }
  }

  const targetsToInsert: DesiredTargetRow[] = [];
  for (const [key, desired] of desiredTargets) {
    const existing = existingTargetByKey.get(key);
    if (!existing) {
      targetsToInsert.push(desired);
      continue;
    }
    if (!clearedTargetIds.has(existing.id) && targetMatches(existing, desired)) continue;
    await executor.update(CardImageTarget)
      .set({ ...desired, updatedAt: now })
      .where(eq(CardImageTarget.id, existing.id));
    if (existing.sourcePictureId !== desired.sourcePictureId) {
      transitions.push({
        targetId:                existing.id,
        previousSourcePictureId: existing.sourcePictureId,
        nextSourcePictureId:     desired.sourcePictureId,
      });
    }
  }
  for (const batch of batches(targetsToInsert)) {
    const inserted = await executor.insert(CardImageTarget)
      .values(batch.map(row => ({ ...row, updatedAt: now })))
      .returning({
        id:              CardImageTarget.id,
        sourceSetId:     CardImageTarget.sourceSetId,
        sourceCardId:    CardImageTarget.sourceCardId,
        sourceVariantId: CardImageTarget.sourceVariantId,
      });
    for (const row of inserted) {
      const desired = desiredTargets.get(
        sourceLocatorKey(row.sourceSetId, row.sourceCardId, row.sourceVariantId),
      );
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
      repository:  createSourceChangeRepository(executor),
      imageRoot,
      isFileReady: options.isFileReady,
    }, transitions, now);
  }
}
