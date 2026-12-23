import { and, asc, desc, eq, getColumns, inArray, sql } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import {
  Card as LocalCard,
  CardLocalization as LocalCardLocalization,
  Print as LocalPrint,
  PublishBaseline,
  PublishBatch,
  PublishBatchRow,
  Set as LocalSet,
  SetLocalization as LocalSetLocalization,
  Species as LocalSpecies,
  SpeciesForm as LocalSpeciesForm,
  SpeciesLocalization as LocalSpeciesLocalization,
} from '@tcg-cards/db/schema/local/pokemon';
import { PublishLedger } from '@tcg-cards/db/schema/remote/publish';
import type { PokemonPublishCounts, PokemonPublishReport } from '@tcg-cards/model/pokemon/publish';

import { readLocalDatabaseUrl } from '../../runtime-config';
import { getLocalDb } from '../local-db';
import { resolvePokemonPublishTarget } from '../runtime/desktop-database';
import { hashJson } from './cardcorpus/canonical';
import type { PokemonPublishProgress } from './publish-progress';
import { requirePokemonPublishTarget } from './publish-target';

/** Drizzle database shape shared by local and remote Pokémon publication connections. */
type PublishDb = ReturnType<typeof createDb>;

/** Transaction connection used for one atomic remote row chunk. */
type PublishTransaction = Parameters<Parameters<PublishDb['transaction']>[0]>[0];

/** Domain dataset published for every Pokémon target. */
export interface PokemonPublishSnapshot {
  cards:                Array<typeof LocalCard.$inferSelect>;
  cardLocalizations:    Array<typeof LocalCardLocalization.$inferSelect>;
  prints:               Array<typeof LocalPrint.$inferSelect>;
  sets:                 Array<typeof LocalSet.$inferSelect>;
  setLocalizations:     Array<typeof LocalSetLocalization.$inferSelect>;
  species:              Array<typeof LocalSpecies.$inferSelect>;
  speciesForms:         Array<typeof LocalSpeciesForm.$inferSelect>;
  speciesLocalizations: Array<typeof LocalSpeciesLocalization.$inferSelect>;
}

/** Domain table families written by the Pokémon publisher, ordered so parents precede children. */
export const pokemonPublishEntities = [
  'set',
  'set_localization',
  'species',
  'species_form',
  'species_localization',
  'card',
  'card_localization',
  'print',
] as const;

/** One domain table family inside the Pokémon publication dataset. */
export type PokemonPublishEntity = typeof pokemonPublishEntities[number];

/** One deterministic publish action for one Pokémon domain row. */
export interface PokemonPublishPlanRow {
  entityType:      PokemonPublishEntity;
  rowKey:          string;
  rowHash:         string;
  previousRowHash: string | null;
  action:          'insert' | 'update' | 'unchanged';
}

/** Complete deterministic Pokémon domain publication plan. */
export interface PokemonPublishPlan {
  rows:         PokemonPublishPlanRow[];
  counts:       PokemonPublishCounts;
  manifestHash: string;
}

/** One snapshot row indexed by its family and stable row key. */
interface SnapshotEntry {
  entityType: PokemonPublishEntity;
  rowKey:     string;
  rowHash:    string;
  row:        Record<string, unknown>;
}

/** Remote Pokémon identity drift that requires target inspection before retrying. */
export class RemoteIdentityDriftError extends Error {
  /** Builds one target drift error carrying maintainer-facing copy. */
  constructor(message: string) {
    super(message);
    this.name = 'RemoteIdentityDriftError';
  }
}

/** Shared publish stream used by Pokémon domain publication. */
const POKEMON_PUBLISH_TYPE = 'card_data';

/** Shared publish ledger generation identity recorded for Pokémon domain data. */
const POKEMON_GENERATION_FINGERPRINT = 'pokemon-domain/v1';

/** Shared publish ledger generation order used by the single Pokémon domain stream. */
const POKEMON_GENERATION_ORDER = 1;

/** Stable key used to look up one snapshot row hash across families. */
function entryKey(entityType: PokemonPublishEntity, rowKey: string) {
  return `${entityType}\u0000${rowKey}`;
}

/** Code-unit text comparison that stays stable across host locales. */
function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Converts date-valued row fields into JSON-safe strings before canonical hashing. */
function normalizeRow(row: Record<string, unknown>) {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    result[key] = value instanceof Date ? value.toISOString() : value;
  }
  return result;
}

/** Computes the canonical hash of one domain row within its family. */
function rowHashOf(entityType: PokemonPublishEntity, row: Record<string, unknown>) {
  return hashJson({ entityType, row: normalizeRow(row) });
}

/** Stable composite primary key serialized into one publish row key. */
function rowKeyOf(entityType: PokemonPublishEntity, row: Record<string, unknown>) {
  switch (entityType) {
  case 'card':
    return String(row.cardId);
  case 'card_localization':
    return JSON.stringify([row.cardId, row.locale]);
  case 'print':
    return JSON.stringify([row.cardId, row.set, row.number, row.lang]);
  case 'set':
    return String(row.setId);
  case 'set_localization':
    return JSON.stringify([row.setId, row.lang]);
  case 'species':
    return String(row.dex);
  case 'species_form':
    return JSON.stringify([row.dex, row.id]);
  case 'species_localization':
    return JSON.stringify([row.dex, row.locale]);
  }
}

/** Rows of one family loaded from a database snapshot. */
function rowsForEntity(snapshot: PokemonPublishSnapshot, entityType: PokemonPublishEntity): Array<Record<string, unknown>> {
  switch (entityType) {
  case 'card':
    return snapshot.cards as unknown as Array<Record<string, unknown>>;
  case 'card_localization':
    return snapshot.cardLocalizations as unknown as Array<Record<string, unknown>>;
  case 'print':
    return snapshot.prints as unknown as Array<Record<string, unknown>>;
  case 'set':
    return snapshot.sets as unknown as Array<Record<string, unknown>>;
  case 'set_localization':
    return snapshot.setLocalizations as unknown as Array<Record<string, unknown>>;
  case 'species':
    return snapshot.species as unknown as Array<Record<string, unknown>>;
  case 'species_form':
    return snapshot.speciesForms as unknown as Array<Record<string, unknown>>;
  case 'species_localization':
    return snapshot.speciesLocalizations as unknown as Array<Record<string, unknown>>;
  }
}

/** Position of one family in dependency and manifest order. */
function entityOrder(entityType: PokemonPublishEntity) {
  const index = pokemonPublishEntities.indexOf(entityType);
  return index < 0 ? pokemonPublishEntities.length : index;
}

/** Orders plan rows by family dependency order and then by stable row key. */
function comparePlanRows(left: { entityType: PokemonPublishEntity, rowKey: string }, right: { entityType: PokemonPublishEntity, rowKey: string }) {
  return entityOrder(left.entityType) - entityOrder(right.entityType) || compareText(left.rowKey, right.rowKey);
}

/** Indexes every domain row in one snapshot with its row key and hash. */
function snapshotEntries(snapshot: PokemonPublishSnapshot): SnapshotEntry[] {
  const entries: SnapshotEntry[] = [];
  for (const entityType of pokemonPublishEntities) {
    for (const row of rowsForEntity(snapshot, entityType)) {
      entries.push({
        entityType,
        rowKey:  rowKeyOf(entityType, row),
        rowHash: rowHashOf(entityType, row),
        row,
      });
    }
  }
  return entries.sort(comparePlanRows);
}

/** Deterministic manifest digest covering every publisher table row in order. */
function manifestHashOf(rows: Array<{ entityType: string, rowKey: string, rowHash: string }>) {
  return hashJson(rows.map(row => [row.entityType, row.rowKey, row.rowHash]));
}

/** Builds the per-row action plan and manifest hash compared with one previous baseline. */
export function buildPokemonPublishPlan(
  snapshot: PokemonPublishSnapshot,
  previous: Map<string, string>,
): PokemonPublishPlan {
  const entries = snapshotEntries(snapshot);
  const currentKeys = new Set(entries.map(entry => entryKey(entry.entityType, entry.rowKey)));

  for (const key of previous.keys()) {
    if (!currentKeys.has(key)) {
      throw new Error('本地部分数据已不存在，请重新整理本地数据后再发布。');
    }
  }

  const rows = entries.map(entry => {
    const previousRowHash = previous.get(entryKey(entry.entityType, entry.rowKey)) ?? null;
    const action = previousRowHash == null
      ? 'insert' as const
      : previousRowHash === entry.rowHash
        ? 'unchanged' as const
        : 'update' as const;

    return {
      entityType: entry.entityType,
      rowKey:     entry.rowKey,
      rowHash:    entry.rowHash,
      previousRowHash,
      action,
    };
  });
  const insertedRowCount = rows.filter(row => row.action === 'insert').length;
  const updatedRowCount = rows.filter(row => row.action === 'update').length;
  const unchangedRowCount = rows.filter(row => row.action === 'unchanged').length;

  return {
    rows,
    counts: {
      totalRowCount:   rows.length,
      changedRowCount: insertedRowCount + updatedRowCount,
      insertedRowCount,
      updatedRowCount,
      unchangedRowCount,
    },
    manifestHash: manifestHashOf(rows),
  };
}

/** Loads every Pokémon domain row needed for one publication snapshot. */
async function loadSnapshot(db: PublishDb): Promise<PokemonPublishSnapshot> {
  const [
    cards,
    cardLocalizations,
    prints,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
  ] = await Promise.all([
    db.select().from(LocalCard),
    db.select().from(LocalCardLocalization),
    db.select().from(LocalPrint),
    db.select().from(LocalSet),
    db.select().from(LocalSetLocalization),
    db.select().from(LocalSpecies),
    db.select().from(LocalSpeciesForm),
    db.select().from(LocalSpeciesLocalization),
  ]);

  return {
    cards,
    cardLocalizations,
    prints,
    sets,
    setLocalizations,
    species,
    speciesForms,
    speciesLocalizations,
  };
}

/** Loads the remote snapshot while translating connection errors into operator copy. */
async function loadRemoteSnapshot(db: PublishDb): Promise<PokemonPublishSnapshot> {
  try {
    return await loadSnapshot(db);
  } catch (error) {
    throw new Error('无法读取远端发布数据，请检查发布目标后重试。', { cause: error });
  }
}

/** Builds an excluded-column conflict update map for one published table. */
function conflictSet(table: Parameters<typeof getColumns>[0], keys: string[]) {
  const columns = getColumns(table) as Record<string, { name: string }>;
  return Object.fromEntries(
    Object.entries(columns)
      .filter(([key]) => !keys.includes(key))
      .map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]),
  );
}

const cardConflictValues = conflictSet(LocalCard, ['cardId']);
const cardLocalizationConflictValues = conflictSet(LocalCardLocalization, ['cardId', 'locale']);
const printConflictValues = conflictSet(LocalPrint, ['cardId', 'set', 'number', 'lang']);
const setConflictValues = conflictSet(LocalSet, ['setId']);
const setLocalizationConflictValues = conflictSet(LocalSetLocalization, ['setId', 'lang']);
const speciesConflictValues = conflictSet(LocalSpecies, ['dex']);
const speciesFormConflictValues = conflictSet(LocalSpeciesForm, ['dex', 'id']);
const speciesLocalizationConflictValues = conflictSet(LocalSpeciesLocalization, ['dex', 'locale']);

/** Upserts one family's rows inside the caller's open remote transaction. */
async function upsertEntityRows(
  tx: PublishTransaction,
  entityType: PokemonPublishEntity,
  rows: Array<Record<string, unknown>>,
) {
  switch (entityType) {
  case 'card':
    await tx.insert(LocalCard)
      .values(rows as Array<typeof LocalCard.$inferInsert>)
      .onConflictDoUpdate({ target: LocalCard.cardId, set: cardConflictValues });
    return;
  case 'card_localization':
    await tx.insert(LocalCardLocalization)
      .values(rows as Array<typeof LocalCardLocalization.$inferInsert>)
      .onConflictDoUpdate({
        target: [LocalCardLocalization.cardId, LocalCardLocalization.locale],
        set:    cardLocalizationConflictValues,
      });
    return;
  case 'print':
    await tx.insert(LocalPrint)
      .values(rows as Array<typeof LocalPrint.$inferInsert>)
      .onConflictDoUpdate({
        target: [LocalPrint.cardId, LocalPrint.set, LocalPrint.number, LocalPrint.lang],
        set:    printConflictValues,
      });
    return;
  case 'set':
    await tx.insert(LocalSet)
      .values(rows as Array<typeof LocalSet.$inferInsert>)
      .onConflictDoUpdate({ target: LocalSet.setId, set: setConflictValues });
    return;
  case 'set_localization':
    await tx.insert(LocalSetLocalization)
      .values(rows as Array<typeof LocalSetLocalization.$inferInsert>)
      .onConflictDoUpdate({
        target: [LocalSetLocalization.setId, LocalSetLocalization.lang],
        set:    setLocalizationConflictValues,
      });
    return;
  case 'species':
    await tx.insert(LocalSpecies)
      .values(rows as Array<typeof LocalSpecies.$inferInsert>)
      .onConflictDoUpdate({ target: LocalSpecies.dex, set: speciesConflictValues });
    return;
  case 'species_form':
    await tx.insert(LocalSpeciesForm)
      .values(rows as Array<typeof LocalSpeciesForm.$inferInsert>)
      .onConflictDoUpdate({
        target: [LocalSpeciesForm.dex, LocalSpeciesForm.id],
        set:    speciesFormConflictValues,
      });
    return;
  case 'species_localization':
    await tx.insert(LocalSpeciesLocalization)
      .values(rows as Array<typeof LocalSpeciesLocalization.$inferInsert>)
      .onConflictDoUpdate({
        target: [LocalSpeciesLocalization.dex, LocalSpeciesLocalization.locale],
        set:    speciesLocalizationConflictValues,
      });
    return;
  }
}

/** Splits rows into bounded write chunks. */
function chunkValues<T>(values: T[], size: number) {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

/** Publish batch database row converted into the stable desktop report shape. */
function buildPublishReport(batch: typeof PublishBatch.$inferSelect): PokemonPublishReport {
  return {
    batchId:              batch.id,
    game:                 batch.game,
    target:               batch.target,
    targetFingerprint:    batch.targetFingerprint,
    manifestHash:         batch.manifestHash,
    previousManifestHash: batch.previousManifestHash,
    status:               batch.status,
    error:                batch.error,
    totalRowCount:        batch.totalRowCount,
    changedRowCount:      batch.changedRowCount,
    insertedRowCount:     batch.insertedRowCount,
    updatedRowCount:      batch.updatedRowCount,
    unchangedRowCount:    batch.unchangedRowCount,
    createdAt:            batch.createdAt.toISOString(),
    completedAt:          batch.completedAt?.toISOString() ?? null,
  };
}

/** Local database resolved after confirming that the desktop connection is configured. */
function requireLocalDb() {
  if (!readLocalDatabaseUrl()) {
    throw new Error('请先在设置中填写本地数据库连接。');
  }
  return getLocalDb();
}

/** Previous completed baseline and its per-row hashes for one publish target. */
async function loadPreviousHashes(db: PublishDb, game: string, target: string) {
  const baseline = await db.select()
    .from(PublishBaseline)
    .where(and(eq(PublishBaseline.game, game), eq(PublishBaseline.target, target)))
    .limit(1)
    .then(rows => rows[0] ?? null);

  if (baseline == null) {
    return { baseline, hashes: new Map<string, string>() };
  }

  const rows = await db.select({
    entityType: PublishBatchRow.entityType,
    rowKey:     PublishBatchRow.rowKey,
    rowHash:    PublishBatchRow.rowHash,
  })
    .from(PublishBatchRow)
    .where(eq(PublishBatchRow.batchId, baseline.batchId));

  return {
    baseline,
    hashes: new Map(rows.map(row => [
      entryKey(row.entityType as PokemonPublishEntity, row.rowKey),
      row.rowHash,
    ])),
  };
}

/** Marks one non-resumable planning or target verification failure on the batch. */
async function failPublishBatch(db: PublishDb, batchId: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  await db.update(PublishBatch)
    .set({ status: 'failed', error: message, updatedAt: new Date() })
    .where(eq(PublishBatch.id, batchId));
}

/** Rejects remote rows that do not exist in the local authoritative dataset. */
function assertRemoteRowsKnownLocally(
  remoteEntries: SnapshotEntry[],
  localByKey: Map<string, SnapshotEntry>,
) {
  for (const entry of remoteEntries) {
    if (!localByKey.has(entryKey(entry.entityType, entry.rowKey))) {
      throw new RemoteIdentityDriftError('远端存在本地没有的数据，请先检查远端数据状态后再发布。');
    }
  }
}

/** Remote ledger and live manifest checked against the local publish baseline. */
function assertRemoteLedgerCompatible(input: {
  expectedManifestHash:      string | null;
  targetEnvironment:         string;
  targetFingerprint:         string;
  remoteManifestHash:        string;
  remoteRowCount:            number;
  allowIntermediateManifest: boolean;
  ledger: Pick<
    typeof PublishLedger.$inferSelect,
    'target' | 'targetFingerprint' | 'manifestHash' | 'totalRowCount'
  > | null;
}) {
  if (input.expectedManifestHash == null) {
    if (input.ledger != null || (!input.allowIntermediateManifest && input.remoteRowCount !== 0)) {
      throw new RemoteIdentityDriftError('远端已有发布数据，但本地缺少对应的发布记录，请核对发布目标。');
    }
    return;
  }

  if (input.ledger == null) {
    throw new RemoteIdentityDriftError('远端缺少上次发布记录，请确认发布目标是否正确。');
  }

  if (input.ledger.target !== input.targetEnvironment
    || input.ledger.targetFingerprint !== input.targetFingerprint) {
    throw new RemoteIdentityDriftError('远端发布记录与当前发布目标不一致，请重新选择发布目标。');
  }

  if (input.ledger.manifestHash !== input.expectedManifestHash) {
    throw new RemoteIdentityDriftError('远端已发布的数据与本地发布记录不一致，请先检查远端数据。');
  }

  if (!input.allowIntermediateManifest
    && (input.remoteManifestHash !== input.ledger.manifestHash
      || input.remoteRowCount !== input.ledger.totalRowCount)) {
    throw new RemoteIdentityDriftError('远端数据与上次发布记录不一致，请先检查远端数据。');
  }
}

/** Intermediate remote rows constrained to the baseline or current resumable plan. */
function assertRemoteRowsRecoverable(
  remoteByKey: Map<string, SnapshotEntry>,
  rows: Array<{
    entityType:      string;
    rowKey:          string;
    rowHash:         string;
    previousRowHash: string | null;
    status:          string;
  }>,
) {
  for (const row of rows) {
    if (row.status !== 'pending' && row.status !== 'applied' && row.status !== 'skipped') {
      throw new RemoteIdentityDriftError('发布批次中的记录状态无效，请重新发起发布。');
    }

    const key = entryKey(row.entityType as PokemonPublishEntity, row.rowKey);
    const remote = remoteByKey.get(key);

    if (remote == null) {
      if (row.status !== 'pending' || row.previousRowHash != null) {
        throw new RemoteIdentityDriftError('远端数据在发布过程中发生变化，请重新发起发布。');
      }
      continue;
    }

    if (row.status !== 'pending' && remote.rowHash !== row.rowHash) {
      throw new RemoteIdentityDriftError('已写入的远端数据与发布计划不一致，请重新发起发布。');
    }

    if (row.status === 'pending'
      && remote.rowHash !== row.rowHash
      && remote.rowHash !== row.previousRowHash) {
      throw new RemoteIdentityDriftError('远端数据与发布计划不一致，请重新发起发布。');
    }
  }
}

/** Pending rows selected in dependency and stable row-key order for recovery. */
function selectResumableRows<T extends { entityType: PokemonPublishEntity, rowKey: string, status: string }>(rows: T[]) {
  return rows
    .filter(row => row.status === 'pending')
    .sort(comparePlanRows);
}

/** Final remote manifest and row count required to match the local snapshot. */
function assertPublishedManifest(
  localManifestHash: string,
  localRowCount: number,
  remoteManifestHash: string,
  remoteRowCount: number,
) {
  if (remoteManifestHash !== localManifestHash) {
    throw new Error('远端发布结果与本地数据不一致，请重试发布。');
  }
  if (remoteRowCount !== localRowCount) {
    throw new Error('远端发布行数与本地数据不一致，请重试发布。');
  }
}

/** Creates one complete persisted publish plan for the selected Pokémon target. */
export async function createPokemonPublishPlan(targetName?: string) {
  const destination = requirePokemonPublishTarget(targetName);
  const db = requireLocalDb();
  const snapshot = await loadSnapshot(db);
  const { baseline, hashes } = await loadPreviousHashes(db, destination.game, destination.target);
  const plan = buildPokemonPublishPlan(snapshot, hashes);
  const batch = await db.insert(PublishBatch).values({
    game:                 destination.game,
    target:               destination.target,
    targetFingerprint:    destination.targetFingerprint,
    manifestHash:         plan.manifestHash,
    previousManifestHash: baseline?.manifestHash ?? null,
    ...plan.counts,
  }).returning().then(rows => rows[0]);

  if (batch == null) {
    throw new Error('无法创建发布批次，请重试。');
  }

  for (const chunk of chunkValues(plan.rows, 500)) {
    await db.insert(PublishBatchRow).values(chunk.map(row => ({
      batchId:         batch.id,
      entityType:      row.entityType,
      rowKey:          row.rowKey,
      rowHash:         row.rowHash,
      previousRowHash: row.previousRowHash,
      action:          row.action,
      status:          row.action === 'unchanged' ? 'skipped' as const : 'pending' as const,
      appliedAt:       row.action === 'unchanged' ? new Date() : null,
    })));
  }

  return buildPublishReport(batch);
}

/** Applies one pending chunk to the remote database and marks its batch rows. */
async function applyPendingChunk(input: {
  localDb:           PublishDb;
  remoteDb:          PublishDb;
  batchId:           string;
  entityType:        PokemonPublishEntity;
  chunk:             Array<{ rowKey: string }>;
  localEntriesByKey: Map<string, SnapshotEntry>;
}) {
  const { localDb, remoteDb, batchId, entityType, chunk, localEntriesByKey } = input;
  const rows = chunk.map(row => {
    const entry = localEntriesByKey.get(entryKey(entityType, row.rowKey));
    if (entry == null) {
      throw new Error('发布计划引用的本地数据已不存在，请重新发起发布。');
    }
    return entry.row;
  });
  const rowKeys = chunk.map(row => row.rowKey);

  try {
    await remoteDb.transaction(async tx => {
      await upsertEntityRows(tx, entityType, rows);
    });
    const appliedAt = new Date();
    await localDb.update(PublishBatchRow)
      .set({ status: 'applied', appliedAt, updatedAt: appliedAt, error: null })
      .where(and(
        eq(PublishBatchRow.batchId, batchId),
        eq(PublishBatchRow.entityType, entityType),
        inArray(PublishBatchRow.rowKey, rowKeys),
      ));
  } catch (error) {
    console.error('[pokemon-publish] chunk write failed', error instanceof Error ? error.message : error);
    const now = new Date();
    await localDb.update(PublishBatchRow)
      .set({ error: '该部分数据未能写入，请重试发布。', updatedAt: now })
      .where(and(
        eq(PublishBatchRow.batchId, batchId),
        eq(PublishBatchRow.entityType, entityType),
        inArray(PublishBatchRow.rowKey, rowKeys),
      ));
    await localDb.update(PublishBatch)
      .set({ error: '部分数据发布失败，请重试发布。', updatedAt: now })
      .where(eq(PublishBatch.id, batchId));
    throw new Error('部分数据发布失败，请重试发布。', { cause: error });
  }
}

/** Executes one persisted Pokémon publish batch with resumable row chunks. */
export async function executePokemonPublishBatch(
  batchId: string,
  options?: { operatorUserId?: string, target?: string, onProgress?: PokemonPublishProgress },
) {
  const localDb = requireLocalDb();
  const batch = await localDb.select()
    .from(PublishBatch)
    .where(eq(PublishBatch.id, batchId))
    .limit(1)
    .then(rows => rows[0] ?? null);

  if (batch == null) {
    throw new Error('发布批次不存在，请重新发起发布。');
  }

  const target = requirePokemonPublishTarget(options?.target ?? batch.target);

  if (batch.status === 'completed') {
    return buildPublishReport(batch);
  }

  if (batch.game !== target.game
    || batch.target !== target.target
    || batch.targetFingerprint !== target.targetFingerprint) {
    const error = new RemoteIdentityDriftError('发布目标已变更，请重新选择后再发布。');
    await failPublishBatch(localDb, batch.id, error);
    throw error;
  }

  // A direct target is rechecked against the live destination before any remote write.
  if (target.kind === 'direct') {
    let liveFingerprint: string;
    try {
      const liveTarget = await resolvePokemonPublishTarget(target);
      liveFingerprint = liveTarget.targetFingerprint;
    } catch {
      const wrapped = new RemoteIdentityDriftError('无法连接发布目标，请检查连接设置。');
      await failPublishBatch(localDb, batch.id, wrapped);
      throw wrapped;
    }
    if (liveFingerprint !== target.targetFingerprint) {
      const error = new RemoteIdentityDriftError('发布目标与保存的连接信息不一致，请检查发布目标设置。');
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }
  }

  const remoteDb = createDb(target.connectionString);

  try {
    const localSnapshot = await loadSnapshot(localDb);
    const currentPlan = buildPokemonPublishPlan(localSnapshot, new Map());

    if (currentPlan.manifestHash !== batch.manifestHash) {
      const error = new Error('本地数据在生成发布计划后发生了变化，请重新发起发布。');
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }

    const batchRows = await localDb.select()
      .from(PublishBatchRow)
      .where(eq(PublishBatchRow.batchId, batch.id));
    const localEntries = snapshotEntries(localSnapshot);
    const localEntriesByKey = new Map(localEntries.map(entry => [entryKey(entry.entityType, entry.rowKey), entry]));

    const remoteSnapshot = await loadRemoteSnapshot(remoteDb);
    const remoteEntries = snapshotEntries(remoteSnapshot);
    const remoteEntriesByKey = new Map(remoteEntries.map(entry => [entryKey(entry.entityType, entry.rowKey), entry]));
    const remotePlan = buildPokemonPublishPlan(remoteSnapshot, new Map());
    const remoteLedger = await remoteDb.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, target.game),
        eq(PublishLedger.target, target.target),
        eq(PublishLedger.publishType, POKEMON_PUBLISH_TYPE),
      ))
      .limit(1)
      .then(rows => rows[0] ?? null);

    try {
      assertRemoteRowsKnownLocally(remoteEntries, localEntriesByKey);
      assertRemoteLedgerCompatible({
        expectedManifestHash:      batch.previousManifestHash,
        targetEnvironment:         target.target,
        targetFingerprint:         target.targetFingerprint,
        remoteManifestHash:        remotePlan.manifestHash,
        remoteRowCount:            remotePlan.counts.totalRowCount,
        allowIntermediateManifest: batch.status === 'applying',
        ledger:                    remoteLedger,
      });

      if (batch.status === 'applying') {
        assertRemoteRowsRecoverable(remoteEntriesByKey, batchRows);
      }
    } catch (error) {
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }

    await localDb.update(PublishBatch)
      .set({ status: 'applying', startedAt: batch.startedAt ?? new Date(), error: null, updatedAt: new Date() })
      .where(eq(PublishBatch.id, batch.id));
    await options?.onProgress?.('prepare', 1, 1);

    const pendingRows = selectResumableRows(
      batchRows.map(row => ({
        ...row,
        entityType: row.entityType as PokemonPublishEntity,
        status:     row.status as string,
      })),
    );
    const total = batch.changedRowCount;
    let completedCount = total - pendingRows.length;
    await options?.onProgress?.('publish', completedCount, total);

    for (const entityType of pokemonPublishEntities) {
      const entityRows = pendingRows.filter(row => row.entityType === entityType);
      for (const chunk of chunkValues(entityRows, 500)) {
        await applyPendingChunk({
          localDb,
          remoteDb,
          batchId: batch.id,
          entityType,
          chunk,
          localEntriesByKey,
        });
        completedCount += chunk.length;
        await options?.onProgress?.('publish', completedCount, total, true);
      }
    }

    await options?.onProgress?.('verify', 0, 1);
    const finalRemoteSnapshot = await loadRemoteSnapshot(remoteDb);
    const finalPlan = buildPokemonPublishPlan(finalRemoteSnapshot, new Map());
    assertPublishedManifest(
      batch.manifestHash,
      batch.totalRowCount,
      finalPlan.manifestHash,
      finalPlan.counts.totalRowCount,
    );

    const publishedAt = new Date();
    await remoteDb.insert(PublishLedger).values({
      game:                  target.game,
      target:                target.target,
      publishType:           POKEMON_PUBLISH_TYPE,
      targetFingerprint:     target.targetFingerprint,
      batchId:               batch.id,
      operatorUserId:        options?.operatorUserId ?? null,
      // The shared ledger schema carries a Hearthstone build range; Pokémon has
      // no build concept, so a placeholder range satisfies the NOT NULL gates.
      buildMin:              1,
      buildMax:              1,
      generationFingerprint: POKEMON_GENERATION_FINGERPRINT,
      generationOrder:       POKEMON_GENERATION_ORDER,
      manifestHash:          batch.manifestHash,
      totalRowCount:         batch.totalRowCount,
      changedRowCount:       batch.changedRowCount,
      publishedAt,
    }).onConflictDoUpdate({
      target: [PublishLedger.game, PublishLedger.target, PublishLedger.publishType],
      set:    {
        targetFingerprint:     target.targetFingerprint,
        batchId:               batch.id,
        operatorUserId:        options?.operatorUserId ?? null,
        buildMin:              1,
        buildMax:              1,
        generationFingerprint: POKEMON_GENERATION_FINGERPRINT,
        generationOrder:       POKEMON_GENERATION_ORDER,
        manifestHash:          batch.manifestHash,
        totalRowCount:         batch.totalRowCount,
        changedRowCount:       batch.changedRowCount,
        publishedAt,
        updatedAt:             publishedAt,
      },
    });

    await localDb.insert(PublishBaseline).values({
      game:              target.game,
      target:            target.target,
      targetFingerprint: target.targetFingerprint,
      batchId:           batch.id,
      manifestHash:      batch.manifestHash,
      totalRowCount:     batch.totalRowCount,
      publishedAt,
    }).onConflictDoUpdate({
      target: [PublishBaseline.game, PublishBaseline.target],
      set:    {
        targetFingerprint: target.targetFingerprint,
        batchId:           batch.id,
        manifestHash:      batch.manifestHash,
        totalRowCount:     batch.totalRowCount,
        publishedAt,
        updatedAt:         publishedAt,
      },
    });

    const completed = await localDb.update(PublishBatch)
      .set({ status: 'completed', error: null, completedAt: publishedAt, updatedAt: publishedAt })
      .where(eq(PublishBatch.id, batch.id))
      .returning()
      .then(rows => rows[0]);

    if (completed == null) {
      throw new Error('发布完成状态无法保存，请刷新后重试。');
    }

    await options?.onProgress?.('verify', 1, 1);
    return buildPublishReport(completed);
  } finally {
    await remoteDb.$client.end({ timeout: 1 });
  }
}

/** Publishes the local Pokémon domain dataset to one configured target, resuming unfinished work first. */
export async function publishPokemonData(options?: {
  operatorUserId?: string;
  target?:         string;
  onProgress?:     PokemonPublishProgress;
}) {
  await options?.onProgress?.('prepare', 0, 1);
  const incomplete = await getIncompletePokemonPublishBatch(options?.target);

  if (incomplete != null) {
    return await executePokemonPublishBatch(incomplete.batchId, options);
  }

  const plan = await createPokemonPublishPlan(options?.target);
  return await executePokemonPublishBatch(plan.batchId, options);
}

/** Recent local publish batches for one configured target. */
export async function listPokemonPublishBatches(limit = 20, targetName?: string) {
  const target = requirePokemonPublishTarget(targetName);
  const rows = await requireLocalDb().select()
    .from(PublishBatch)
    .where(and(
      eq(PublishBatch.game, target.game),
      eq(PublishBatch.target, target.target),
    ))
    .orderBy(desc(PublishBatch.createdAt))
    .limit(limit);

  return rows.map(buildPublishReport);
}

/** Oldest resumable planning or applying batch for the configured target. */
export async function getIncompletePokemonPublishBatch(targetName?: string) {
  const target = requirePokemonPublishTarget(targetName);
  const db = requireLocalDb();
  const batch = await db.select()
    .from(PublishBatch)
    .where(and(
      eq(PublishBatch.game, target.game),
      eq(PublishBatch.target, target.target),
      sql`${PublishBatch.status} in ('planning', 'applying')`,
    ))
    .orderBy(asc(PublishBatch.createdAt))
    .limit(1)
    .then(rows => rows[0] ?? null);

  if (batch == null) {
    return null;
  }

  const pendingRowCount = await db.select({ value: sql<number>`count(*)::int` })
    .from(PublishBatchRow)
    .where(and(
      eq(PublishBatchRow.batchId, batch.id),
      eq(PublishBatchRow.status, 'pending'),
    ))
    .then(rows => rows[0]?.value ?? 0);

  return { ...buildPublishReport(batch), pendingRowCount };
}
