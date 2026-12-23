import { as as create } from '#search/server/action';

import { and, inArray, isNull, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import {
  Card,
  CardLocalization,
  Print,
  Set as PokemonSet,
  SetLocalization,
} from '#schema/remote/pokemon';
import { mainLocale, type Locale } from '@tcg-cards/model/pokemon/schema/basic';
import type { Card as CardModel, CardLocalization as CardLocalizationModel } from '@tcg-cards/model/pokemon/schema/card';
import type { Print as PrintModel } from '@tcg-cards/model/pokemon/schema/print';
import {
  cardSearchItem,
  essentialCardSearchItem,
  type CardSearchItem,
  type EssentialCardSearchItem,
  type EssentialNormalResult,
  type NormalResult,
} from '@tcg-cards/model/pokemon/schema/search';
import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { PostAction } from '#search/server/command';
import type { SearchTimingRecorder } from '#search/server/timing';
import { selectDefaultPrint } from '@tcg-cards/shared/pokemon/print-selection';

import { getPokemonDb } from '../utils/pokemon-db';
import { order as orderCommand } from './command-list';
import { CardSearchView, cardSearchViewRows } from './schema';

const as = create;

type Database = ReturnType<typeof createDb>;

/** Carries the public search paging, display-language, and scope inputs. */
export type SearchOption = {
  page:      number;
  pageSize:  number;
  lang:      Locale;
  dsl:       string;
  orderBy?:  string;
  timing?:   SearchTimingRecorder;
  ambit?:    Ambit;
  database?: Database;
};

/** Measures one optional search execution stage when timing was requested. */
function measured<T>(
  timing: SearchTimingRecorder | undefined,
  key: string,
  operation: () => PromiseLike<T>,
): Promise<T> {
  return timing == null
    ? Promise.resolve(operation())
    : timing.measure(key, operation);
}

/** Lists locale codes in display fallback order for one request language. */
function localeRankOrder(lang: string): string[] {
  return [...new Set([lang, 'ja', 'en', ...mainLocale.options])];
}

/** Builds the SQL CASE expression ranking locale codes in display fallback order. */
function localeRankCase(column: SQLWrapper, lang: string): SQL {
  const locales = localeRankOrder(lang);

  return sql`case ${column}::text ${sql.join(
    locales.map((locale, index) => sql`when ${locale} then ${index}`),
    sql` `,
  )} else ${locales.length} end`;
}

/** Builds the displayed localized name used as the stable name sort key. */
function displayNameSql(cardId: SQLWrapper, lang: string): SQL {
  return sql`(
    select ${CardLocalization.name}
    from ${CardLocalization}
    where ${CardLocalization.cardId} = ${cardId}
      and ${CardLocalization.deletedAt} is null
    order by ${localeRankCase(CardLocalization.locale, lang)} asc,
      ${CardLocalization.locale}::text asc
    limit 1
  )`;
}

/** Builds the ordering expressions that pick the best matching print for a card. */
function displayPrintOrder(
  columns: {
    printLang:        SQLWrapper;
    printReleaseDate: SQLWrapper;
    printStamp:       SQLWrapper;
    printRarity:      SQLWrapper;
    printNumber:      SQLWrapper;
    printSet:         SQLWrapper;
  },
  lang: string,
): SQL[] {
  return [
    sql`${localeRankCase(columns.printLang, lang)} asc`,
    sql`${columns.printReleaseDate} desc nulls last`,
    sql`(case when ${columns.printStamp} is not null and ${columns.printStamp} <> '' then 1 else 0 end) asc`,
    sql`(case when lower(btrim(regexp_replace(coalesce(${columns.printRarity}, ''), '\\s*\\([^)]*\\)\\s*$', ''))) = 'common' then 0 else 1 end) asc`,
    sql`(case when ${columns.printNumber} ~ '^[0-9]' then 0 else 1 end) asc`,
    sql`(case when ${columns.printNumber} ~ '^[0-9]' then substring(${columns.printNumber} from '^[0-9]+')::bigint else 0 end) asc`,
    sql`regexp_replace(${columns.printNumber}, '^[0-9]+', '') asc`,
    sql`${columns.printNumber} asc`,
    sql`${columns.printSet} asc`,
    sql`${columns.printLang}::text asc`,
  ];
}

/** Identifies one display print chosen for a card result. */
type DisplayPrintRef = {
  cardId: string;
  set:    string | null;
  number: string | null;
  lang:   string | null;
};

/** Converts a database Card row into the strict exportable model shape. */
function toCardModel(row: typeof Card.$inferSelect): CardModel {
  return {
    cardId:     row.cardId,
    ambit:      row.ambit,
    kind:       row.kind,
    subtype:    row.subtype,
    markers:    row.markers,
    stage:      row.stage,
    level:      row.level,
    hp:         row.hp,
    types:      row.types,
    abilities:  row.abilities,
    attacks:    row.attacks,
    weakness:   row.weakness,
    resistance: row.resistance,
    retreat:    row.retreat,
  };
}

/** Converts a database CardLocalization row into the strict exportable model shape. */
function toCardLocalizationModel(row: typeof CardLocalization.$inferSelect): CardLocalizationModel {
  return {
    cardId:      row.cardId,
    locale:      row.locale,
    name:        row.name,
    rubyName:    row.rubyName,
    evolvesFrom: row.evolvesFrom,
    abilities:   row.abilities,
    attacks:     row.attacks,
    effect:      row.effect,
    rules:       row.rules,
  };
}

/** Converts a database Print row into the strict exportable model shape. */
function toPrintModel(row: typeof Print.$inferSelect): PrintModel {
  return {
    cardId:         row.cardId,
    set:            row.set,
    number:         row.number,
    lang:           row.lang,
    releaseDate:    row.releaseDate,
    rarity:         row.rarity,
    regulationMark: row.regulationMark,
    stamp:          row.stamp,
    edition:        row.edition,
    editionMark:    row.editionMark,
    material:       row.material,
    errorState:     row.errorState,
    serialCode:     row.serialCode,
    printRun:       row.printRun,
    eReaderStrip:   row.eReaderStrip,
    artists:        row.artists,
    illustrationId: row.illustrationId,
    species:        row.species,
    printedText:    row.printedText,
    counterparts:   row.counterparts,
    finishes:       row.finishes,
    image:          row.image,
    finishImages:   row.finishImages,
    imageResources: row.imageResources,
    pieceGroupId:   row.pieceGroupId,
    pieceFormat:    row.pieceFormat,
    piecePosition:  row.piecePosition,
  };
}

/** Picks the display localization using the detail page fallback order. */
function pickDisplayLocalization<T extends { locale: string }>(
  rows: readonly T[],
  lang: string,
): T | null {
  let best: T | null = null;
  let bestRank = Number.POSITIVE_INFINITY;

  for (const row of rows) {
    const rank = localeRankOrder(lang).indexOf(row.locale);
    const normalizedRank = rank === -1 ? localeRankOrder(lang).length : rank;

    if (normalizedRank < bestRank) {
      best = row;
      bestRank = normalizedRank;
    }
  }

  return best;
}

/** Picks the best localized set name for the requested language. */
function localizedSetName(
  rows: ReadonlyArray<{ lang: string, name: string }>,
  lang: string,
): string | null {
  return rows.find(row => row.lang === lang)?.name
    ?? rows.find(row => row.lang === 'en')?.name
    ?? rows[0]?.name
    ?? null;
}

/** Loads and shapes complete and compact rows for one page of display print references. */
async function loadSearchItems(
  database: Database,
  refs: readonly DisplayPrintRef[],
  lang: Locale,
): Promise<Array<{ full: CardSearchItem, essential: EssentialCardSearchItem }>> {
  if (refs.length === 0) {
    return [];
  }

  const cardIds = [...new Set(refs.map(ref => ref.cardId))];

  const [cards, localizations, prints] = await Promise.all([
    database
      .select()
      .from(Card)
      .where(and(inArray(Card.cardId, cardIds), isNull(Card.deletedAt))),
    database
      .select()
      .from(CardLocalization)
      .where(and(
        inArray(CardLocalization.cardId, cardIds),
        isNull(CardLocalization.deletedAt),
      )),
    database
      .select()
      .from(Print)
      .where(and(inArray(Print.cardId, cardIds), isNull(Print.deletedAt))),
  ]);

  const setIds = [...new Set(prints.map(print => print.set))];
  const [sets, setLocalizations] = setIds.length === 0
    ? [[], []]
    : await Promise.all([
      database
        .select()
        .from(PokemonSet)
        .where(and(inArray(PokemonSet.setId, setIds), isNull(PokemonSet.deletedAt))),
      database
        .select()
        .from(SetLocalization)
        .where(and(
          inArray(SetLocalization.setId, setIds),
          isNull(SetLocalization.deletedAt),
        )),
    ]);

  const cardById = new Map(cards.map(card => [card.cardId, card]));
  const localizationsByCard = new Map<string, typeof localizations>();
  for (const localization of localizations) {
    const rows = localizationsByCard.get(localization.cardId) ?? [];
    rows.push(localization);
    localizationsByCard.set(localization.cardId, rows);
  }
  const printsByCard = new Map<string, typeof prints>();
  for (const print of prints) {
    const rows = printsByCard.get(print.cardId) ?? [];
    rows.push(print);
    printsByCard.set(print.cardId, rows);
  }
  const setById = new Map(sets.map(set => [set.setId, set]));
  const setLocalizationsBySet = new Map<string, typeof setLocalizations>();
  for (const localization of setLocalizations) {
    const rows = setLocalizationsBySet.get(localization.setId) ?? [];
    rows.push(localization);
    setLocalizationsBySet.set(localization.setId, rows);
  }

  const items: Array<{ full: CardSearchItem, essential: EssentialCardSearchItem }> = [];
  for (const ref of refs) {
    const { cardId } = ref;
    const cardRow = cardById.get(cardId);
    if (cardRow == null) {
      continue;
    }

    const localizationRow = pickDisplayLocalization(
      localizationsByCard.get(cardId) ?? [],
      lang,
    );
    const cardPrints = printsByCard.get(cardId) ?? [];
    const printRow = cardPrints.find(print =>
      print.set === ref.set
      && print.number === ref.number
      && print.lang === ref.lang)
    ?? selectDefaultPrint(cardPrints, lang);
    if (printRow == null) {
      continue;
    }

    const card = toCardModel(cardRow);
    const localization = localizationRow == null
      ? null
      : toCardLocalizationModel(localizationRow);
    const itemPrint = toPrintModel(printRow);
    const setRow = setById.get(printRow.set);
    const setName = localizedSetName(
      setLocalizationsBySet.get(printRow.set) ?? [],
      lang,
    );
    const imageKey = printRow.imageResources.defaultKey ?? null;
    const imageDimensions = imageKey == null
      ? null
      : printRow.imageResources.defaultDimensions ?? null;
    const base = {
      cardId:   card.cardId,
      ambit:    card.ambit,
      locale:   localization?.locale ?? null,
      name:     localization?.name ?? null,
      rubyName: localization?.rubyName ?? null,
      kind:     card.kind,
      subtype:  card.subtype,
      markers:  card.markers,
      stage:    card.stage,
      level:    card.level,
      hp:       card.hp,
      types:    card.types,
      retreat:  card.retreat,
    };

    const full = cardSearchItem.parse({
      ...base,
      card,
      localization,
      print: itemPrint,
    });
    const essential = essentialCardSearchItem.parse({
      ...base,
      print: {
        set:            itemPrint.set,
        setCode:        setRow?.code ?? null,
        setName,
        number:         itemPrint.number,
        lang:           itemPrint.lang,
        rarity:         itemPrint.rarity,
        regulationMark: itemPrint.regulationMark,
        stamp:          itemPrint.stamp,
        edition:        itemPrint.edition,
        releaseDate:    itemPrint.releaseDate,
        pieceFormat:    itemPrint.pieceFormat,
        image:          {
          key:    imageKey,
          width:  imageDimensions?.width ?? null,
          height: imageDimensions?.height ?? null,
        },
      },
    });

    items.push({ full, essential });
  }

  return items;
}

/** Runs the original PostgreSQL search over cards and localization records. */
async function runSearch(
  query: SQL,
  post: PostAction[],
  options: SearchOption,
  mode: 'basic' | 'essential',
): Promise<NormalResult | EssentialNormalResult> {
  const startTime = Date.now();
  const { page, pageSize, lang, dsl, ambit } = options;
  const orderBy = options.orderBy ?? 'name+';
  const database = options.database ?? getPokemonDb();
  const { explicit, pinned } = detectAmbit(dsl);
  const orderByAction = post.find(action => action.phase === 'order-by')?.action
    ?? orderCommand.call({
      operator:  ':',
      qualifier: [],
      value:     orderBy,
    }, {
      meta:  {},
      table: CardSearchView,
    });

  const executeSearch = async (ceiling: Ambit | null) => {
    const view = cardSearchViewRows(database).as('card_search_view');
    const viewCardId = sql`"card_search_view"."card_id"`;
    const visibleQuery = ceiling == null
      ? query
      : and(query, sql`${CardSearchView.ambit} <= ${ceiling}::ambit`)!;

    const distinctRows = database
      .selectDistinctOn([view.cardId], {
        cardId:             view.cardId,
        name:               displayNameSql(viewCardId, lang).as('name'),
        displaySet:         sql<string | null>`${view.printSet}`.as('display_set'),
        displayNumber:      sql<string | null>`${view.printNumber}`.as('display_number'),
        displayReleaseDate: sql<string | null>`${view.printReleaseDate}`.as('display_release_date'),
        displayLang:        sql<string | null>`${view.printLang}`.as('display_lang'),
        hp:                 view.hp,
        level:              view.level,
        retreat:            view.retreat,
      })
      .from(view)
      .where(visibleQuery)
      .orderBy(view.cardId, ...displayPrintOrder(view, lang))
      .as('card_search_view');

    const pageQuery = database
      .select({
        cardId:        distinctRows.cardId,
        displaySet:    distinctRows.displaySet,
        displayNumber: distinctRows.displayNumber,
        displayLang:   distinctRows.displayLang,
      })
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
      prints: pageRows.map(row => ({
        cardId: row.cardId,
        set:    row.displaySet,
        number: row.displayNumber,
        lang:   row.displayLang,
      })),
      total: Number(countRows[0]?.count ?? 0),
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
    mode === 'essential' ? 'essential-result-shaping' : 'result-shaping',
    () => loadSearchItems(database, result.prints, lang),
  );

  const shaped = mode === 'essential'
    ? rows.map(row => row.essential)
    : rows.map(row => row.full);

  return {
    result:    shaped as any,
    total:     result.total,
    page,
    totalPage: Math.ceil(result.total / pageSize),
    elapsed:   Date.now() - startTime,
    ambit:     landing,
  };
}

/** Exposes the original PostgreSQL search over cards and localization records. */
export const search = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<NormalResult> => {
    return await runSearch(query, post, options, 'basic') as NormalResult;
  });

/** Runs the compact list search and shapes only fields needed by the results grid. */
export const essential = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<EssentialNormalResult> => {
    return await runSearch(query, post, options, 'essential') as EssentialNormalResult;
  });
