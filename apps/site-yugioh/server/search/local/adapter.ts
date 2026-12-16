import { describeLogicalCommand } from '#search/command/semantics';
import { QueryError } from '#search/command/error';
import { AMBITS, detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import type { CoveragePlan, DatasetDescriptor, LogicalQuery, QueryRequest, SearchAdapter } from '#search/logical';
import { planCoverage } from '#search/logical';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { CommonServerCommand } from '#search/server/command';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '#model/search/publication';
import { yugiohLocale } from '#model/user-config';
import type { YugiohLocale } from '#model/user-config';
import { parseYugiohOrderValue } from '#model/yugioh/search/tokens';
import { essentialCardSearchItem } from '#model/yugioh/schema/search';
import type { EssentialCardSearchItem, EssentialNormalResult } from '#model/yugioh/schema/search';

import { cardStats, normalizeCardText, pickCardLocalization } from '../../utils/card-display';
import type { SearchOption } from '../action';
import { getYugiohSearchDataset } from '../accelerated-adapter';
import * as commands from '../command-list';
import { localLanguageScopeGap, matchesLocalRow } from './evaluate';
import type { LocalCard, LocalLocalization } from './evaluate';

/** Falls back to the existing PostgreSQL essential path when the local package cannot answer. */
export type OriginalReader = (
  request: QueryRequest,
  options: SearchOption,
) => Promise<EssentialNormalResult>;

/** Minimal D1 statement surface used by the local package reader. */
type SqliteBinding = {
  prepare(query: string): {
    all(): Promise<{ results?: unknown[] }>;
  };
};

/** Supported local command ids; order is a result operation and is not a filter leaf. */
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

/** One matched card with its attached-locale localization rows. */
type MatchedCard = {
  card:          LocalCard;
  localizations: LocalLocalization[];
};

/** Describes the capabilities implemented by the local SQLite evaluator. */
export function yugiohLocalDescriptor(): DatasetDescriptor {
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

/** Reads the sort value from the resolved request. */
function sortValue(request: QueryRequest): string | null {
  for (const sort of request.result.sort) {
    if (sort.kind === 'dsl') {
      if (typeof sort.command.value !== 'string') return null;
      return sort.command.value;
    }
    if (sort.kind === 'request') {
      return sort.value;
    }
    if (sort.kind === 'action-default') {
      return 'id+';
    }
  }
  return 'id+';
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

/** Reads all rows of one SQL query from the attached local package. */
async function readAll<T>(binding: SqliteBinding, query: string): Promise<T[]> {
  const result = await binding.prepare(query).all();
  return (result.results ?? []) as T[];
}

/** Reads and verifies the package readiness metadata against the active dataset. */
async function readPackageMeta(binding: SqliteBinding): Promise<{
  dataVersion:   string;
  schemaVersion: string;
  ready:         string;
}> {
  const rows = await readAll<{ key: string; value: string }>(
    binding,
    'SELECT key, value FROM yugioh_search_meta WHERE key IN (\'data_version\', \'schema_version\', \'ready\')',
  );
  const meta = new Map(rows.map(row => [row.key, row.value]));
  return {
    dataVersion:   meta.get('data_version') ?? '',
    schemaVersion: meta.get('schema_version') ?? '',
    ready:         meta.get('ready') ?? '',
  };
}

/** Loads cards, type tokens, legalities, and attached-locale localizations into memory. */
async function loadLocalData(binding: SqliteBinding): Promise<{
  cards:         LocalCard[];
  localizations: Map<string, LocalLocalization[]>;
}> {
  const [cardRows, valueRows, legalityRows, localizationRows] = await Promise.all([
    readAll<Record<string, unknown>>(binding, `
      SELECT card_id, cid, password, ambit, attribute, race, level, rank, link,
             scale_left, scale_right, link_arrows, attack, defense, image_key, image_sha256
      FROM yugioh_search_cards
      ORDER BY card_id`),
    readAll<Record<string, unknown>>(binding, `
      SELECT card_id, field, position, value
      FROM yugioh_search_card_values
      ORDER BY card_id, field, position`),
    readAll<Record<string, unknown>>(binding, `
      SELECT card_id, format, status, score
      FROM yugioh_search_card_legalities
      ORDER BY card_id, format`),
    readAll<Record<string, unknown>>(binding, `
      SELECT card_id, locale, source, name, ruby_name, typeline, text, pendulum_text
      FROM yugioh_search_card_localizations
      ORDER BY card_id, source`),
  ]);

  const cards = new Map<string, LocalCard>();
  for (const row of cardRows) {
    const cardId = String(row.card_id);
    const ambit = String(row.ambit);
    if (!AMBITS.includes(ambit as Ambit)) {
      throw new Error(`Unsupported Yu-Gi-Oh! ambit in local search package: ${ambit}`);
    }
    cards.set(cardId, {
      cardId,
      cid:         typeof row.cid === 'number' ? row.cid : null,
      password:    typeof row.password === 'string' ? row.password : null,
      ambit:       ambit as Ambit,
      attribute:   typeof row.attribute === 'number' ? row.attribute : null,
      race:        typeof row.race === 'number' ? row.race : null,
      level:       typeof row.level === 'number' ? row.level : null,
      rank:        typeof row.rank === 'number' ? row.rank : null,
      link:        typeof row.link === 'number' ? row.link : null,
      scaleLeft:   typeof row.scale_left === 'number' ? row.scale_left : null,
      scaleRight:  typeof row.scale_right === 'number' ? row.scale_right : null,
      linkArrows:  typeof row.link_arrows === 'number' ? row.link_arrows : 0,
      attack:      typeof row.attack === 'number' ? row.attack : null,
      defense:     typeof row.defense === 'number' ? row.defense : null,
      imageKey:    typeof row.image_key === 'string' ? row.image_key : null,
      imageSha256: typeof row.image_sha256 === 'string' ? row.image_sha256 : null,
      typeMain:    [],
      typeSub:     [],
      legalities:  new Map(),
    });
  }

  for (const row of valueRows) {
    const card = cards.get(String(row.card_id));
    const value = typeof row.value === 'string' ? row.value : null;
    if (card == null || value == null) continue;
    if (row.field === 'typeMain') card.typeMain.push(value);
    if (row.field === 'typeSub') card.typeSub.push(value);
  }

  for (const row of legalityRows) {
    const card = cards.get(String(row.card_id));
    if (card == null) continue;
    card.legalities.set(String(row.format), {
      status: String(row.status),
      score:  typeof row.score === 'number' ? row.score : null,
    });
  }

  const localizations = new Map<string, LocalLocalization[]>();
  for (const row of localizationRows) {
    const cardId = String(row.card_id);
    const rows = localizations.get(cardId) ?? [];
    rows.push({
      locale:       String(row.locale),
      source:       String(row.source ?? ''),
      name:         typeof row.name === 'string' ? row.name : null,
      rubyName:     typeof row.ruby_name === 'string' ? row.ruby_name : null,
      typeline:     typeof row.typeline === 'string' ? row.typeline : null,
      text:         typeof row.text === 'string' ? row.text : null,
      pendulumText: typeof row.pendulum_text === 'string' ? row.pendulum_text : null,
    });
    localizations.set(cardId, rows);
  }

  return { cards: [...cards.values()], localizations };
}

/** Reconstructs the shared cardStats input from decoded SQLite columns. */
function projectedCardStats(card: LocalCard) {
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

/** Shapes one local result row with the same display-localization selection as the original path. */
function shapeItem(
  item: MatchedCard,
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): EssentialCardSearchItem {
  const localization = pickCardLocalization(item.localizations, lang, sourceOrders);
  return essentialCardSearchItem.parse({
    cardId:       item.card.cardId,
    imageKey:     item.card.imageKey,
    imageSha256:  item.card.imageSha256,
    locale:       localization?.locale ?? null,
    source:       localization?.source ?? null,
    name:         localization?.name ?? null,
    typeline:     localization?.typeline ?? null,
    text:         localization?.text != null ? normalizeCardText(localization.text) : null,
    pendulumText: localization?.pendulumText != null ? normalizeCardText(localization.pendulumText) : null,
    typeMain:     item.card.typeMain,
    typeSub:      item.card.typeSub,
    attribute:    item.card.attribute,
    race:         item.card.race,
    stats:        projectedCardStats(item.card),
  });
}

/** Compares two nullable text sort values while keeping nulls last in both directions. */
function compareText(left: string | null, right: string | null, direction: 'asc' | 'desc'): number {
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  const result = left < right ? -1 : left > right ? 1 : 0;
  return direction === 'asc' ? result : -result;
}

/** Compares two nullable numeric sort values while keeping nulls last in both directions. */
function compareNumber(left: number | null, right: number | null, direction: 'asc' | 'desc'): number {
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  return direction === 'asc' ? left - right : right - left;
}

/** Builds one sortable number for a Yu-Gi-Oh! order field. */
function orderNumber(card: LocalCard, field: string): number | null {
  const isMonster = card.typeMain.includes('monster');
  const isXyz = card.typeSub.includes('xyz');
  const isLink = card.typeSub.includes('link');
  switch (field) {
  case 'level':
    return isMonster && !isXyz && !isLink ? card.level : null;
  case 'rank':
    return isMonster && isXyz ? card.rank : null;
  case 'link':
    return isMonster && isLink ? card.link : null;
  case 'attack':
    return isMonster && card.attack != null && card.attack >= 0 ? card.attack : null;
  case 'defense':
    return isMonster && !isLink && card.defense != null && card.defense >= 0 ? card.defense : null;
  default:
    return null;
  }
}

/** Sorts matched cards with the same keys, null placement, and id tail as PostgreSQL. */
function sortMatchedCards(
  items: MatchedCard[],
  orderValue: string,
  lang: YugiohLocale,
  sourceOrders: Partial<Record<YugiohLocale, string[]>>,
): MatchedCard[] {
  const parts = parseYugiohOrderValue(orderValue);
  if (parts == null) {
    throw new QueryError({ type: 'invalid-query' });
  }
  const sorted = [...items].sort((left, right) => {
    for (const part of parts) {
      let comparison = 0;
      if (part.field === 'name') {
        const leftName = pickCardLocalization(left.localizations, lang, sourceOrders)?.name ?? null;
        const rightName = pickCardLocalization(right.localizations, lang, sourceOrders)?.name ?? null;
        comparison = compareText(leftName, rightName, part.direction);
      } else if (part.field === 'id') {
        const leftId = left.card.cardId;
        const rightId = right.card.cardId;
        comparison = compareText(leftId, rightId, part.direction);
      } else {
        comparison = compareNumber(
          orderNumber(left.card, part.field),
          orderNumber(right.card, part.field),
          part.direction,
        );
      }
      if (comparison !== 0) return comparison;
    }
    if (!parts.some(part => part.field === 'id')) {
      const leftId = left.card.cardId;
      const rightId = right.card.cardId;
      return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
    }
    return 0;
  });
  return sorted;
}

/** Runs covered exact searches against one attached base+locale SQLite package pair. */
export class YugiohLocalEssentialSearchAdapter implements SearchAdapter<EssentialNormalResult, SearchOption> {
  /** Binds the single attached locale and the remote fallback reader. */
  constructor(
    private readonly attachedLocale: YugiohLocale,
    private readonly original: OriginalReader,
  ) {}

  /** Describes the commands implemented by the local evaluator. */
  descriptor(): DatasetDescriptor {
    return yugiohLocalDescriptor();
  }

  /** Requires a ready dataset, complete static coverage, and attached-locale scoping. */
  plan(request: QueryRequest): CoveragePlan {
    const dataset = getYugiohSearchDataset();
    if (dataset == null || dataset.ready === false || dataset.dataVersion === '') {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'dataset', detail: 'The local search dataset is not ready.' }],
      };
    }
    const coverage = planCoverage(request, this.descriptor());
    if (coverage.type !== 'exact') {
      return {
        type:   'original',
        reason: coverage.type === 'candidate' ? coverage.uncovered : coverage.reason,
      };
    }
    if (sortValue(request) == null || parseYugiohOrderValue(sortValue(request)!) == null) {
      return {
        type:   'original',
        reason: [{ kind: 'result', field: 'sort', detail: 'The sort value is not covered by the local package.' }],
      };
    }
    const scopeGap = localLanguageScopeGap(request.filter, this.attachedLocale);
    if (scopeGap != null) {
      return { type: 'original', reason: [scopeGap] };
    }
    return { type: 'exact' };
  }

  /** Evaluates exact local queries in memory and falls back to PostgreSQL for everything else. */
  async execute(request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> {
    const dataset = getYugiohSearchDataset();
    if (options.d1 == null
      || dataset == null
      || options.lang !== this.attachedLocale
      || this.plan(request).type !== 'exact') {
      return this.original(request, options);
    }
    const started = performance.now();
    try {
      const binding = options.d1 as unknown as SqliteBinding;
      const meta = await readPackageMeta(binding);
      if (meta.ready !== '1'
        || meta.dataVersion !== dataset.dataVersion
        || meta.schemaVersion !== String(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh)) {
        return this.original(request, options);
      }

      const { cards, localizations } = await loadLocalData(binding);
      const filter: LogicalQuery | null = request.filter;
      const matched: MatchedCard[] = [];
      for (const card of cards) {
        const rows = localizations.get(card.cardId) ?? [];
        const witnesses = rows.length === 0
          ? [{ card, loc: null }]
          : rows.map(loc => ({ card, loc }));
        if (witnesses.some(witness => matchesLocalRow(filter, witness))) {
          matched.push({ card, localizations: rows });
        }
      }

      const { explicit, pinned } = detectAmbit(options.dsl);
      const { landing, result } = await searchWithAmbitCeiling({
        pinned,
        explicit,
        start: options.ambit,
        run:   async ceiling => {
          const visible = ceiling == null
            ? matched
            : matched.filter(({ card }) =>
              AMBITS.indexOf(card.ambit) <= AMBITS.indexOf(ceiling));
          return { total: visible.length, items: visible };
        },
      });

      const sourceOrders = normalizeSourceOrders(options.sourceOrder);
      const orderValue = sortValue(request)!;
      const sorted = sortMatchedCards(result.items, orderValue, options.lang, sourceOrders);
      const offset = (options.page - 1) * options.pageSize;
      const pageItems = sorted.slice(offset, offset + options.pageSize);
      const shaped = pageItems.map(item => shapeItem(item, options.lang, sourceOrders));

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
      if (error instanceof QueryError) {
        throw error;
      }
      console.warn('[search:local] Yu-Gi-Oh! local search unavailable; using PostgreSQL.', error);
      return this.original(request, options);
    }
  }
}
