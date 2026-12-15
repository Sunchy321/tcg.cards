import { createHash } from 'node:crypto';

import {
  and,
  desc,
  eq,
  isNull,
  sql,
} from 'drizzle-orm';

import {
  Card,
  CardLocalization,
  CardSource,
  CnocgCards,
  ImportBatch,
  ImportFailure,
  ImportState,
} from '@tcg-cards/db/schema/local/yugioh';

import {
  downloadCardsSource,
  yugiohCardsSource,
  yugiohCardsUrl,
} from './cards-source';
import { formatYugiohTypeline } from '@tcg-cards/shared/yugioh/card-text';
import { projectChineseLocalizations } from './localizations';
import { getYugiohLocalDb } from './yugioh-local-db';

import type { NormalizedCard, SourceRecordFailure } from './cards-source';
import type { CnocgCachedCardData } from '@tcg-cards/model/yugioh/schema/data/cnocg';

/** Candidate internal IDs found while reconciling one source record. */
export interface CardIdentityCandidates {
  mappedCardId:   string | null;
  cidCardId:      string | null;
  passwordCardId: string | null;
}

/** Identity resolution result resolving a source record against projected cards. */
export type CardIdentity
  = | { kind: 'existing', cardId: string }
    | { kind: 'new' };

/** Import batch summary returned to desktop clients. */
export interface YugiohImportReport {
  batchId:           string;
  source:            string;
  sourceUrl:         string;
  archiveHash:       string | null;
  status:            'running' | 'completed' | 'completed_with_errors' | 'failed' | 'interrupted';
  sourceRecordCount: number;
  addedCount:        number;
  updatedCount:      number;
  skippedCount:      number;
  failedCount:       number;
  softDeletedCount:  number;
  error:             string | null;
  startedAt:         string;
  completedAt:       string | null;
}

/** Optional progress update emitted during one desktop import. */
export interface YugiohImportProgress {
  phase:           string;
  message:         string;
  completedCount?: number;
  totalCount?:     number;
}

/** Conflict raised when stable source identifiers point at different cards. */
export class CardIdentityConflictError extends Error {
  /** Builds one identity conflict safe for import failure reporting. */
  constructor(message: string) {
    super(message);
    this.name = 'CardIdentityConflictError';
  }
}

/** Whether one mapped card can skip a domain update during an identical import. */
export function shouldSkipCardImport(input: {
  sourceHash:         string;
  previousSourceHash: string | null;
  mappingRetired:     boolean;
  cardDeleted:        boolean;
}) {
  return input.previousSourceHash === input.sourceHash
    && !input.mappingRetired
    && !input.cardDeleted;
}

/** Stable identifier candidates resolved without considering any card name. */
export function resolveCardIdentity(candidates: CardIdentityCandidates): CardIdentity {
  const { mappedCardId, cidCardId, passwordCardId } = candidates;

  if (mappedCardId != null) {
    if (cidCardId != null && cidCardId !== mappedCardId) {
      throw new CardIdentityConflictError('cid resolves to a different card than the source mapping.');
    }

    if (passwordCardId != null && passwordCardId !== mappedCardId) {
      throw new CardIdentityConflictError('password resolves to a different card than the source mapping.');
    }

    return { kind: 'existing', cardId: mappedCardId };
  }

  if (cidCardId != null && passwordCardId != null && cidCardId !== passwordCardId) {
    throw new CardIdentityConflictError('cid and password resolve to different cards.');
  }

  const cardId = cidCardId ?? passwordCardId;
  return cardId == null ? { kind: 'new' } : { kind: 'existing', cardId };
}

/** Projects localized cards while keeping each Chinese translation attributable. */
export function projectCardLocalizations(card: NormalizedCard, cardId: string, official: CnocgCachedCardData | null = null) {
  const typelineFor = (locale: 'zhs' | 'ja' | 'en') => formatYugiohTypeline(card, locale);

  return [
    ...projectChineseLocalizations({
      official: official
        ? { name: official.cardName, text: official.cardText, pendulumText: official.pendulumText }
        : card.scName ? { name: card.scName } : null,
      nwbbs: card.nwbbsName,
      cnocg: card.cnocgName,
      md:    card.mdName,
    }).map(localization => ({ cardId, ...localization, typeline: typelineFor('zhs') })),
    ...(card.jpName != null || card.jpRuby != null
      ? [{
        cardId,
        locale:       'ja' as const,
        source:       '',
        name:         card.jpName,
        rubyName:     card.jpRuby,
        typeline:     typelineFor('ja'),
        pendulumText: null,
        text:         null,
      }]
      : []),
    ...(card.enName != null
      ? [{
        cardId,
        locale:       'en' as const,
        source:       '',
        name:         card.enName,
        rubyName:     null,
        typeline:     typelineFor('en'),
        pendulumText: null,
        text:         null,
      }]
      : []),
  ];
}

/** Upserts attributed translations without clearing text missing from this source. */
async function replaceCardContent(
  tx: Parameters<Parameters<ReturnType<typeof getYugiohLocalDb>['transaction']>[0]>[0],
  card: NormalizedCard,
  cardId: string,
  official: CnocgCachedCardData | null,
  now: Date,
) {
  const localizations = projectCardLocalizations(card, cardId, official);

  if (localizations.length === 0) {
    return;
  }

  await tx.insert(CardLocalization)
    .values(localizations)
    .onConflictDoUpdate({
      target: [CardLocalization.cardId, CardLocalization.locale, CardLocalization.source],
      set:    {
        name:         sql`coalesce(excluded.name, ${CardLocalization.name})`,
        rubyName:     sql`coalesce(excluded.ruby_name, ${CardLocalization.rubyName})`,
        typeline:     sql`coalesce(excluded.typeline, ${CardLocalization.typeline})`,
        pendulumText: sql`coalesce(excluded.pendulum_text, ${CardLocalization.pendulumText})`,
        text:         sql`coalesce(excluded.text, ${CardLocalization.text})`,
        deletedAt:    null,
        updatedAt:    now,
      },
    });
}

/** One database import batch row converted into the stable desktop report shape. */
function buildImportReport(batch: typeof ImportBatch.$inferSelect): YugiohImportReport {
  return {
    batchId:           batch.id,
    source:            batch.source,
    sourceUrl:         batch.sourceUrl,
    archiveHash:       batch.archiveHash,
    status:            batch.status,
    sourceRecordCount: batch.sourceRecordCount,
    addedCount:        batch.addedCount,
    updatedCount:      batch.updatedCount,
    skippedCount:      batch.skippedCount,
    failedCount:       batch.failedCount,
    softDeletedCount:  batch.softDeletedCount,
    error:             batch.error,
    startedAt:         batch.startedAt.toISOString(),
    completedAt:       batch.completedAt?.toISOString() ?? null,
  };
}

/** Unknown thrown value converted into a concise error message. */
function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Existing card ID selected by one optional unique external identifier. */
async function findCardId(
  tx: Parameters<Parameters<ReturnType<typeof getYugiohLocalDb>['transaction']>[0]>[0],
  column: typeof Card.cid | typeof Card.password | typeof Card.id,
  value: number | string | null,
) {
  if (value == null) {
    return null;
  }

  const row = await tx.select({ id: Card.id })
    .from(Card)
    .where(eq(column, value as never))
    .limit(1)
    .then(rows => rows[0]);

  return row?.id ?? null;
}

/** One normalized card applied atomically with its source mapping. */
async function applyCard(
  db: ReturnType<typeof getYugiohLocalDb>,
  batchId: string,
  card: NormalizedCard,
) {
  return await db.transaction(async tx => {
    const mapping = await tx.select()
      .from(CardSource)
      .where(and(
        eq(CardSource.source, yugiohCardsSource),
        eq(CardSource.dataset, ''),
        eq(CardSource.sourceRecordId, card.sourceRecordId),
      ))
      .limit(1)
      .then(rows => rows[0] ?? null);
    const cidCardId = await findCardId(tx, Card.cid, card.cid);
    const passwordCardId = await findCardId(tx, Card.password, card.password)
      ?? await findCardId(tx, Card.id, card.password);
    const identity = resolveCardIdentity({
      mappedCardId: mapping?.cardId ?? null,
      cidCardId,
      passwordCardId,
    });
    const [cached] = card.cid == null
      ? []
      : await tx.select({ data: CnocgCards.data }).from(CnocgCards).where(eq(CnocgCards.cid, card.cid));
    const official = cached?.data ?? null;
    // A refresh of the official text must invalidate an otherwise unchanged bulk row.
    const sourceHash = createHash('sha256')
      .update(JSON.stringify([card.sourceHash, official?.cardName, official?.cardText, official?.pendulumText]))
      .digest('hex');
    const now = new Date();

    if (identity.kind === 'new') {
      throw new CardIdentityConflictError('请先整理卡牌资料，再导入这张卡的译名。');
    }

    const existing = await tx.select({ cid: Card.cid, deletedAt: Card.deletedAt })
      .from(Card)
      .where(eq(Card.id, identity.cardId))
      .limit(1)
      .then(rows => rows[0]);

    if (existing == null || existing.deletedAt != null) {
      throw new Error(`Resolved card ${identity.cardId} is not available.`);
    }
    if (existing.cid != null && card.cid != null && existing.cid !== card.cid) {
      throw new CardIdentityConflictError('来源资料与已整理的卡牌编号不一致。');
    }

    const skipped = shouldSkipCardImport({
      sourceHash,
      previousSourceHash: mapping?.sourceHash ?? null,
      mappingRetired:     mapping?.retiredAt != null,
      cardDeleted:        existing.deletedAt != null,
    });

    if (skipped) {
      await tx.update(CardSource)
        .set({ lastSeenBatchId: batchId, updatedAt: now })
        .where(and(
          eq(CardSource.source, yugiohCardsSource),
          eq(CardSource.dataset, ''),
          eq(CardSource.sourceRecordId, card.sourceRecordId),
        ));

      return 'skipped' as const;
    }

    await replaceCardContent(tx, card, identity.cardId, official, now);

    if (mapping == null) {
      await tx.insert(CardSource).values({
        source:           yugiohCardsSource,
        dataset:          '',
        sourceRecordId:   card.sourceRecordId,
        cardId:           identity.cardId,
        sourceHash,
        firstSeenBatchId: batchId,
        lastSeenBatchId:  batchId,
      });
    } else {
      await tx.update(CardSource)
        .set({
          sourceHash,
          lastSeenBatchId: batchId,
          retiredAt:       null,
          updatedAt:       now,
        })
        .where(and(
          eq(CardSource.source, yugiohCardsSource),
          eq(CardSource.dataset, ''),
          eq(CardSource.sourceRecordId, card.sourceRecordId),
        ));
    }

    return 'updated' as const;
  });
}

/** One source-record failure inserted or replaced for the current batch. */
async function recordFailure(
  db: ReturnType<typeof getYugiohLocalDb>,
  batchId: string,
  failure: SourceRecordFailure,
) {
  await db.insert(ImportFailure).values({
    batchId,
    sourceRecordId: failure.sourceRecordId,
    stage:          failure.stage,
    code:           failure.code,
    message:        failure.message,
    payload:        failure.payload,
  }).onConflictDoUpdate({
    target: [ImportFailure.batchId, ImportFailure.sourceRecordId],
    set:    {
      stage:   failure.stage,
      code:    failure.code,
      message: failure.message,
      payload: failure.payload,
    },
  });
}

/** Retires missing community source mappings without modifying authoritative card facts. */
async function retireMissingMappings(
  db: ReturnType<typeof getYugiohLocalDb>,
  seenSourceRecordIds: Set<string>,
) {
  const active = await db.select({ sourceRecordId: CardSource.sourceRecordId })
    .from(CardSource)
    .where(and(eq(CardSource.source, yugiohCardsSource), eq(CardSource.dataset, ''), isNull(CardSource.retiredAt)));
  const now = new Date();

  for (const { sourceRecordId } of active) {
    if (!seenSourceRecordIds.has(sourceRecordId)) {
      await db.update(CardSource)
        .set({ retiredAt: now, updatedAt: now })
        .where(and(eq(CardSource.source, yugiohCardsSource), eq(CardSource.dataset, ''), eq(CardSource.sourceRecordId, sourceRecordId)));
    }
  }
}

/** Interrupted batches marked before a new desktop import begins. */
async function markInterruptedBatches(db: ReturnType<typeof getYugiohLocalDb>) {
  const now = new Date();

  await db.update(ImportBatch)
    .set({ status: 'interrupted', error: 'Desktop import process ended before completion.', completedAt: now, updatedAt: now })
    .where(eq(ImportBatch.status, 'running'));
}

/** Fixed cards.zip downloaded and idempotently imported into the local build database. */
export async function importYugiohCards(options?: {
  onProgress?: (progress: YugiohImportProgress) => unknown;
}) {
  const db = getYugiohLocalDb();
  const onProgress = options?.onProgress;

  await markInterruptedBatches(db);

  const batch = await db.insert(ImportBatch)
    .values({ source: yugiohCardsSource, sourceUrl: yugiohCardsUrl })
    .returning()
    .then(rows => rows[0]);

  if (batch == null) {
    throw new Error('Import batch creation did not return a batch ID.');
  }

  try {
    await onProgress?.({ phase: 'downloading', message: '正在下载 cards.zip…' });
    const source = await downloadCardsSource();

    await db.update(ImportBatch)
      .set({
        archiveHash:       source.archiveHash,
        etag:              source.etag,
        lastModified:      source.lastModified,
        unknownFields:     source.unknownFields,
        sourceRecordCount: source.seenSourceRecordIds.length,
        updatedAt:         new Date(),
      })
      .where(eq(ImportBatch.id, batch.id));

    const addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const failure of source.failures) {
      await recordFailure(db, batch.id, failure);
      failedCount += 1;
    }

    await onProgress?.({
      phase:          'importing',
      message:        '正在导入卡牌…',
      completedCount: 0,
      totalCount:     source.cards.length,
    });

    for (let index = 0; index < source.cards.length; index += 1) {
      const card = source.cards[index]!;

      try {
        const action = await applyCard(db, batch.id, card);

        if (action === 'updated') updatedCount += 1;
        if (action === 'skipped') skippedCount += 1;
      } catch (error) {
        await recordFailure(db, batch.id, {
          sourceRecordId: card.sourceRecordId,
          stage:          'write',
          code:           error instanceof CardIdentityConflictError ? 'IDENTITY_CONFLICT' : 'DATABASE_WRITE',
          message:        getErrorMessage(error),
          payload:        { cid: card.cid, password: card.password },
        });
        failedCount += 1;
      }

      if ((index + 1) % 100 === 0 || index + 1 === source.cards.length) {
        await onProgress?.({
          phase:          'importing',
          message:        '正在导入卡牌…',
          completedCount: index + 1,
          totalCount:     source.cards.length,
        });
      }
    }

    await onProgress?.({ phase: 'soft_deleting', message: '正在处理来源中消失的卡牌…' });
    await retireMissingMappings(
      db,
      new Set(source.seenSourceRecordIds),
    );
    const softDeletedCount = 0;
    const completedAt = new Date();
    const status = failedCount > 0 ? 'completed_with_errors' as const : 'completed' as const;

    await db.insert(ImportState).values({
      source:                yugiohCardsSource,
      sourceUrl:             yugiohCardsUrl,
      lastSuccessfulBatchId: batch.id,
      archiveHash:           source.archiveHash,
      etag:                  source.etag,
      lastModified:          source.lastModified,
      updatedAt:             completedAt,
    }).onConflictDoUpdate({
      target: ImportState.source,
      set:    {
        sourceUrl:             yugiohCardsUrl,
        lastSuccessfulBatchId: batch.id,
        archiveHash:           source.archiveHash,
        etag:                  source.etag,
        lastModified:          source.lastModified,
        updatedAt:             completedAt,
      },
    });

    const completed = await db.update(ImportBatch)
      .set({
        status,
        addedCount,
        updatedCount,
        skippedCount,
        failedCount,
        softDeletedCount,
        completedAt,
        updatedAt: completedAt,
      })
      .where(eq(ImportBatch.id, batch.id))
      .returning()
      .then(rows => rows[0]);

    if (completed == null) {
      throw new Error('Completed import batch could not be reloaded.');
    }

    await onProgress?.({ phase: 'completed', message: '卡牌导入完成。', completedCount: source.cards.length, totalCount: source.cards.length });
    return buildImportReport(completed);
  } catch (error) {
    const failedAt = new Date();
    const message = getErrorMessage(error);

    await db.update(ImportBatch)
      .set({ status: 'failed', error: message, completedAt: failedAt, updatedAt: failedAt })
      .where(eq(ImportBatch.id, batch.id));

    throw error;
  }
}

/** Recent local import batches ordered from newest to oldest. */
export async function listYugiohImportBatches(limit = 20) {
  const rows = await getYugiohLocalDb().select()
    .from(ImportBatch)
    .where(eq(ImportBatch.source, yugiohCardsSource))
    .orderBy(desc(ImportBatch.startedAt))
    .limit(limit);

  return rows.map(buildImportReport);
}

/** Most recent local import batch or null before the first import. */
export async function getLatestYugiohImportBatch() {
  return await listYugiohImportBatches(1).then(rows => rows[0] ?? null);
}
