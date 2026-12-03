import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { groupBy } from 'lodash-es';

import { Card, CardPart } from '@tcg-cards/db/schema/local/magic';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { maxCharacteristicManaValue } from './magic-mana-value';

/** Reads the maximum characteristic mana value on the latest active version of each card. */
export async function loadCharacteristicManaValues(db: LocalDb, cardIds: string[]): Promise<Map<string, number | null>> {
  if (cardIds.length === 0) {
    return new Map();
  }

  const latest = db.selectDistinctOn([Card.cardId], {
    cardId:    Card.cardId,
    version:   Card.version,
    manaValue: Card.manaValue,
  }).from(Card).where(and(inArray(Card.cardId, cardIds), isNull(Card.deletedAt)))
    .orderBy(Card.cardId, desc(Card.version)).as('latest_card');
  const rows = await db.select({
    cardId:    latest.cardId,
    manaValue: latest.manaValue,
    // The first field distinguishes a missing joined part from a part with no stored mana value.
    part:      { partIndex: CardPart.partIndex, manaValue: CardPart.manaValue, cost: CardPart.cost, text: CardPart.text },
  }).from(latest).leftJoin(CardPart, and(
    eq(latest.cardId, CardPart.cardId),
    eq(latest.version, CardPart.version),
    isNull(CardPart.deletedAt),
  ));

  const byCard = groupBy(rows, row => row.cardId);
  return new Map(Object.entries(byCard).map(([cardId, group]) => [
    cardId, maxCharacteristicManaValue(group[0]!.manaValue, group.flatMap(row => row.part == null ? [] : [row.part])),
  ]));
}
