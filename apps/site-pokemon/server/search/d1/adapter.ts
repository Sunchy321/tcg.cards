import { and, asc, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { alias } from 'drizzle-orm/sqlite-core';

import * as pokemonSearchSchema from '@tcg-cards/db/schema/sqlite/pokemon';
import {
  SearchCardAttack,
  SearchCardCandidate,
  SearchCardLocalization,
  SearchMeta,
} from '@tcg-cards/db/schema/sqlite/pokemon';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import {
  essentialCardSearchItem,
  type EssentialCardSearchItem,
  type EssentialNormalResult,
  type NormalResult,
} from '@tcg-cards/model/pokemon/schema/search';

import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { QueryError } from '#search/command/error';
import type { CoveragePlan, QueryRequest, SearchAdapter } from '#search/logical';
import { planCoverage } from '#search/logical';
import { searchWithAmbitCeiling } from '#search/server/ambit';

import { getPokemonDb } from '../../utils/pokemon-db';
import { getPokemonSearchDataset } from '../accelerated-adapter';
import type { SearchOption } from '../action';
import { loadSearchItems } from '../items';
import {
  compilePokemonD1Filter,
  compilePokemonD1Order,
  findPokemonD1Gap,
  pokemonAmbitCeilingSql,
  pokemonD1Descriptor,
  pokemonD1LocaleRankSql,
  type PokemonD1CompileOptions,
} from './query';
import type { PokemonSearchD1Database } from './types';

/** One projected card and display localization returned by the D1 query. */
export type ProjectedItem = {
  cardId:   string;
  ambit:    string;
  locale:   string | null;
  name:     string | null;
  rubyName: string | null;
  kind:     string;
  subtype:  string | null;
  markers:  string[];
  stage:    string | null;
  level:    number | null;
  hp:       number | null;
  types:    string[];
  retreat:  number | null;
  print: {
    set:            string;
    setCode:        string | null;
    setName:        string | null;
    number:         string;
    lang:           string;
    rarity:         string | null;
    regulationMark: string | null;
    stamp:          string | null;
    edition:        string | null;
    releaseDate:    string | null;
    pieceFormat:    string | null;
    image: {
      key:    string | null;
      width:  number | null;
      height: number | null;
    };
  } | null;
};

/** One page of projected items returned by D1 under a requested ceiling. */
type ProjectedPage = {
  total: number;
  items: ProjectedItem[];
};

/** Release identity required from one snapshot before its rows are accepted. */
type SnapshotExpectation = {
  dataVersion:        string;
  releaseHash:        string | null;
  requireReleaseHash: boolean;
};

/** Signals that the D1 snapshot belongs to a different release than the active PG dataset. */
export class PokemonD1SnapshotMismatch extends Error {}

/** Parses a JSON array of strings returned by SQLite's JSON functions. */
function parseStringArray(value: string | null): string[] {
  if (value == null) {
    return [];
  }
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || parsed.some(item => typeof item !== 'string')) {
    throw new Error('The D1 snapshot returned a malformed string array.');
  }
  return parsed;
}

/** Confirms the snapshot metadata matches the requirement for this execution path. */
function metadataMatches(
  row: { dataVersion: string, releaseHash: string, schemaVersion: string, ready: string },
  expectation: SnapshotExpectation,
): boolean {
  return row.ready === '1'
    && row.dataVersion === expectation.dataVersion
    && row.schemaVersion === String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon)
    && (!expectation.requireReleaseHash
      || (expectation.releaseHash != null
        && expectation.releaseHash !== ''
        && row.releaseHash === expectation.releaseHash));
}

/** Builds the one-page D1 query with metadata, totals, display fields, and candidates. */
async function queryD1Page(
  db: ReturnType<typeof drizzle<typeof pokemonSearchSchema>>,
  request: QueryRequest,
  filter: SQL,
  options: SearchOption,
  ceiling: Ambit | null,
  expectation: SnapshotExpectation,
): Promise<ProjectedPage> {
  const { SearchCard: CardTable } = pokemonSearchSchema;
  const c = alias(CardTable, 'c');
  const l = alias(SearchCardLocalization, 'l');
  const a = alias(SearchCardAttack, 'a');
  const oc = alias(CardTable, 'oc');
  const ocn = alias(SearchCardCandidate, 'ocn');
  const pageCard = alias(CardTable, 'page_card');
  const pageCandidate = alias(SearchCardCandidate, 'page_candidate');

  const ceilingSql = pokemonAmbitCeilingSql(ceiling);
  const filtered = db.$with('filtered').as(
    db.selectDistinct({ cardId: c.cardId })
      .from(c)
      .leftJoin(l, eq(l.cardId, c.cardId))
      .leftJoin(a, eq(a.cardId, c.cardId))
      .where(ceilingSql == null ? filter : and(filter, ceilingSql)!),
  );
  const metadata = db.$with('metadata').as(
    db.select({
      dataVersion:   sql<string>`coalesce(max(case when ${SearchMeta.key} = 'data_version' then ${SearchMeta.value} end), '')`.as('data_version'),
      releaseHash:   sql<string>`coalesce(max(case when ${SearchMeta.key} = 'release_hash' then ${SearchMeta.value} end), '')`.as('release_hash'),
      schemaVersion: sql<string>`coalesce(max(case when ${SearchMeta.key} = 'schema_version' then ${SearchMeta.value} end), '')`.as('schema_version'),
      ready:         sql<string>`coalesce(max(case when ${SearchMeta.key} = 'ready' then ${SearchMeta.value} end), '')`.as('ready'),
    }).from(SearchMeta),
  );
  const totals = db.$with('totals').as(
    db.select({ total: sql<number>`count(*)`.as('total') }).from(filtered),
  );
  const order = compilePokemonD1Order(request, { lang: options.lang, orderBy: options.orderBy });
  const page = db.$with('page').as(
    db.select({
      cardId:   filtered.cardId,
      position: sql<number>`row_number() over (order by ${sql.join(order, sql`, `)})`.as('position'),
    })
      .from(filtered)
      .innerJoin(oc, eq(oc.cardId, filtered.cardId))
      .leftJoin(ocn, and(eq(ocn.cardId, filtered.cardId), eq(ocn.requestLocale, options.lang)))
      .orderBy(...order)
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize),
  );

  const localeRank = (column: SQL) => pokemonD1LocaleRankSql(column, options.lang);
  const displayLocale = sql<string | null>`(SELECT dl.locale
    FROM pokemon_search_card_localizations dl
    WHERE dl.card_id = ${page.cardId}
    ORDER BY ${localeRank(sql`dl.locale`)} ASC, dl.locale ASC
    LIMIT 1)`;
  const displayName = sql<string | null>`(SELECT dl.name
    FROM pokemon_search_card_localizations dl
    WHERE dl.card_id = ${page.cardId}
    ORDER BY ${localeRank(sql`dl.locale`)} ASC, dl.locale ASC
    LIMIT 1)`;
  const displayRubyName = sql<string | null>`(SELECT dl.ruby_name
    FROM pokemon_search_card_localizations dl
    WHERE dl.card_id = ${page.cardId}
    ORDER BY ${localeRank(sql`dl.locale`)} ASC, dl.locale ASC
    LIMIT 1)`;
  const cardValues = (field: 'marker' | 'type') => sql<string>`coalesce((
    SELECT json_group_array(item.value)
    FROM (
      SELECT v.value AS value
      FROM pokemon_search_card_values v
      WHERE v.card_id = ${page.cardId} AND v.field = ${field}
      ORDER BY v.position
    ) AS item
  ), '[]')`;

  const rows = await db.with(metadata, filtered, totals, page)
    .select({
      dataVersion:             metadata.dataVersion,
      releaseHash:             metadata.releaseHash,
      schemaVersion:           metadata.schemaVersion,
      ready:                   metadata.ready,
      total:                   totals.total,
      position:                page.position,
      cardId:                  pageCard.cardId,
      ambit:                   pageCard.ambit,
      kind:                    pageCard.kind,
      subtype:                 pageCard.subtype,
      stage:                   pageCard.stage,
      level:                   pageCard.level,
      hp:                      pageCard.hp,
      retreat:                 pageCard.retreat,
      markers:                 cardValues('marker').as('markers'),
      types:                   cardValues('type').as('types'),
      displayLocale:           displayLocale.as('display_locale'),
      displayName:             displayName.as('display_name'),
      displayRubyName:         displayRubyName.as('display_ruby_name'),
      candidateSet:            pageCandidate.set,
      candidateSetCode:        pageCandidate.setCode,
      candidateSetName:        pageCandidate.setName,
      candidateNumber:         pageCandidate.number,
      candidateLang:           pageCandidate.lang,
      candidateRarity:         pageCandidate.rarity,
      candidateRegulationMark: pageCandidate.regulationMark,
      candidateStamp:          pageCandidate.stamp,
      candidateEdition:        pageCandidate.edition,
      candidateReleaseDate:    pageCandidate.releaseDate,
      candidatePieceFormat:    pageCandidate.pieceFormat,
      candidateImageKey:       pageCandidate.imageKey,
      candidateImageWidth:     pageCandidate.imageWidth,
      candidateImageHeight:    pageCandidate.imageHeight,
    })
    .from(metadata)
    .crossJoin(totals)
    .leftJoin(page, sql`true`)
    .leftJoin(pageCard, eq(pageCard.cardId, page.cardId))
    .leftJoin(
      pageCandidate,
      and(eq(pageCandidate.cardId, page.cardId), eq(pageCandidate.requestLocale, options.lang)),
    )
    .orderBy(asc(page.position));

  const first = rows[0];
  const metadataRow = first == null
    ? { dataVersion: '', releaseHash: '', schemaVersion: '', ready: '' }
    : {
      dataVersion:   first.dataVersion,
      releaseHash:   first.releaseHash,
      schemaVersion: first.schemaVersion,
      ready:         first.ready,
    };
  if (!metadataMatches(metadataRow, expectation)) {
    throw new PokemonD1SnapshotMismatch();
  }

  const items: ProjectedItem[] = rows.flatMap(row => {
    if (row.cardId == null) {
      return [];
    }
    const printable = row.candidateSet != null && row.candidateNumber != null && row.candidateLang != null;
    return [{
      cardId:   row.cardId,
      ambit:    row.ambit!,
      locale:   row.displayLocale,
      name:     row.displayName,
      rubyName: row.displayRubyName,
      kind:     row.kind!,
      subtype:  row.subtype,
      markers:  parseStringArray(row.markers),
      stage:    row.stage,
      level:    row.level,
      hp:       row.hp,
      types:    parseStringArray(row.types),
      retreat:  row.retreat,
      print:    printable
        ? {
          set:            row.candidateSet!,
          setCode:        row.candidateSetCode,
          setName:        row.candidateSetName,
          number:         row.candidateNumber!,
          lang:           row.candidateLang!,
          rarity:         row.candidateRarity,
          regulationMark: row.candidateRegulationMark,
          stamp:          row.candidateStamp,
          edition:        row.candidateEdition,
          releaseDate:    row.candidateReleaseDate,
          pieceFormat:    row.candidatePieceFormat,
          image:          {
            key:    row.candidateImageKey,
            width:  row.candidateImageWidth,
            height: row.candidateImageHeight,
          },
        }
        : null,
    }];
  });

  return {
    total: Number(first?.total ?? 0),
    items,
  };
}

/** Executes one covered page query across the shared ambit ladder on any SQLite snapshot. */
export async function searchPokemonSnapshot(input: {
  binding:     PokemonSearchD1Database;
  request:     QueryRequest;
  options:     SearchOption;
  expectation: { dataVersion: string, releaseHash?: string | null, requireReleaseHash: boolean };
  compile?:    PokemonD1CompileOptions;
}): Promise<{ items: ProjectedItem[], total: number, landing: Ambit, elapsed: number } | null> {
  const started = performance.now();
  const compile = () => compilePokemonD1Filter(input.request.filter, input.compile);
  const filter = input.options.timing == null
    ? compile()
    : input.options.timing.measureSync('query-compilation', compile);
  const { explicit, pinned } = detectAmbit(input.options.dsl);
  const db = drizzle(input.binding, { schema: pokemonSearchSchema });
  const expectation: SnapshotExpectation = {
    dataVersion:        input.expectation.dataVersion,
    releaseHash:        input.expectation.releaseHash ?? null,
    requireReleaseHash: input.expectation.requireReleaseHash,
  };
  const stepped = await searchWithAmbitCeiling({
    pinned,
    explicit,
    start: input.options.ambit,
    run:   ceiling => input.options.timing == null
      ? queryD1Page(db, input.request, filter, input.options, ceiling, expectation)
      : input.options.timing.measure('database-search-query', () =>
        queryD1Page(db, input.request, filter, input.options, ceiling, expectation)),
  });
  return {
    items:   stepped.result.items,
    total:   stepped.result.total,
    landing: stepped.landing,
    elapsed: Math.round(performance.now() - started),
  };
}

/** Executes one fully covered D1 request across the shared ambit ladder. */
async function runD1Search(
  request: QueryRequest,
  options: SearchOption,
): Promise<{ items: ProjectedItem[], total: number, landing: Ambit, elapsed: number } | null> {
  const dataset = getPokemonSearchDataset();
  if (dataset == null || dataset.ready === false || dataset.dataVersion === ''
    || dataset.releaseHash == null || dataset.releaseHash === '' || options.d1 == null) {
    return null;
  }

  try {
    const page = await searchPokemonSnapshot({
      binding:     options.d1,
      request,
      options,
      expectation: {
        dataVersion:        dataset.dataVersion,
        releaseHash:        dataset.releaseHash,
        requireReleaseHash: true,
      },
    });
    if (page == null) {
      return null;
    }
    const current = getPokemonSearchDataset();
    if (current == null
      || current.dataVersion !== dataset.dataVersion
      || current.releaseHash !== dataset.releaseHash) {
      return null;
    }
    return page;
  } catch (error) {
    if (error instanceof QueryError) {
      throw error;
    }
    if (!(error instanceof PokemonD1SnapshotMismatch)) {
      console.warn('[search:d1] Pokémon D1 search unavailable; using PostgreSQL.', error);
    }
    return null;
  }
}

/** Executes basic Pokémon searches against the D1 snapshot and keeps PG detail shaping. */
export class PokemonD1SearchAdapter implements SearchAdapter<NormalResult, SearchOption> {
  constructor(private readonly original: (request: QueryRequest, options: SearchOption) => Promise<NormalResult>) {}

  descriptor() {
    return pokemonD1Descriptor();
  }

  plan(request: QueryRequest): CoveragePlan {
    const dataset = getPokemonSearchDataset();
    if (dataset == null || dataset.ready === false || dataset.dataVersion === ''
      || dataset.releaseHash == null || dataset.releaseHash === '') {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The Pokémon D1 search dataset is not ready.' }],
      };
    }
    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }
    const gap = findPokemonD1Gap(request, {});
    if (gap != null) {
      return { type: 'original', reason: [gap] };
    }
    return { type: 'exact' };
  }

  async execute(request: QueryRequest, options: SearchOption): Promise<NormalResult> {
    if (this.plan(request).type !== 'exact') {
      return this.original(request, options);
    }
    const page = await runD1Search(request, options);
    if (page == null) {
      return this.original(request, options);
    }
    const refs = page.items.flatMap(item => item.print == null
      ? []
      : [{
        cardId: item.cardId,
        set:    item.print.set,
        number: item.print.number,
        lang:   item.print.lang,
      }]);
    const database = options.database ?? getPokemonDb();
    const rows = options.timing == null
      ? await loadSearchItems(database, refs, options.lang)
      : await options.timing.measure('result-shaping', () => loadSearchItems(database, refs, options.lang));

    return {
      result:    rows.map(row => row.full),
      total:     page.total,
      page:      options.page,
      totalPage: Math.ceil(page.total / options.pageSize),
      elapsed:   page.elapsed,
      ambit:     page.landing,
    };
  }
}

/** Executes compact Pokémon list searches against the D1 snapshot. */
export class PokemonD1EssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  constructor(private readonly original: (request: QueryRequest, options: SearchOption) => Promise<EssentialNormalResult>) {}

  descriptor() {
    return pokemonD1Descriptor();
  }

  plan(request: QueryRequest): CoveragePlan {
    const dataset = getPokemonSearchDataset();
    if (dataset == null || dataset.ready === false || dataset.dataVersion === ''
      || dataset.releaseHash == null || dataset.releaseHash === '') {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The Pokémon D1 search dataset is not ready.' }],
      };
    }
    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }
    const gap = findPokemonD1Gap(request, {});
    if (gap != null) {
      return { type: 'original', reason: [gap] };
    }
    return { type: 'exact' };
  }

  async execute(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    if (this.plan(request).type !== 'exact') {
      return this.original(request, options);
    }
    const page = await runD1Search(request, options);
    if (page == null) {
      return this.original(request, options);
    }
    const shape = () => page.items.flatMap(item => item.print == null
      ? []
      : [essentialCardSearchItem.parse(item) as EssentialCardSearchItem]);
    const rows = options.timing == null
      ? shape()
      : options.timing.measureSync('essential-result-shaping', shape);

    return {
      result:    rows,
      total:     page.total,
      page:      options.page,
      totalPage: Math.ceil(page.total / options.pageSize),
      elapsed:   page.elapsed,
      ambit:     page.landing,
    };
  }
}
