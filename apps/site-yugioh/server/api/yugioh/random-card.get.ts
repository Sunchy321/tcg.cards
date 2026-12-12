import { and, eq, exists, isNull, sql } from 'drizzle-orm';

import { Card, CardLocalization } from '@tcg-cards/db/schema/remote/yugioh';

import { getCardDb } from '../../utils/card-db';

export default defineEventHandler(async event => {
  setResponseHeader(event, 'Cache-Control', 'no-store');

  const db = getCardDb();
  const namedLocalization = db.select({ id: CardLocalization.cardId })
    .from(CardLocalization)
    .where(and(
      eq(CardLocalization.cardId, Card.id),
      isNull(CardLocalization.deletedAt),
      sql`nullif(btrim(${CardLocalization.name}), '') is not null`,
    ));

  const [card] = await db.select({ id: Card.id })
    .from(Card)
    .where(and(isNull(Card.deletedAt), exists(namedLocalization)))
    .orderBy(sql`random()`)
    .limit(1);

  if (!card) {
    throw createError({ statusCode: 404, statusMessage: 'No card available' });
  }

  return card.id;
});
