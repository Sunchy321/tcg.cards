import { eq } from 'drizzle-orm';
import type { createDb } from '@tcg-cards/db';
import { Format } from '@tcg-cards/db/schema/remote/yugioh';
import { formatGroups } from '@tcg-cards/model/yugioh/schema/format';
import type { YugiohLocale } from '@tcg-cards/model/user-config';
import catalog from '../../app/data/yugioh-sets.json';
import { readChanges } from './announcements';

/** Published site database. */
type Db = ReturnType<typeof createDb>;

/** Keeps the selector and card history on the same localized names. */
export async function readFormatNames(db: Db, locale: YugiohLocale) {
  const rows = await db.select({
    formatId: Format.formatId,
    localization: Format.localization,
  }).from(Format);

  return new Map(rows.map(({ formatId, localization }) => {
    const name = localization.find(row => row.lang === locale)
      ?? localization.find(row => row.lang === 'zhs')
      ?? localization[0];

    return [formatId, name?.name ?? formatId];
  }));
}

/** Loads only the selected format's pool, restrictions and published timeline. */
export async function readFormat(db: Db, formatId: string, locale: YugiohLocale) {
  const [row] = await db.select().from(Format).where(eq(Format.formatId, formatId));
  if (!row) {
    return null;
  }

  const [names, changes] = await Promise.all([
    readFormatNames(db, locale),
    readChanges(db, undefined, formatId),
  ]);
  const groups = formatGroups.map(group => group.flatMap(value => {
    const label = names.get(value);
    return label ? [{ value, label }] : [];
  })).filter(group => group.length);

  return {
    formatId,
    name: names.get(formatId) ?? formatId,
    groups,
    birthday: row.birthday,
    deathdate: row.deathdate,
    sets: row.sets ?? [],
    banlist: row.banlist,
    changes,
  };
}

/** Keeps effective-date order, including publication order for same-day changes. */
export async function readCardHistory(db: Db, cardId: string, locale: YugiohLocale) {
  const changes = await readChanges(db, cardId);
  if (!changes.length) {
    return [];
  }

  const names = await readFormatNames(db, locale);
  return changes.map(change => ({
    ...change,
    formatName: names.get(change.formatId) ?? change.formatId,
  }));
}

/** Match verified pack IDs exactly because later reprints can share a set code. */
export function formatSets(ids: string[]) {
  const sets = new Set(ids);
  const packs: { id: string; name: string }[] = catalog;
  return sets.size ? packs.filter(pack => sets.has(pack.id)).map(({ id, name }) => ({ id, name })) : [];
}
