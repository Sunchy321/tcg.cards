import { as as create } from '#search/server/action';

import { and, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import type { Locale } from '@tcg-cards/model/pokemon/schema/basic';
import type {
  EssentialNormalResult,
  NormalResult,
} from '@tcg-cards/model/pokemon/schema/search';
import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import type { QueryRequest } from '#search/logical';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { CommonServerCommand, PostAction } from '#search/server/command';
import type { SearchTimingRecorder } from '#search/server/timing';
import { compileQueryRequest } from '#search/server/translate';
import { getPokemonDb } from '../utils/pokemon-db';
import { pokemonPgEssentialSearchAdapter, pokemonPgSearchAdapter } from './accelerated-adapter';
import * as commandList from './command-list';
import { PokemonD1EssentialSearchAdapter, PokemonD1SearchAdapter } from './d1/adapter';
import type { PokemonSearchD1Database } from './d1/types';
import {
  displayNameSql,
  loadSearchItems,
  localeRankCase,
} from './items';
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
  d1?:       PokemonSearchD1Database;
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
    ?? commandList.order.call({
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

/** Recompiles the original PostgreSQL path for a request that left the D1 route. */
async function runPgSearch(
  request: QueryRequest,
  options: SearchOption,
): Promise<NormalResult> {
  if (pokemonPgSearchAdapter.plan(request).type === 'exact') {
    return pokemonPgSearchAdapter.execute(request, options);
  }
  const compiled = compileQueryRequest(
    request,
    Object.values(commandList) as CommonServerCommand[],
    CardSearchView,
  );
  return await runSearch(compiled.query ?? sql`TRUE`, compiled.post, options, 'basic') as NormalResult;
}

/** Recompiles the original compact PostgreSQL path for a request that left D1. */
async function runPgEssential(
  request: QueryRequest,
  options: SearchOption,
): Promise<EssentialNormalResult> {
  if (pokemonPgEssentialSearchAdapter.plan(request).type === 'exact') {
    return pokemonPgEssentialSearchAdapter.execute(request, options);
  }
  const compiled = compileQueryRequest(
    request,
    Object.values(commandList) as CommonServerCommand[],
    CardSearchView,
  );
  return await runSearch(compiled.query ?? sql`TRUE`, compiled.post, options, 'essential') as EssentialNormalResult;
}

/** Exposes the original PostgreSQL search over cards and localization records. */
export const search = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<NormalResult> => {
    return await runSearch(query, post, options, 'basic') as NormalResult;
  }, {
    localAdapter:       new PokemonD1SearchAdapter(runPgSearch),
    acceleratedAdapter: pokemonPgSearchAdapter,
  });

/** Runs the compact list search and shapes only fields needed by the results grid. */
export const essential = as
  .table(CardSearchView)
  .handler(async (query, post, options: SearchOption): Promise<EssentialNormalResult> => {
    return await runSearch(query, post, options, 'essential') as EssentialNormalResult;
  }, {
    localAdapter:       new PokemonD1EssentialSearchAdapter(runPgEssential),
    acceleratedAdapter: pokemonPgEssentialSearchAdapter,
  });
