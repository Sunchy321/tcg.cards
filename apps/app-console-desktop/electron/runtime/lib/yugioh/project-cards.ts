import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { groupBy } from 'lodash-es';

import type { CardLocalization } from '@tcg-cards/db/schema/local/yugioh';
import { Card, CardSource, ImportBatch, ImportFailure } from '@tcg-cards/db/schema/local/yugioh';
import { deriveYugiohAmbit, deriveYugiohCardTypes } from '@tcg-cards/shared/yugioh/card-type';
import { formatYugiohTypeline } from '@tcg-cards/shared/yugioh/card-text';
import { normalBlackLusterSoldier, projectIdentities } from '@tcg-cards/shared/yugioh/identity';
import { readCardSnapshots, readEvidence } from '@tcg-cards/shared/yugioh/snapshots';

import { createYugiohProjectionProgress, type YugiohProjectionProgress } from '../../../../shared/yugioh-projection-progress';
import { parseCardsJson } from './cards-source';
import { loadOfficialLocalizations, writeLocalizations } from './project-localizations';
import { projectChineseLocalizations } from './localizations';
import { readYgoproLocalizations } from './ygopro-localizations';

import type { YugiohLocalDb } from './yugioh-local-db';
import type { CdbFacts } from '@tcg-cards/shared/yugioh/snapshots';

/** Reserves known CIDs for their current canonical card and rejects ambiguous writes. */
export function planCardWrites<T extends { cardId: string, cid: number | null }>(
  candidates: T[],
  existing: { id: string, cid: number | null }[],
) {
  const byId = new Map(existing.map(card => [card.id, card.cid]));
  const byCid = new Map(existing.flatMap(card => card.cid == null ? [] : [[card.cid, card.id]] as const));
  const cards: T[] = [];
  const conflicts: string[] = [];

  for (const card of candidates) {
    const previousCid = byId.get(card.cardId);
    const owner = card.cid == null ? undefined : byCid.get(card.cid);

    if ((owner !== undefined && owner !== card.cardId) || (previousCid != null && card.cid != null && previousCid !== card.cid)) {
      conflicts.push(card.cardId);
    } else {
      cards.push({ ...card, cid: card.cid ?? previousCid ?? null });
    }
  }

  return { cards, conflicts };
}

/** Serializes source facts with integer precision for identity conflict review. */
function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? String(item) : item)).digest('hex');
}

/** Derives stored card fields, including the search ambit, from one source fact record. */
export function projectCardFacts(facts: CdbFacts) {
  const types = deriveYugiohCardTypes(facts.type);
  return {
    setcode:   facts.setcode,
    ...types,
    ambit:     deriveYugiohAmbit({ ot: facts.ot, ...types }),
    attack:    facts.attack,
    defense:   facts.defense,
    level:     facts.level,
    race:      facts.race,
    attribute: facts.attribute,
  };
}

/** Keeps the raw source bitmask alongside the stored card facts for source comparison. */
function sourceFacts(facts: CdbFacts) {
  return {
    ...projectCardFacts(facts),
    type: facts.type,
  };
}

/** Creates authoritative cards and their localizations in a single recoverable database transaction. */
export async function projectYugiohCards(db: YugiohLocalDb, directory: string, options?: {
  signal?:     AbortSignal;
  onProgress?: (progress: YugiohProjectionProgress) => void | Promise<void>;
}) {
  const { signal, onProgress } = options ?? {};
  const progress = createYugiohProjectionProgress(onProgress);
  await progress('read', 0, 5);
  signal?.throwIfAborted();
  const snapshots = readCardSnapshots(join(directory, 'ygopro-database'), join(directory, 'BabelCDB'));
  await progress('read', 1, 5);
  signal?.throwIfAborted();
  const ygocdb = readEvidence('ygocdb', join(directory, 'ygocdb.json'));
  await progress('read', 2, 5);
  signal?.throwIfAborted();
  const ygoprodeck = readEvidence('ygoprodeck', join(directory, 'ygoprodeck.json'));
  await progress('read', 3, 5);
  signal?.throwIfAborted();
  const ygopro = readYgoproLocalizations(directory);
  await progress('read', 4, 5);
  signal?.throwIfAborted();
  const identity = projectIdentities(snapshots.records, [...ygocdb.records, ...ygoprodeck.records]);
  const translations = parseCardsJson(ygocdb.text);
  const translationByCid = groupBy(translations.cards.filter(card => card.cid !== null), card => card.cid);
  const fingerprints = new Map(snapshots.sources.map(source => [`${source.source}:${source.dataset}`, source.sha256]));
  const conflictingFacts: string[] = [];
  const candidates = identity.cards.flatMap(card => {
    const facts = card.records.flatMap(record => {
      const value = snapshots.facts.get(record);
      return value ? [value] : [];
    });

    // Two released snapshots claiming the same identity must agree before either can update it.
    if (!facts[0] || facts.some(record => digest(sourceFacts(record)) !== digest(sourceFacts(facts[0]!)))) {
      conflictingFacts.push(card.cardId);
      return [];
    }

    return [{ ...card, facts: facts[0] }];
  });

  if (candidates.length === 0) {
    throw new Error('没有可整理的卡牌，请核对游戏王数据目录中的资料。');
  }

  await progress('read', 5, 5);

  const result = await db.transaction(async tx => {
    signal?.throwIfAborted();
    const [schema] = await tx.execute<{ ready: boolean }>(sql`
      select count(*) = 3 as ready from information_schema.columns
      where (table_schema, table_name, column_name, data_type) in (
        ('yugioh', 'cards', 'id', 'text'),
        ('yugioh', 'card_localizations', 'source', 'text'),
        ('yugioh_data', 'card_sources', 'dataset', 'text')
      )
    `);
    if (!schema?.ready) {
      throw new Error('本地卡牌库需要更新，暂时无法整理卡牌。');
    }

    const existing = await tx.select({ id: Card.id, cid: Card.cid, password: Card.password }).from(Card);
    const passwordOwners = new Map(existing.flatMap(card => card.password == null ? [] : [[card.password, card.id]] as const));
    const plan = planCardWrites(candidates, existing);
    const sourceMappings = await tx.select().from(CardSource).where(inArray(CardSource.source, ['ygopro', 'babelcdb']));
    const mapped = new Map(sourceMappings.map(row => [`${row.source}:${row.dataset}:${row.sourceRecordId}`, row.cardId]));
    const conflictingMappings: string[] = [];
    const cards = plan.cards.filter(card => {
      const available = [...card.records, ...card.aliases].every(record => {
        const owner = mapped.get(`${record.source}:${record.dataset}:${record.sourceRecordId}`);
        return owner === undefined || owner === card.cardId;
      });
      if (!available) {
        conflictingMappings.push(card.cardId);
      }
      return available;
    });
    const now = new Date();
    const [batch] = await tx.insert(ImportBatch).values({
      source:            'ygopro',
      sourceUrl:         directory,
      archiveHash:       digest([...snapshots.sources, ygocdb.source, ygoprodeck.source, ygopro.sha256]),
      sourceRecordCount: snapshots.records.length,
      status:            'running',
    }).returning({ id: ImportBatch.id });

    if (!batch) {
      throw new Error('无法保存本次卡牌整理结果。');
    }

    const reviews = [
      ...identity.conflicts.map(conflict => ({ reason: conflict.reason, payload: { ...conflict } })),
      ...conflictingFacts.map(cardId => ({ reason: 'card-facts-disagree', payload: { cardId } })),
      ...plan.conflicts.map(cardId => ({ reason: 'card-cid-already-assigned', payload: { cardId } })),
      ...conflictingMappings.map(cardId => ({ reason: 'source-already-mapped', payload: { cardId } })),
    ];
    for (let index = 0; index < reviews.length; index += 500) {
      signal?.throwIfAborted();
      await tx.insert(ImportFailure).values(reviews.slice(index, index + 500).map((review, offset) => ({
        batchId:        batch.id,
        sourceRecordId: `review:${index + offset}`,
        stage:          'identity',
        code:           review.reason,
        message:        '卡牌关联待核对。',
        payload:        review.payload,
      })));
    }

    /** Keeps compatibility with image lookups only when the independent source also supplies the exact code. */
    function imagePassword(card: (typeof cards)[number]) {
      // Normal Black Luster Soldier has a simulator code but no printed password.
      if (card.cardId === normalBlackLusterSoldier.code && card.cid === normalBlackLusterSoldier.cid) {
        return null;
      }

      const evidence = card.cid == null ? undefined : translationByCid[card.cid];
      const password = evidence?.length === 1 ? evidence[0]?.password : null;
      if (password !== card.cardId) {
        return null;
      }

      const owner = passwordOwners.get(password);
      return owner === undefined || owner === card.cardId ? password : null;
    }

    const nextPassword = sql`case
      when excluded.id = ${normalBlackLusterSoldier.code} and excluded.cid = ${normalBlackLusterSoldier.cid} then null
      else coalesce(${Card.password}, excluded.password) end`;
    let changed = 0;
    await progress('cards', 0, cards.length);
    for (let index = 0; index < cards.length; index += 500) {
      signal?.throwIfAborted();
      const chunk = cards.slice(index, index + 500);
      const written = await tx.insert(Card)
        .values(chunk.map(card => ({ id: card.cardId, cid: card.cid, password: imagePassword(card), ...projectCardFacts(card.facts) })))
        .onConflictDoUpdate({
          target: Card.id,
          set:    {
            cid:       sql`excluded.cid`,
            password:  nextPassword,
            ambit:     sql`excluded.ambit`,
            setcode:   sql`excluded.setcode`,
            typeMain:  sql`excluded.type_main`,
            typeSub:   sql`excluded.type_sub`,
            attack:    sql`excluded.attack`,
            defense:   sql`excluded.defense`,
            level:     sql`excluded.level`,
            race:      sql`excluded.race`,
            attribute: sql`excluded.attribute`,
            deletedAt: null,
            updatedAt: now,
          },
          setWhere: sql`(${Card.cid}, ${Card.ambit}, ${Card.setcode}, ${Card.typeMain}, ${Card.typeSub}, ${Card.attack}, ${Card.defense}, ${Card.level}, ${Card.race}, ${Card.attribute})
            is distinct from (excluded.cid, excluded.ambit, excluded.setcode, excluded.type_main, excluded.type_sub, excluded.attack, excluded.defense, excluded.level, excluded.race, excluded.attribute)
            or ${Card.password} is distinct from (${nextPassword})
            or ${Card.deletedAt} is not null`,
        }).returning({ id: Card.id });
      changed += written.length;

      await tx.insert(CardSource).values(chunk.flatMap(card => [...card.records, ...card.aliases].map(record => ({
        source:           record.source,
        dataset:          record.dataset,
        sourceRecordId:   record.sourceRecordId,
        cardId:           card.cardId,
        sourceHash:       fingerprints.get(`${record.source}:${record.dataset}`)!,
        firstSeenBatchId: batch.id,
        lastSeenBatchId:  batch.id,
      })))).onConflictDoUpdate({
        target: [CardSource.source, CardSource.dataset, CardSource.sourceRecordId],
        set:    { lastSeenBatchId: batch.id, retiredAt: null, updatedAt: now, sourceHash: sql`excluded.source_hash` },
      });
      await progress('cards', index + chunk.length, cards.length);
    }

    await progress('match', 0, 3);
    const official = await loadOfficialLocalizations(tx, cards.map(card => ({ id: card.cardId, cid: card.cid })), async completed => {
      signal?.throwIfAborted();
      await progress('match', completed, 3);
    });
    const officialKeys = new Set(official.rows.map(row => `${row.cardId}:${row.locale}`));
    const rows: (typeof CardLocalization.$inferInsert)[] = [...official.rows];
    for (const card of cards) {
      // A simulator code may identify different cards in the two databases.
      const english = snapshots.english.get(card.cardId);
      if (english?.name && english.type === card.facts.type && !officialKeys.has(`${card.cardId}:en`)) {
        rows.push({ cardId: card.cardId, locale: 'en', source: 'babelcdb', name: english.name, text: english.description });
      }

      const translation = ygopro.rows.get(card.cardId);
      if (translation) {
        rows.push(translation);
      }

      const community = card.cid == null ? undefined : translationByCid[card.cid];
      if (community?.length === 1 && community[0]) {
        const { scName, nwbbsName, cnocgName, mdName } = community[0];
        const official = scName && !officialKeys.has(`${card.cardId}:zhs`) ? { name: scName } : null;
        rows.push(...projectChineseLocalizations({ official, nwbbs: nwbbsName, cnocg: cnocgName, md: mdName })
          .map(row => ({ ...row, cardId: card.cardId })));
      }
    }

    await progress('match', 3, 3);
    const factsByCardId = new Map(cards.map(card => [card.cardId, card.facts]));
    const localizedRows = rows.map(row => {
      const facts = factsByCardId.get(row.cardId);
      return { ...row, typeline: facts ? formatYugiohTypeline(facts, row.locale) : null };
    });
    await progress('localizations', 0, localizedRows.length);
    const written = await writeLocalizations(tx, localizedRows, signal, completed => progress('localizations', completed, localizedRows.length));
    const existingIds = new Set(existing.map(card => card.id));
    const added = cards.filter(card => !existingIds.has(card.cardId)).length;
    const conflicts = reviews.length;

    await progress('commit', 0, 1);
    await tx.update(ImportBatch).set({
      status:       conflicts === 0 ? 'completed' : 'completed_with_errors',
      addedCount:   added,
      updatedCount: changed - added,
      skippedCount: cards.length - changed,
      failedCount:  conflicts,
      completedAt:  now,
      updatedAt:    now,
    }).where(eq(ImportBatch.id, batch.id));

    const [total] = await tx.select({ value: count() }).from(Card).where(isNull(Card.deletedAt));
    signal?.throwIfAborted();

    return { cards: total?.value ?? 0, added, updated: changed - added, written, unchanged: localizedRows.length - written, unmatched: official.unmatched, conflicts };
  }, { isolationLevel: 'repeatable read' });
  await progress('commit', 1, 1);
  return result;
}
