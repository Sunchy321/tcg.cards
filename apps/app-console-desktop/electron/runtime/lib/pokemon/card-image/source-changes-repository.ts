import { and, desc, eq, inArray, isNull } from 'drizzle-orm';

import type {
  Format,
  Review,
  ReviewCandidate,
  ReviewItem,
  ReviewWorkspace,
} from '@tcg-cards/model/pokemon/card-image';
import {
  AssetImage,
  CardImageAssociation,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceFile,
  CardImageTarget,
  CardLocalization,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import type { ManualHistoryWrite } from './manual';
import {
  isCardImageFileReady,
  resolvePokemonCardImageRoot,
} from './paths';
import { syncPrintImageResources } from './print-resources';
import { readCardImageDataUrl } from './source';
import type {
  AssignImageInput,
  AssociationWrite,
  ReviewUpdate,
  ReviewWrite,
  SourceAssetState,
  SourceChangeRepository,
  SourceTargetState,
} from './source-changes';

type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;

const batchSize = 500;

/** Splits large id lists into bounded query chunks. */
function chunks<T>(items: readonly T[], size = batchSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** Converts one database timestamp into its ISO string representation. */
function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Maps one persisted review row onto the shared review contract. */
function toReview(row: typeof CardImageReview.$inferSelect): Review {
  return {
    id:                       row.id,
    targetId:                 row.targetId,
    kind:                     row.kind,
    status:                   row.status,
    currentAssetKey:          row.currentAssetKey,
    currentSourcePictureId:   row.currentSourcePictureId,
    candidateSourcePictureId: row.candidateSourcePictureId,
    candidateAssetKey:        row.candidateAssetKey,
    candidates:               (row.candidates ?? []) as ReviewCandidate[],
    resolution:               row.resolution,
    resolutionDetail:         (row.resolutionDetail ?? {}) as Record<string, unknown>,
    resolvedAt:               row.resolvedAt ? toIsoString(row.resolvedAt) : null,
    createdAt:                toIsoString(row.createdAt),
    updatedAt:                toIsoString(row.updatedAt),
  };
}

/** Selection fields shared by single-target and batched target state queries. */
const targetSelection = {
  id:                         CardImageTarget.id,
  active:                     CardImageTarget.active,
  sourcePictureId:            CardImageTarget.sourcePictureId,
  slotKind:                   CardImageTarget.slotKind,
  finish:                     CardImageTarget.finish,
  printCardId:                CardImageTarget.printCardId,
  printSet:                   CardImageTarget.printSet,
  printNumber:                CardImageTarget.printNumber,
  printLang:                  CardImageTarget.printLang,
  sourceSetId:                CardImageTarget.sourceSetId,
  sourceCardId:               CardImageTarget.sourceCardId,
  sourceVariantId:            CardImageTarget.sourceVariantId,
  manualAssetKey:             CardImageAssociation.manualAssetKey,
  associationSourcePictureId: CardImageAssociation.sourcePictureId,
} as const;

/** Maps one joined target and association row onto the source-change target state. */
function toTargetState(row: {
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
}): SourceTargetState {
  return {
    id:                         row.id,
    active:                     row.active,
    sourcePictureId:            row.sourcePictureId,
    slotKind:                   row.slotKind,
    finish:                     row.finish,
    printCardId:                row.printCardId,
    printSet:                   row.printSet,
    printNumber:                row.printNumber,
    printLang:                  row.printLang,
    sourceSetId:                row.sourceSetId,
    sourceCardId:               row.sourceCardId,
    sourceVariantId:            row.sourceVariantId,
    manualAssetKey:             row.manualAssetKey,
    associationSourcePictureId: row.associationSourcePictureId,
  };
}

/** Creates a Drizzle-backed repository for source-change and review operations. */
export function createSourceChangeRepository(executor: DbExecutor): SourceChangeRepository {
  const repository: SourceChangeRepository = {
    async getTarget(targetId: string): Promise<SourceTargetState | null> {
      const [row] = await executor.select(targetSelection)
        .from(CardImageTarget)
        .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
        .where(eq(CardImageTarget.id, targetId))
        .limit(1);
      return row ? toTargetState(row) : null;
    },

    async getTargets(targetIds: readonly string[]): Promise<SourceTargetState[]> {
      if (targetIds.length === 0) {
        return [];
      }
      const targets: SourceTargetState[] = [];
      for (const batch of chunks([...new Set(targetIds)])) {
        const rows = await executor.select(targetSelection)
          .from(CardImageTarget)
          .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
          .where(inArray(CardImageTarget.id, batch));
        targets.push(...rows.map(toTargetState));
      }
      return targets;
    },

    async getSourceAssets(sourcePictureIds: readonly string[]): Promise<Map<string, SourceAssetState>> {
      const assets = new Map<string, SourceAssetState>();
      if (sourcePictureIds.length === 0) {
        return assets;
      }
      for (const batch of chunks([...new Set(sourcePictureIds)])) {
        const rows = await executor.select({
          sourcePictureId: CardImageSourceFile.sourcePictureId,
          key:             AssetImage.key,
          byteSize:        AssetImage.byteSize,
        }).from(CardImageSourceFile)
          .innerJoin(AssetImage, eq(CardImageSourceFile.assetKey, AssetImage.key))
          .where(inArray(CardImageSourceFile.sourcePictureId, batch));
        for (const row of rows) {
          assets.set(row.sourcePictureId, { key: row.key, byteSize: row.byteSize });
        }
      }
      return assets;
    },

    async getSourceAsset(sourcePictureId: string): Promise<SourceAssetState | null> {
      const assets = await repository.getSourceAssets([sourcePictureId]);
      return assets.get(sourcePictureId) ?? null;
    },

    async getReview(reviewId: string): Promise<Review | null> {
      const [row] = await executor.select().from(CardImageReview)
        .where(eq(CardImageReview.id, reviewId))
        .limit(1);
      return row ? toReview(row) : null;
    },

    async listReviews(targetId: string): Promise<Review[]> {
      const rows = await executor.select().from(CardImageReview)
        .where(eq(CardImageReview.targetId, targetId))
        .orderBy(desc(CardImageReview.createdAt), desc(CardImageReview.id));
      return rows.map(toReview);
    },

    async insertReview(write: ReviewWrite): Promise<Review> {
      const [row] = await executor.insert(CardImageReview).values({
        targetId:                 write.targetId,
        kind:                     write.kind,
        status:                   'pending',
        currentAssetKey:          write.currentAssetKey,
        currentSourcePictureId:   write.currentSourcePictureId,
        candidateSourcePictureId: write.candidateSourcePictureId,
        candidateAssetKey:        write.candidateAssetKey,
        candidates:               write.candidates,
        resolution:               null,
        resolutionDetail:         {},
        resolvedAt:               null,
        createdAt:                write.at,
        updatedAt:                write.at,
      }).returning();
      return toReview(row!);
    },

    async updateReview(reviewId: string, update: ReviewUpdate): Promise<Review> {
      const values: Partial<typeof CardImageReview.$inferInsert> = {
        updatedAt: update.updatedAt,
      };
      if (update.currentAssetKey !== undefined) {
        values.currentAssetKey = update.currentAssetKey;
      }
      if (update.currentSourcePictureId !== undefined) {
        values.currentSourcePictureId = update.currentSourcePictureId;
      }
      if (update.candidateAssetKey !== undefined) {
        values.candidateAssetKey = update.candidateAssetKey;
      }
      if (update.candidates !== undefined) {
        values.candidates = update.candidates;
      }
      if (update.status !== undefined) {
        values.status = update.status;
      }
      if (update.resolution !== undefined) {
        values.resolution = update.resolution;
      }
      if (update.resolutionDetail !== undefined) {
        values.resolutionDetail = update.resolutionDetail;
      }
      if (update.resolvedAt !== undefined) {
        values.resolvedAt = update.resolvedAt;
      }
      const [row] = await executor.update(CardImageReview)
        .set(values)
        .where(eq(CardImageReview.id, reviewId))
        .returning();
      if (!row) {
        throw new Error('Card image review row was not found.');
      }
      return toReview(row);
    },

    async supersedePendingReviews(targetIds: readonly string[], at: Date): Promise<void> {
      for (const batch of chunks([...new Set(targetIds)])) {
        await executor.update(CardImageReview)
          .set({ status: 'superseded', updatedAt: at })
          .where(and(
            inArray(CardImageReview.targetId, batch),
            eq(CardImageReview.status, 'pending'),
          ));
      }
    },

    async setAssociationSource(targetId: string, sourcePictureId: string, at: Date): Promise<void> {
      await executor.insert(CardImageAssociation).values({
        targetId,
        sourcePictureId,
        createdAt: at,
        updatedAt: at,
      }).onConflictDoUpdate({
        target: CardImageAssociation.targetId,
        set:    {
          sourcePictureId,
          updatedAt: at,
        },
      });
    },

    async setAssociationManualSource(input: AssociationWrite): Promise<void> {
      await executor.insert(CardImageAssociation).values({
        targetId:        input.targetId,
        manualAssetKey:  input.manualAssetKey,
        sourcePictureId: input.sourcePictureId,
        createdAt:       input.at,
        updatedAt:       input.at,
      }).onConflictDoUpdate({
        target: CardImageAssociation.targetId,
        set:    {
          manualAssetKey:  input.manualAssetKey,
          sourcePictureId: input.sourcePictureId,
          updatedAt:       input.at,
        },
      });
    },

    async insertManualHistory(write: ManualHistoryWrite): Promise<void> {
      await executor.insert(CardImageManualHistory).values({
        targetId:                write.targetId,
        action:                  write.action,
        printCardId:             write.printCardId,
        printSet:                write.printSet,
        printNumber:             write.printNumber,
        printLang:               write.printLang as typeof CardImageManualHistory.$inferInsert.printLang,
        sourceSetId:             write.sourceSetId,
        sourceCardId:            write.sourceCardId,
        sourceVariantId:         write.sourceVariantId,
        previousAssetKey:        write.previousAssetKey,
        previousManualAssetKey:  write.previousManualAssetKey,
        previousSourcePictureId: write.previousSourcePictureId,
        assetKey:                write.assetKey,
        sourcePictureId:         write.sourcePictureId,
        createdAt:               write.createdAt,
      });
    },

    async assignImageToTarget(input: AssignImageInput): Promise<void> {
      if (input.manualAssetKey != null || input.sourcePictureId != null) {
        await executor.insert(CardImageAssociation).values({
          targetId:        input.toTargetId,
          manualAssetKey:  input.manualAssetKey,
          sourcePictureId: input.sourcePictureId,
          createdAt:       input.at,
          updatedAt:       input.at,
        }).onConflictDoUpdate({
          target: CardImageAssociation.targetId,
          set:    {
            manualAssetKey:  input.manualAssetKey,
            sourcePictureId: input.sourcePictureId,
            updatedAt:       input.at,
          },
        });
      }

      // Manual history follows the chosen target while keeping its original
      // action snapshots so restore remains available after reassignment.
      await executor.update(CardImageManualHistory)
        .set({ targetId: input.toTargetId })
        .where(eq(CardImageManualHistory.targetId, input.fromTargetId));
      await executor.delete(CardImageAssociation)
        .where(eq(CardImageAssociation.targetId, input.fromTargetId));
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
          updatedAt:       input.at,
        })
        .where(eq(CardImageTarget.id, input.fromTargetId));

      const pendingReviews = await executor.select({
        id:         CardImageReview.id,
        targetId:   CardImageReview.targetId,
        kind:       CardImageReview.kind,
        candidates: CardImageReview.candidates,
      }).from(CardImageReview)
        .where(eq(CardImageReview.status, 'pending'));
      for (const row of pendingReviews) {
        if (row.id === input.reviewId) continue;
        const candidates = (row.candidates ?? []) as ReviewCandidate[];
        const onOldTarget = row.targetId === input.fromTargetId;
        const competingCandidate = row.kind === 'association_ambiguous'
          && candidates.some(candidate => candidate.targetId === input.toTargetId);
        if (!onOldTarget && !competingCandidate) continue;
        await executor.update(CardImageReview)
          .set({ status: 'superseded', updatedAt: input.at })
          .where(eq(CardImageReview.id, row.id));
      }

      // Pending comparison previews on the chosen target must show its new image.
      if (input.manualAssetKey != null) {
        await executor.update(CardImageReview)
          .set({ currentAssetKey: input.manualAssetKey, updatedAt: input.at })
          .where(and(
            eq(CardImageReview.targetId, input.toTargetId),
            eq(CardImageReview.status, 'pending'),
          ));
      }
    },

    async syncPrintImages(locators, at): Promise<void> {
      await syncPrintImageResources(executor, locators, at);
    },
  };
  return repository;
}

/** Loads pending card-image reviews with target labels and local preview data URLs. */
export async function readCardImageReviews(executor: LocalDb): Promise<ReviewWorkspace> {
  const imageRoot = resolvePokemonCardImageRoot();
  const rows = await executor.select({
    id:                       CardImageReview.id,
    targetId:                 CardImageReview.targetId,
    kind:                     CardImageReview.kind,
    status:                   CardImageReview.status,
    currentAssetKey:          CardImageReview.currentAssetKey,
    currentSourcePictureId:   CardImageReview.currentSourcePictureId,
    candidateSourcePictureId: CardImageReview.candidateSourcePictureId,
    candidateAssetKey:        CardImageReview.candidateAssetKey,
    candidates:               CardImageReview.candidates,
    resolution:               CardImageReview.resolution,
    resolutionDetail:         CardImageReview.resolutionDetail,
    resolvedAt:               CardImageReview.resolvedAt,
    createdAt:                CardImageReview.createdAt,
    updatedAt:                CardImageReview.updatedAt,
    printCardId:              CardImageTarget.printCardId,
    printSet:                 CardImageTarget.printSet,
    printNumber:              CardImageTarget.printNumber,
    printLang:                CardImageTarget.printLang,
    slotKind:                 CardImageTarget.slotKind,
    finish:                   CardImageTarget.finish,
  }).from(CardImageReview)
    .innerJoin(CardImageTarget, eq(CardImageReview.targetId, CardImageTarget.id))
    .where(eq(CardImageReview.status, 'pending'))
    .orderBy(desc(CardImageReview.createdAt), desc(CardImageReview.id));

  const cardIds = [...new Set(rows
    .map(row => row.printCardId)
    .filter((cardId): cardId is string => cardId != null))];
  const names = new Map<string, string>();
  for (const batch of chunks(cardIds)) {
    const nameRows = await executor.select({
      cardId: CardLocalization.cardId,
      locale: CardLocalization.locale,
      name:   CardLocalization.name,
    }).from(CardLocalization)
      .where(and(
        inArray(CardLocalization.cardId, batch),
        isNull(CardLocalization.deletedAt),
      ));
    for (const row of nameRows) {
      names.set(`${row.cardId}\u0000${row.locale}`, row.name);
    }
  }

  // A candidate downloaded for another target may already be locally ready even
  // when this review row has not observed that download yet.
  const sourceIds = [...new Set(rows.flatMap(row => [
    row.currentSourcePictureId,
    row.candidateSourcePictureId,
  ]).filter((sourceId): sourceId is string => sourceId != null))];
  const sourceAssetBySource = new Map<string, string>();
  for (const batch of chunks(sourceIds)) {
    const sourceRows = await executor.select({
      sourcePictureId: CardImageSourceFile.sourcePictureId,
      assetKey:        CardImageSourceFile.assetKey,
    }).from(CardImageSourceFile)
      .where(inArray(CardImageSourceFile.sourcePictureId, batch));
    for (const row of sourceRows) {
      sourceAssetBySource.set(row.sourcePictureId, row.assetKey);
    }
  }
  const entries = rows.map(row => ({
    row,
    currentAssetKey: row.currentAssetKey
      ?? (row.currentSourcePictureId != null
        ? sourceAssetBySource.get(row.currentSourcePictureId) ?? null
        : null),
    candidateAssetKey: row.candidateAssetKey
      ?? (row.candidateSourcePictureId != null
        ? sourceAssetBySource.get(row.candidateSourcePictureId) ?? null
        : null),
  }));

  const assetKeys = [...new Set(entries.flatMap(entry => [
    entry.currentAssetKey,
    entry.candidateAssetKey,
  ]).filter((key): key is string => key != null))];
  const assets = new Map<string, { format: string, byteSize: number }>();
  for (const batch of chunks(assetKeys)) {
    const assetRows = await executor.select({
      key:      AssetImage.key,
      format:   AssetImage.format,
      byteSize: AssetImage.byteSize,
    }).from(AssetImage)
      .where(inArray(AssetImage.key, batch));
    for (const row of assetRows) {
      assets.set(row.key, { format: row.format, byteSize: row.byteSize });
    }
  }

  /** Resolves one review image key into readiness and an inline preview when present. */
  async function loadPreview(key: string | null): Promise<{ ready: boolean, dataUrl: string | null }> {
    if (!imageRoot || !key) {
      return { ready: false, dataUrl: null };
    }
    const asset = assets.get(key);
    if (!asset || !await isCardImageFileReady(imageRoot, key, asset.byteSize)) {
      return { ready: false, dataUrl: null };
    }
    const dataUrl = await readCardImageDataUrl(imageRoot, key, asset.format as Format);
    return { ready: dataUrl != null, dataUrl };
  }

  const reviews: ReviewItem[] = [];
  for (const entry of entries) {
    const { row, currentAssetKey, candidateAssetKey } = entry;
    const current = await loadPreview(currentAssetKey);
    const candidate = await loadPreview(candidateAssetKey);
    const printLang = row.printLang ?? null;
    const cardName = row.printCardId != null && printLang != null
      ? names.get(`${row.printCardId}\u0000${printLang}`) ?? null
      : null;
    reviews.push({
      id:                       row.id,
      targetId:                 row.targetId,
      kind:                     row.kind,
      status:                   row.status,
      currentAssetKey,
      currentSourcePictureId:   row.currentSourcePictureId,
      candidateSourcePictureId: row.candidateSourcePictureId,
      candidateAssetKey,
      candidates:               (row.candidates ?? []) as ReviewCandidate[],
      resolution:               row.resolution,
      resolutionDetail:         (row.resolutionDetail ?? {}) as Record<string, unknown>,
      resolvedAt:               row.resolvedAt ? toIsoString(row.resolvedAt) : null,
      createdAt:                toIsoString(row.createdAt),
      updatedAt:                toIsoString(row.updatedAt),
      cardName,
      slotKind:                 row.slotKind,
      finish:                   row.finish,
      printCardId:              row.printCardId,
      printSet:                 row.printSet,
      printNumber:              row.printNumber,
      printLang,
      currentReady:             current.ready,
      candidateReady:           candidate.ready,
      currentPreviewDataUrl:    current.dataUrl,
      candidatePreviewDataUrl:  candidate.dataUrl,
    });
  }

  return {
    imageRootConfigured: imageRoot != null,
    reviews,
  };
}
