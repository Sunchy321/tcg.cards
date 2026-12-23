import { createHash } from 'node:crypto';

import {
  and,
  asc,
  desc,
  eq,
  getColumns,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import {
  Card as LocalCard,
  CardLocalization as LocalCardLocalization,
  CardNameVariant as LocalCardNameVariant,
  PublishBaseline,
  PublishBatch,
  PublishBatchRow,
} from '@tcg-cards/db/schema/local/yugioh';
import {
  Card as RemoteCard,
  CardLocalization as RemoteCardLocalization,
  CardNameVariant as RemoteCardNameVariant,
} from '@tcg-cards/db/schema/remote/yugioh';
import { PublishLedger } from '@tcg-cards/db/schema/remote/publish';
import {
  SearchCard as LocalSearchCard,
  SearchCardLocalization as LocalSearchCardLocalization,
} from '@tcg-cards/db/schema/shared/yugioh/search';

import { activateSearchPublication, markSearchPublicationUnavailable } from '../search-publication';
import { resolveYugiohPublishTarget } from '../runtime/desktop-database';
import { getYugiohLocalDb } from './yugioh-local-db';
import type { ReportProgress } from './publish-progress';
import { requireYugiohPublishTarget } from './publish-target';

/** Shared publish stream used by Yu-Gi-Oh! domain publication. */
const YUGIOH_PUBLISH_TYPE = 'card_data';

/** Shared publish ledger generation identity recorded for Yu-Gi-Oh! card data. */
const YUGIOH_GENERATION_FINGERPRINT = 'yugioh-card-data/v1';

/** Shared publish ledger generation order used by the single Yu-Gi-Oh! stream. */
const YUGIOH_GENERATION_ORDER = 1;

/** Complete shared-domain card bundle included in local and remote manifests. */
export interface PublishCardRow {
  card:          typeof LocalCard.$inferSelect;
  localizations: Array<typeof LocalCardLocalization.$inferSelect>;
  nameVariants:  Array<typeof LocalCardNameVariant.$inferSelect>;
}

/** Aggregate row counts retained for one publish plan. */
export interface CardPublishCounts {
  totalRowCount:     number;
  changedRowCount:   number;
  insertedRowCount:  number;
  updatedRowCount:   number;
  unchangedRowCount: number;
}

/** One deterministic publish action for a local card row. */
export interface CardPublishPlanRow {
  cardId:          string;
  rowHash:         string;
  previousRowHash: string | null;
  action:          'insert' | 'update' | 'unchanged';
}

/** Complete deterministic card publication plan. */
export interface CardPublishPlan {
  rows:         CardPublishPlanRow[];
  counts:       CardPublishCounts;
  manifestHash: string;
}

/** Publish batch summary returned to desktop clients. */
export interface YugiohPublishReport extends CardPublishCounts {
  batchId:              string;
  game:                 string;
  target:               string;
  targetFingerprint:    string;
  manifestHash:         string;
  previousManifestHash: string | null;
  status:               'planning' | 'applying' | 'completed' | 'failed';
  error:                string | null;
  createdAt:            string;
  completedAt:          string | null;
  pendingRowCount?:     number;
}

/** Remote card identity drift that requires manual target cleanup. */
export class RemoteIdentityDriftError extends Error {
  /** Builds one target drift error without exposing connection details. */
  constructor(message: string) {
    super(message);
    this.name = 'RemoteIdentityDriftError';
  }
}

/** Lowercase SHA-256 digest of one canonical JSON value. */
function hashJson(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/** Stable JSON-safe domain fields retained in each card row hash. */
function serializableCard(card: PublishCardRow) {
  return {
    card: {
      ...card.card,
      setcode:               card.card.setcode?.toString() ?? null,
      primaryImageDeletedAt: card.card.primaryImageDeletedAt?.toISOString() ?? null,
      createdAt:             card.card.createdAt.toISOString(),
      updatedAt:             card.card.updatedAt.toISOString(),
      deletedAt:             card.card.deletedAt?.toISOString() ?? null,
    },
    localizations: [...card.localizations]
      .sort((left, right) => left.locale.localeCompare(right.locale, 'en') || left.source.localeCompare(right.source, 'en'))
      .map(localization => ({
        ...localization,
        createdAt: localization.createdAt.toISOString(),
        updatedAt: localization.updatedAt.toISOString(),
        deletedAt: localization.deletedAt?.toISOString() ?? null,
      })),
    nameVariants: [...card.nameVariants]
      .sort((left, right) => left.kind.localeCompare(right.kind, 'en'))
      .map(variant => ({
        ...variant,
        createdAt: variant.createdAt.toISOString(),
        updatedAt: variant.updatedAt.toISOString(),
        deletedAt: variant.deletedAt?.toISOString() ?? null,
      })),
  };
}

/** Deterministic hash covering every shared-domain field in one card row. */
export function hashCardRow(card: PublishCardRow) {
  return hashJson(serializableCard(card));
}

/** Current card rows compared with the previous completed baseline. */
export function buildCardPublishPlan(
  cards: PublishCardRow[],
  previous: Map<string, string>,
): CardPublishPlan {
  const sorted = [...cards].sort((left, right) => left.card.id.localeCompare(right.card.id, 'en'));
  const currentIds = new Set(sorted.map(card => card.card.id));

  for (const cardId of previous.keys()) {
    if (!currentIds.has(cardId)) {
      throw new Error(`Local card ${cardId} disappeared instead of being soft-deleted.`);
    }
  }

  const rows = sorted.map(card => {
    const rowHash = hashCardRow(card);
    const previousRowHash = previous.get(card.card.id) ?? null;
    const action = previousRowHash == null
      ? 'insert' as const
      : previousRowHash === rowHash
        ? 'unchanged' as const
        : 'update' as const;

    return {
      cardId: card.card.id,
      rowHash,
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
    manifestHash: hashJson(rows.map(row => ({ cardId: row.cardId, rowHash: row.rowHash }))),
  };
}

/** Remote IDs and unique external identifiers checked against local authority. */
export function assertRemoteIdentityCompatible(
  localCards: PublishCardRow[],
  remoteCards: PublishCardRow[],
) {
  const localById = new Map(localCards.map(card => [card.card.id, card]));
  const localByCid = new Map(localCards
    .filter(card => card.card.cid != null)
    .map(card => [card.card.cid!, card.card.id]));
  const localByPassword = new Map(localCards
    .filter(card => card.card.password != null)
    .map(card => [card.card.password!, card.card.id]));

  for (const remote of remoteCards) {
    if (!localById.has(remote.card.id)) {
      throw new RemoteIdentityDriftError(
        `Remote card ${remote.card.id} does not exist in the local authoritative dataset.`,
      );
    }

    if (remote.card.cid != null) {
      const localCardId = localByCid.get(remote.card.cid);

      if (localCardId != null && localCardId !== remote.card.id) {
        throw new RemoteIdentityDriftError(
          `Remote cid ${remote.card.cid} belongs to card ${remote.card.id}, but local assigns it to ${localCardId}.`,
        );
      }
    }

    if (remote.card.password != null) {
      const localCardId = localByPassword.get(remote.card.password);

      if (localCardId != null && localCardId !== remote.card.id) {
        throw new RemoteIdentityDriftError(
          `Remote password ${remote.card.password} belongs to card ${remote.card.id}, but local assigns it to ${localCardId}.`,
        );
      }
    }
  }
}

/** Remote ledger and live card manifest checked against the local publish baseline. */
export function assertRemoteLedgerCompatible(input: {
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
      throw new RemoteIdentityDriftError('Remote target contains publication state without a local baseline.');
    }

    return;
  }

  if (input.ledger == null) {
    throw new RemoteIdentityDriftError('Remote publish ledger is missing for the local baseline.');
  }

  if (input.ledger.target !== input.targetEnvironment
    || input.ledger.targetFingerprint !== input.targetFingerprint) {
    throw new RemoteIdentityDriftError('Remote publish ledger belongs to a different target identity.');
  }

  if (input.ledger.manifestHash !== input.expectedManifestHash) {
    throw new RemoteIdentityDriftError('Remote publish ledger differs from the local baseline.');
  }

  if (!input.allowIntermediateManifest && (input.remoteManifestHash !== input.ledger.manifestHash
    || input.remoteRowCount !== input.ledger.totalRowCount)) {
    throw new RemoteIdentityDriftError('Remote card manifest differs from its last publish ledger.');
  }
}

/** Intermediate remote rows constrained to the baseline or current resumable plan. */
export function assertRemoteRowsRecoverable(
  remoteCards: PublishCardRow[],
  rows: Array<{
    cardId:          string;
    previousRowHash: string | null;
    rowHash:         string;
    status:          string;
  }>,
) {
  const remoteById = new Map(remoteCards.map(card => [card.card.id, card]));

  for (const row of rows) {
    const remote = remoteById.get(row.cardId);

    if (row.status !== 'pending' && row.status !== 'applied' && row.status !== 'skipped') {
      throw new RemoteIdentityDriftError(`Publish row ${row.cardId} has unsupported recovery status ${row.status}.`);
    }

    if (remote == null) {
      if (row.status !== 'pending' || row.previousRowHash != null) {
        throw new RemoteIdentityDriftError(`Remote card ${row.cardId} disappeared during publish recovery.`);
      }

      continue;
    }

    const remoteHash = hashCardRow(remote);

    if (row.status !== 'pending' && remoteHash !== row.rowHash) {
      throw new RemoteIdentityDriftError(
        `Applied remote card ${row.cardId} no longer matches its planned row.`,
      );
    }

    if (row.status === 'pending' && remoteHash !== row.rowHash && remoteHash !== row.previousRowHash) {
      throw new RemoteIdentityDriftError(
        `Remote card ${row.cardId} differs from both the baseline and the planned row.`,
      );
    }
  }
}

/** Pending publish rows selected in stable card-ID order for recovery. */
export function selectResumablePublishRows<T extends { cardId: string, status: string }>(rows: T[]) {
  return rows
    .filter(row => row.status === 'pending')
    .sort((left, right) => left.cardId.localeCompare(right.cardId, 'en'));
}

/** Failed publish chunk described for batch and per-card recovery diagnostics. */
export function describePublishChunkFailure(cardIds: string[], error: unknown) {
  const rowError = error instanceof Error ? error.message : String(error);
  const ids = [...cardIds].sort().join(', ');

  return {
    batchError: `Cards ${ids} failed: ${rowError}`,
    rowError,
  };
}

/** Final remote manifest and row count required to match the local snapshot. */
export function assertPublishedManifest(
  localManifestHash: string,
  localRowCount: number,
  remoteManifestHash: string,
  remoteRowCount: number,
) {
  if (remoteManifestHash !== localManifestHash) {
    throw new Error(`Remote manifest ${remoteManifestHash} does not match local manifest ${localManifestHash}.`);
  }

  if (remoteRowCount !== localRowCount) {
    throw new Error(`Remote row count ${remoteRowCount} does not match local row count ${localRowCount}.`);
  }
}

/** Publish batch database row converted into the stable desktop report shape. */
function buildPublishReport(batch: typeof PublishBatch.$inferSelect): YugiohPublishReport {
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

/** Card facts copied from one local bundle while preserving its authoritative ID. */
export function buildRemoteCardValues(card: PublishCardRow) {
  return {
    ...card.card,
  };
}

const remoteConflictValues = {
  cid:                     sql`excluded.cid`,
  password:                sql`excluded.password`,
  ambit:                   sql`excluded.ambit`,
  ot:                      sql`excluded.ot`,
  setcode:                 sql`excluded.setcode`,
  typeMain:                sql`excluded.type_main`,
  typeSub:                 sql`excluded.type_sub`,
  attack:                  sql`excluded.attack`,
  defense:                 sql`excluded.defense`,
  level:                   sql`excluded.level`,
  race:                    sql`excluded.race`,
  attribute:               sql`excluded.attribute`,
  legalities:              sql`excluded.legalities`,
  primaryImageR2Bucket:    sql`excluded.primary_image_r2_bucket`,
  primaryImageR2Key:       sql`excluded.primary_image_r2_key`,
  primaryImageContentType: sql`excluded.primary_image_content_type`,
  primaryImageByteSize:    sql`excluded.primary_image_byte_size`,
  primaryImageWidth:       sql`excluded.primary_image_width`,
  primaryImageHeight:      sql`excluded.primary_image_height`,
  primaryImageSha256:      sql`excluded.primary_image_sha256`,
  primaryImageDeletedAt:   sql`excluded.primary_image_deleted_at`,
  createdAt:               sql`excluded.created_at`,
  updatedAt:               sql`excluded.updated_at`,
  deletedAt:               sql`excluded.deleted_at`,
};

/** Localized rows copied to remote while preserving their composite identity. */
function buildRemoteLocalizationValues(card: PublishCardRow) {
  return card.localizations.map(localization => ({
    cardId:       localization.cardId,
    locale:       localization.locale,
    source:       localization.source,
    name:         localization.name,
    rubyName:     localization.rubyName,
    typeline:     localization.typeline,
    pendulumText: localization.pendulumText,
    text:         localization.text,
    createdAt:    localization.createdAt,
    updatedAt:    localization.updatedAt,
    deletedAt:    localization.deletedAt,
  }));
}

/** Searchable name-variant rows copied to remote with their named identity intact. */
function buildRemoteNameVariantValues(card: PublishCardRow) {
  return card.nameVariants.map(variant => ({
    cardId:    variant.cardId,
    locale:    variant.locale,
    kind:      variant.kind,
    name:      variant.name,
    createdAt: variant.createdAt,
    updatedAt: variant.updatedAt,
    deletedAt: variant.deletedAt,
  }));
}

const remoteSearchCardConflictValues = Object.fromEntries(
  Object.entries(getColumns(LocalSearchCard))
    .filter(([key]) => key !== 'cardId' && key !== 'createdAt')
    .map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]),
);

const remoteSearchLocalizationConflictValues = Object.fromEntries(
  Object.entries(getColumns(LocalSearchCardLocalization))
    .filter(([key]) => key !== 'cardId' && key !== 'locale' && key !== 'source' && key !== 'createdAt')
    .map(([key, column]) => [key, sql`excluded.${sql.identifier(column.name)}`]),
);

const remoteLocalizationConflictValues = {
  name:         sql`excluded.name`,
  rubyName:     sql`excluded.ruby_name`,
  typeline:     sql`excluded.typeline`,
  pendulumText: sql`excluded.pendulum_text`,
  text:         sql`excluded.text`,
  createdAt:    sql`excluded.created_at`,
  updatedAt:    sql`excluded.updated_at`,
  deletedAt:    sql`excluded.deleted_at`,
};

const remoteNameVariantConflictValues = {
  name:      sql`excluded.name`,
  createdAt: sql`excluded.created_at`,
  updatedAt: sql`excluded.updated_at`,
  deletedAt: sql`excluded.deleted_at`,
};

/** Array split into bounded chunks for database writes. */
function chunkValues<T>(values: T[], size: number) {
  const chunks: T[][] = [];

  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }

  return chunks;
}

/** Groups shared card rows and their dependent rows into deterministic publication bundles. */
function buildPublishCards(
  cards: Array<typeof LocalCard.$inferSelect>,
  localizations: Array<typeof LocalCardLocalization.$inferSelect>,
  nameVariants: Array<typeof LocalCardNameVariant.$inferSelect>,
): PublishCardRow[] {
  const localizationsByCardId = new Map<string, Array<typeof LocalCardLocalization.$inferSelect>>();
  const nameVariantsByCardId = new Map<string, Array<typeof LocalCardNameVariant.$inferSelect>>();

  for (const localization of localizations) {
    const values = localizationsByCardId.get(localization.cardId) ?? [];
    values.push(localization);
    localizationsByCardId.set(localization.cardId, values);
  }

  for (const variant of nameVariants) {
    const values = nameVariantsByCardId.get(variant.cardId) ?? [];
    values.push(variant);
    nameVariantsByCardId.set(variant.cardId, values);
  }

  return cards.map(card => ({
    card,
    localizations: localizationsByCardId.get(card.id) ?? [],
    nameVariants:  nameVariantsByCardId.get(card.id) ?? [],
  }));
}

/** Complete local card bundles loaded for one deterministic publication snapshot. */
async function loadLocalPublishCards(db: ReturnType<typeof getYugiohLocalDb>) {
  const [cards, localizations, nameVariants] = await Promise.all([
    db.select().from(LocalCard).orderBy(asc(LocalCard.id)),
    db.select().from(LocalCardLocalization).orderBy(asc(LocalCardLocalization.cardId)),
    db.select().from(LocalCardNameVariant).orderBy(asc(LocalCardNameVariant.cardId)),
  ]);

  return buildPublishCards(cards, localizations, nameVariants);
}

/** Complete remote card bundles loaded for publication verification and recovery. */
async function loadRemotePublishCards(db: ReturnType<typeof createDb>) {
  const [cards, localizations, nameVariants] = await Promise.all([
    db.select().from(RemoteCard).orderBy(asc(RemoteCard.id)),
    db.select().from(RemoteCardLocalization).orderBy(asc(RemoteCardLocalization.cardId)),
    db.select().from(RemoteCardNameVariant).orderBy(asc(RemoteCardNameVariant.cardId)),
  ]);

  return buildPublishCards(cards, localizations, nameVariants);
}

/** Previous completed per-card hashes loaded for one publish target. */
async function loadPreviousHashes(
  db: ReturnType<typeof getYugiohLocalDb>,
  game: string,
  target: string,
) {
  const baseline = await db.select()
    .from(PublishBaseline)
    .where(and(eq(PublishBaseline.game, game), eq(PublishBaseline.target, target)))
    .limit(1)
    .then(rows => rows[0] ?? null);

  if (baseline == null) {
    return { baseline, hashes: new Map<string, string>() };
  }

  const rows = await db.select({
    cardId:  PublishBatchRow.cardId,
    rowHash: PublishBatchRow.rowHash,
  })
    .from(PublishBatchRow)
    .where(eq(PublishBatchRow.batchId, baseline.batchId));

  return {
    baseline,
    hashes: new Map(rows.map(row => [row.cardId, row.rowHash])),
  };
}

/** One complete local card snapshot planned and persisted before remote writes. */
export async function createYugiohPublishPlan(targetName?: string) {
  const destination = requireYugiohPublishTarget(targetName);
  const db = getYugiohLocalDb();
  const cards = await loadLocalPublishCards(db);
  const { baseline, hashes } = await loadPreviousHashes(db, destination.game, destination.target);
  const plan = buildCardPublishPlan(cards, hashes);
  const batch = await db.insert(PublishBatch).values({
    game:                 destination.game,
    target:               destination.target,
    targetFingerprint:    destination.targetFingerprint,
    manifestHash:         plan.manifestHash,
    previousManifestHash: baseline?.manifestHash ?? null,
    ...plan.counts,
  }).returning().then(rows => rows[0]);

  if (batch == null) {
    throw new Error('Publish batch creation did not return a batch ID.');
  }

  for (const chunk of chunkValues(plan.rows, 500)) {
    await db.insert(PublishBatchRow).values(chunk.map(row => ({
      batchId:         batch.id,
      cardId:          row.cardId,
      rowHash:         row.rowHash,
      previousRowHash: row.previousRowHash,
      action:          row.action,
      status:          row.action === 'unchanged' ? 'skipped' as const : 'pending' as const,
      appliedAt:       row.action === 'unchanged' ? new Date() : null,
    })));
  }

  return buildPublishReport(batch);
}

/** Batch marked failed after a non-resumable planning or target verification error. */
async function failPublishBatch(
  db: ReturnType<typeof getYugiohLocalDb>,
  batchId: string,
  error: unknown,
) {
  const message = error instanceof Error ? error.message : String(error);

  await db.update(PublishBatch)
    .set({ status: 'failed', error: message, updatedAt: new Date() })
    .where(eq(PublishBatch.id, batchId));
}

/** Mirrors the local active search projection rows onto the remote search tables. */
async function syncRemoteSearchProjection(
  localDb: ReturnType<typeof getYugiohLocalDb>,
  remoteDb: ReturnType<typeof createDb>,
  progress?: ReportProgress,
) {
  await progress?.('search', 0, 1);
  const now = new Date();
  await remoteDb.transaction(async tx => {
    await tx.update(LocalSearchCardLocalization)
      .set({ deletedAt: now, updatedAt: now })
      .where(isNull(LocalSearchCardLocalization.deletedAt));
    await tx.update(LocalSearchCard)
      .set({ deletedAt: now, updatedAt: now })
      .where(isNull(LocalSearchCard.deletedAt));
  });
  const cards = await localDb.select().from(LocalSearchCard).orderBy(asc(LocalSearchCard.cardId));
  const localizations = await localDb.select().from(LocalSearchCardLocalization)
    .where(isNull(LocalSearchCardLocalization.deletedAt))
    .orderBy(
      asc(LocalSearchCardLocalization.cardId),
      asc(LocalSearchCardLocalization.locale),
      asc(LocalSearchCardLocalization.source),
    );
  const total = cards.length + localizations.length;
  let done = 0;
  await progress?.('search', done, total);
  for (const chunk of chunkValues(cards, 500)) {
    await remoteDb.insert(LocalSearchCard)
      .values(chunk)
      .onConflictDoUpdate({
        target: LocalSearchCard.cardId,
        set:    remoteSearchCardConflictValues,
      });
    done += chunk.length;
    await progress?.('search', done, total);
  }
  for (const chunk of chunkValues(localizations, 1000)) {
    await remoteDb.insert(LocalSearchCardLocalization)
      .values(chunk)
      .onConflictDoUpdate({
        target: [
          LocalSearchCardLocalization.cardId,
          LocalSearchCardLocalization.locale,
          LocalSearchCardLocalization.source,
        ],
        set: remoteSearchLocalizationConflictValues,
      });
    done += chunk.length;
    await progress?.('search', done, total);
  }
}

/** Planned local rows applied to the verified remote with resumable chunks. */
export async function executeYugiohPublishBatch(
  batchId: string,
  options?: { operatorUserId?: string, target?: string, onProgress?: ReportProgress },
) {
  const localDb = getYugiohLocalDb();
  const batch = await localDb.select()
    .from(PublishBatch)
    .where(eq(PublishBatch.id, batchId))
    .limit(1)
    .then(rows => rows[0]);

  if (batch == null) {
    throw new Error(`Publish batch ${batchId} does not exist.`);
  }

  const target = requireYugiohPublishTarget(options?.target ?? batch.target);

  if (batch.status === 'completed') {
    return buildPublishReport(batch);
  }

  if (batch.game !== target.game
    || batch.target !== target.target
    || batch.targetFingerprint !== target.targetFingerprint) {
    const error = new RemoteIdentityDriftError('Configured publish target no longer matches the planned batch.');
    await failPublishBatch(localDb, batch.id, error);
    throw error;
  }

  // The issuer binds an account target independently of its temporary PostgreSQL login.
  if (target.kind === 'direct') {
    const liveTarget = await resolveYugiohPublishTarget(target);
    if (liveTarget.targetFingerprint !== target.targetFingerprint) {
      const error = new RemoteIdentityDriftError('发布目标与保存的配置不一致，请检查连接设置。');
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }
  }

  const remoteDb = createDb(target.connectionString);

  try {
    const localCards = await loadLocalPublishCards(localDb);
    const currentManifest = buildCardPublishPlan(localCards, new Map()).manifestHash;

    if (currentManifest !== batch.manifestHash) {
      const error = new Error('Local card data changed after the publish plan was created.');
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }

    const batchRows = await localDb.select()
      .from(PublishBatchRow)
      .where(eq(PublishBatchRow.batchId, batch.id))
      .orderBy(asc(PublishBatchRow.cardId));

    const remoteCards = await loadRemotePublishCards(remoteDb);
    const remoteLedger = await remoteDb.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, target.game),
        eq(PublishLedger.target, target.target),
        eq(PublishLedger.publishType, YUGIOH_PUBLISH_TYPE),
      ))
      .limit(1)
      .then(rows => rows[0] ?? null);
    const remotePlan = buildCardPublishPlan(remoteCards, new Map());

    try {
      assertRemoteIdentityCompatible(localCards, remoteCards);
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
        assertRemoteRowsRecoverable(remoteCards, batchRows);
      }
    } catch (error) {
      await failPublishBatch(localDb, batch.id, error);
      throw error;
    }

    await localDb.update(PublishBatch)
      .set({ status: 'applying', startedAt: batch.startedAt ?? new Date(), error: null, updatedAt: new Date() })
      .where(eq(PublishBatch.id, batch.id));

    const pending = selectResumablePublishRows(batchRows);
    const cardsById = new Map(localCards.map(card => [card.card.id, card]));
    const chunks = chunkValues(pending, 500);
    const total = batch.changedRowCount;
    let completedCount = total - pending.length;
    await options?.onProgress?.('prepare', 1, 1);
    await options?.onProgress?.('cards', completedCount, total);
    await markSearchPublicationUnavailable(remoteDb, 'yugioh');

    for (const chunk of chunks) {
      const cards = chunk.map(row => {
        const card = cardsById.get(row.cardId);

        if (card == null) {
          throw new Error(`Planned local card ${row.cardId} is missing.`);
        }

        return card;
      });

      try {
        await remoteDb.transaction(async tx => {
          const cardIds = cards.map(card => card.card.id);
          const localizations = cards.flatMap(buildRemoteLocalizationValues);
          const nameVariants = cards.flatMap(buildRemoteNameVariantValues);

          await tx.insert(RemoteCard)
            .values(cards.map(buildRemoteCardValues))
            .onConflictDoUpdate({
              target: RemoteCard.id,
              set:    remoteConflictValues,
            });

          await tx.update(RemoteCardLocalization)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(inArray(RemoteCardLocalization.cardId, cardIds));
          await tx.update(RemoteCardNameVariant)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(inArray(RemoteCardNameVariant.cardId, cardIds));

          if (localizations.length > 0) {
            await tx.insert(RemoteCardLocalization)
              .values(localizations)
              .onConflictDoUpdate({
                target: [RemoteCardLocalization.cardId, RemoteCardLocalization.locale, RemoteCardLocalization.source],
                set:    remoteLocalizationConflictValues,
              });
          }

          if (nameVariants.length > 0) {
            await tx.insert(RemoteCardNameVariant)
              .values(nameVariants)
              .onConflictDoUpdate({
                target: [RemoteCardNameVariant.cardId, RemoteCardNameVariant.locale, RemoteCardNameVariant.kind],
                set:    remoteNameVariantConflictValues,
              });
          }
        });

        const appliedAt = new Date();

        await localDb.update(PublishBatchRow)
          .set({ status: 'applied', appliedAt, updatedAt: appliedAt, error: null })
          .where(and(
            eq(PublishBatchRow.batchId, batch.id),
            inArray(PublishBatchRow.cardId, chunk.map(row => row.cardId)),
          ));
      } catch (error) {
        const cardIds = chunk.map(row => row.cardId);
        const failure = describePublishChunkFailure(cardIds, error);

        await localDb.update(PublishBatchRow)
          .set({ error: failure.rowError, updatedAt: new Date() })
          .where(and(
            eq(PublishBatchRow.batchId, batch.id),
            inArray(PublishBatchRow.cardId, cardIds),
          ));

        await localDb.update(PublishBatch)
          .set({ error: failure.batchError, updatedAt: new Date() })
          .where(eq(PublishBatch.id, batch.id));
        throw error;
      }

      completedCount += chunk.length;
      await options?.onProgress?.('cards', completedCount, total, true);
    }

    await syncRemoteSearchProjection(localDb, remoteDb, options?.onProgress);
    await options?.onProgress?.('verify', 0, 1);
    const finalRemoteCards = await loadRemotePublishCards(remoteDb);
    const remoteManifest = buildCardPublishPlan(finalRemoteCards, new Map()).manifestHash;

    assertPublishedManifest(
      batch.manifestHash,
      batch.totalRowCount,
      remoteManifest,
      finalRemoteCards.length,
    );

    const publishedAt = new Date();

    await remoteDb.transaction(async tx => {
      await tx.insert(PublishLedger).values({
        game:                  target.game,
        target:                target.target,
        publishType:           YUGIOH_PUBLISH_TYPE,
        targetFingerprint:     target.targetFingerprint,
        batchId:               batch.id,
        operatorUserId:        options?.operatorUserId ?? null,
        // The shared ledger schema carries a Hearthstone build range; Yu-Gi-Oh!
        // has no build concept, so a placeholder range satisfies the NOT NULL gates.
        buildMin:              1,
        buildMax:              1,
        generationFingerprint: YUGIOH_GENERATION_FINGERPRINT,
        generationOrder:       YUGIOH_GENERATION_ORDER,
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
          generationFingerprint: YUGIOH_GENERATION_FINGERPRINT,
          generationOrder:       YUGIOH_GENERATION_ORDER,
          manifestHash:          batch.manifestHash,
          totalRowCount:         batch.totalRowCount,
          changedRowCount:       batch.changedRowCount,
          publishedAt,
          updatedAt:             publishedAt,
        },
      });
      await activateSearchPublication(
        localDb as unknown as Parameters<typeof activateSearchPublication>[0],
        tx as unknown as Parameters<typeof activateSearchPublication>[1],
        'yugioh',
      );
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
      throw new Error('Completed publish batch could not be reloaded.');
    }

    await options?.onProgress?.('verify', 1, 1);
    return buildPublishReport(completed);
  } finally {
    await remoteDb.$client.end({ timeout: 1 });
  }
}

/** Existing incomplete batch resumed before any new publish plan is created. */
export async function publishYugiohCards(options?: {
  operatorUserId?: string;
  target?:         string;
  onProgress?:     ReportProgress;
}) {
  await options?.onProgress?.('prepare', 0, 1);
  // Check the local conflict key before a remote commit can leave an older client without a baseline.
  const [key] = await getYugiohLocalDb().execute(sql`
    select array_agg(a.attname::text order by a.attname) = array['game', 'target'] as ready
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.conrelid = 'yugioh_data.publish_baselines'::regclass and c.contype = 'p'
  `);
  if (key?.ready !== true) {
    throw new Error('请先更新本地数据库，再发布游戏王卡牌。');
  }

  const incomplete = await getIncompleteYugiohPublishBatch(options?.target);

  if (incomplete != null) {
    return await executeYugiohPublishBatch(incomplete.batchId, options);
  }

  const plan = await createYugiohPublishPlan(options?.target);
  return await executeYugiohPublishBatch(plan.batchId, options);
}

/** Recent local publish batches for one configured target. */
export async function listYugiohPublishBatches(limit = 20, targetName?: string) {
  const target = requireYugiohPublishTarget(targetName);
  const rows = await getYugiohLocalDb().select()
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
export async function getIncompleteYugiohPublishBatch(targetName?: string) {
  const target = requireYugiohPublishTarget(targetName);
  const batch = await getYugiohLocalDb().select()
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

  const pendingRowCount = await getYugiohLocalDb().select({ value: sql<number>`count(*)::int` })
    .from(PublishBatchRow)
    .where(and(
      eq(PublishBatchRow.batchId, batch.id),
      eq(PublishBatchRow.status, 'pending'),
    ))
    .then(rows => rows[0]?.value ?? 0);

  return { ...buildPublishReport(batch), pendingRowCount };
}
