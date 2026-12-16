import { detectAmbit } from '#search/ambit';
import { describeLogicalCommand } from '#search/command/semantics';
import type { CoveragePlan, DatasetDescriptor, QueryRequest, SearchAdapter } from '#search/logical';
import { planCoverage } from '#search/logical';
import { isNodeSqliteD1Binding } from '#search/server/node-sqlite-d1';
import { planRegexCoverage, regexCommands, regexRequest } from '#search/server/regex';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { CommonServerCommand } from '#search/server/command';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '#model/search/publication';
import { yugiohLocale } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';
import { parseYugiohOrderValue as parseOrderValue } from '#model/yugioh/search/tokens';
import { essentialCardSearchItem } from '#model/yugioh/schema/search';
import type { EssentialCardSearchItem, EssentialNormalResult } from '#model/yugioh/schema/search';

import { cardStats, normalizeCardText, pickCardLocalization } from '../../utils/card-display';
import type { SearchOption } from '../action';
import { getYugiohSearchDataset, yugiohPgEssentialSearchAdapter  } from '../accelerated-adapter';
import * as commands from '../command-list';
import { compileYugiohSqlFilter, compileYugiohSqlOrder, yugiohOrderValue } from './sql';
import type { SqlFragment } from './sql';

/** Falls back to the existing PostgreSQL essential path when D1 cannot answer. */
export type OriginalReader = (
  request: QueryRequest,
  options: SearchOption,
) => Promise<EssentialNormalResult>;

/** Verifies safe candidates with the original request and final result shaping. */
export type CandidateVerifier = (
  request: QueryRequest,
  options: SearchOption,
  candidateIds: string[],
) => Promise<EssentialNormalResult>;

/** Minimal prepared statement shape used by the D1 query helper. */
type SqliteStatement = {
  bind(...values: unknown[]): SqliteStatement;
  all(): Promise<{ results?: unknown[] }>;
};

/** Minimal D1 binding surface used by the search adapter. */
type SearchBinding = {
  prepare(query: string): SqliteStatement;
};

/** Search commands compiled by the SQLite D1 adapter. */
const supportedCommandIds = new Set([
  'raw',
  'name',
  'text',
  'pendulum-text',
  'lang',
  'type',
  'attribute',
  'race',
  'level',
  'rank',
  'link',
  'scale',
  'link-arrow',
  'attack',
  'defense',
  'code',
  'password',
  'cid',
  'format',
  'ambit',
]);

/** One card row loaded for list shaping. */
type PageCardRow = {
  card_id:       string;
  attribute:     number | null;
  race:          number | null;
  level:         number | null;
  rank:          number | null;
  link:          number | null;
  scale_left:    number | null;
  scale_right:   number | null;
  link_arrows:   number | null;
  attack:        number | null;
  defense:       number | null;
  image_key:     string | null;
  image_sha256:  string | null;
};

/** One localization row loaded for list shaping. */
type PageLocalizationRow = {
  card_id:       string;
  locale:        string;
  source:        string;
  name:          string | null;
  ruby_name:     string | null;
  typeline:      string | null;
  text:          string | null;
  pendulum_text: string | null;
};

/** Describes the capabilities implemented by the D1 SQL compiler. */
export function yugiohD1Descriptor(): DatasetDescriptor {
  return {
    commands: (Object.values(commands) as CommonServerCommand[])
      .filter(command => supportedCommandIds.has(command.options.id ?? ''))
      .map(command => ({
        ...describeLogicalCommand(
          command.options,
          command.options.id ?? '',
          command.options.logical?.witness ?? [],
        ),
        allowsRegex: false,
      })),
    result: { sort: true, group: false, page: true, total: true, ambit: true, lang: true },
  };
}

/** Normalizes optional per-locale source-order preferences. */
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

/** Runs one prepared SQL query against the D1 binding. */
async function runQuery<T>(
  binding: SearchBinding,
  fragment: SqlFragment,
): Promise<T[]> {
  const result = await binding.prepare(fragment.sql).bind(...fragment.params).all();
  return (result.results ?? []) as T[];
}

/** Reads the package readiness metadata from D1. */
async function readMeta(binding: SearchBinding): Promise<Map<string, string>> {
  const rows = await runQuery<{ key: string; value: string }>(binding, {
    sql: `SELECT key, value FROM yugioh_search_meta
      WHERE key IN ('data_version', 'release_hash', 'schema_version', 'ready')`,
    params: [],
  });
  return new Map(rows.map(row => [row.key, row.value]));
}

/** Verifies the D1 snapshot belongs to the active release identity. */
function metadataMatches(
  meta: Map<string, string>,
  dataset: NonNullable<ReturnType<typeof getYugiohSearchDataset>>,
  localDatabase: boolean,
): boolean {
  return meta.get('ready') === '1'
    && meta.get('data_version') === dataset.dataVersion
    && meta.get('schema_version') === String(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh)
    && (localDatabase
      || (dataset.releaseHash != null && meta.get('release_hash') === dataset.releaseHash));
}

/** Reconstructs the shared cardStats input from D1 card fields. */
function projectedCardStats(card: {
  typeMain:   string[];
  typeSub:    string[];
  level:      number | null;
  rank:       number | null;
  link:       number | null;
  scaleLeft:  number | null;
  scaleRight: number | null;
  linkArrows: number;
  attack:     number | null;
  defense:    number | null;
}) {
  const isLink = card.typeSub.includes('link');
  const isXyz = card.typeSub.includes('xyz');
  const rating = isLink ? card.link : isXyz ? card.rank : card.level;
  const hasLevel = card.level != null || card.rank != null || card.link != null;
  const packedLevel = hasLevel
    ? ((card.scaleLeft ?? 0) << 24) | ((card.scaleRight ?? 0) << 16) | ((rating ?? 0) & 0xff)
    : null;
  return cardStats({
    typeMain: card.typeMain,
    typeSub:  card.typeSub,
    level:    packedLevel,
    attack:   card.attack,
    defense:  isLink ? card.linkArrows : card.defense,
  });
}

/** Loads one page's cards, type values, and localizations and shapes essential list items. */
async function loadPageItems(
  binding: SearchBinding,
  cardIds: string[],
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): Promise<EssentialCardSearchItem[]> {
  if (cardIds.length === 0) {
    return [];
  }
  const placeholders = cardIds.map(() => '?').join(', ');
  const [cardRows, valueRows, localizationRows] = await Promise.all([
    runQuery<PageCardRow>(binding, {
      sql: `SELECT card_id, attribute, race, level, rank, link,
                   scale_left, scale_right, link_arrows, attack, defense,
                   image_key, image_sha256
            FROM yugioh_search_cards
            WHERE card_id IN (${placeholders})`,
      params: cardIds,
    }),
    runQuery<{ card_id: string; field: string; value: string }>(binding, {
      sql: `SELECT card_id, field, value
            FROM yugioh_search_card_values
            WHERE card_id IN (${placeholders})
            ORDER BY card_id, field, position`,
      params: cardIds,
    }),
    runQuery<PageLocalizationRow>(binding, {
      sql: `SELECT card_id, locale, source, name, ruby_name, typeline, text, pendulum_text
            FROM yugioh_search_card_localizations
            WHERE card_id IN (${placeholders})
            ORDER BY card_id, source`,
      params: cardIds,
    }),
  ]);

  const typesByCard = new Map<string, { typeMain: string[]; typeSub: string[] }>();
  for (const row of valueRows) {
    const entry = typesByCard.get(row.card_id) ?? { typeMain: [], typeSub: [] };
    if (row.field === 'typeMain') entry.typeMain.push(row.value);
    if (row.field === 'typeSub') entry.typeSub.push(row.value);
    typesByCard.set(row.card_id, entry);
  }

  const localizationsByCard = new Map<string, PageLocalizationRow[]>();
  for (const row of localizationRows) {
    const rows = localizationsByCard.get(row.card_id) ?? [];
    rows.push(row);
    localizationsByCard.set(row.card_id, rows);
  }

  const cardsById = new Map(cardRows.map(row => [row.card_id, row]));
  return cardIds.flatMap(cardId => {
    const card = cardsById.get(cardId);
    if (card == null) {
      return [];
    }
    const types = typesByCard.get(cardId) ?? { typeMain: [], typeSub: [] };
    const localizationRowsForCard = localizationsByCard.get(cardId) ?? [];
    const localization = pickCardLocalization(
      localizationRowsForCard.map(row => ({
        locale:       row.locale,
        source:       row.source,
        name:         row.name,
        rubyName:     row.ruby_name,
        typeline:     row.typeline,
        text:         row.text,
        pendulumText: row.pendulum_text,
      })),
      lang,
      sourceOrders,
    );
    return [essentialCardSearchItem.parse({
      cardId:       card.card_id,
      imageKey:     card.image_key,
      imageSha256:  card.image_sha256,
      locale:       localization?.locale ?? null,
      source:       localization?.source ?? null,
      name:         localization?.name ?? null,
      typeline:     localization?.typeline ?? null,
      text:         localization?.text != null ? normalizeCardText(localization.text) : null,
      pendulumText: localization?.pendulumText != null ? normalizeCardText(localization.pendulumText) : null,
      typeMain:     types.typeMain,
      typeSub:      types.typeSub,
      attribute:    card.attribute,
      race:         card.race,
      stats:        projectedCardStats({
        typeMain:   types.typeMain,
        typeSub:    types.typeSub,
        level:      card.level,
        rank:       card.rank,
        link:       card.link,
        scaleLeft:  card.scale_left,
        scaleRight: card.scale_right,
        linkArrows: card.link_arrows ?? 0,
        attack:     card.attack,
        defense:    card.defense,
      }),
    })];
  });
}

/** Runs covered exact searches in one D1 snapshot, with regex candidates verified by PostgreSQL. */
export class YugiohD1EssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  /** Binds the remote fallback reader and optional candidate verifier. */
  constructor(
    private readonly original: OriginalReader,
    private readonly verifyCandidates?: CandidateVerifier,
  ) {}

  /** Describes the commands compiled by the D1 SQL adapter. */
  descriptor(): DatasetDescriptor {
    return yugiohD1Descriptor();
  }

  /** Requires a ready release and either exact coverage or proven regex candidates. */
  plan(request: QueryRequest): CoveragePlan {
    const dataset = getYugiohSearchDataset();
    if (dataset == null || dataset.ready === false || dataset.dataVersion === '') {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The Yu-Gi-Oh! search dataset is not ready.' }],
      };
    }
    const orderValue = yugiohOrderValue(request);
    if (orderValue == null || parseOrderValue(orderValue) == null) {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the D1 projection.' }],
      };
    }
    if (regexCommands(request.filter).length > 0) {
      const coverage = planRegexCoverage(
        request,
        this.descriptor(),
        () => null,
        ['raw', 'name', 'text', 'pendulum-text'],
      );
      if (coverage.type === 'original') {
        return coverage;
      }
      const candidateRequest = regexRequest(request);
      if (candidateRequest.filter == null) {
        return {
          type:   'original',
          reason: [{ kind: 'regex', field: 'regex', detail: 'The regex candidate filter is empty.' }],
        };
      }
      return {
        type:      'candidate',
        candidate: candidateRequest.filter,
        residual:  request.filter ?? candidateRequest.filter,
        uncovered: [{ kind: 'regex', field: 'regex', detail: 'Regular expressions require PostgreSQL verification.' }],
      };
    }
    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }
    return { type: 'exact' };
  }

  /** Executes exact covered searches in D1 and falls back to PostgreSQL for everything else. */
  async execute(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    const measure = this.plan(request);
    if (measure.type === 'candidate') {
      return this.executeCandidates(request, options);
    }
    const dataset = getYugiohSearchDataset();
    if (measure.type !== 'exact' || options.d1 == null || dataset == null) {
      return this.original(request, options);
    }
    const started = performance.now();
    try {
      const binding = options.d1 as unknown as SearchBinding;
      const localDatabase = isNodeSqliteD1Binding(options.d1);
      const meta = await readMeta(binding);
      if (!metadataMatches(meta, dataset, localDatabase)) {
        return this.original(request, options);
      }

      const sourceOrders = normalizeSourceOrders(options.sourceOrder);
      const { explicit, pinned } = detectAmbit(options.dsl);
      const { landing, result } = await searchWithAmbitCeiling({
        pinned,
        explicit,
        start: options.ambit,
        run:   async ceiling => {
          const filter = compileYugiohSqlFilter(request.filter, ceiling);
          const countRows = await runQuery<{ count: number }>(binding, {
            sql: `SELECT COUNT(DISTINCT c.card_id) AS count
                  FROM yugioh_search_cards c
                  LEFT JOIN yugioh_search_card_localizations l ON l.card_id = c.card_id
                  WHERE ${filter.sql}`,
            params: filter.params,
          });
          const total = Number(countRows[0]?.count ?? 0);
          if (total === 0) {
            return { total, cardIds: [] };
          }
          const order = compileYugiohSqlOrder(request, options.lang, sourceOrders);
          const pageRows = await runQuery<{ card_id: string }>(binding, {
            sql: `SELECT c.card_id AS card_id
                  FROM yugioh_search_cards c
                  LEFT JOIN yugioh_search_card_localizations l ON l.card_id = c.card_id
                  WHERE ${filter.sql}
                  GROUP BY c.card_id
                  ORDER BY ${order.sql}
                  LIMIT ? OFFSET ?`,
            params: [
              ...filter.params,
              ...order.params,
              options.pageSize,
              (options.page - 1) * options.pageSize,
            ],
          });
          return { total, cardIds: pageRows.map(row => String(row.card_id)) };
        },
      });

      const shaped = await loadPageItems(binding, result.cardIds, options.lang, sourceOrders);
      const current = getYugiohSearchDataset();
      if (current == null
        || current.dataVersion !== dataset.dataVersion
        || current.releaseHash !== dataset.releaseHash) {
        return this.original(request, options);
      }
      return {
        result:    shaped,
        total:     result.total,
        page:      options.page,
        totalPage: Math.ceil(result.total / options.pageSize),
        elapsed:   Math.round(performance.now() - started),
        ambit:     landing,
      };
    } catch (error) {
      console.warn('[search:d1] Yu-Gi-Oh! D1 search unavailable; using PostgreSQL.', error);
      return this.original(request, options);
    }
  }

  /** Reads safe regex candidates from D1, then delegates exact verification to PostgreSQL. */
  async executeCandidates(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    const plan = this.plan(request);
    const dataset = getYugiohSearchDataset();
    if (plan.type !== 'candidate' || options.d1 == null || dataset == null) {
      return this.original(request, options);
    }
    try {
      const binding = options.d1 as unknown as SearchBinding;
      const localDatabase = isNodeSqliteD1Binding(options.d1);
      const meta = await readMeta(binding);
      if (!metadataMatches(meta, dataset, localDatabase)) {
        return this.original(request, options);
      }
      const candidateRequest = regexRequest(request);
      if (candidateRequest.filter == null) {
        return this.original(request, options);
      }
      const filter = compileYugiohSqlFilter(candidateRequest.filter, null);
      const rows = await runQuery<{ card_id: string }>(binding, {
        sql: `SELECT DISTINCT c.card_id AS card_id
              FROM yugioh_search_cards c
              LEFT JOIN yugioh_search_card_localizations l ON l.card_id = c.card_id
              WHERE ${filter.sql}`,
        params: filter.params,
      });
      const candidateIds = rows.map(row => String(row.card_id));
      const current = getYugiohSearchDataset();
      if (current == null
        || current.dataVersion !== dataset.dataVersion
        || current.releaseHash !== dataset.releaseHash) {
        return this.original(request, options);
      }
      if (this.verifyCandidates != null) {
        return this.verifyCandidates(request, options, candidateIds);
      }
      if (yugiohPgEssentialSearchAdapter.plan(request).type === 'exact') {
        return yugiohPgEssentialSearchAdapter.execute(request, options, candidateIds);
      }
      return this.original(request, options);
    } catch (error) {
      console.warn('[search:d1] Yu-Gi-Oh! D1 regex candidates unavailable; using PostgreSQL.', error);
      return this.original(request, options);
    }
  }
}
