import { formatName, sourceLabel } from '@tcg-cards/model/yugioh/schema/format';
import { announcementId, affectedFormats, isGenesys } from '@tcg-cards/model/yugioh/schema/announcement';
import { readPublished } from '../../../utils/announcements';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import { getCardDb } from '../../../utils/card-db';
import { readCardNames } from '../../../utils/card-names';

export default defineEventHandler(async event => {
  const id = announcementId.safeParse(getRouterParam(event, 'id'));
  const db = getCardDb();
  const row = id.success ? await readPublished(db, id.data) : null;
  if (!row?.projection) {
    throw createError({ statusCode: 404, statusMessage: 'Announcement not found' });
  }

  const locale = yugiohLocale.safeParse(getQuery(event).locale).data ?? 'ja';
  const ids = [...new Set([...row.items, ...row.projection].map(change => change.cardId))];
  const cardName = await readCardNames(db, ids, locale);

  return {
    name: row.name,
    format: row.format,
    source: row.source,
    sourceLabel: sourceLabel(row.source),
    date: row.date,
    effectiveDate: row.effectiveDate,
    link: row.link,
    entries: row.items.map(item => ({ ...item, name: cardName(item.cardId) })),
    mode: row.mode,
    points: isGenesys(row.format),
    sections: affectedFormats(row.format).map(format => ({
      format,
      name: formatName(format),
      items: (row.projection ?? []).filter(change => (change.formatId ?? 'ocg') === format)
        .map(change => ({ ...change, name: cardName(change.cardId) })),
    })),
  };
});
