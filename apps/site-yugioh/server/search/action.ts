import { as as create } from '#search/server/action';

import { and, asc, inArray, isNull, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import type { AnyD1Database } from 'drizzle-orm/d1';

import { Card, CardLocalization } from '#schema/remote/yugioh';
import { yugiohLocale, yugiohSourceOrderFor } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';
import {
  cardSearchItem,
  essentialCardSearchItem,
  type CardSearchItem,
  type EssentialNormalResult,
  type EssentialCardSearchItem,
  type NormalResult,
} from '#model/yugioh/schema/search';

import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { ambitCeiling, searchWithAmbitCeiling } from '#search/server/ambit';
import type { SearchTimingRecorder } from '#search/server/timing';
import { compileQueryRequest } from '#search/server/translate';
import type { CommonServerCommand } from '#search/server/command';
import type { QueryRequest } from '#search/logical';

import { getCardDb } from '../utils/card-db';
import { cardStats, normalizeCardText, pickCardLocalization } from '../utils/card-display';
import { yugiohPgEssentialSearchAdapter, yugiohPgSearchAdapter } from './accelerated-adapter';
import { order as orderCommand } from './command-list';
import * as commands from './command-list';
import { YugiohD1EssentialSearchAdapter } from './d1/adapter';
import { CardSearchView, cardSearchViewRows } from './schema';

const as = create;

/** Carries the public search paging, display-language, and scope inputs. */
export type SearchOption = {
  page:        number;
  pageSize:    number;
  lang:        YugiohLocale;
  sourceOrder?: Record<string, string[]>;
  dsl:         string;
  timing?:     SearchTimingRecorder;
  ambit?:      Ambit;
  d1?:         AnyD1Database;
};

/** Selects one card's images only when the primary image still exists. */
function cardImage(card: {
  primaryImageR2Key: string | null;
  primaryImageSha256: string | null;
  primaryImageDeletedAt: Date | null;
}) {
  if (card.primaryImageR2Key == null || card.primaryImageDeletedAt != null) {
    return { imageKey: null, imageSha256: null };
  }

  return {
    imageKey:    card.primaryImageR2Key,
    imageSha256: card.primaryImageSha256,
  };
}

/** Normalizes the user's per-locale source-order preference map. */
function normalizeSourceOrders(sourceOrder: SearchOption['sourceOrder']) {
  const normalized: Partial<Record<YugiohLocale, string[]>> = {};

  for (const [localeValue, order] of Object.entries(sourceOrder ?? {})) {
    const locale = yugiohLocale.safeParse(localeValue).data;

    if (locale != null && Array.isArray(order)) {
      normalized[locale] = order;
    }
  }

  return normalized;
}

/** Measures one optional search execution stage when timing was requested. */
function measured<T>(
  timing: SearchTimingRecorder | undefined,
  key: string,
  operation: () => Promise<T>,
): Promise<T> {
  return timing == null ? operation() : timing.measure(key, operation);
}

/** Builds the displayed card name used as the stable name sort key. */
function displayNameSql(
  cardId: SQLWrapper,
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): SQL {
  const locales = [...new Set<YugiohLocale>([lang, 'ja', 'en'])];
  const names = locales.map(locale => {
    const sources = yugiohSourceOrderFor(locale, sourceOrders);
    const sourceRank = sources.length === 0
      ? sql`0`
      : sql`case ${sql.join(sources.map((source, index) => sql`when ${CardLocalization.source} = ${source} then ${index}`), sql` `)} else ${sources.length} end`;

    return sql`(
      select ${CardLocalization.name}
      from ${CardLocalization}
      where ${CardLocalization.cardId} = ${cardId}
        and ${CardLocalization.locale}::text = ${locale}
        and ${CardLocalization.deletedAt} is null
        and ${CardLocalization.name} is not null
        and btrim(${CardLocalization.name}) <> ''
      order by ${sourceRank} asc, ${CardLocalization.source} asc
      limit 1
    )`;
  });

  return sql`coalesce(${sql.join(names, sql`, `)})`;
}

/** Loads the basic result rows for ordered card ids with localized display fields. */
async function loadSearchItems(
  cardIds: string[],
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): Promise<CardSearchItem[]> {
  if (cardIds.length === 0) {
    return [];
  }

  const database = getCardDb();
  const [cards, localizations] = await Promise.all([
    database
      .select({
        id:                   Card.id,
        cid:                  Card.cid,
        password:             Card.password,
        typeMain:             Card.typeMain,
        typeSub:              Card.typeSub,
        attack:               Card.attack,
        defense:              Card.defense,
        level:                Card.level,
        race:                 Card.race,
        attribute:            Card.attribute,
        legalities:           Card.legalities,
        primaryImageR2Key:    Card.primaryImageR2Key,
        primaryImageSha256:   Card.primaryImageSha256,
        primaryImageDeletedAt: Card.primaryImageDeletedAt,
      })
      .from(Card)
      .where(inArray(Card.id, cardIds)),
    database
      .select({
        cardId:       CardLocalization.cardId,
        locale:       CardLocalization.locale,
        source:       CardLocalization.source,
        name:         CardLocalization.name,
        rubyName:     CardLocalization.rubyName,
        typeline:     CardLocalization.typeline,
        text:         CardLocalization.text,
        pendulumText: CardLocalization.pendulumText,
      })
      .from(CardLocalization)
      .where(and(
        inArray(CardLocalization.cardId, cardIds),
        isNull(CardLocalization.deletedAt),
      ))
      .orderBy(asc(CardLocalization.source)),
  ]);

  const cardById = new Map(cards.map(card => [card.id, card]));
  const localizationsByCard = new Map<string, typeof localizations>();
  for (const localization of localizations) {
    const rows = localizationsByCard.get(localization.cardId) ?? [];
    rows.push(localization);
    localizationsByCard.set(localization.cardId, rows);
  }

  return cardIds.flatMap(cardId => {
    const card = cardById.get(cardId);
    if (card == null) {
      return [];
    }

    const localization = pickCardLocalization(
      localizationsByCard.get(cardId) ?? [],
      lang,
      sourceOrders,
    );
    const image = cardImage(card);
    const item = {
      cardId:       card.id,
      imageKey:     image.imageKey,
      imageSha256:  image.imageSha256,
      locale:       localization?.locale as YugiohLocale | undefined ?? null,
      source:       localization?.source ?? null,
      name:         localization?.name ?? null,
      typeline:     localization?.typeline ?? null,
      text:         localization?.text != null ? normalizeCardText(localization.text) : null,
      pendulumText: localization?.pendulumText != null ? normalizeCardText(localization.pendulumText) : null,
      typeMain:     card.typeMain,
      typeSub:      card.typeSub,
      attribute:    card.attribute,
      race:         card.race,
      stats:        cardStats(card),
      cid:          card.cid,
      password:     card.password,
      rubyName:     localization?.rubyName ?? null,
      legalities:   card.legalities,
    };

    return [cardSearchItem.parse(item)];
  });
}

/** Runs the original PostgreSQL search over cards and localization records. */
export const search = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<NormalResult> => {
    const startTime = Date.now();
    const { page, pageSize, lang, dsl, ambit } = options;
    const sourceOrders = normalizeSourceOrders(options.sourceOrder);
    const { explicit, pinned } = detectAmbit(dsl);
    const orderByAction = post.find(action => action.phase === 'order-by')?.action
      ?? orderCommand.call({
        operator:  ':',
        qualifier: [],
        value:     'id+',
      }, {
        meta:  {},
        table: CardSearchView,
      });

    const executeSearch = async (ceiling: Ambit | null) => {
      const database = getCardDb();
      const view = cardSearchViewRows(database).as('card_search_view');
      const visibleQuery = ceiling == null
        ? query
        : and(query, ambitCeiling(CardSearchView.ambit, ceiling))!;

      const distinctRows = database
        .selectDistinctOn([view.cardId], {
          cardId:   view.cardId,
          name:     displayNameSql(view.cardId, lang, sourceOrders).as('name'),
          level:    view.level,
          attack:   view.attack,
          defense:  view.defense,
          typeMain: view.typeMain,
          typeSub:  view.typeSub,
        })
        .from(view)
        .where(visibleQuery)
        .orderBy(view.cardId)
        .as('card_search_view');

      const pageQuery = database
        .select({ cardId: distinctRows.cardId })
        .from(distinctRows)
        .orderBy(...orderByAction)
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const countQuery = database
        .select({ count: sql<number>`count(distinct ${view.cardId})`.as('count') })
        .from(view)
        .where(visibleQuery);

      const [pageRows, countRows] = await Promise.all([
        measured(options.timing, 'database-result-query', () => pageQuery),
        measured(options.timing, 'database-count-query', () => countQuery),
      ]);

      return {
        cardIds: pageRows.map(row => row.cardId),
        total:   Number(countRows[0]?.count ?? 0),
      };
    };

    const { landing, result } = await searchWithAmbitCeiling({
      pinned,
      explicit,
      start: ambit,
      run:   executeSearch,
    });

    const rows = await measured(
      options.timing,
      'result-shaping',
      () => loadSearchItems(result.cardIds, lang, sourceOrders),
    );

    return {
      result: rows,
      total:  result.total,
      page,
      totalPage: Math.ceil(result.total / pageSize),
      elapsed: Date.now() - startTime,
      ambit:  landing,
    };
  }, { acceleratedAdapter: yugiohPgSearchAdapter });

/** Shapes the compact list-only result rows used by the search page. */
export const essential = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<EssentialNormalResult> => {
    const result = await search.handler(query, post, options);
    const essentialRows = result.result.map(row =>
      essentialCardSearchItem.strip().parse(row) as EssentialCardSearchItem);

    return {
      ...result,
      result: essentialRows,
    };
  }, {
    localAdapter:       new YugiohD1EssentialSearchAdapter(runPgEssential),
    acceleratedAdapter: yugiohPgEssentialSearchAdapter,
  });

/** Recompiles the original essential path when the projected tables disappear after activation. */
async function runOriginalEssential(
  request: QueryRequest,
  options: SearchOption,
): Promise<EssentialNormalResult> {
  const compiled = compileQueryRequest(
    request,
    Object.values(commands) as CommonServerCommand[],
    CardSearchView,
  );
  return essential.handler(compiled.query ?? sql`TRUE`, compiled.post, options);
}

/** Reuses PostgreSQL acceleration when available and otherwise preserves the original essential reader. */
async function runPgEssential(
  request: QueryRequest,
  options: SearchOption,
): Promise<EssentialNormalResult> {
  return yugiohPgEssentialSearchAdapter.plan(request).type === 'exact'
    ? yugiohPgEssentialSearchAdapter.execute(request, options)
    : runOriginalEssential(request, options);
}
