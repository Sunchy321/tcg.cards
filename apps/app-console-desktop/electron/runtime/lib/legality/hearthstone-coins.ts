import { and, eq, sql } from 'drizzle-orm';

import { ExtractedCard, ExtractedCardTag } from '@tcg-cards/db/schema/local/hearthstone';
import { Tag } from '@tcg-cards/db/schema/shared/hearthstone/tag';

import type { LocalDb } from '../hearthstone/hsdata-local-db';

/** The client tag that marks every coin card art, including alternate skins. */
const coinSkinTagSlug = 'coin-skin';

/**
 * Card ids carrying the client `coin-skin` tag in one imported build. The tag
 * also covers the base Coin, Battlegrounds coin spells and the coin enchantment,
 * so callers still narrow by card type and set before treating an id as a skin.
 */
export async function loadCoinSkinCardIds(
  database: LocalDb,
  build: number,
  trackQuery: () => void = () => {},
): Promise<ReadonlySet<string> | null> {
  trackQuery();
  const rows = await database.selectDistinct({ cardId: ExtractedCard.cardId })
    .from(ExtractedCardTag)
    .innerJoin(ExtractedCard, eq(ExtractedCard.id, ExtractedCardTag.snapshotId))
    .innerJoin(Tag, eq(Tag.enumId, ExtractedCardTag.tagId))
    .where(and(
      sql<boolean>`${ExtractedCard.buildNumbers} @> ARRAY[${build}]::integer[]`,
      eq(Tag.slug, coinSkinTagSlug),
      eq(ExtractedCardTag.isReferenceTag, false),
    ));
  const cardIds = rows.map(row => row.cardId);
  return cardIds.length > 0 ? new Set(cardIds) : null;
}
