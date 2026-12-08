import { and, eq, inArray, notLike, sql } from 'drizzle-orm';

import { Entity, EntityRelation, Set as HearthstoneSet } from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hsdata-local-db';

/** Maps each card to every other version that shares its display identity. */
export type CardVariants = ReadonlyMap<string, readonly string[]>;

/**
 * Loads the display pairing for reprints: core prints (CORE/CORE_HIDDEN) and
 * Caverns of Time reprints (set cot). Only `copy-from` expresses reprint
 * identity; `count-as-copy-of` is a deck-rule relation and is not included.
 */
export async function loadCardVariants(db: LocalDb): Promise<CardVariants> {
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
      sql`(${HearthstoneSet.rawName} in ('CORE', 'CORE_HIDDEN') or ${Entity.set} = 'cot')`,
      sql`(${Entity.collectible} or ${HearthstoneSet.rawName} = 'CORE_HIDDEN')`,
      inArray(Entity.type, ['minion', 'spell', 'weapon', 'location'] as const),
      notLike(Entity.cardId, 'Story\\_%'),
      notLike(Entity.cardId, 'BOM\\_%'),
      notLike(Entity.cardId, 'WORK\\_%'),
      notLike(Entity.cardId, 'VAN\\_%'),
      sql`exists (
        select 1 from ${Entity} as target
        where target.card_id = ${EntityRelation.targetId}
          and target.collectible
          and target."set" <> 'van'
          and target.card_id not like 'Story\\_%'
          and target.card_id not like 'VAN\\_%'
      )`,
    ));

  const groups = new Map<string, Set<string>>();
  for (const { sourceId, targetId } of links) {
    const members = new Set([...(groups.get(targetId) ?? [targetId]), ...(groups.get(sourceId) ?? [sourceId])]);
    for (const member of members) {
      groups.set(member, members);
    }
  }
  return new Map([...groups].map(([id, members]) => [id, [...members].sort()]));
}
