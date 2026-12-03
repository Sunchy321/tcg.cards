import { and, eq, inArray, sql } from 'drizzle-orm';

import { Entity, EntityRelation, Set as HearthstoneSet } from '@tcg-cards/db/schema/local/hearthstone';
import type { Facts } from '@tcg-cards/model/legality/condition';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { attachHearthstonePoolFacts, currentHearthstoneFacts, hearthstoneFactsAtPatches, type HearthstoneEntityFact } from './bulk';
import type { HearthstoneLegalityHistory, HistoryQueryTracking } from './hearthstone-history-data';
import { loadHearthstonePoolFacts } from './hearthstone-pool-facts';

/** Maps each original or core card to all IDs that share its legality. */
export type HearthstoneCoreVersions = ReadonlyMap<string, readonly string[]>;

/** Reads client links from core-set entities across patches, including rotated core cards. */
export async function loadHearthstoneCoreVersions(db: LocalDb): Promise<HearthstoneCoreVersions> {
  const links = await db.selectDistinct({ sourceId: EntityRelation.sourceId, targetId: EntityRelation.targetId })
    .from(EntityRelation)
    .innerJoin(Entity, and(
      eq(Entity.cardId, EntityRelation.sourceId),
      eq(Entity.revisionHash, EntityRelation.sourceRevisionHash),
      sql`${Entity.version} && ${EntityRelation.version}`,
    ))
    .innerJoin(HearthstoneSet, eq(HearthstoneSet.setId, Entity.set))
    .where(and(
      inArray(EntityRelation.relation, ['copy-from', 'copy_from']),
      inArray(HearthstoneSet.rawName, ['CORE', 'CORE_HIDDEN']),
      sql`not exists (
        select 1 from ${Entity} as copy_target
        where copy_target.card_id = ${EntityRelation.targetId} and copy_target."set" = 'van'
      )`,
    ));

  // A card may have had more than one core printing. All links to its original share one group.
  const groups = new Map<string, Set<string>>();
  for (const { sourceId, targetId } of links) {
    const members = new Set([...(groups.get(targetId) ?? [targetId]), ...(groups.get(sourceId) ?? [sourceId])]);
    for (const member of members) {
      groups.set(member, members);
    }
  }
  return new Map([...groups].map(([id, members]) => [id, [...members].sort()]));
}

/** Supplies the complete variant facts for the patch a rule evaluates. */
export type HearthstoneCoreFacts = {
  current:  Facts[];
  byFormat: Record<string, Facts[]>;
};

/** Reads the versioned entity fields used by Hearthstone legality rules. */
export function readHearthstoneEntityFacts(db: LocalDb, cardIds: string[]) {
  return db.select({
    cardId:       Entity.cardId,
    version:      Entity.version,
    set:          Entity.set,
    type:         Entity.type,
    inBobsTavern: Entity.inBobsTavern,
    collectible:  Entity.collectible,
    rarity:       Entity.rarity,
    releaseDate:  HearthstoneSet.releaseDate,
  }).from(Entity)
    .leftJoin(HearthstoneSet, eq(HearthstoneSet.setId, Entity.set))
    .where(inArray(Entity.cardId, cardIds));
}

/** Prepares small shared snapshots once instead of fetching counterpart cards on each bulk page. */
export async function loadHearthstoneCoreFacts(
  db: LocalDb,
  versions: HearthstoneCoreVersions,
  history: HearthstoneLegalityHistory,
  tracking?: HistoryQueryTracking,
  membership?: ReadonlyMap<string, ReadonlySet<string>>,
  onlyCardIds?: string[],
): Promise<{ byCard: ReadonlyMap<string, HearthstoneCoreFacts>, entities: ReadonlyMap<string, HearthstoneEntityFact[]> }> {
  const cardIds = onlyCardIds == null
    ? [...versions.keys()]
    : [...new Set(onlyCardIds.flatMap(id => versions.get(id) ?? []))];
  const byCard = new Map<string, HearthstoneCoreFacts>();
  const entities = new Map<string, HearthstoneEntityFact[]>();
  if (cardIds.length === 0) {
    return { byCard, entities };
  }

  tracking?.onQuery?.();
  const [rows, pools] = await Promise.all([
    readHearthstoneEntityFacts(db, cardIds),
    loadHearthstonePoolFacts(db, cardIds, history.patchByFormat.battlegrounds ?? history.latestImportedBuildNumber,
      tracking?.onQuery, membership),
  ]);
  for (const row of rows) {
    const cardRows = entities.get(row.cardId) ?? [];
    cardRows.push(row);
    entities.set(row.cardId, cardRows);
  }

  const perVersion = new Map(cardIds.map(cardId => {
    const rows = entities.get(cardId) ?? [];
    const current = currentHearthstoneFacts(cardId, rows, history.latestImportedBuildNumber);
    const historical = hearthstoneFactsAtPatches(cardId, history.patchByFormat, history.formatFacts, rows);
    const attached = attachHearthstonePoolFacts({ ...history.formatFacts, ...current }, historical, pools[cardId]!);
    return [cardId, {
      ...attached,
      existsNow: rows.some(row => row.version.includes(history.latestImportedBuildNumber ?? -1)),
    }] as const;
  }));

  const seen = new Set<string>();
  const formatIds = new Set([...Object.keys(history.patchByFormat), 'battlegrounds']);
  for (const cardId of cardIds) {
    if (seen.has(cardId)) {
      continue;
    }
    const ids = versions.get(cardId)!;
    const facts = ids.map(id => perVersion.get(id)!);
    const current = facts.filter(version => version.existsNow).map(version => version.facts);
    const byFormat = Object.fromEntries([...formatIds].map(format => [
      format,
      facts.flatMap(version => {
        const atCutoff = version.formatFactsByFormat[format];
        const exists = atCutoff?.formatCardExists?.[format] ?? version.existsNow;
        return atCutoff != null && exists ? [atCutoff] : [];
      }),
    ]));
    const group = { current, byFormat };
    for (const id of ids) {
      seen.add(id);
      byCard.set(id, group);
    }
  }

  return { byCard, entities };
}

/** Attaches variant facts without changing the identity or other fields of the requested card. */
export function attachHearthstoneCoreFacts(
  attached: { facts: Facts, formatFactsByFormat: Record<string, Facts> },
  coreFacts: HearthstoneCoreFacts | undefined,
) {
  if (coreFacts == null) {
    return attached;
  }
  return {
    facts:               { ...attached.facts, cardVariants: coreFacts.current },
    formatFactsByFormat: Object.fromEntries(Object.entries(attached.formatFactsByFormat).map(([format, facts]) => [
      format,
      { ...facts, cardVariants: coreFacts.byFormat[format] ?? coreFacts.current },
    ])),
  };
}
