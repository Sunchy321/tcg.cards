import { and, inArray, isNull } from 'drizzle-orm';
import { announcementId } from '@tcg-cards/model/yugioh/schema/announcement';
import { CardLocalization as L } from '@tcg-cards/db/schema/remote/yugioh';
import { readPublished } from '../../../utils/announcements';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import { getCardDb } from '../../../utils/card-db';
import { pickCardLocalization } from '../../../utils/card-display';

export default defineEventHandler(async event => {
  const id = announcementId.safeParse(getRouterParam(event, 'id'));
  const db = getCardDb();
  const row = id.success ? await readPublished(db, id.data) : null;
  if (!row?.projection) {
    throw createError({ statusCode: 404, statusMessage: 'Announcement not found' });
  }

  const locale = yugiohLocale.safeParse(getQuery(event).locale).data ?? 'ja';
  const ids = [...new Set([...row.items, ...row.projection].map(change => change.cardId))];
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

  return {
    name: row.name,
    source: row.source,
    date: row.date,
    effectiveDate: row.effectiveDate,
    link: row.link,
    entries: row.items.map(item => ({ ...item, name: cardName(item.cardId) })),
    mode: row.mode,
    items: row.projection.map(change => ({
      ...change,
      name: cardName(change.cardId),
    })),
  };
});
