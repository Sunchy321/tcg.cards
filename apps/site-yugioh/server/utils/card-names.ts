import { and, inArray, isNull } from 'drizzle-orm';
import type { createDb } from '@tcg-cards/db';
import { CardLocalization as L } from '@tcg-cards/db/schema/remote/yugioh';
import type { YugiohLocale } from '@tcg-cards/model/user-config';
import { pickCardLocalization } from './card-display';

/** Resolves the cards in one published list with a single localization query. */
export async function readCardNames(db: ReturnType<typeof createDb>, ids: string[], locale: YugiohLocale) {
  const names = await db.select({
    cardId: L.cardId,
    locale: L.locale,
    source: L.source,
    name: L.name,
  }).from(L).where(and(inArray(L.cardId, ids), isNull(L.deletedAt)));
  const byCard = new Map<string, typeof names>();
  for (const name of names) {
    const group = byCard.get(name.cardId) ?? [];
    group.push(name);
    byCard.set(name.cardId, group);
  }

  /** Resolves one display name with the same fallback as the card page. */
  function cardName(cardId: string) {
    return pickCardLocalization(byCard.get(cardId) ?? [], locale)?.name ?? cardId;
  }

  return cardName;
}
