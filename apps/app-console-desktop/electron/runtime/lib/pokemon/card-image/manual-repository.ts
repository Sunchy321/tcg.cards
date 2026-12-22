import { and, desc, eq } from 'drizzle-orm';

import type { ManualHistoryEntry } from '@tcg-cards/model/pokemon/card-image';
import {
  AssetImage,
  CardImageAssociation,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceFile,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import type {
  ManualHistoryWrite,
  ManualRepository,
  ManualTargetState,
  StoredAsset,
} from './manual';
import { syncPrintImageResourcesForTargets } from './print-resources';

/** Maps one Drizzle manual-history row onto the shared entry shape. */
function toHistoryEntry(row: typeof CardImageManualHistory.$inferSelect): ManualHistoryEntry {
  return {
    id:                      row.id,
    targetId:                row.targetId,
    action:                  row.action,
    printCardId:             row.printCardId,
    printSet:                row.printSet,
    printNumber:             row.printNumber,
    printLang:               row.printLang,
    sourceSetId:             row.sourceSetId,
    sourceCardId:            row.sourceCardId,
    sourceVariantId:         row.sourceVariantId,
    previousAssetKey:        row.previousAssetKey,
    previousManualAssetKey:  row.previousManualAssetKey,
    previousSourcePictureId: row.previousSourcePictureId,
    assetKey:                row.assetKey,
    sourcePictureId:         row.sourcePictureId,
    createdAt:               row.createdAt.toISOString(),
  };
}

/** Maps a manual-history write onto Drizzle insert values. */
function toHistoryValues(history: ManualHistoryWrite): typeof CardImageManualHistory.$inferInsert {
  return {
    targetId:                history.targetId,
    action:                  history.action,
    printCardId:             history.printCardId,
    printSet:                history.printSet,
    printNumber:             history.printNumber,
    printLang:               history.printLang as typeof CardImageManualHistory.$inferInsert.printLang,
    sourceSetId:             history.sourceSetId,
    sourceCardId:            history.sourceCardId,
    sourceVariantId:         history.sourceVariantId,
    previousAssetKey:        history.previousAssetKey,
    previousManualAssetKey:  history.previousManualAssetKey,
    previousSourcePictureId: history.previousSourcePictureId,
    assetKey:                history.assetKey,
    sourcePictureId:         history.sourcePictureId,
    createdAt:               history.createdAt,
  };
}

/** Creates a Drizzle-backed repository for manual card-image operations. */
export function createManualCardImageRepository(executor: LocalDb): ManualRepository {
  return {
    async getTarget(targetId: string): Promise<ManualTargetState | null> {
      const [row] = await executor.select({
        id:                         CardImageTarget.id,
        active:                     CardImageTarget.active,
        printCardId:                CardImageTarget.printCardId,
        printSet:                   CardImageTarget.printSet,
        printNumber:                CardImageTarget.printNumber,
        printLang:                  CardImageTarget.printLang,
        sourceSetId:                CardImageTarget.sourceSetId,
        sourceCardId:               CardImageTarget.sourceCardId,
        sourceVariantId:            CardImageTarget.sourceVariantId,
        sourcePictureId:            CardImageTarget.sourcePictureId,
        manualAssetKey:             CardImageAssociation.manualAssetKey,
        associationSourcePictureId: CardImageAssociation.sourcePictureId,
      }).from(CardImageTarget)
        .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
        .where(eq(CardImageTarget.id, targetId))
        .limit(1);
      if (!row) {
        return null;
      }
      return row;
    },

    async getSourceFileAsset(sourcePictureId: string): Promise<StoredAsset | null> {
      const [row] = await executor.select({
        key:      AssetImage.key,
        format:   AssetImage.format,
        byteSize: AssetImage.byteSize,
      }).from(CardImageSourceFile)
        .innerJoin(AssetImage, eq(CardImageSourceFile.assetKey, AssetImage.key))
        .where(eq(CardImageSourceFile.sourcePictureId, sourcePictureId))
        .limit(1);
      return row ?? null;
    },

    async getAsset(key: string): Promise<StoredAsset | null> {
      const [row] = await executor.select({
        key:      AssetImage.key,
        format:   AssetImage.format,
        byteSize: AssetImage.byteSize,
      }).from(AssetImage)
        .where(eq(AssetImage.key, key))
        .limit(1);
      return row ?? null;
    },

    async listHistory(targetId: string): Promise<ManualHistoryEntry[]> {
      const rows = await executor.select().from(CardImageManualHistory)
        .where(eq(CardImageManualHistory.targetId, targetId))
        .orderBy(desc(CardImageManualHistory.createdAt), desc(CardImageManualHistory.id));
      return rows.map(toHistoryEntry);
    },

    async getHistory(targetId: string, historyId: string): Promise<ManualHistoryEntry | null> {
      const [row] = await executor.select().from(CardImageManualHistory)
        .where(and(
          eq(CardImageManualHistory.targetId, targetId),
          eq(CardImageManualHistory.id, historyId),
        ))
        .limit(1);
      return row ? toHistoryEntry(row) : null;
    },

    async saveManualImage(input): Promise<void> {
      await executor.transaction(async tx => {
        // Existing content-addressed rows keep their original provenance when a
        // manual upload matches bytes already stored for a source image.
        await tx.insert(AssetImage).values({
          key:        input.asset.key,
          format:     input.asset.format,
          source:     input.asset.source,
          sha256:     input.asset.sha256,
          width:      input.asset.width,
          height:     input.asset.height,
          byteSize:   input.asset.byteSize,
          verifiedAt: input.asset.verifiedAt,
          createdAt:  input.history.createdAt,
          updatedAt:  input.history.createdAt,
        }).onConflictDoNothing({ target: AssetImage.key });

        // Update only the manual key so an accepted source image remains available
        // for a later restore while the manual override takes display priority.
        await tx.insert(CardImageAssociation).values({
          targetId:       input.targetId,
          manualAssetKey: input.asset.key,
          createdAt:      input.history.createdAt,
          updatedAt:      input.history.createdAt,
        }).onConflictDoUpdate({
          target: CardImageAssociation.targetId,
          set:    {
            manualAssetKey: input.asset.key,
            updatedAt:      input.history.createdAt,
          },
        });

        await tx.insert(CardImageManualHistory).values(toHistoryValues(input.history));

        // Pending comparisons should preview the manual image that is displayed now.
        await tx.update(CardImageReview)
          .set({
            currentAssetKey: input.asset.key,
            updatedAt:       input.history.createdAt,
          })
          .where(and(
            eq(CardImageReview.targetId, input.targetId),
            eq(CardImageReview.status, 'pending'),
          ));

        await syncPrintImageResourcesForTargets(tx, [input.targetId], input.history.createdAt);
      });
    },

    async saveSourceRestore(input): Promise<void> {
      await executor.transaction(async tx => {
        await tx.insert(CardImageAssociation).values({
          targetId:        input.targetId,
          sourcePictureId: input.sourcePictureId,
          createdAt:       input.history.createdAt,
          updatedAt:       input.history.createdAt,
        }).onConflictDoUpdate({
          target: CardImageAssociation.targetId,
          set:    {
            manualAssetKey:  null,
            sourcePictureId: input.sourcePictureId,
            updatedAt:       input.history.createdAt,
          },
        });

        await tx.insert(CardImageManualHistory).values(toHistoryValues(input.history));

        // Restoring a source image resolves any manual comparison waiting for a decision.
        await tx.update(CardImageReview)
          .set({ status: 'superseded', updatedAt: input.history.createdAt })
          .where(and(
            eq(CardImageReview.targetId, input.targetId),
            eq(CardImageReview.status, 'pending'),
          ));

        await syncPrintImageResourcesForTargets(tx, [input.targetId], input.history.createdAt);
      });
    },

    async saveHistoryRestore(input): Promise<void> {
      await executor.transaction(async tx => {
        await tx.insert(CardImageAssociation).values({
          targetId:       input.targetId,
          manualAssetKey: input.manualAssetKey,
          createdAt:      input.history.createdAt,
          updatedAt:      input.history.createdAt,
        }).onConflictDoUpdate({
          target: CardImageAssociation.targetId,
          set:    {
            manualAssetKey: input.manualAssetKey,
            updatedAt:      input.history.createdAt,
          },
        });

        await tx.insert(CardImageManualHistory).values(toHistoryValues(input.history));

        // Historical manual restores should also be compared as the current image.
        await tx.update(CardImageReview)
          .set({
            currentAssetKey: input.manualAssetKey,
            updatedAt:       input.history.createdAt,
          })
          .where(and(
            eq(CardImageReview.targetId, input.targetId),
            eq(CardImageReview.status, 'pending'),
          ));

        await syncPrintImageResourcesForTargets(tx, [input.targetId], input.history.createdAt);
      });
    },
  };
}
