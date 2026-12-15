import { battlegroundsTrinketPool, fields, type Condition, type Facts } from '@tcg-cards/model/legality/condition';
import type { Config } from '@tcg-cards/model/legality/config';
import type { Game } from '@tcg-cards/model/legality/config';

/** Explains how to fix a misplaced or excluded derivation condition. */
export const derivationConditionMessage = '「可在对局中生成」只能用于将赛制状态设为「可派生」的规则。请移除对该条件的排除设置。';

/** Rejects fields and operators that cannot be evaluated in a node's scope. */
export function validateCondition(
  node: Condition,
  game: Game,
  scope: 'card' | 'print' = 'card',
  formatAllowed = true,
  formatStatusAllowed = false,
  pennyListAllowed = false,
  derivationAllowed = false,
): void {
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      validateCondition(child, game, scope, formatAllowed, formatStatusAllowed, pennyListAllowed, derivationAllowed);
    }
    return;
  }
  if (node.kind === 'not') {
    validateCondition(node.child, game, scope, formatAllowed, formatStatusAllowed, pennyListAllowed);
    return;
  }
  if (node.kind === 'anyPrint' || node.kind === 'allPrint') {
    if (scope === 'print') {
      throw new Error('Print conditions cannot nest another print collection');
    }
    validateCondition(node.child, game, 'print', formatAllowed, formatStatusAllowed, pennyListAllowed);
    return;
  }
  if (node.kind === 'formatStatus') {
    const formatStatusGame = game === 'magic' || game === 'hearthstone';
    if (scope === 'print' || !formatStatusGame || !formatStatusAllowed) {
      throw new Error('Cross-format status conditions are available only to format-specific card rules');
    }
    return;
  }
  if (node.kind === 'poolMember') {
    if (scope === 'print' || game !== 'hearthstone') {
      throw new Error('Classification pool conditions are available only to Hearthstone card rules');
    }
    return;
  }
  if (node.kind === 'mechanicEnabled') {
    if (scope === 'print' || game !== 'hearthstone' || !formatAllowed) {
      throw new Error('Mechanic conditions are available only to Hearthstone format rules');
    }
    return;
  }
  if (node.kind === 'derivable') {
    if (scope !== 'card' || game !== 'hearthstone' || !formatAllowed || !derivationAllowed) {
      throw new Error(derivationConditionMessage);
    }
    return;
  }
  if (node.kind === 'pennyList') {
    if (scope === 'print' || game !== 'magic' || !pennyListAllowed) {
      throw new Error('Penny list conditions require a Magic rule scoped only to the Penny format');
    }
    return;
  }

  const field = fields[game].find(item => item.id === node.field && (item.scope === 'card' || scope === 'print'));
  if (!field) {
    throw new Error(`Field is not available for ${game}: ${node.field}`);
  }
  const list = field.type === 'list';
  const date = field.type === 'date';
  const numeric = field.type === 'number';
  const boolean = field.type === 'boolean';
  const scalar = date || numeric ? ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'] : boolean ? ['eq', 'ne'] : ['eq', 'ne', 'in', 'notIn'];
  const allowed = list ? ['contains', 'notContains'] : scalar;
  if (date) {
    allowed.push('lteToday', 'gtToday');
  }
  if (node.field === 'print.set' || (game === 'hearthstone' && node.field === 'card.set')) {
    allowed.push('inFormatSets', 'notInFormatSets');
  }
  if (!allowed.includes(node.operator)) {
    throw new Error(`Comparison is not available for ${node.field}: ${node.operator}`);
  }
  if (!formatAllowed && ['inFormatSets', 'notInFormatSets'].includes(node.operator)) {
    throw new Error('Overall rules cannot compare with a format set');
  }
  if (!formatAllowed && node.field === 'card.banGroup') {
    throw new Error('Ban group conditions require a format');
  }
  if (['in', 'notIn'].includes(node.operator) !== Array.isArray(node.value)) {
    throw new Error(`Comparison value is invalid for ${node.operator}`);
  }
  if (date && !['lteToday', 'gtToday'].includes(node.operator) && (typeof node.value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(node.value))) {
    throw new Error('Date comparisons require YYYY-MM-DD');
  }
  if (numeric && (typeof node.value !== 'string' || !node.value.trim() || !Number.isFinite(Number(node.value)))) {
    throw new Error('Numeric comparisons require a finite number');
  }
  if (boolean && (typeof node.value !== 'string' || !['true', 'false'].includes(node.value))) {
    throw new Error('Boolean comparisons require true or false');
  }
}

/** Validates one print rule without borrowing card facts or traversing a collection. */
export function validatePrintCondition(node: Condition, game: Game): void {
  validateCondition(node, game, 'print', false);
  assertPrintFields(node, game);
}

/** Returns the distinct target formats read by cross-format status conditions. */
export function formatStatusReferences(node: Condition): string[] {
  if (node.kind === 'formatStatus') {
    return [node.format];
  }
  if (node.kind === 'and' || node.kind === 'or') {
    return [...new Set(node.children.flatMap(formatStatusReferences))];
  }
  if (node.kind === 'not' || node.kind === 'anyPrint' || node.kind === 'allPrint') {
    return formatStatusReferences(node.child);
  }
  return [];
}

/** Maps each classification list to the distinct rules that refer to it. */
export function classificationPoolRuleReferences(config: Config): Map<string, Set<string>> {
  const references = new Map<string, Set<string>>();
  for (const rule of [...config.overallRules, ...config.rules]) {
    if ('kind' in rule || rule.payload.condition == null) {
      continue;
    }
    const poolIds = new Set<string>();
    collectClassificationPoolIds(rule.payload.condition, poolIds);
    for (const poolId of poolIds) {
      const ruleIds = references.get(poolId) ?? new Set<string>();
      ruleIds.add(rule.id);
      references.set(poolId, ruleIds);
    }
  }
  return references;
}

/** Rejects a configuration that still refers to a deleted classification list. */
export function assertClassificationPoolsExist(config: Config, activePoolIds: ReadonlySet<string>): void {
  if ([...classificationPoolRuleReferences(config).keys()].some(poolId => poolId !== battlegroundsTrinketPool.id && !activePoolIds.has(poolId))) {
    throw new Error(classificationPoolMissingMessage);
  }
}

/** Keeps deleted-list validation readable and consistent across rule saves and calculations. */
export const classificationPoolMissingMessage = '有规则引用了不存在的名单，请修复规则后重试。';

/** Collects unique list IDs from every branch of a condition tree. */
function collectClassificationPoolIds(node: Condition, poolIds: Set<string>): void {
  if (node.kind === 'poolMember') {
    poolIds.add(node.poolId);
    return;
  }
  if (node.kind === 'and' || node.kind === 'or') {
    for (const child of node.children) {
      collectClassificationPoolIds(child, poolIds);
    }
    return;
  }
  if (node.kind === 'not' || node.kind === 'anyPrint' || node.kind === 'allPrint') {
    collectClassificationPoolIds(node.child, poolIds);
  }
}

/** Reports whether a condition tree reads the external Penny card list. */
export function conditionReferencesPennyList(node: Condition | undefined): boolean {
  if (!node) {
    return false;
  }
  if (node.kind === 'pennyList') {
    return true;
  }
  if (node.kind === 'and' || node.kind === 'or') {
    return node.children.some(conditionReferencesPennyList);
  }
  if (node.kind === 'not' || node.kind === 'anyPrint' || node.kind === 'allPrint') {
    return conditionReferencesPennyList(node.child);
  }
  return false;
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
export function evaluateCondition(node: Condition, facts: Facts, print?: Facts['prints'][number], format?: string): boolean {
  if (node.kind === 'derivable') {
    return facts.derivable === true;
  }
  if (node.kind === 'mechanicEnabled') {
    return format === 'battlegrounds' && facts.enabledMechanics?.has(node.mechanic) === true;
  }
  if (node.kind === 'pennyList') {
    if (format !== 'penny') {
      return false;
    }
    if (facts.pennyCardIds == null) {
      throw new Error('Penny list must be loaded before evaluating a Penny list condition');
    }
    const cardId = facts.card.id;
    return typeof cardId === 'string' && facts.pennyCardIds.has(cardId);
  }
  if (node.kind === 'formatStatus') {
    return facts.formatStatuses?.[node.format] === node.status;
  }
  if (node.kind === 'poolMember') {
    return facts.classificationPoolIds?.has(node.poolId) ?? false;
  }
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

  const cardId = facts.card.id;
  const value = node.field === 'card.banGroup'
    ? typeof cardId === 'string' && format != null ? facts.formatBanGroups?.[format]?.[cardId] : undefined
    : node.field.startsWith('card.') ? facts.card[node.field.slice(5)] : print?.[node.field.slice(6)];
  if (value == null) {
    return false;
  }
  if (typeof value === 'boolean') {
    if (typeof node.value !== 'string') {
      return false;
    }
    const expected = node.value === 'true';
    return node.operator === 'eq' ? value === expected : node.operator === 'ne' && value !== expected;
  }
  if (typeof value === 'number') {
    const threshold = Number(node.value);
    switch (node.operator) {
    case 'eq': return value === threshold;
    case 'ne': return value !== threshold;
    case 'lt': return value < threshold;
    case 'lte': return value <= threshold;
    case 'gt': return value > threshold;
    case 'gte': return value >= threshold;
    default: return false;
    }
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
  case 'lteToday': return typeof value === 'string' && value <= (facts.todayByField?.[node.field] ?? facts.today ?? new Date().toISOString().slice(0, 10));
  case 'gtToday': return typeof value === 'string' && value > (facts.todayByField?.[node.field] ?? facts.today ?? new Date().toISOString().slice(0, 10));
  case 'inFormatSets': return !!format && !!facts.formatSets && format in facts.formatSets
    && (facts.formatSets[format] == null || facts.formatSets[format].includes(String(value)));
  case 'notInFormatSets': return !!format && !!facts.formatSets && format in facts.formatSets
    && facts.formatSets[format] != null && !facts.formatSets[format].includes(String(value));
  }
}
