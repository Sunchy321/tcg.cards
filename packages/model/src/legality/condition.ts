import { z } from 'zod';

import type { Game } from './config';

/** A field exposed to rule authors with its value shape and fact scope. */
export type Field = {
  id:    string;
  label: string;
  scope: 'card' | 'print';
  type:  'text' | 'date' | 'list';
};

/** Game-specific fact fields accepted by the shared condition language. */
export const fields: Record<Game, Field[]> = {
  magic: [
    { id: 'card.id', label: '卡牌', scope: 'card', type: 'text' },
    { id: 'card.category', label: '卡牌类别', scope: 'card', type: 'text' },
    { id: 'card.typeMain', label: '主要类型', scope: 'card', type: 'list' },
    { id: 'card.typeSub', label: '副类型', scope: 'card', type: 'list' },
    { id: 'card.frontTypeMain', label: '正面主要类型', scope: 'card', type: 'list' },
    { id: 'card.frontTypeSub', label: '正面副类型', scope: 'card', type: 'list' },
    { id: 'print.set', label: '印张系列', scope: 'print', type: 'text' },
    { id: 'print.rarity', label: '印张稀有度', scope: 'print', type: 'text' },
    { id: 'print.releaseDate', label: '发行日期', scope: 'print', type: 'date' },
    { id: 'print.borderColor', label: '边框颜色', scope: 'print', type: 'text' },
    { id: 'print.securityStamp', label: '防伪标记', scope: 'print', type: 'text' },
    { id: 'print.printTags', label: '印张标签', scope: 'print', type: 'list' },
  ],
  hearthstone: [
    { id: 'card.id', label: '卡牌', scope: 'card', type: 'text' },
    { id: 'print.set', label: '版本系列', scope: 'print', type: 'text' },
    { id: 'print.rarity', label: '版本稀有度', scope: 'print', type: 'text' },
    { id: 'print.releaseDate', label: '发行日期', scope: 'print', type: 'date' },
  ],
};

/** A recursively nested condition over one card and its printings. */
export type Condition
  = | { kind: 'and', children: Condition[] }
    | { kind: 'or', children: Condition[] }
    | { kind: 'not', child: Condition }
    | { kind: 'anyPrint', child: Condition }
    | { kind: 'allPrint', child: Condition }
    | { kind: 'compare', field: string, operator: 'eq' | 'ne' | 'in' | 'notIn' | 'contains' | 'notContains' | 'lt' | 'lte' | 'gt' | 'gte' | 'lteToday' | 'gtToday' | 'inFormatSets' | 'notInFormatSets', value: string | string[] };

/** Parses the persisted condition tree without accepting unknown node shapes. */
export const condition: z.ZodType<Condition> = z.lazy(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('and'), children: z.array(condition).min(1) }),
  z.strictObject({ kind: z.literal('or'), children: z.array(condition).min(1) }),
  z.strictObject({ kind: z.literal('not'), child: condition }),
  z.strictObject({ kind: z.literal('anyPrint'), child: condition }),
  z.strictObject({ kind: z.literal('allPrint'), child: condition }),
  z.strictObject({ kind: z.literal('compare'), field: z.string(), operator: z.enum(['eq', 'ne', 'in', 'notIn', 'contains', 'notContains', 'lt', 'lte', 'gt', 'gte', 'lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets']), value: z.union([z.string(), z.array(z.string()).min(1)]) }),
]));

/** A card's registered facts and the print facts evaluated with it. */
export type Facts = {
  card:           Record<string, string | string[] | null>;
  prints:         Array<Record<string, string | string[] | null>>;
  today?:         string;
  formatSets?:    Record<string, string[] | null>;
  formatBanlist?: Record<string, Record<string, string>>;
};

/** Rejects fields and operators that cannot be evaluated in a node's scope. */
export function validateCondition(node: Condition, game: Game, scope: 'card' | 'print' = 'card', formatAllowed = true): void {
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      validateCondition(child, game, scope, formatAllowed);
    }
    return;
  }
  if (node.kind === 'not') {
    validateCondition(node.child, game, scope, formatAllowed);
    return;
  }
  if (node.kind === 'anyPrint' || node.kind === 'allPrint') {
    if (scope === 'print') {
      throw new Error('Print conditions cannot nest another print collection');
    }
    validateCondition(node.child, game, 'print', formatAllowed);
    return;
  }

  const field = fields[game].find(item => item.id === node.field && (item.scope === 'card' || scope === 'print'));
  if (!field) {
    throw new Error(`Field is not available for ${game}: ${node.field}`);
  }
  const list = field.type === 'list';
  const date = field.type === 'date';
  const allowed = list ? ['contains', 'notContains'] : date ? ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'lteToday', 'gtToday'] : ['eq', 'ne', 'in', 'notIn'];
  if (node.field === 'print.set') {
    allowed.push('inFormatSets', 'notInFormatSets');
  }
  if (!allowed.includes(node.operator)) {
    throw new Error(`Comparison is not available for ${node.field}: ${node.operator}`);
  }
  if (!formatAllowed && ['inFormatSets', 'notInFormatSets'].includes(node.operator)) {
    throw new Error('Overall rules cannot compare with a format set');
  }
  if (['in', 'notIn'].includes(node.operator) !== Array.isArray(node.value)) {
    throw new Error(`Comparison value is invalid for ${node.operator}`);
  }
  if (date && !['lteToday', 'gtToday'].includes(node.operator) && (typeof node.value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(node.value))) {
    throw new Error('Date comparisons require YYYY-MM-DD');
  }
}

/** Validates one print rule without borrowing card facts or traversing a collection. */
export function validatePrintCondition(node: Condition, game: Game): void {
  validateCondition(node, game, 'print', false);
  assertPrintFields(node, game);
}

/** Rejects comparisons that need a card or a collection instead of one print. */
function assertPrintFields(node: Condition, game: Game): void {
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      assertPrintFields(child, game);
    }
    return;
  }
  if (node.kind === 'not') {
    assertPrintFields(node.child, game);
    return;
  }
  if (node.kind !== 'compare') {
    throw new Error('Print rules cannot traverse a print collection');
  }
  if (!fields[game].some(field => field.id === node.field && field.scope === 'print')) {
    throw new Error(`Field is not available to a print rule for ${game}: ${node.field}`);
  }
}

/** Evaluates a validated condition with ordinary empty-collection semantics. */
export function evaluateCondition(node: Condition, facts: Facts, print?: Record<string, string | string[] | null>, format?: string): boolean {
  if (node.kind === 'and') {
    return node.children.every(child => evaluateCondition(child, facts, print, format));
  }
  if (node.kind === 'or') {
    return node.children.some(child => evaluateCondition(child, facts, print, format));
  }
  if (node.kind === 'not') {
    return !evaluateCondition(node.child, facts, print, format);
  }
  if (node.kind === 'anyPrint') {
    return facts.prints.some(item => evaluateCondition(node.child, facts, item, format));
  }
  if (node.kind === 'allPrint') {
    return facts.prints.length > 0 && facts.prints.every(item => evaluateCondition(node.child, facts, item, format));
  }

  const value = node.field.startsWith('card.') ? facts.card[node.field.slice(5)] : print?.[node.field.slice(6)];
  if (value == null) {
    return false;
  }
  switch (node.operator) {
  case 'eq': return value === node.value;
  case 'ne': return value !== node.value;
  case 'in': return Array.isArray(node.value) && node.value.includes(String(value));
  case 'notIn': return Array.isArray(node.value) && !node.value.includes(String(value));
  case 'contains': return Array.isArray(value) && value.includes(String(node.value));
  case 'notContains': return Array.isArray(value) && !value.includes(String(node.value));
  case 'lt': return typeof value === 'string' && typeof node.value === 'string' && value < node.value;
  case 'lte': return typeof value === 'string' && typeof node.value === 'string' && value <= node.value;
  case 'gt': return typeof value === 'string' && typeof node.value === 'string' && value > node.value;
  case 'gte': return typeof value === 'string' && typeof node.value === 'string' && value >= node.value;
  case 'lteToday': return typeof value === 'string' && value <= (facts.today ?? new Date().toISOString().slice(0, 10));
  case 'gtToday': return typeof value === 'string' && value > (facts.today ?? new Date().toISOString().slice(0, 10));
  case 'inFormatSets': return !!format && !!facts.formatSets && format in facts.formatSets
    && (facts.formatSets[format] == null || facts.formatSets[format].includes(String(value)));
  case 'notInFormatSets': return !!format && !!facts.formatSets && format in facts.formatSets
    && facts.formatSets[format] != null && !facts.formatSets[format].includes(String(value));
  }
}
