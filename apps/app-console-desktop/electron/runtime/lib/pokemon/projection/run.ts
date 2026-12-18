import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  Card,
  CardLocalization,
  CardIdentityAllocation,
  CardProjectionRun,
  CardSourceMapping,
  CardCorpusCard,
  CardCorpusCounterpart,
  CardCorpusMoved,
  CardCorpusPaintingMember,
  CardCorpusPlay,
  CardCorpusPlayMember,
  CardCorpusText,
} from '@tcg-cards/db/schema/local/pokemon';
import type { LocalDb } from '../../hearthstone/hsdata-local-db';
import { canonicalJson } from '../cardcorpus/canonical';
import type {
  PokemonProjectionCounts,
  PokemonProjectionHistoryTask,
  PokemonProjectionResult,
} from '@tcg-cards/model/pokemon/projection';

import {
  computeProjection,
  type DesiredCard,
  type DesiredCardLocalization,
  type ProjectionComputation,
  type ProjectionExistingIdentity,
  type ProjectionExistingMapping,
  type ProjectionSourceCard,
  type ProjectionSourceCounterpart,
  type ProjectionSourceMoved,
  type ProjectionSourcePaintingMember,
  type ProjectionSourcePlay,
  type ProjectionSourcePlayMember,
  type ProjectionSourceTextRow,
} from './project';

/** Drizzle transaction or database shape shared by projection reads and writes. */
type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;

/** Inputs required to execute one Pokémon projection task. */
export interface PokemonProjectionRunOptions {
  db:          LocalDb;
  taskRunId:   string;
  dryRun:      boolean;
  onProgress?: (update: { done: number, total: number }) => Promise<void> | void;
}

const batchSize = 500;
const progressTotal = 3;

/** Splits rows into bounded insert batches. */
function batches<T>(rows: readonly T[], size = batchSize): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    result.push(rows.slice(index, index + size));
  }
  return result;
}

/** Reads all current source rows needed by the minimal Card projection. */
async function loadSourceRows(executor: DbExecutor): Promise<{
  cards:           ProjectionSourceCard[];
  texts:           ProjectionSourceTextRow[];
  plays:           ProjectionSourcePlay[];
  playMembers:     ProjectionSourcePlayMember[];
  paintingMembers: ProjectionSourcePaintingMember[];
  counterparts:    ProjectionSourceCounterpart[];
  moved:           ProjectionSourceMoved[];
}> {
  const [cards, texts, plays, playMembers, paintingMembers, counterparts, moved] = await Promise.all([
    executor.select({
      setId:       CardCorpusCard.setId,
      cardId:      CardCorpusCard.cardId,
      language:    CardCorpusCard.language,
      name:        CardCorpusCard.name,
      englishName: CardCorpusCard.englishName,
      cardType:    CardCorpusCard.cardType,
      data:        CardCorpusCard.data,
    }).from(CardCorpusCard),
    executor.select({
      setId:  CardCorpusText.setId,
      cardId: CardCorpusText.cardId,
      data:   CardCorpusText.data,
    }).from(CardCorpusText),
    executor.select({
      playId: CardCorpusPlay.playId,
      name:   CardCorpusPlay.name,
    }).from(CardCorpusPlay),
    executor.select({
      playId: CardCorpusPlayMember.playId,
      setId:  CardCorpusPlayMember.setId,
      cardId: CardCorpusPlayMember.cardId,
      basis:  CardCorpusPlayMember.basis,
    }).from(CardCorpusPlayMember),
    executor.select({
      paintingId: CardCorpusPaintingMember.paintingId,
      groupIndex: CardCorpusPaintingMember.groupIndex,
      setId:      CardCorpusPaintingMember.setId,
      cardId:     CardCorpusPaintingMember.cardId,
    }).from(CardCorpusPaintingMember),
    executor.select({
      setId:        CardCorpusCounterpart.setId,
      cardId:       CardCorpusCounterpart.cardId,
      targetSetId:  CardCorpusCounterpart.targetSetId,
      targetCardId: CardCorpusCounterpart.targetCardId,
    }).from(CardCorpusCounterpart),
    executor.select({
      kind:            CardCorpusMoved.kind,
      setId:           CardCorpusMoved.setId,
      cardId:          CardCorpusMoved.cardId,
      addressId:       CardCorpusMoved.addressId,
      declaration:     CardCorpusMoved.declaration,
      targetKind:      CardCorpusMoved.targetKind,
      targetSetId:     CardCorpusMoved.targetSetId,
      targetCardId:    CardCorpusMoved.targetCardId,
      targetAddressId: CardCorpusMoved.targetAddressId,
      targets:         CardCorpusMoved.targets,
    }).from(CardCorpusMoved),
  ]);
  return { cards, texts, plays, playMembers, paintingMembers, counterparts, moved };
}

/** Reads persisted source mappings and first-allocation identities. */
async function loadProjectionState(executor: DbExecutor): Promise<{
  mappings:   ProjectionExistingMapping[];
  identities: ProjectionExistingIdentity[];
}> {
  const [mappings, identities] = await Promise.all([
    executor.select({
      sourceSetId:  CardSourceMapping.sourceSetId,
      sourceCardId: CardSourceMapping.sourceCardId,
      cardId:       CardSourceMapping.cardId,
      active:       CardSourceMapping.active,
    }).from(CardSourceMapping),
    executor.select({
      cardId:               CardIdentityAllocation.cardId,
      slug:                 CardIdentityAllocation.slug,
      kind:                 CardIdentityAllocation.kind,
      hashInput:            CardIdentityAllocation.hashInput,
      representativeSetId:  CardIdentityAllocation.representativeSetId,
      representativeCardId: CardIdentityAllocation.representativeCardId,
      sourceKeys:           CardIdentityAllocation.sourceKeys,
    }).from(CardIdentityAllocation),
  ]);
  return { mappings, identities };
}

/** Reads all current domain rows, including soft-deleted ones needed for restoration. */
async function loadDomainRows(executor: DbExecutor): Promise<{
  cards:         Array<typeof Card.$inferSelect>;
  localizations: Array<typeof CardLocalization.$inferSelect>;
  mappings:      Array<typeof CardSourceMapping.$inferSelect>;
}> {
  const [cards, localizations, mappings] = await Promise.all([
    executor.select().from(Card),
    executor.select().from(CardLocalization),
    executor.select().from(CardSourceMapping),
  ]);
  return { cards, localizations, mappings };
}

/** Extracts the comparable content fields of an existing Card row. */
function existingCardContent(row: typeof Card.$inferSelect): DesiredCard {
  return {
    cardId:     row.cardId,
    ambit:      row.ambit as DesiredCard['ambit'],
    kind:       row.kind,
    subtype:    row.subtype,
    markers:    row.markers,
    stage:      row.stage,
    level:      row.level,
    hp:         row.hp,
    types:      row.types,
    abilities:  row.abilities,
    attacks:    row.attacks,
    weakness:   row.weakness,
    resistance: row.resistance,
    retreat:    row.retreat,
  };
}

/** Extracts the comparable content fields of an existing CardLocalization row. */
function existingLocalizationContent(row: typeof CardLocalization.$inferSelect): DesiredCardLocalization {
  return {
    cardId:      row.cardId,
    locale:      row.locale,
    name:        row.name,
    rubyName:    row.rubyName,
    evolvesFrom: row.evolvesFrom,
    abilities:   row.abilities,
    attacks:     row.attacks,
    effect:      row.effect,
    rules:       row.rules,
  };
}

/** Localization primary key string used by in-memory diff maps. */
function localizationKey(cardId: string, locale: string): string {
  return `${cardId}\u0000${locale}`;
}

/** Difference plan between computed desired rows and current database rows. */
interface ProjectionDiff {
  cardCounts:            PokemonProjectionCounts;
  localizationCounts:    PokemonProjectionCounts;
  cardsToInsert:         DesiredCard[];
  cardsToUpdate:         DesiredCard[];
  cardIdsToDelete:       string[];
  localizationsToInsert: DesiredCardLocalization[];
  localizationsToUpdate: DesiredCardLocalization[];
  localizationsToDelete: Array<{ cardId: string, locale: DesiredCardLocalization['locale'] }>;
  mappingsToInsert:      Array<typeof CardSourceMapping.$inferInsert>;
  mappingsToUpdate:      Array<{ sourceSetId: string, sourceCardId: string, cardId: string, active: boolean }>;
}

/** Computes only-changed-row mutations and counts for one projection. */
function buildDiff(
  computed: ProjectionComputation,
  current: {
    cards:         Array<typeof Card.$inferSelect>;
    localizations: Array<typeof CardLocalization.$inferSelect>;
    mappings:      Array<typeof CardSourceMapping.$inferSelect>;
  },
): ProjectionDiff {
  const cardCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const cardsToInsert: DesiredCard[] = [];
  const cardsToUpdate: DesiredCard[] = [];
  const cardIdsToDelete: string[] = [];
  const existingCards = new Map(current.cards.map(row => [row.cardId, row]));
  const desiredCardIds = new Set(computed.cards.map(card => card.cardId));
  for (const card of computed.cards) {
    const existing = existingCards.get(card.cardId);
    if (!existing) {
      cardsToInsert.push(card);
      cardCounts.inserted++;
    } else if (existing.deletedAt != null || canonicalJson(existingCardContent(existing)) !== canonicalJson(card)) {
      cardsToUpdate.push(card);
      cardCounts.updated++;
    } else {
      cardCounts.unchanged++;
    }
  }
  for (const existing of current.cards) {
    if (desiredCardIds.has(existing.cardId)) continue;
    if (existing.deletedAt == null) {
      cardIdsToDelete.push(existing.cardId);
      cardCounts.deleted++;
    }
  }

  const localizationCounts: PokemonProjectionCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
  const localizationsToInsert: DesiredCardLocalization[] = [];
  const localizationsToUpdate: DesiredCardLocalization[] = [];
  const localizationsToDelete: Array<{ cardId: string, locale: DesiredCardLocalization['locale'] }> = [];
  const existingLocalizations = new Map(
    current.localizations.map(row => [localizationKey(row.cardId, row.locale), row]),
  );
  const desiredLocalizationKeys = new Set<string>();
  for (const localization of computed.localizations) {
    const key = localizationKey(localization.cardId, localization.locale);
    desiredLocalizationKeys.add(key);
    const existing = existingLocalizations.get(key);
    if (!existing) {
      localizationsToInsert.push(localization);
      localizationCounts.inserted++;
    } else if (existing.deletedAt != null
      || canonicalJson(existingLocalizationContent(existing)) !== canonicalJson(localization)) {
      localizationsToUpdate.push(localization);
      localizationCounts.updated++;
    } else {
      localizationCounts.unchanged++;
    }
  }
  for (const existing of current.localizations) {
    if (desiredLocalizationKeys.has(localizationKey(existing.cardId, existing.locale))) continue;
    if (existing.deletedAt == null) {
      localizationsToDelete.push({ cardId: existing.cardId, locale: existing.locale });
      localizationCounts.deleted++;
    }
  }

  const mappingsToInsert: ProjectionDiff['mappingsToInsert'] = [];
  const mappingsToUpdate: ProjectionDiff['mappingsToUpdate'] = [];
  const existingMappings = new Map(
    current.mappings.map(row => [`${row.sourceSetId}\u0000${row.sourceCardId}`, row]),
  );
  const desiredMappingKeys = new Set<string>();
  for (const mapping of computed.mappings) {
    const key = `${mapping.sourceSetId}\u0000${mapping.sourceCardId}`;
    desiredMappingKeys.add(key);
    const existing = existingMappings.get(key);
    if (!existing) {
      mappingsToInsert.push({ ...mapping, active: true });
    } else if (existing.cardId !== mapping.cardId || !existing.active) {
      mappingsToUpdate.push({ ...mapping, active: true });
    }
  }
  for (const existing of current.mappings) {
    const key = `${existing.sourceSetId}\u0000${existing.sourceCardId}`;
    if (desiredMappingKeys.has(key)) continue;
    if (existing.active) {
      mappingsToUpdate.push({
        sourceSetId:  existing.sourceSetId,
        sourceCardId: existing.sourceCardId,
        cardId:       existing.cardId,
        active:       false,
      });
    }
  }

  return {
    cardCounts,
    localizationCounts,
    cardsToInsert,
    cardsToUpdate,
    cardIdsToDelete,
    localizationsToInsert,
    localizationsToUpdate,
    localizationsToDelete,
    mappingsToInsert,
    mappingsToUpdate,
  };
}

/** Applies all changed rows inside the caller's transaction. */
async function applyDiff(
  executor: DbExecutor,
  computed: ProjectionComputation,
  diff:     ProjectionDiff,
  now:      Date,
): Promise<void> {
  for (const batch of batches(diff.cardsToInsert)) {
    await executor.insert(Card).values(batch);
  }
  for (const card of diff.cardsToUpdate) {
    await executor.update(Card)
      .set({
        ambit:      card.ambit,
        kind:       card.kind,
        subtype:    card.subtype,
        markers:    card.markers,
        stage:      card.stage,
        level:      card.level,
        hp:         card.hp,
        types:      card.types,
        abilities:  card.abilities,
        attacks:    card.attacks,
        weakness:   card.weakness,
        resistance: card.resistance,
        retreat:    card.retreat,
        updatedAt:  now,
        deletedAt:  null,
      })
      .where(eq(Card.cardId, card.cardId));
  }
  for (const batch of batches(diff.cardIdsToDelete)) {
    await executor.update(Card)
      .set({ deletedAt: now, updatedAt: now })
      .where(inArray(Card.cardId, batch));
  }

  for (const batch of batches(diff.localizationsToInsert)) {
    await executor.insert(CardLocalization).values(batch);
  }
  for (const localization of diff.localizationsToUpdate) {
    const { cardId, locale, ...values } = localization;
    await executor.update(CardLocalization)
      .set({ ...values, updatedAt: now, deletedAt: null })
      .where(and(eq(CardLocalization.cardId, cardId), eq(CardLocalization.locale, locale)));
  }
  for (const localization of diff.localizationsToDelete) {
    await executor.update(CardLocalization)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(
        eq(CardLocalization.cardId, localization.cardId),
        eq(CardLocalization.locale, localization.locale),
      ));
  }

  for (const batch of batches(diff.mappingsToInsert)) {
    await executor.insert(CardSourceMapping).values(batch);
  }
  for (const mapping of diff.mappingsToUpdate) {
    await executor.update(CardSourceMapping)
      .set({ cardId: mapping.cardId, active: mapping.active, updatedAt: now })
      .where(and(
        eq(CardSourceMapping.sourceSetId, mapping.sourceSetId),
        eq(CardSourceMapping.sourceCardId, mapping.sourceCardId),
      ));
  }

  for (const batch of batches(computed.newIdentities)) {
    await executor.insert(CardIdentityAllocation).values(batch);
  }
}

/** Builds the persisted task result for one completed run. */
function buildResult(computed: ProjectionComputation, diff: ProjectionDiff, dryRun: boolean): PokemonProjectionResult {
  return {
    dryRun,
    sourceCards:   computed.sourceCards,
    cards:         diff.cardCounts,
    localizations: diff.localizationCounts,
    identities:    computed.identities,
    warnings:      computed.warnings,
  };
}

/** Saves or updates one task run history row. */
async function saveRun(
  executor: DbExecutor,
  row: {
    taskRunId:  string;
    dryRun:     boolean;
    status:     'completed' | 'failed';
    result:     PokemonProjectionResult | null;
    error:      string | null;
    startedAt:  Date;
    finishedAt: Date;
    totalMs:    number;
  },
): Promise<void> {
  const values = {
    taskRunId:  row.taskRunId,
    dryRun:     row.dryRun,
    status:     row.status,
    result:     row.result as Record<string, unknown> | null,
    error:      row.error,
    startedAt:  row.startedAt,
    finishedAt: row.finishedAt,
    totalMs:    row.totalMs,
  };
  await executor.insert(CardProjectionRun).values(values).onConflictDoUpdate({
    target: CardProjectionRun.taskRunId,
    set:    {
      dryRun:     values.dryRun,
      status:     values.status,
      result:     values.result,
      error:      values.error,
      startedAt:  values.startedAt,
      finishedAt: values.finishedAt,
      totalMs:    values.totalMs,
    },
  });
}

/** Formats one duration and endpoint pair into run history fields. */
function runTiming(startedAt: Date, finishedAt: Date): { totalMs: number } {
  return { totalMs: Math.max(0, Math.round(finishedAt.getTime() - startedAt.getTime())) };
}

/** Reads persisted projection runs into desktop history tasks, newest first. */
export async function listPokemonProjectionHistory(database: LocalDb): Promise<PokemonProjectionHistoryTask[]> {
  const rows = await database.select({
    taskRunId:  CardProjectionRun.taskRunId,
    dryRun:     CardProjectionRun.dryRun,
    status:     CardProjectionRun.status,
    result:     CardProjectionRun.result,
    error:      CardProjectionRun.error,
    startedAt:  CardProjectionRun.startedAt,
    finishedAt: CardProjectionRun.finishedAt,
    totalMs:    CardProjectionRun.totalMs,
  }).from(CardProjectionRun)
    .orderBy(desc(CardProjectionRun.finishedAt), desc(CardProjectionRun.id));

  return rows.map(row => {
    const startedAt = row.startedAt instanceof Date ? row.startedAt : new Date(row.startedAt);
    const finishedAt = row.finishedAt instanceof Date ? row.finishedAt : new Date(row.finishedAt);
    return {
      taskRunId:  row.taskRunId,
      dryRun:     row.dryRun,
      status:     row.status,
      startedAt:  startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      totalMs:    row.totalMs,
      result:     (row.result ?? null) as PokemonProjectionResult | null,
      error:      row.error,
    };
  });
}

/** Runs one preview or formal projection and records its task history. */
export async function runPokemonProjection(options: PokemonProjectionRunOptions): Promise<PokemonProjectionResult> {
  const startedAt = new Date();
  const progress = async (done: number) => {
    await options.onProgress?.({ done, total: progressTotal });
  };

  const recordFailure = async (error: unknown) => {
    const finishedAt = new Date();
    const message = error instanceof Error ? error.message : String(error);
    try {
      await saveRun(options.db, {
        taskRunId: options.taskRunId,
        dryRun:    options.dryRun,
        status:    'failed',
        result:    null,
        error:     message,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
    } catch {
      // Preserve the original projection failure when history itself cannot be written.
    }
  };

  try {
    if (options.dryRun) {
      const source = await loadSourceRows(options.db);
      await progress(1);
      const state = await loadProjectionState(options.db);
      const computed = computeProjection({ ...source, ...state });
      await progress(2);
      const current = await loadDomainRows(options.db);
      const diff = buildDiff(computed, current);
      const result = buildResult(computed, diff, true);
      await progress(3);
      const finishedAt = new Date();
      await saveRun(options.db, {
        taskRunId: options.taskRunId,
        dryRun:    true,
        status:    'completed',
        result,
        error:     null,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
      return result;
    }

    return await options.db.transaction(async tx => {
      const source = await loadSourceRows(tx);
      await progress(1);
      const state = await loadProjectionState(tx);
      const computed = computeProjection({ ...source, ...state });
      await progress(2);
      const current = await loadDomainRows(tx);
      const diff = buildDiff(computed, current);
      const now = new Date();
      await applyDiff(tx, computed, diff, now);
      const result = buildResult(computed, diff, false);
      const finishedAt = new Date();
      await saveRun(tx, {
        taskRunId: options.taskRunId,
        dryRun:    false,
        status:    'completed',
        result,
        error:     null,
        startedAt,
        finishedAt,
        ...runTiming(startedAt, finishedAt),
      });
      await progress(3);
      return result;
    });
  } catch (error) {
    await recordFailure(error);
    throw error;
  }
}
