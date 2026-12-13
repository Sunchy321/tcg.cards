import { yugiohLocale } from '@tcg-cards/model/user-config';
import { readFormat } from '../../../utils/formats';
import { getCardDb } from '../../../utils/card-db';
import { readCardNames } from '../../../utils/card-names';
import catalog from '../../../../app/data/yugioh-sets.json';

const packs: { id: string; name: string }[] = catalog;

export default defineEventHandler(async event => {
  const db = getCardDb();
  const locale = yugiohLocale.safeParse(getQuery(event).locale).data ?? 'ja';
  const format = await readFormat(db, getRouterParam(event, 'id') ?? '', locale);
  if (!format) {
    throw createError({ statusCode: 404, statusMessage: 'Format not found' });
  }

  const ids = [...new Set([...format.changes, ...format.banlist].map(change => change.cardId))];
  const cardName = await readCardNames(db, ids, locale);
  const sets = new Set(format.sets);

  return {
    ...format,
    today: new Date().toISOString().slice(0, 10),
    sets: sets.size ? packs.filter(pack => sets.has(pack.id)).map(({ id, name }) => ({ id, name })) : [],
    banlist: format.banlist.map(({ cardId, date, status }) => ({
      cardId,
      name: cardName(cardId),
      effectiveDate: date,
      status,
    })),
    changes: format.changes.map(change => ({ ...change, name: cardName(change.cardId) })),
  };
});
