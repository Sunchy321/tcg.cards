import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type {
  DownloadDiskStatus,
  DownloadOptions,
  DownloadPreflight,
  DownloadScope,
  DownloadSettings,
  DownloadSettingsUpdate,
  SlotKind,
} from '@tcg-cards/model/pokemon/card-image';
import { locale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  AssetImage,
  CardCorpusCard,
  CardCorpusSet,
  CardImageAssociation,
  CardImageDownloadItem,
  CardImageDownloadSettings,
  CardImageSourceFile,
  CardImageSourceVariant,
  CardImageTarget,
  Print as PokemonPrint,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import {
  buildDownloadPlan,
  matchesCoverageFilters,
  matchesDownloadScopeFilters,
  normalizeDownloadScope,
  type DownloadPlan,
  type DownloadTargetRecord,
  type NormalizedDownloadScope,
} from './download-plan';
import { readAvailableBytes } from './disk';
import type {
  DownloadItemPersistence,
  DownloadItemState,
} from './download-runner';
import { isCardImageFileReady, resolvePokemonCardImageRoot } from './paths';
import {
  buildDownloadDiskStatus,
  defaultDownloadSettings,
  isDownloadSpaceSufficient,
  resolveDownloadSettings,
} from './settings';
import { printSlotKey, readCardCorpusPictureTemplate } from './workspace';

/** Chunk size keeping bulk parameter lists and insert batches bounded. */
const queryChunkSize = 4000;
const insertChunkSize = 500;
const statBatchSize = 128;

/** One target row before source-file readiness and failure facts are attached. */
interface RawDownloadTarget {
  targetId:                   string;
  slotKind:                   SlotKind;
  finish:                     string | null;
  language:                   string | null;
  setId:                      string;
  releaseDate:                string | null;
  printKey:                   string | null;
  sourcePictureId:            string | null;
  associationSourcePictureId: string | null;
}

/** Splits one list into bounded chunks preserving order. */
function chunks<T>(items: readonly T[], size = queryChunkSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** Maps a raw CardCorpus language code onto the canonical locale used by filters. */
function sourceLanguageLocale(language: string | null): string | null {
  switch (language) {
  case 'en': return 'en';
  case 'ja': return 'ja';
  case 'zh-Hans': return 'zhs';
  case 'zh-Hant': return 'zht';
  case 'ko': return 'ko';
  case 'th': return 'th';
  case 'id': return 'id';
  case 'fr': return 'fr';
  case 'de': return 'de';
  case 'it': return 'it';
  case 'es': return 'es';
  case 'es-419': return 'mx';
  case 'pt': return 'pt';
  case 'nl': return 'nl';
  case 'ru': return 'ru';
  case 'pl': return 'pl';
  default: return null;
  }
}

/** Normalizes partial source release dates to their first possible calendar day. */
function normalizeReleaseDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (/^\d{4}$/.test(value)) return `${value}-01-01`;
  if (/^\d{4}-\d{2}$/.test(value)) return `${value}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return null;
}

/** Loads active projected targets attached to valid, non-deleted Print rows. */
async function loadProjectedTargets(executor: LocalDb): Promise<RawDownloadTarget[]> {
  const rows = await executor.select({
    targetId:                   CardImageTarget.id,
    slotKind:                   CardImageTarget.slotKind,
    finish:                     CardImageTarget.finish,
    printCardId:                CardImageTarget.printCardId,
    printSet:                   CardImageTarget.printSet,
    printNumber:                CardImageTarget.printNumber,
    printLang:                  CardImageTarget.printLang,
    language:                   PokemonPrint.lang,
    setId:                      PokemonPrint.set,
    releaseDate:                PokemonPrint.releaseDate,
    sourcePictureId:            CardImageTarget.sourcePictureId,
    associationSourcePictureId: CardImageAssociation.sourcePictureId,
  }).from(CardImageTarget)
    .innerJoin(PokemonPrint, and(
      eq(PokemonPrint.cardId, CardImageTarget.printCardId),
      eq(PokemonPrint.set, CardImageTarget.printSet),
      eq(PokemonPrint.number, CardImageTarget.printNumber),
      eq(PokemonPrint.lang, CardImageTarget.printLang),
    ))
    .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
    .where(and(
      eq(CardImageTarget.active, true),
      isNull(PokemonPrint.deletedAt),
    ));

  return rows.map(row => ({
    targetId:    row.targetId,
    slotKind:    row.slotKind,
    finish:      row.finish,
    language:    row.language,
    setId:       row.setId,
    releaseDate: normalizeReleaseDate(row.releaseDate),
    printKey:    printSlotKey(
      row.printCardId,
      row.printSet,
      row.printNumber,
      row.printLang,
    ),
    sourcePictureId:            row.sourcePictureId,
    associationSourcePictureId: row.associationSourcePictureId,
  }));
}

/** Loads active unprojected source targets with variant language and card release date. */
async function loadUnprojectedTargets(executor: LocalDb): Promise<RawDownloadTarget[]> {
  const rows = await executor.select({
    targetId:                   CardImageTarget.id,
    slotKind:                   CardImageTarget.slotKind,
    finish:                     CardImageTarget.finish,
    sourceLanguage:             CardImageSourceVariant.language,
    setId:                      CardImageTarget.sourceSetId,
    releaseDate:                sql<string | null>`${CardCorpusCard.data}->'released'->>'date'`,
    sourcePictureId:            CardImageTarget.sourcePictureId,
    associationSourcePictureId: CardImageAssociation.sourcePictureId,
  }).from(CardImageTarget)
    .leftJoin(CardImageSourceVariant, and(
      eq(CardImageSourceVariant.sourceSetId, CardImageTarget.sourceSetId),
      eq(CardImageSourceVariant.sourceCardId, CardImageTarget.sourceCardId),
      eq(CardImageSourceVariant.variantId, CardImageTarget.sourceVariantId),
    ))
    .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
    .leftJoin(CardCorpusCard, and(
      eq(CardCorpusCard.setId, CardImageTarget.sourceSetId),
      eq(CardCorpusCard.cardId, CardImageTarget.sourceCardId),
    ))
    .where(and(
      eq(CardImageTarget.active, true),
      eq(CardImageTarget.slotKind, 'source'),
    ));

  return rows.map(row => ({
    targetId:                   row.targetId,
    slotKind:                   row.slotKind,
    finish:                     row.finish,
    language:                   sourceLanguageLocale(row.sourceLanguage),
    setId:                      row.setId,
    releaseDate:                normalizeReleaseDate(row.releaseDate),
    printKey:                   null,
    sourcePictureId:            row.sourcePictureId,
    associationSourcePictureId: row.associationSourcePictureId,
  }));
}

/** Loads source-file mappings and asset sizes for the requested picture ids. */
async function loadSourceMappings(
  executor: LocalDb,
  sourceIds: readonly string[],
): Promise<Map<string, { assetKey: string, byteSize: number }>> {
  const mappings = new Map<string, { assetKey: string, byteSize: number }>();
  for (const chunk of chunks(sourceIds)) {
    if (chunk.length === 0) continue;
    const rows = await executor.select({
      sourcePictureId: CardImageSourceFile.sourcePictureId,
      assetKey:        CardImageSourceFile.assetKey,
      byteSize:        AssetImage.byteSize,
    }).from(CardImageSourceFile)
      .innerJoin(AssetImage, eq(CardImageSourceFile.assetKey, AssetImage.key))
      .where(inArray(CardImageSourceFile.sourcePictureId, chunk));
    for (const row of rows) {
      mappings.set(row.sourcePictureId, { assetKey: row.assetKey, byteSize: row.byteSize });
    }
  }
  return mappings;
}

/** Loads source-picture ids whose most recent download item failed. */
async function loadFailedSourceIds(
  executor: LocalDb,
  sourceIds: readonly string[],
): Promise<Set<string>> {
  const failed = new Set<string>();
  for (const chunk of chunks(sourceIds)) {
    if (chunk.length === 0) continue;
    const rows = await executor.selectDistinctOn([CardImageDownloadItem.sourcePictureId], {
      sourcePictureId: CardImageDownloadItem.sourcePictureId,
      status:          CardImageDownloadItem.status,
    }).from(CardImageDownloadItem)
      .where(inArray(CardImageDownloadItem.sourcePictureId, chunk))
      .orderBy(
        CardImageDownloadItem.sourcePictureId,
        desc(CardImageDownloadItem.updatedAt),
        desc(CardImageDownloadItem.createdAt),
      );
    for (const row of rows) {
      if (row.status === 'failed') failed.add(row.sourcePictureId);
    }
  }
  return failed;
}

/** Checks content-addressed files for mapped source ids with bounded filesystem concurrency. */
async function collectReadySourceIds(
  imageRoot: string | null,
  mappings: ReadonlyMap<string, { assetKey: string, byteSize: number }>,
): Promise<Set<string>> {
  const ready = new Set<string>();
  if (!imageRoot) return ready;

  const entries = [...mappings.entries()];
  for (let index = 0; index < entries.length; index += statBatchSize) {
    const batch = entries.slice(index, index + statBatchSize);
    const checks = await Promise.all(batch.map(async ([sourcePictureId, mapping]) => ({
      sourcePictureId,
      ready: await isCardImageFileReady(imageRoot, mapping.assetKey, mapping.byteSize),
    })));
    for (const check of checks) {
      if (check.ready) ready.add(check.sourcePictureId);
    }
  }
  return ready;
}

/** Computes the average 4 KiB-block file size of locally stored Pokémon card images. */
async function readAverageAssetBytes(executor: LocalDb): Promise<number> {
  const [row] = await executor.select({
    count:   sql<number>`count(*)::int`,
    average: sql<number>`coalesce(avg(ceil(${AssetImage.byteSize}::double precision / 4096.0) * 4096), 0)::double precision`,
  }).from(AssetImage);
  if (!row || row.count <= 0 || !(row.average > 0)) return 0;
  return row.average;
}

/** Builds the preview, coverage and unique-source plan for one normalized download scope. */
export async function readCardImageDownloadPlan(
  executor: LocalDb,
  scope: NormalizedDownloadScope,
): Promise<DownloadPlan> {
  const imageRoot = resolvePokemonCardImageRoot();
  const [projected, unprojected] = await Promise.all([
    loadProjectedTargets(executor),
    scope.includeUnprojected ? loadUnprojectedTargets(executor) : Promise.resolve([]),
  ]);
  const rawTargets = [...projected, ...unprojected];

  // Coverage ignores slot and status filters, so readiness is resolved for
  // every target in the language/set/date scope instead of only selected items.
  const coverageTargets = rawTargets.filter(target => matchesCoverageFilters(target, scope));
  const coverageSourceIds = new Set<string>();
  for (const target of coverageTargets) {
    if (target.sourcePictureId != null) {
      coverageSourceIds.add(target.sourcePictureId);
    }
    if (target.associationSourcePictureId != null) {
      coverageSourceIds.add(target.associationSourcePictureId);
    }
  }

  const sourceIds = [...coverageSourceIds];
  const [mappings, averageBytes] = await Promise.all([
    loadSourceMappings(executor, sourceIds),
    coverageTargets.length > 0 ? readAverageAssetBytes(executor) : Promise.resolve(0),
  ]);
  const readySourceIds = await collectReadySourceIds(imageRoot, mappings);

  const sourceReadiness = (sourceId: string | null): boolean => (
    sourceId != null && readySourceIds.has(sourceId)
  );
  const sourceAssetKey = (sourceId: string | null): string | null => (
    sourceId == null ? null : mappings.get(sourceId)?.assetKey ?? null
  );

  const targetsWithReadiness = rawTargets.map(target => ({
    ...target,
    sourceReady:     sourceReadiness(target.sourcePictureId),
    displayReady:    sourceReadiness(target.associationSourcePictureId),
    displayAssetKey: sourceAssetKey(target.associationSourcePictureId),
    downloadFailed:  false,
  }));
  const failedCandidateIds = [...new Set(targetsWithReadiness
    .filter(target => (
      !target.sourceReady
      && target.sourcePictureId != null
      && matchesDownloadScopeFilters(target, scope)
    ))
    .map(target => target.sourcePictureId)
    .filter((sourceId): sourceId is string => sourceId != null))];
  const failedSourceIds = await loadFailedSourceIds(executor, failedCandidateIds);

  const targets: DownloadTargetRecord[] = targetsWithReadiness.map(target => ({
    targetId:                   target.targetId,
    slotKind:                   target.slotKind,
    finish:                     target.finish,
    language:                   target.language,
    setId:                      target.setId,
    releaseDate:                target.releaseDate,
    printKey:                   target.printKey,
    sourcePictureId:            target.sourcePictureId,
    associationSourcePictureId: target.associationSourcePictureId,
    sourceReady:                target.sourceReady,
    displayReady:               target.displayReady,
    displayAssetKey:            target.displayAssetKey,
    downloadFailed:             target.sourcePictureId != null && failedSourceIds.has(target.sourcePictureId),
  }));
  return buildDownloadPlan(targets, scope, averageBytes);
}

/** Loads persisted download settings or returns the built-in defaults. */
export async function readCardImageDownloadSettings(executor: LocalDb): Promise<DownloadSettings> {
  const [row] = await executor.select({
    concurrency:  CardImageDownloadSettings.concurrency,
    reserveBytes: CardImageDownloadSettings.reserveBytes,
    timeoutMs:    CardImageDownloadSettings.timeoutMs,
    maxRetries:   CardImageDownloadSettings.maxRetries,
  }).from(CardImageDownloadSettings)
    .where(eq(CardImageDownloadSettings.id, 'global'))
    .limit(1);
  return resolveDownloadSettings(row);
}

/** Saves concurrency and reserve preferences while keeping fixed request limits intact. */
export async function updateCardImageDownloadSettings(
  executor: LocalDb,
  input: DownloadSettingsUpdate,
): Promise<DownloadSettings> {
  const now = new Date();
  await executor.insert(CardImageDownloadSettings).values({
    id:           'global',
    concurrency:  input.concurrency,
    reserveBytes: input.reserveBytes,
    timeoutMs:    defaultDownloadSettings.timeoutMs,
    maxRetries:   defaultDownloadSettings.maxRetries,
    createdAt:    now,
    updatedAt:    now,
  }).onConflictDoUpdate({
    target: CardImageDownloadSettings.id,
    set:    {
      concurrency:  input.concurrency,
      reserveBytes: input.reserveBytes,
      updatedAt:    now,
    },
  });
  return await readCardImageDownloadSettings(executor);
}

/** Reads free space for the configured card image volume against the saved reserve. */
export async function readCardImageDownloadDiskStatus(executor: LocalDb): Promise<DownloadDiskStatus> {
  const settings = await readCardImageDownloadSettings(executor);
  const imageRoot = resolvePokemonCardImageRoot();
  const availableBytes = imageRoot ? await readAvailableBytes(imageRoot) : null;
  return buildDownloadDiskStatus(availableBytes, settings.reserveBytes);
}

/** Computes preflight counts and target-volume space sufficiency for one scope. */
export async function previewCardImageDownload(
  executor: LocalDb,
  scope: DownloadScope,
): Promise<DownloadPreflight> {
  const [plan, settings] = await Promise.all([
    readCardImageDownloadPlan(executor, normalizeDownloadScope(scope)),
    readCardImageDownloadSettings(executor),
  ]);
  const imageRoot = resolvePokemonCardImageRoot();
  const availableBytes = imageRoot ? await readAvailableBytes(imageRoot) : null;
  return {
    preview:    plan.preview,
    coverage:   plan.coverage,
    disk:       buildDownloadDiskStatus(availableBytes, settings.reserveBytes),
    sufficient: isDownloadSpaceSufficient(availableBytes, settings.reserveBytes, plan.preview.estimatedBytes),
  };
}

/** Reads filter options and configured download prerequisites for the desktop page. */
export async function readCardImageDownloadOptions(executor: LocalDb): Promise<DownloadOptions> {
  const imageRoot = resolvePokemonCardImageRoot();
  const template = await readCardCorpusPictureTemplate(executor).catch(() => null);
  const sets = await executor.select({
    setId: CardCorpusSet.setId,
    name:  CardCorpusSet.name,
  }).from(CardCorpusSet)
    .orderBy(CardCorpusSet.name, CardCorpusSet.setId);

  return {
    imageRootConfigured:     imageRoot != null,
    sourceTemplateAvailable: template != null,
    languages:               [...locale.options],
    sets,
  };
}

/** Creates Drizzle-backed item and association persistence for one download task run. */
export function createDownloadItemPersistence(
  executor: LocalDb,
  taskRunId: string,
): DownloadItemPersistence {
  return {
    async createItems(sourceIds: readonly string[], at: Date): Promise<void> {
      for (const batch of chunks(sourceIds, insertChunkSize)) {
        if (batch.length === 0) continue;
        await executor.insert(CardImageDownloadItem).values(batch.map(sourcePictureId => ({
          taskRunId,
          sourcePictureId,
          status:    'pending' as const,
          attempts:  0,
          createdAt: at,
          updatedAt: at,
        }))).onConflictDoNothing();
      }
    },

    async listItemStates(): Promise<Map<string, DownloadItemState>> {
      const rows = await executor.select({
        sourcePictureId: CardImageDownloadItem.sourcePictureId,
        status:          CardImageDownloadItem.status,
        attempts:        CardImageDownloadItem.attempts,
      }).from(CardImageDownloadItem)
        .where(eq(CardImageDownloadItem.taskRunId, taskRunId));
      return new Map(rows.map(row => [row.sourcePictureId, {
        status:   row.status,
        attempts: row.attempts,
      }]));
    },

    async completeItem(sourceId: string, attempts: number, completedAt: Date): Promise<void> {
      await executor.update(CardImageDownloadItem).set({
        status:       'completed',
        attempts,
        errorCode:    null,
        errorMessage: null,
        completedAt,
        updatedAt:    completedAt,
      }).where(and(
        eq(CardImageDownloadItem.taskRunId, taskRunId),
        eq(CardImageDownloadItem.sourcePictureId, sourceId),
      ));
    },

    async failItem(
      sourceId: string,
      attempts: number,
      errorCode: string,
      errorMessage: string,
      at: Date,
    ): Promise<void> {
      await executor.update(CardImageDownloadItem).set({
        status:      'failed',
        attempts,
        errorCode,
        errorMessage,
        completedAt: null,
        updatedAt:   at,
      }).where(and(
        eq(CardImageDownloadItem.taskRunId, taskRunId),
        eq(CardImageDownloadItem.sourcePictureId, sourceId),
      ));
    },

    async bindTargets(sourceId: string, targetIds: readonly string[], now: Date): Promise<number> {
      if (targetIds.length === 0) return 0;

      return await executor.transaction(async tx => {
        let updated = 0;
        for (const chunk of chunks(targetIds, insertChunkSize)) {
          const currentTargets = await tx.select({ id: CardImageTarget.id })
            .from(CardImageTarget)
            .where(and(
              inArray(CardImageTarget.id, chunk),
              eq(CardImageTarget.active, true),
              eq(CardImageTarget.sourcePictureId, sourceId),
            ));
          if (currentTargets.length === 0) continue;

          const currentIds = currentTargets.map(target => target.id);
          const associations = await tx.select({
            targetId:        CardImageAssociation.targetId,
            manualAssetKey:  CardImageAssociation.manualAssetKey,
            sourcePictureId: CardImageAssociation.sourcePictureId,
          }).from(CardImageAssociation)
            .where(inArray(CardImageAssociation.targetId, currentIds));
          const associationByTarget = new Map(associations.map(row => [row.targetId, row]));

          const toUpdate: string[] = [];
          const toInsert: { targetId: string, sourcePictureId: string, createdAt: Date, updatedAt: Date }[] = [];
          for (const targetId of currentIds) {
            const association = associationByTarget.get(targetId);
            if (association?.manualAssetKey) continue;
            if (!association) {
              toInsert.push({ targetId, sourcePictureId: sourceId, createdAt: now, updatedAt: now });
            } else if (association.sourcePictureId !== sourceId) {
              toUpdate.push(targetId);
            }
          }

          if (toUpdate.length > 0) {
            const updatedRows = await tx.update(CardImageAssociation)
              .set({ sourcePictureId: sourceId, updatedAt: now })
              .where(and(
                inArray(CardImageAssociation.targetId, toUpdate),
                isNull(CardImageAssociation.manualAssetKey),
              ))
              .returning({ targetId: CardImageAssociation.targetId });
            updated += updatedRows.length;
          }
          if (toInsert.length > 0) {
            const insertedRows = await tx.insert(CardImageAssociation).values(toInsert)
              .onConflictDoNothing()
              .returning({ targetId: CardImageAssociation.targetId });
            updated += insertedRows.length;
          }
        }
        return updated;
      });
    },
  };
}
