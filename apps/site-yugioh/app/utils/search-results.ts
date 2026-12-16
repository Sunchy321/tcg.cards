import type { EssentialCardSearchItem } from '@tcg-cards/model/yugioh/schema/search';
import type { YugiohOrderField } from '@tcg-cards/model/yugioh/search/tokens';
import { parseYugiohOrderValue, yugiohAttributeMasks, yugiohRaceMasks } from '@tcg-cards/model/yugioh/search/tokens';

import Parser from '#search/parser';
import type { Expression } from '#search/parser';

/** Layout options available on the Yu-Gi-Oh! search results page. */
export const SEARCH_LAYOUTS = ['grid', 'list', 'table'] as const;

/** One selectable search result layout mode. */
export type SearchLayout = typeof SEARCH_LAYOUTS[number];

/** Columns available in the search results table. */
export type SearchTableColumnKey =
  | 'name'
  | 'typeline'
  | 'attribute'
  | 'race'
  | 'level'
  | 'attack'
  | 'defense'
  | 'code';

/** One search results table column with its localization key and sort field. */
export type SearchTableColumn = {
  key:        SearchTableColumnKey;
  labelKey:   string;
  sortField?: YugiohOrderField;
};

/** Ordered table columns, including sort fields backed by the order command. */
export const SEARCH_TABLE_COLUMNS: readonly SearchTableColumn[] = [
  { key: 'name', labelKey: 'yugioh.search.table.columnName', sortField: 'name' },
  { key: 'typeline', labelKey: 'yugioh.search.table.columnTypeline' },
  { key: 'attribute', labelKey: 'yugioh.search.table.columnAttribute' },
  { key: 'race', labelKey: 'yugioh.search.table.columnRace' },
  { key: 'level', labelKey: 'yugioh.search.table.columnLevel' },
  { key: 'attack', labelKey: 'yugioh.search.table.columnAttack', sortField: 'attack' },
  { key: 'defense', labelKey: 'yugioh.search.table.columnDefense', sortField: 'defense' },
  { key: 'code', labelKey: 'yugioh.search.table.columnCode', sortField: 'id' },
];

/** Active table sort state; null means the query's default order applies. */
export type SearchSortState = {
  field:     YugiohOrderField;
  direction: 'asc' | 'desc';
};

/** Decoded level, rank, or link rating kind and value for a result card. */
export type CardRankInfo = {
  kind:  'level' | 'rank' | 'link';
  value: number;
};

/** Extracts every token whose bit is present in one mask. */
function maskTokens(mask: number | null | undefined, masks: Record<string, number>): string[] {
  if (mask == null) {
    return [];
  }

  return Object.entries(masks)
    .filter(([, bit]) => (mask & bit) !== 0)
    .map(([token]) => token);
}

/** Returns the attribute tokens encoded by one attribute bit mask. */
export function attributeTokens(mask: number | null | undefined): string[] {
  return maskTokens(mask, yugiohAttributeMasks);
}

/** Returns the race tokens encoded by one race bit mask. */
export function raceTokens(mask: number | null | undefined): string[] {
  return maskTokens(mask, yugiohRaceMasks);
}

/** Advances to the next search layout in cycle order. */
export function nextSearchLayout(current: SearchLayout): SearchLayout {
  const index = SEARCH_LAYOUTS.indexOf(current);
  return SEARCH_LAYOUTS[(index + 1) % SEARCH_LAYOUTS.length]!;
}

/** Resolves which monster rank field one search item carries. */
export function cardRankInfo(card: Pick<EssentialCardSearchItem, 'stats'>): CardRankInfo | null {
  const stats = card.stats;

  if (stats.link != null) {
    return { kind: 'link', value: stats.link };
  }

  if (stats.rank != null) {
    return { kind: 'rank', value: stats.rank };
  }

  if (stats.level != null) {
    return { kind: 'level', value: stats.level };
  }

  return null;
}

/** Formats one numeric card stat, preserving unknown and missing values. */
export function cardStatText(value: number | string | null | undefined): string {
  if (value == null) {
    return '—';
  }

  return String(value);
}

/** Builds the full readable card text from effect and pendulum boxes. */
export function fullCardText(card: Pick<EssentialCardSearchItem, 'text' | 'pendulumText'>): string {
  return [card.text, card.pendulumText]
    .map(value => value?.trim())
    .filter((value): value is string => value != null && value !== '')
    .join('\n\n');
}

/** Builds a single-line preview of the card text for list rows. */
export function previewCardText(
  card: Pick<EssentialCardSearchItem, 'text' | 'pendulumText'>,
  limit = 180,
): string {
  const text = fullCardText(card).replace(/\s+/g, ' ').trim();

  if (text.length <= limit) {
    return text;
  }

  return `${text.slice(0, limit)}…`;
}

/** Builds the versioned primary image URL for a search result card. */
export function cardImageUrl(
  card: Pick<EssentialCardSearchItem, 'imageKey' | 'imageSha256'>,
  assetBaseUrl: string,
): string | null {
  if (card.imageKey == null) {
    return null;
  }

  const base = assetBaseUrl.replace(/\/+$/, '');
  const version = card.imageSha256 != null ? `?v=${card.imageSha256}` : '';
  return `${base}/${card.imageKey}${version}`;
}

/** Parses one search query without throwing on invalid input. */
function parseQuery(query: string): Expression | null {
  try {
    return new Parser(query).parse();
  } catch {
    return null;
  }
}

/** Checks whether one expression is an order command leaf. */
function isOrderCommand(expr: Expression): boolean {
  return expr.type === 'simple' && expr.cmd === 'order';
}

/** Rebuilds one query expression from its original source slices without order commands. */
function serializeWithoutOrder(expr: Expression, text: string): string {
  switch (expr.type) {
  case 'simple':
    return isOrderCommand(expr) ? '' : text.slice(expr.location[0], expr.location[1]);
  case 'raw':
  case 'hash':
  case 'slash':
    return text.slice(expr.location[0], expr.location[1]);
  case 'not': {
    const inner = serializeWithoutOrder(expr.expr, text);
    return inner === '' ? '' : `${text[expr.location[0]] ?? '!'}${inner}`;
  }
  case 'paren': {
    const inner = serializeWithoutOrder(expr.expr, text);
    return inner === '' ? '' : `(${inner})`;
  }
  case 'logic': {
    const parts = expr.exprs
      .map(child => serializeWithoutOrder(child, text))
      .filter(part => part !== '');
    if (parts.length === 0) {
      return '';
    }
    if (parts.length === 1) {
      return parts[0]!;
    }
    return parts.join(expr.sep === '' ? ' ' : ` ${expr.sep} `);
  }
  }
}

/** Collects every order command leaf in a parsed query. */
function collectOrderCommands(expr: Expression, commands: Array<Extract<Expression, { type: 'simple' }>>) {
  if (expr.type === 'simple') {
    if (isOrderCommand(expr)) {
      commands.push(expr);
    }
    return;
  }

  if (expr.type === 'not' || expr.type === 'paren') {
    collectOrderCommands(expr.expr, commands);
    return;
  }

  if (expr.type === 'logic') {
    for (const child of expr.exprs) {
      collectOrderCommands(child, commands);
    }
  }
}

/** Reads the primary order key from a search query, if one is present. */
export function orderStateFromQuery(query: string): SearchSortState | null {
  const parsed = parseQuery(query);
  if (parsed == null) {
    return null;
  }

  const commands: Array<Extract<Expression, { type: 'simple' }>> = [];
  collectOrderCommands(parsed, commands);
  for (const command of commands) {
    const parts = parseYugiohOrderValue(command.args);
    const first = parts?.[0];
    if (first != null) {
      return { field: first.field, direction: first.direction };
    }
  }

  return null;
}

/** Cycles one table sort field through ascending, descending, and default order. */
export function nextSortState(current: SearchSortState | null, field: YugiohOrderField): SearchSortState | null {
  if (current?.field !== field) {
    return { field, direction: 'asc' };
  }

  if (current.direction === 'asc') {
    return { field, direction: 'desc' };
  }

  return null;
}

/** Replaces any order command in a DSL query with the active table sort. */
export function applyOrderToQuery(query: string, sort: SearchSortState | null): string {
  const parsed = parseQuery(query);
  const withoutOrder = parsed == null
    ? query.trim()
    : serializeWithoutOrder(parsed, query).trim();

  if (sort == null) {
    return withoutOrder;
  }

  const order = `order:${sort.field}${sort.direction === 'desc' ? '-' : ''}`;
  return withoutOrder === '' ? order : `${withoutOrder} ${order}`;
}

/** Adds or removes one column key while keeping the columns in definition order. */
export function toggleTableColumn(
  selected: readonly SearchTableColumnKey[],
  key: SearchTableColumnKey,
): SearchTableColumnKey[] {
  if (selected.includes(key)) {
    return selected.filter(item => item !== key);
  }

  return SEARCH_TABLE_COLUMNS
    .map(column => column.key)
    .filter(item => item === key || selected.includes(item));
}

/** Flattens one table cell to a single line for TSV output. */
function flattenCell(value: string): string {
  return value.replace(/[\t\r\n]+/g, ' ');
}

/** Quotes one CSV cell and escapes embedded quotes. */
function quoteCsvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Builds tab-separated table text with cells flattened to one line. */
export function buildTsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows]
    .map(row => row.map(flattenCell).join('\t'))
    .join('\n');
}

/** Builds CSV text with quoted cells and escaped quotes. */
export function buildCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows]
    .map(row => row.map(quoteCsvCell).join(','))
    .join('\n');
}
