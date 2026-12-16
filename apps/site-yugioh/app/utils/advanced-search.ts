import {
  cardTypeMainTokens,
  cardTypeSubTokens,
  isCardTypeToken,
  parseYugiohFormatFilter,
  parseYugiohLinkArrowValue,
  yugiohAttributeMasks,
  yugiohFormatIds,
  yugiohFormatStatuses,
  yugiohLinkArrowMasks,
  yugiohRaceMasks,
} from '@tcg-cards/model/yugioh/search/tokens';
import { yugiohLocale } from '@tcg-cards/model/user-config';

import Parser from '#search/parser';
import type { Expression } from '#search/parser';

/** Sentinel value selecting every card language in the advanced form. */
export const ALL_LANGUAGES = 'all';

/** Field picked by the advanced keyword input. */
export type KeywordScope = 'name' | 'text' | 'pendulum-text' | 'code' | 'password' | 'cid';

/** Supported keyword search scopes in display order. */
export const keywordScopes = [
  'name',
  'text',
  'pendulum-text',
  'code',
  'password',
  'cid',
] as const;

/** Numeric comparison operators exposed by the advanced form. */
export type NumericOperator = '=' | '>' | '>=' | '<' | '<=';

/** Operators allowed for format point comparisons. */
export type PointsOperator = '=' | '>' | '>=' | '<' | '<=';

/** Operators shown in advanced numeric selectors. */
export const numericOperators = ['=', '>', '>=', '<', '<='] as const;

/** Operators shown in advanced format point comparisons. */
export const pointsOperators = ['=', '>', '>=', '<', '<='] as const;

/** One numeric filter field in the advanced form. */
export type NumericFieldState = {
  operator: NumericOperator;
  value:    string;
};

/** One attack or defense field including the printed unknown marker toggle. */
export type StatFieldState = NumericFieldState & {
  unknown: boolean;
};

/** Ways the advanced format filter can match one format. */
export type FormatMode = 'available' | 'status' | 'points';

/** State of the advanced format availability filter. */
export type FormatFieldState = {
  format:   string;
  mode:     FormatMode;
  status:   string;
  operator: PointsOperator;
  value:    string;
};

/** Complete advanced filter state mirrored by the search page controls. */
export type AdvancedSearchState = {
  keyword:    string;
  scope:      KeywordScope;
  lang:       string;
  kinds:      string[];
  subtypes:   string[];
  attributes: string[];
  races:      string[];
  level:      NumericFieldState;
  rank:       NumericFieldState;
  link:       NumericFieldState;
  scale:      NumericFieldState;
  arrows:     string[];
  attack:     StatFieldState;
  defense:    StatFieldState;
  format:     FormatFieldState;
};

/** Result of reverse-parsing a DSL query into advanced form state. */
export type AdvancedSearchParseResult = {
  preserved: string[];
  complete:  boolean;
};

/** Attributes ordered for the advanced form. */
export const attributeFilterTokens = ['dark', 'light', 'earth', 'water', 'fire', 'wind', 'divine'] as const;

/** Races ordered for the advanced form. */
export const raceFilterTokens = Object.keys(yugiohRaceMasks);

/** Konami keypad slots for the 3x3 link arrow grid; null is the center cell. */
export const linkArrowGrid = ['7', '8', '9', '4', '', '6', '1', '2', '3'] as const;

/** Arrow glyphs drawn on link arrow selector buttons. */
export const linkArrowGlyphs = {
  1: '↙',
  2: '↓',
  3: '↘',
  4: '←',
  6: '→',
  7: '↖',
  8: '↑',
  9: '↗',
} as const;

/** Creates a blank advanced search state with the default comparison operators. */
export function createAdvancedSearchState(): AdvancedSearchState {
  return {
    keyword:    '',
    scope:      'name',
    lang:       ALL_LANGUAGES,
    kinds:      [],
    subtypes:   [],
    attributes: [],
    races:      [],
    level:      { operator: '=', value: '' },
    rank:       { operator: '=', value: '' },
    link:       { operator: '=', value: '' },
    scale:      { operator: '=', value: '' },
    arrows:     [],
    attack:     { operator: '>=', value: '', unknown: false },
    defense:    { operator: '<=', value: '', unknown: false },
    format: {
      format:   '',
      mode:     'available',
      status:   'legal',
      operator: '>',
      value:    '',
    },
  };
}

/** Quotes a text value when the DSL would otherwise split or misparse it. */
function quoteValue(value: string): string {
  if (!/[\s"()\\]/.test(value)) {
    return value;
  }

  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Checks whether one keyword value is valid for its search scope. */
function isValidKeyword(scope: KeywordScope, value: string): boolean {
  switch (scope) {
  case 'code':
    return /^\d+$/.test(value);
  case 'password':
    return /^\d{8}$/.test(value);
  case 'cid':
    return /^[1-9]\d*$/.test(value);
  default:
    return true;
  }
}

/** Builds an OR group for one multi-select command field. */
function buildMulti(command: string, values: readonly string[], allowed: (value: string) => boolean): string | null {
  const unique = [...new Set(values)].filter(allowed);
  if (unique.length === 0) {
    return null;
  }

  if (unique.length === 1) {
    return `${command}:${unique[0]}`;
  }

  return `(${unique.map(value => `${command}:${value}`).join(' | ')})`;
}

/** Builds one numeric comparison command when the field has a valid digits value. */
function buildNumeric(command: string, field: NumericFieldState): string | null {
  const value = field.value.trim();
  if (!/^\d+$/.test(value)) {
    return null;
  }

  return `${command}${field.operator}${value}`;
}

/** Builds one attack or defense command including the unknown marker. */
function buildStat(command: string, field: StatFieldState): string | null {
  if (field.unknown) {
    return `${command}:?`;
  }

  return buildNumeric(command, field);
}

/** Builds the sorted Konami digit set for the selected link arrows. */
function buildLinkArrows(arrows: readonly string[]): string | null {
  const digits = [...new Set(arrows)]
    .filter(digit => Object.hasOwn(yugiohLinkArrowMasks, digit))
    .sort((left, right) => Number(left) - Number(right));

  if (digits.length === 0) {
    return null;
  }

  return `link-arrow:${digits.join('')}`;
}

/** Builds the format availability, status, or points command. */
function buildFormat(field: FormatFieldState): string | null {
  if (!yugiohFormatIds.includes(field.format)) {
    return null;
  }

  if (field.mode === 'available') {
    return `format:${field.format}`;
  }

  if (field.mode === 'status') {
    if (!(yugiohFormatStatuses as readonly string[]).includes(field.status)) {
      return null;
    }

    return `format:${field.format}=${field.status}`;
  }

  const value = field.value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    return null;
  }

  return `format:${field.format}${field.operator}${value}`;
}

/** Builds DSL text from the advanced form state plus preserved unrepresentable terms. */
export function buildAdvancedSearchDSL(
  state: AdvancedSearchState,
  preserved: readonly string[] = [],
): string {
  const parts: Array<string | null> = [];
  const keyword = state.keyword.trim();

  if (keyword !== '' && isValidKeyword(state.scope, keyword)) {
    parts.push(`${state.scope}:${quoteValue(keyword)}`);
  }

  if (state.lang !== ALL_LANGUAGES && yugiohLocale.safeParse(state.lang).success) {
    parts.push(`lang:${state.lang}`);
  }

  parts.push(buildMulti('type', state.kinds, token => isCardTypeToken(token) && (cardTypeMainTokens as readonly string[]).includes(token)));
  parts.push(buildMulti('type', state.subtypes, token => isCardTypeToken(token)));
  parts.push(buildMulti('attribute', state.attributes, token => Object.hasOwn(yugiohAttributeMasks, token)));
  parts.push(buildMulti('race', state.races, token => Object.hasOwn(yugiohRaceMasks, token)));
  parts.push(buildNumeric('level', state.level));
  parts.push(buildNumeric('rank', state.rank));
  parts.push(buildNumeric('link', state.link));
  parts.push(buildNumeric('scale', state.scale));
  parts.push(buildLinkArrows(state.arrows));
  parts.push(buildStat('attack', state.attack));
  parts.push(buildStat('defense', state.defense));
  parts.push(buildFormat(state.format));

  return [...parts.filter((part): part is string => part != null), ...preserved]
    .filter(part => part.trim() !== '')
    .join(' ');
}

// ── Reverse parsing (DSL → state) ────────────────────────────────────────────

/** Tracks which form fields have already been filled while parsing one query. */
type ParseContext = {
  keywordUsed: boolean;
  langUsed:    boolean;
  fieldUsed:   Set<string>;
  groupsUsed:  Set<string>;
};

/** Canonical command names understood by the advanced search form. */
type CanonicalCommand =
  | 'name'
  | 'text'
  | 'pendulum-text'
  | 'lang'
  | 'type'
  | 'attribute'
  | 'race'
  | 'level'
  | 'rank'
  | 'link'
  | 'scale'
  | 'link-arrow'
  | 'attack'
  | 'defense'
  | 'code'
  | 'password'
  | 'cid'
  | 'format';

/** Maps one DSL command name or alias to its canonical command name. */
function canonicalCommand(cmd: string): CanonicalCommand | null {
  switch (cmd) {
  case 'name':
  case 'n':
    return 'name';
  case 'text':
  case 'x':
    return 'text';
  case 'pendulum-text':
  case 'px':
    return 'pendulum-text';
  case 'lang':
  case 'l':
    return 'lang';
  case 'type':
  case 't':
    return 'type';
  case 'attribute':
  case 'attr':
    return 'attribute';
  case 'race':
    return 'race';
  case 'level':
  case 'lv':
    return 'level';
  case 'rank':
  case 'rk':
    return 'rank';
  case 'link':
  case 'lk':
    return 'link';
  case 'scale':
  case 'pendulum-scale':
    return 'scale';
  case 'link-arrow':
  case 'arrow':
  case 'la':
    return 'link-arrow';
  case 'attack':
  case 'atk':
  case 'a':
    return 'attack';
  case 'defense':
  case 'def':
  case 'd':
    return 'defense';
  case 'code':
  case 'password':
  case 'cid':
    return cmd;
  case 'format':
  case 'f':
    return 'format';
  default:
    return null;
  }
}

/** Removes surrounding string quotes and escapes from one parsed argument. */
function plainArg(expr: Extract<Expression, { type: 'simple' }>): string | null {
  if (expr.argType === 'id') {
    return expr.args;
  }

  if (expr.argType !== 'string' || !expr.args.startsWith('"') || !expr.args.endsWith('"')) {
    return null;
  }

  return expr.args
    .slice(1, -1)
    .replace(/\\(["\\])/g, '$1');
}

/** Checks whether one simple expression is negated with a qualifier. */
function isNegated(expr: Extract<Expression, { type: 'simple' }>): boolean {
  return expr.qual?.includes('!') ?? false;
}

/** Adds one unique value to a state token array. */
function addToken(values: string[], value: string) {
  if (!values.includes(value)) {
    values.push(value);
  }
}

/** Normalizes one numeric comparison operator, dropping unsupported operators. */
function parseNumericOperator(operator: string): NumericOperator | null {
  switch (operator) {
  case ':':
  case '=':
    return '=';
  case '>':
    return '>';
  case '>=':
    return '>=';
  case '<':
    return '<';
  case '<=':
    return '<=';
  default:
    return null;
  }
}

/** Applies one simple DSL expression to advanced search state. */
function applySimpleExpression(
  expr: Extract<Expression, { type: 'simple' }>,
  state: AdvancedSearchState,
  context: ParseContext,
): boolean {
  if (isNegated(expr)) {
    return false;
  }

  const canonical = canonicalCommand(expr.cmd);
  if (canonical == null) {
    return false;
  }

  if (canonical === 'name' || canonical === 'text' || canonical === 'pendulum-text') {
    const value = plainArg(expr);
    if (value == null || expr.op !== ':' || context.keywordUsed) {
      return false;
    }

    context.keywordUsed = true;
    state.scope = canonical;
    state.keyword = value;
    return true;
  }

  if (canonical === 'code' || canonical === 'password' || canonical === 'cid') {
    const value = plainArg(expr);
    if (value == null || (expr.op !== ':' && expr.op !== '=') || !isValidKeyword(canonical, value) || context.keywordUsed) {
      return false;
    }

    context.keywordUsed = true;
    state.scope = canonical;
    state.keyword = value;
    return true;
  }

  if (canonical === 'lang') {
    const value = plainArg(expr);
    if (value == null || (expr.op !== ':' && expr.op !== '=') || !yugiohLocale.safeParse(value).success || context.langUsed) {
      return false;
    }

    context.langUsed = true;
    state.lang = value;
    return true;
  }

  if (canonical === 'type') {
    if (expr.op !== ':') {
      return false;
    }

    const value = plainArg(expr);
    if (value == null || value.includes(',') || !isCardTypeToken(value)) {
      return false;
    }

    const category = (cardTypeMainTokens as readonly string[]).includes(value) ? 'kind' : 'subtype';
    if (context.groupsUsed.has(category)) {
      return false;
    }

    context.groupsUsed.add(category);
    if (category === 'kind') {
      state.kinds.push(value);
    } else {
      state.subtypes.push(value);
    }
    return true;
  }

  if (canonical === 'attribute' || canonical === 'race') {
    if (expr.op !== ':' && expr.op !== '=') {
      return false;
    }

    const value = plainArg(expr);
    const allowed = canonical === 'attribute' ? yugiohAttributeMasks : yugiohRaceMasks;
    if (value == null || !Object.hasOwn(allowed, value) || context.groupsUsed.has(canonical)) {
      return false;
    }

    context.groupsUsed.add(canonical);
    if (canonical === 'attribute') {
      state.attributes.push(value);
    } else {
      state.races.push(value);
    }
    return true;
  }

  if (canonical === 'level' || canonical === 'rank' || canonical === 'link' || canonical === 'scale') {
    const value = plainArg(expr);
    const operator = parseNumericOperator(expr.op);
    if (value == null || operator == null || !/^\d+$/.test(value) || context.fieldUsed.has(canonical)) {
      return false;
    }

    context.fieldUsed.add(canonical);
    state[canonical] = { operator, value };
    return true;
  }

  if (canonical === 'link-arrow') {
    if (expr.op !== ':' && expr.op !== '>=') {
      return false;
    }

    const value = plainArg(expr);
    const parsed = value == null ? null : parseYugiohLinkArrowValue(value);
    if (parsed == null) {
      return false;
    }

    for (const digit of parsed.digits) {
      addToken(state.arrows, String(digit));
    }
    return true;
  }

  if (canonical === 'attack' || canonical === 'defense') {
    const value = plainArg(expr);
    const operator = parseNumericOperator(expr.op);
    if (value == null || operator == null || context.fieldUsed.has(canonical)) {
      return false;
    }

    if (value === '?') {
      if (expr.op !== ':' && expr.op !== '=') {
        return false;
      }

      context.fieldUsed.add(canonical);
      state[canonical] = { operator: '=', value: '', unknown: true };
      return true;
    }

    if (!/^\d+$/.test(value)) {
      return false;
    }

    context.fieldUsed.add(canonical);
    state[canonical] = { operator, value, unknown: false };
    return true;
  }

  if (canonical === 'format') {
    if (expr.op !== ':') {
      return false;
    }

    const value = plainArg(expr);
    const parsed = value == null ? null : parseYugiohFormatFilter(value);
    if (parsed == null || context.fieldUsed.has('format')) {
      return false;
    }

    context.fieldUsed.add('format');
    state.format.format = parsed.format;
    if (parsed.kind === 'available') {
      state.format.mode = 'available';
      state.format.status = '';
      state.format.operator = '>';
      state.format.value = '';
    } else if (parsed.kind === 'status') {
      state.format.mode = 'status';
      state.format.status = parsed.status;
      state.format.operator = '>';
      state.format.value = '';
    } else {
      state.format.mode = 'points';
      state.format.status = '';
      state.format.operator = parsed.operator;
      state.format.value = String(parsed.value);
    }
    return true;
  }

  return false;
}

/** Applies one parenthesized OR group of multi-select values to state. */
function applyOrGroup(
  expr: Extract<Expression, { type: 'paren' }>,
  state: AdvancedSearchState,
  context: ParseContext,
): boolean {
  if (expr.expr.type !== 'logic' || expr.expr.sep !== '|' || expr.expr.exprs.length === 0) {
    return false;
  }

  const children = expr.expr.exprs;
  if (children.some(child => child.type !== 'simple')) {
    return false;
  }

  const simpleChildren = children as Array<Extract<Expression, { type: 'simple' }>>;
  const canonicals = simpleChildren.map(child => canonicalCommand(child.cmd));
  const first = canonicals[0];

  if (first == null || !canonicals.every(cmd => cmd === first)) {
    return false;
  }

  if (first === 'type') {
    const values: string[] = [];
    for (const child of simpleChildren) {
      const value = plainArg(child);
      if (isNegated(child) || child.op !== ':' || value == null || value.includes(',') || !isCardTypeToken(value)) {
        return false;
      }
      values.push(value);
    }

    const kinds = values.every(value => (cardTypeMainTokens as readonly string[]).includes(value));
    const subtypes = values.every(value => (cardTypeSubTokens as readonly string[]).includes(value));
    if (!kinds && !subtypes) {
      return false;
    }

    const category = kinds ? 'kind' : 'subtype';
    if (context.groupsUsed.has(category)) {
      return false;
    }

    context.groupsUsed.add(category);
    for (const value of values) {
      addToken(kinds ? state.kinds : state.subtypes, value);
    }
    return true;
  }

  if (first === 'attribute' || first === 'race') {
    const allowed = first === 'attribute' ? yugiohAttributeMasks : yugiohRaceMasks;
    const values: string[] = [];
    for (const child of simpleChildren) {
      const value = plainArg(child);
      if (isNegated(child) || (child.op !== ':' && child.op !== '=') || value == null || !Object.hasOwn(allowed, value)) {
        return false;
      }
      values.push(value);
    }

    if (context.groupsUsed.has(first)) {
      return false;
    }

    context.groupsUsed.add(first);
    const target = first === 'attribute' ? state.attributes : state.races;
    for (const value of values) {
      addToken(target, value);
    }
    return true;
  }

  return false;
}

/** Returns the source text slice for one expression node. */
function sourceSlice(text: string, expr: Expression): string {
  return text.slice(expr.location[0], expr.location[1]).trim();
}

/** Attempts to apply one expression node, reporting whether the form can represent it. */
function applyExpression(expr: Expression, state: AdvancedSearchState, context: ParseContext): boolean {
  if (expr.type === 'simple') {
    return applySimpleExpression(expr, state, context);
  }

  if (expr.type === 'raw') {
    if (context.keywordUsed || expr.argType !== 'id') {
      return false;
    }

    context.keywordUsed = true;
    state.scope = 'name';
    state.keyword = expr.args;
    return true;
  }

  if (expr.type === 'paren') {
    if (expr.expr.type === 'simple') {
      return applySimpleExpression(expr.expr, state, context);
    }

    return applyOrGroup(expr, state, context);
  }

  return false;
}

/** Reverse-parses a DSL query into advanced form state, preserving unrepresentable terms. */
export function parseAdvancedSearchDSL(
  text: string,
  state: AdvancedSearchState,
): AdvancedSearchParseResult {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { preserved: [], complete: true };
  }

  let parsed: Expression;
  try {
    parsed = new Parser(trimmed).parse();
  } catch {
    return { preserved: [trimmed], complete: false };
  }

  const context: ParseContext = {
    keywordUsed: false,
    langUsed:    false,
    fieldUsed:   new Set(),
    groupsUsed:  new Set(),
  };
  const preserved: string[] = [];

  const nodes = parsed.type === 'logic' && (parsed.sep === '' || parsed.sep === '&')
    ? parsed.exprs
    : [parsed];

  for (const node of nodes) {
    if (!applyExpression(node, state, context)) {
      const slice = sourceSlice(trimmed, node);
      if (slice !== '') {
        preserved.push(slice);
      }
    }
  }

  return {
    preserved,
    complete:  preserved.length === 0,
  };
}
