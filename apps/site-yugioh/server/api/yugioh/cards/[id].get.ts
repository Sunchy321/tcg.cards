import { and, asc, eq, isNull } from 'drizzle-orm';

import { Card, CardLocalization } from '@tcg-cards/db/schema/remote/yugioh';
import { yugiohLocale, yugiohSourceOrderFor } from '@tcg-cards/model/user-config';
import type { YugiohLocale } from '@tcg-cards/model/user-config';

import { readCardHistory, readFormatNames } from '../../../utils/formats';
import { getCardDb } from '../../../utils/card-db';
import { cardStats, normalizeCardText, pickCardLocalization } from '../../../utils/card-display';

export default defineEventHandler(async event => {
  const id = getRouterParam(event, 'id');

  if (!id || !/^\d+$/.test(id)) {
    throw createError({ statusCode: 404, statusMessage: 'Card not found' });
  }

  const db = getCardDb();
  const rows = await db
    .select({
      card: {
        id:                 Card.id,
        cid:                Card.cid,
        password:           Card.password,
        typeMain:           Card.typeMain,
        typeSub:            Card.typeSub,
        level:              Card.level,
        attack:             Card.attack,
        defense:            Card.defense,
        imageKey:           Card.primaryImageR2Key,
        imageHash:          Card.primaryImageSha256,
        imageDeletedAt:     Card.primaryImageDeletedAt,
        race:               Card.race,
        attribute:          Card.attribute,
        legalities:         Card.legalities,
      },
      localization: {
        locale:              CardLocalization.locale,
        source:              CardLocalization.source,
        name:                CardLocalization.name,
        rubyName:            CardLocalization.rubyName,
        typeline:            CardLocalization.typeline,
        text:                CardLocalization.text,
        pendulumText:        CardLocalization.pendulumText,
      },
    })
    .from(Card)
    .leftJoin(CardLocalization, and(eq(CardLocalization.cardId, Card.id), isNull(CardLocalization.deletedAt)))
    .where(and(eq(Card.id, id), isNull(Card.deletedAt)))
    .orderBy(asc(CardLocalization.source));

  const card = rows[0]?.card;

  if (!card) {
    throw createError({ statusCode: 404, statusMessage: 'Card not found' });
  }

  const query = getQuery(event);
  const preferred = yugiohLocale.safeParse(query.locale).data ?? yugiohLocale.enum.ja;
  const sourceOrders = parseSourceOrders(query.sourceOrder);
  const selectedSource = typeof query.source === 'string' ? query.source : undefined;
  const localizations = rows.flatMap(row => row.localization ?? []);
  const localization = pickCardLocalization(localizations, preferred, sourceOrders, selectedSource);
  const localizationOptions = yugiohLocale.options.flatMap(locale => {
    const localeRows = localizations.filter(row => row.locale === locale);
    if (!localeRows.some(row => hasText(row.name))) {
      return [];
    }

    const sources = [...new Set(localeRows.filter(hasLocalizationContent).map(row => row.source))];
    const sourcePriority = new Map(yugiohSourceOrderFor(locale, sourceOrders).map((source, index) => [source, index]));
    sources.sort((left, right) => (sourcePriority.get(left) ?? Number.MAX_SAFE_INTEGER) - (sourcePriority.get(right) ?? Number.MAX_SAFE_INTEGER));

    return [{ locale, sources }];
  });
  const [formatNames, history] = await Promise.all([
    readFormatNames(db, preferred),
    readCardHistory(db, id, preferred),
  ]);

  return {
    id:        card.id,
    cid:       card.cid,
    password:  card.password,
    typeMain:  card.typeMain,
    typeSub:   card.typeSub,
    race:      card.race,
    attribute: card.attribute,
    image:    card.imageKey && card.imageDeletedAt == null
      ? { key: card.imageKey, version: card.imageHash }
      : null,
    locale:    localization?.locale ?? null,
    source:    localization?.source ?? null,
    name:      localization?.name ?? null,
    rubyName:  localization?.rubyName ?? null,
    typeline:  localization?.typeline ?? null,
    text:      localization ? normalizeCardText(localization.text) : null,
    pendulumText: localization ? normalizeCardText(localization.pendulumText) : null,
    localizationOptions,
    stats: cardStats(card),
    legalities: card.legalities,
    formatNames: Object.fromEntries(formatNames),
    history,
  };
});

/** Reads the per-language source preferences sent with the card request. */
function parseSourceOrders(value: unknown): Partial<Record<YugiohLocale, string[]>> {
  if (typeof value !== 'string') {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }

  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }

  const result: Partial<Record<YugiohLocale, string[]>> = {};
  for (const [localeValue, orderValue] of Object.entries(parsed)) {
    const locale = yugiohLocale.safeParse(localeValue).data;
    if (!locale || !Array.isArray(orderValue)) {
      continue;
    }
    result[locale] = orderValue.filter((source): source is string => typeof source === 'string');
  }

  return result;
}

/** Recognizes non-empty localized values. */
function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Detects whether a source row contributes any visible card text. */
function hasLocalizationContent(row: {
  name: string | null;
  typeline: string | null;
  text: string | null;
  pendulumText: string | null;
}) {
  return [row.name, row.typeline, row.text, row.pendulumText].some(hasText);
}
