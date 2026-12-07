import { and, eq, sql } from 'drizzle-orm';

import { EntityRelation } from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hearthstone/hsdata-local-db';

/**
 * Card ids that are Battlegrounds hero skins. The client links each skin to its
 * base hero through the `battlegrounds-skin-base` relation; the base hero has no
 * such incoming link, so the relation distinguishes skins from base heroes.
 */
export async function loadBattlegroundsHeroSkinCardIds(
  database: LocalDb,
  build: number,
  trackQuery: () => void = () => {},
): Promise<ReadonlySet<string> | null> {
  trackQuery();
  const rows = await database.selectDistinct({ cardId: EntityRelation.sourceId })
    .from(EntityRelation)
    .where(and(
      eq(EntityRelation.relation, 'battlegrounds-skin-base'),
      sql<boolean>`${build} = any(${EntityRelation.version})`,
    ));
  const cardIds = rows.map(row => row.cardId);
  return cardIds.length > 0 ? new Set(cardIds) : null;
}
