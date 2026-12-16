import { and, arrayContains, eq, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import { SearchCard, SearchCardLocalization } from '#schema/shared/yugioh/search';
import { SearchPublicationMetadata } from '#schema/shared/search-publication';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '#model/search/publication';
import { cardSearchItem, essentialCardSearchItem } from '#model/yugioh/schema/search';
import type { CardSearchItem, EssentialCardSearchItem, EssentialNormalResult, NormalResult } from '#model/yugioh/schema/search';
import { parseYugiohOrderValue } from '#model/yugioh/search/tokens';
import { yugiohLocale, yugiohSourceOrderFor } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';

import { describeLogicalCommand } from '#search/command/semantics';
import { QueryError } from '#search/command/error';
import type { CoveragePlan, DatasetDescriptor, QueryRequest, SearchAdapter } from '#search/logical';
import { planCoverage } from '#search/logical';
import { candidateCards } from '#search/server/regex';
import { AcceleratedSearchFallbackError } from '#search/server/adapter';
import { ambitCeiling, searchWithAmbitCeiling } from '#search/server/ambit';
import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import type { CommonServerCommand } from '#search/server/command';
import { compileQueryRequest } from '#search/server/translate';

import { getCardDb } from '../utils/card-db';
import { cardStats, normalizeCardText, pickCardLocalization } from '../utils/card-display';
import type { SearchOption } from './action';
import * as commands from './command-list';

/** Database client type accepted by the projection reader. */
type SearchDb = ReturnType<typeof createDb>;

/** Readiness identity captured from the publication metadata row. */
export type YugiohSearchDataset = {
  dataVersion:   string;
  pgFingerprint: string | null;
  releaseHash:   string | null;
  ready?:        boolean;
};

/** One raw localization row returned from the search projection. */
type ProjectedLocalization = {
  locale:       string;
  source:       string;
  name:         string | null;
  rubyName:     string | null;
  typeline:     string | null;
  text:         string | null;
  pendulumText: string | null;
};

/** One card and its localization rows returned from the accelerated query. */
type ProjectedCard = {
  cardId:       string;
  cid:          number | null;
  password:     string | null;
  typeMain:     string[];
  typeSub:      string[];
  attribute:    number | null;
  race:         number | null;
  level:        number | null;
  rank:         number | null;
  link:         number | null;
  scaleLeft:    number | null;
  scaleRight:   number | null;
  linkArrows:   number;
  attack:       number | null;
  defense:      number | null;
  legalities:   string | Record<string, string>;
  imageKey:     string | null;
  imageSha256:  string | null;
  localizations: ProjectedLocalization[];
};

type ProjectedPage = {
  total: number;
  items: ProjectedCard[];
};

let activeDataset: YugiohSearchDataset | null = null;

/** Replaces the active publication identity without mutating the captured object. */
export function setYugiohSearchDataset(dataset: YugiohSearchDataset | null): void {
  activeDataset = dataset == null
    ? null
    : {
      dataVersion:   dataset.dataVersion,
      pgFingerprint: dataset.pgFingerprint,
      releaseHash:   dataset.releaseHash,
      ready:         dataset.ready ?? true,
    };
}

/** Returns the currently active publication identity. */
export function getYugiohSearchDataset(): YugiohSearchDataset | null {
  return activeDataset == null ? null : { ...activeDataset };
}

/** Reports whether the active projection can answer exact searches. */
function datasetReady(): boolean {
  return activeDataset != null
    && activeDataset.ready !== false
    && activeDataset.dataVersion !== '';
}

/** Loads the active Yu-Gi-Oh! search publication metadata from PostgreSQL. */
export async function refreshYugiohSearchDataset(database: SearchDb = getCardDb()): Promise<void> {
  try {
    const [publication] = await database.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'yugioh'));
    if (publication == null
      || !publication.ready
      || publication.dataVersion === ''
      || publication.pgFingerprint === ''
      || publication.schemaVersion !== LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh) {
      activeDataset = null;
      return;
    }

    setYugiohSearchDataset({
      dataVersion:   publication.dataVersion,
      pgFingerprint: publication.pgFingerprint,
      releaseHash:   publication.releaseHash ?? null,
      ready:         true,
    });
  } catch (error) {
    const cause = error as { code?: string, cause?: { code?: string } };
    if (cause.code === '42P01' || cause.cause?.code === '42P01') {
      activeDataset = null;
      return;
    }
    throw error;
  }
}

const pgCommands = Object.values(commands) as CommonServerCommand[];

/** Flat command table mapping projection columns to the original command shapes. */
const searchTable = {
  cardId:                   SearchCard.cardId,
  cid:                      SearchCard.cid,
  password:                 SearchCard.password,
  ambit:                    SearchCard.ambit,
  typeMain:                 SearchCard.typeMain,
  typeSub:                  SearchCard.typeSub,
  attribute:                SearchCard.attribute,
  race:                     SearchCard.race,
  level:                    SearchCard.level,
  rank:                     SearchCard.rank,
  link:                     SearchCard.link,
  scaleLeft:                SearchCard.scaleLeft,
  scaleRight:               SearchCard.scaleRight,
  linkArrows:               SearchCard.linkArrows,
  attack:                   SearchCard.attack,
  defense:                  SearchCard.defense,
  legalities:               SearchCard.legalities,
  primaryImageR2Key:        SearchCard.primaryImageR2Key,
  primaryImageSha256:       SearchCard.primaryImageSha256,
  locale:                   SearchCardLocalization.locale,
  source:                   SearchCardLocalization.source,
  name:                     SearchCardLocalization.name,
  rubyName:                 SearchCardLocalization.rubyName,
  typeline:                 SearchCardLocalization.typeline,
  text:                     SearchCardLocalization.text,
  pendulumText:             SearchCardLocalization.pendulumText,
  searchProjection:         true,
} as const;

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

/** Builds the same display-name expression used by the original search path. */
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
      : sql`case ${sql.join(sources.map((source, index) => sql`when ${SearchCardLocalization.source} = ${source} then ${index}`), sql` `)} else ${sources.length} end`;

    return sql`(
      select ${SearchCardLocalization.name}
      from ${SearchCardLocalization}
      where ${SearchCardLocalization.cardId} = ${cardId}
        and ${SearchCardLocalization.locale} = ${locale}
        and ${SearchCardLocalization.deletedAt} is null
        and ${SearchCardLocalization.name} is not null
        and btrim(${SearchCardLocalization.name}) <> ''
      order by ${sourceRank} asc, ${SearchCardLocalization.source} asc
      limit 1
    )`;
  });

  return sql`coalesce(${sql.join(names, sql`, `)})`;
}

/** Reads the sort command value from a resolved query request. */
function sortValue(request: QueryRequest): string {
  for (const sort of request.result.sort) {
    if (sort.kind === 'dsl' && typeof sort.command.value === 'string') {
      return sort.command.value;
    }
    if (sort.kind === 'request') {
      return sort.value;
    }
  }
  return 'id+';
}

/** Builds deterministic order terms from the resolved Yu-Gi-Oh! order command. */
function orderSql(request: QueryRequest, options: SearchOption, sourceOrders: Partial<Record<YugiohLocale, string[]>>): SQL[] {
  const parts = parseYugiohOrderValue(sortValue(request));
  if (parts == null) {
    throw new QueryError({ type: 'invalid-query' });
  }

  const sort = (expression: SQL, direction: 'asc' | 'desc'): SQL => (
    direction === 'asc'
      ? sql`${expression} asc nulls last`
      : sql`${expression} desc nulls last`
  );
  const isMonster = arrayContains(SearchCard.typeMain, ['monster']);
  const isXyz = arrayContains(SearchCard.typeSub, ['xyz']);
  const isLink = arrayContains(SearchCard.typeSub, ['link']);
  const levelSort = sql`case
    when ${isMonster} and not ${isXyz} and not ${isLink} and ${SearchCard.level} is not null
    then ${SearchCard.level}
    else null
  end`;
  const rankSort = sql`case
    when ${isMonster} and ${isXyz} and ${SearchCard.rank} is not null
    then ${SearchCard.rank}
    else null
  end`;
  const linkSort = sql`case
    when ${isMonster} and ${isLink} and ${SearchCard.link} is not null
    then ${SearchCard.link}
    else null
  end`;
  const attackSort = sql`case
    when ${isMonster} and ${SearchCard.attack} >= 0 then ${SearchCard.attack}
    else null
  end`;
  const defenseSort = sql`case
    when ${isMonster} and not ${isLink} and ${SearchCard.defense} >= 0 then ${SearchCard.defense}
    else null
  end`;

  const sorter: SQL[] = [];
  for (const { field, direction } of parts) {
    switch (field) {
    case 'name':
      sorter.push(sort(displayNameSql(SearchCard.cardId, options.lang, sourceOrders), direction));
      break;
    case 'id':
      sorter.push(direction === 'asc' ? sql`${SearchCard.cardId} asc` : sql`${SearchCard.cardId} desc`);
      break;
    case 'level':
      sorter.push(sort(levelSort, direction));
      break;
    case 'rank':
      sorter.push(sort(rankSort, direction));
      break;
    case 'link':
      sorter.push(sort(linkSort, direction));
      break;
    case 'attack':
      sorter.push(sort(attackSort, direction));
      break;
    case 'defense':
      sorter.push(sort(defenseSort, direction));
      break;
    default:
      throw new QueryError({ type: 'invalid-query' });
    }
  }

  if (!parts.some(part => part.field === 'id')) {
    sorter.push(sql`${SearchCard.cardId} asc`);
  }

  return sorter;
}

/** Reconstructs the shared cardStats input from decoded projection columns. */
function projectedCardStats(card: ProjectedCard) {
  const typeSub = card.typeSub ?? [];
  const isLink = typeSub.includes('link');
  const isXyz = typeSub.includes('xyz');
  const rating = isLink ? card.link : isXyz ? card.rank : card.level;
  const hasLevel = card.level != null || card.rank != null || card.link != null;
  const packedLevel = hasLevel
    ? ((card.scaleLeft ?? 0) << 24) | ((card.scaleRight ?? 0) << 16) | ((rating ?? 0) & 0xff)
    : null;

  return cardStats({
    typeMain: card.typeMain,
    typeSub,
    level:    packedLevel,
    attack:   card.attack,
    defense:  isLink ? card.linkArrows : card.defense,
  });
}

/** Shapes one projected card and its localization rows into a search result item. */
function shapeProjectedItem(
  card: ProjectedCard,
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): CardSearchItem {
  const localization = pickCardLocalization(card.localizations, lang, sourceOrders);

  return cardSearchItem.parse({
    cardId:       card.cardId,
    imageKey:     card.imageKey,
    imageSha256:  card.imageSha256,
    locale:       localization?.locale ?? null,
    source:       localization?.source ?? null,
    name:         localization?.name ?? null,
    typeline:     localization?.typeline ?? null,
    text:         localization?.text != null ? normalizeCardText(localization.text) : null,
    pendulumText: localization?.pendulumText != null ? normalizeCardText(localization.pendulumText) : null,
    typeMain:     card.typeMain,
    typeSub:      card.typeSub,
    attribute:    card.attribute,
    race:         card.race,
    stats:        projectedCardStats(card),
    cid:          card.cid,
    password:     card.password,
    rubyName:     localization?.rubyName ?? null,
    legalities:   card.legalities,
  });
}

/** Executes exact Yu-Gi-Oh! searches against the PostgreSQL search projection. */
export class YugiohPgSearchAdapter implements SearchAdapter<NormalResult, SearchOption> {
  constructor(private readonly database: () => SearchDb = getCardDb) {}

  /** Describes the fields and result operations covered by the projection. */
  descriptor(): DatasetDescriptor {
    return {
      commands: pgCommands.map(command => describeLogicalCommand(
        command.options,
        command.options.id ?? '',
        command.options.logical?.witness ?? [],
      )),
      result: { sort: true, group: false, page: true, total: true, ambit: true, lang: true },
    };
  }

  /** Routes unsupported sorts, missing metadata, and uncovered requests back to original SQL. */
  plan(request: QueryRequest): CoveragePlan {
    if (!datasetReady()) {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The Yu-Gi-Oh! search projection is not ready.' }],
      };
    }

    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }

    for (const sort of request.result.sort) {
      if (sort.kind === 'dsl') {
        const value = sort.command.value;
        if (typeof value !== 'string' || parseYugiohOrderValue(value) == null) {
          return {
            type:   'original',
            reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the projection.' }],
          };
        }
      }
      if (sort.kind === 'request' && parseYugiohOrderValue(sort.value) == null) {
        return {
          type:   'original',
          reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the projection.' }],
        };
      }
    }

    return { type: 'exact' };
  }

  /** Compiles the covered logical filter against the projection table. */
  compileFilter(request: QueryRequest): SQL {
    if (this.plan(request).type !== 'exact') {
      throw new Error('The Yu-Gi-Oh! accelerated search dataset or coverage is not exact.');
    }

    const compiled = compileQueryRequest({
      ...request,
      result: { ...request.result, sort: [] },
    }, pgCommands, searchTable);
    if (compiled.query == null) {
      throw new Error('A fully covered Yu-Gi-Oh! accelerated request must compile to a filter.');
    }

    return compiled.query;
  }

  /** Runs the covered request across the ambit ladder and shapes list results. */
  async execute(
    request: QueryRequest,
    options: SearchOption,
    candidateIds?: string[],
  ): Promise<NormalResult> {
    const startedAt = performance.now();
    const sourceOrders = normalizeSourceOrders(options.sourceOrder);
    const baseFilter = options.timing == null
      ? this.compileFilter(request)
      : options.timing.measureSync('query-compilation', () => this.compileFilter(request));
    const candidateFilter = candidateIds == null
      ? undefined
      : candidateCards(SearchCard.cardId, candidateIds);
    const filter = candidateFilter == null ? baseFilter : and(baseFilter, candidateFilter)!;
    const { explicit, pinned } = detectAmbit(options.dsl);

    const { landing, result } = await searchWithAmbitCeiling({
      pinned,
      explicit,
      start: options.ambit,
      run:   ceiling => this.queryProjection(request, options, filter, sourceOrders, ceiling),
    });

    const rows = options.timing == null
      ? result.items.map(item => shapeProjectedItem(item, options.lang, sourceOrders))
      : options.timing.measureSync('result-shaping', () =>
          result.items.map(item => shapeProjectedItem(item, options.lang, sourceOrders)));

    return {
      result:    rows,
      total:     result.total,
      page:      options.page,
      totalPage: Math.ceil(result.total / options.pageSize),
      elapsed:   Math.round(performance.now() - startedAt),
      ambit:     landing,
    };
  }

  /** Runs one projection query and returns complete basic result rows. */
  async executeEssential(
    request: QueryRequest,
    options: SearchOption,
    candidateIds?: string[],
  ): Promise<EssentialNormalResult> {
    const result = await this.execute(request, options, candidateIds);
    const rows = options.timing == null
      ? result.result.map(row => essentialCardSearchItem.strip().parse(row) as EssentialCardSearchItem)
      : options.timing.measureSync('essential-result-shaping', () =>
          result.result.map(row => essentialCardSearchItem.strip().parse(row) as EssentialCardSearchItem));

    return { ...result, result: rows };
  }

  /** Fetches one page of projected cards including their localization rows. */
  private async queryProjection(
    request: QueryRequest,
    options: SearchOption,
    filter: SQL,
    sourceOrders: Partial<Record<YugiohLocale, string[]>>,
    ceiling: Ambit | null,
  ): Promise<ProjectedPage> {
    const dataset = activeDataset;
    if (dataset == null) {
      throw new AcceleratedSearchFallbackError();
    }

    const orderTerms = orderSql(request, options, sourceOrders);
    const orderSqlText = sql.join(orderTerms, sql`, `);
    const publicationReady = dataset.pgFingerprint == null
      ? sql`TRUE`
      : sql`EXISTS (
        SELECT 1 FROM public.search_publication_metadata publication
        WHERE publication.game = 'yugioh'
          AND publication.ready
          AND publication.data_version = ${dataset.dataVersion}
          AND publication.pg_fingerprint = ${dataset.pgFingerprint}
          AND COALESCE(publication.release_hash, '') = ${dataset.releaseHash ?? ''}
          AND publication.schema_version = ${LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh}
      )`;
    const query = sql`
      WITH filtered AS MATERIALIZED (
        SELECT DISTINCT ${SearchCard.cardId} AS card_id
        FROM ${SearchCard}
        LEFT JOIN ${SearchCardLocalization}
          ON ${SearchCard.cardId} = ${SearchCardLocalization.cardId}
          AND ${SearchCardLocalization.deletedAt} IS NULL
        WHERE ${SearchCard.deletedAt} IS NULL
          AND (${filter})
          ${ceiling == null ? sql`` : sql`AND ${ambitCeiling(SearchCard.ambit, ceiling)}`}
      ),
      totals AS (SELECT count(*)::int AS total FROM filtered),
      page AS (
        SELECT f.card_id, row_number() OVER (ORDER BY ${orderSqlText}) AS position
        FROM filtered f
        JOIN ${SearchCard} ON ${SearchCard.cardId} = f.card_id
        ORDER BY ${orderSqlText}
        LIMIT ${options.pageSize} OFFSET ${(options.page - 1) * options.pageSize}
      ),
      shaped AS (
        SELECT p.position,
          jsonb_build_object(
            'cardId', ${SearchCard.cardId},
            'cid', ${SearchCard.cid},
            'password', ${SearchCard.password},
            'typeMain', ${SearchCard.typeMain},
            'typeSub', ${SearchCard.typeSub},
            'attribute', ${SearchCard.attribute},
            'race', ${SearchCard.race},
            'level', ${SearchCard.level},
            'rank', ${SearchCard.rank},
            'link', ${SearchCard.link},
            'scaleLeft', ${SearchCard.scaleLeft},
            'scaleRight', ${SearchCard.scaleRight},
            'linkArrows', ${SearchCard.linkArrows},
            'attack', ${SearchCard.attack},
            'defense', ${SearchCard.defense},
            'legalities', ${SearchCard.legalities},
            'imageKey', ${SearchCard.primaryImageR2Key},
            'imageSha256', ${SearchCard.primaryImageSha256},
            'localizations', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'locale', sl.locale,
                'source', sl.source,
                'name', sl.name,
                'rubyName', sl.ruby_name,
                'typeline', sl.typeline,
                'text', sl.text,
                'pendulumText', sl.pendulum_text
              ) ORDER BY sl.source)
              FROM ${SearchCardLocalization} AS sl
              WHERE sl.card_id = ${SearchCard.cardId}
                AND sl.deleted_at IS NULL
            ), '[]'::jsonb)
          ) AS item
        FROM page p
        JOIN ${SearchCard} ON ${SearchCard.cardId} = p.card_id
      )
      SELECT ${publicationReady} AS "publicationReady",
        (SELECT total FROM totals) AS total,
        COALESCE(jsonb_agg(shaped.item ORDER BY shaped.position), '[]'::jsonb) AS items
      FROM shaped`;

    let rows: Array<{ publicationReady: boolean; total: number; items: ProjectedCard[] | null }>;
    try {
      const run = () => this.database().execute<{ publicationReady: boolean; total: number; items: ProjectedCard[] | null }>(query);
      rows = options.timing == null
        ? await run()
        : await options.timing.measure('database-search-query', run);
    } catch (error) {
      const cause = error as { code?: string, cause?: { code?: string } };
      if (cause.code === '42P01' || cause.cause?.code === '42P01') {
        activeDataset = null;
        throw new AcceleratedSearchFallbackError();
      }
      throw error;
    }

    const row = rows[0];
    if (dataset.pgFingerprint != null && row?.publicationReady !== true) {
      activeDataset = null;
      throw new AcceleratedSearchFallbackError();
    }

    return {
      total: Number(row?.total ?? 0),
      items: Array.isArray(row?.items) ? row.items : [],
    };
  }
}

/** Exposes the essential-shaped result contract over the shared accelerated reader. */
export class YugiohPgEssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  constructor(private readonly full: YugiohPgSearchAdapter = new YugiohPgSearchAdapter()) {}

  descriptor(): DatasetDescriptor {
    return this.full.descriptor();
  }

  plan(request: QueryRequest): CoveragePlan {
    return this.full.plan(request);
  }

  execute(
    request: QueryRequest,
    options: SearchOption,
    candidateIds?: string[],
  ): Promise<EssentialNormalResult> {
    return this.full.executeEssential(request, options, candidateIds);
  }
}

export const yugiohPgSearchAdapter = new YugiohPgSearchAdapter();
export const yugiohPgEssentialSearchAdapter = new YugiohPgEssentialSearchAdapter(yugiohPgSearchAdapter);
