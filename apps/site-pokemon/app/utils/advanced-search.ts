import Parser from '#search/parser';
import type { Expression } from '#search/parser';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  isPokemonKindValue,
  type PokemonKindValue,
} from '@tcg-cards/model/pokemon/search/tokens';

/** Card pool scopes offered by the advanced search panel. */
export type PokemonSearchScope = '' | 'primary' | 'full';

/** Numeric comparison operators offered by the advanced search panel. */
export type PokemonNumericOperator = ':' | '=' | '>' | '>=' | '<' | '<=';

/** One numeric comparison filter mirrored from and into the search DSL. */
export type PokemonNumericFieldState = {
  operator: PokemonNumericOperator;
  value:    string;
  negative: boolean;
};

/** Form state mirrored from and into the search DSL. */
export type PokemonAdvancedSearchState = {
  keyword:        string;
  name:           string;
  text:           string;
  ruby:           string;
  attack:         string;
  attackCost:     PokemonNumericFieldState;
  attackDamage:   PokemonNumericFieldState;
  ability:        string;
  rule:           string;
  evolvesFrom:    string;
  kind:           '' | PokemonKindValue;
  type:           string;
  subtype:        string;
  marker:         string;
  stage:          string;
  level:          PokemonNumericFieldState;
  hp:             PokemonNumericFieldState;
  retreat:        PokemonNumericFieldState;
  weakness:       PokemonNumericFieldState;
  resistance:     PokemonNumericFieldState;
  set:            string;
  number:         string;
  rarity:         string;
  regulationMark: string;
  stamp:          string;
  edition:        string;
  artist:         string;
  releaseDate:    PokemonNumericFieldState;
  pieceFormat:    string;
  species:        string;
  form:           string;
  scope:          PokemonSearchScope;
  lang:           string;
};

/** Result of reverse-parsing a DSL query into the advanced form state. */
export type PokemonAdvancedParseResult = {
  preserved: string[];
  complete:  boolean;
};

/** Creates a blank numeric comparison filter. */
function createNumericFieldState(): PokemonNumericFieldState {
  return {
    operator: ':',
    value:    '',
    negative: false,
  };
}

/** Creates a blank advanced search state. */
export function createAdvancedSearchState(): PokemonAdvancedSearchState {
  return {
    keyword:        '',
    name:           '',
    text:           '',
    ruby:           '',
    attack:         '',
    attackCost:     createNumericFieldState(),
    attackDamage:   createNumericFieldState(),
    ability:        '',
    rule:           '',
    evolvesFrom:    '',
    kind:           '',
    type:           '',
    subtype:        '',
    marker:         '',
    stage:          '',
    level:          createNumericFieldState(),
    hp:             createNumericFieldState(),
    retreat:        createNumericFieldState(),
    weakness:       createNumericFieldState(),
    resistance:     createNumericFieldState(),
    set:            '',
    number:         '',
    rarity:         '',
    regulationMark: '',
    stamp:          '',
    edition:        '',
    artist:         '',
    releaseDate:    createNumericFieldState(),
    pieceFormat:    '',
    species:        '',
    form:           '',
    scope:          '',
    lang:           '',
  };
}

/** Quotes one text value when the DSL would otherwise split or misparse it. */
export function quoteSearchValue(value: string): string {
  if (!/[\s"()\\:!&|<>#=]/.test(value)) {
    return value;
  }

  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Quotes one bare filter value only when whitespace or quoting characters require it. */
function quoteBareSearchValue(value: string): string {
  const trimmed = value.trim();
  if (!/[\s"()\\]/.test(trimmed)) {
    return trimmed;
  }

  return quoteSearchValue(trimmed);
}

/** Builds one numeric comparison command, accepting digits or `null` for equality. */
function buildNumericField(
  field: PokemonNumericFieldState,
  command: string,
): string | null {
  const value = field.value.trim();
  if (value === '') {
    return null;
  }

  const prefix = field.negative ? '!' : '';
  if (value.toLowerCase() === 'null') {
    return field.operator === ':' ? `${prefix}${command}:null` : null;
  }

  if (!/^\d+$/.test(value)) {
    return null;
  }

  return `${prefix}${command}${field.operator}${value}`;
}

/** Builds one comparison command whose value accepts cost or damage syntax. */
function buildComparisonField(
  field: PokemonNumericFieldState,
  command: string,
): string | null {
  const value = field.value.trim();
  if (value === '') {
    return null;
  }

  const prefix = field.negative ? '!' : '';
  return `${prefix}${command}${field.operator}${quoteSearchValue(value)}`;
}

/** Builds one weakness or resistance comparison command without quoting list separators. */
function buildModifierField(
  field: PokemonNumericFieldState,
  command: string,
): string | null {
  const value = field.value.trim();
  if (value === '') {
    return null;
  }

  const prefix = field.negative ? '!' : '';
  return `${prefix}${command}${field.operator}${quoteBareSearchValue(value)}`;
}

/** Builds the retreat command from either numeric or energy-cost form. */
function buildRetreatField(field: PokemonNumericFieldState): string | null {
  const value = field.value.trim();
  if (value === '') {
    return null;
  }

  const prefix = field.negative ? '!' : '';
  if (value.toLowerCase() === 'null') {
    return field.operator === ':' ? `${prefix}retreat:null` : null;
  }

  if (/^\d+$/.test(value)) {
    return `${prefix}retreat${field.operator}${value}`;
  }

  return `${prefix}retreat${field.operator}${quoteSearchValue(value)}`;
}

/** Builds DSL text from the advanced form state plus preserved unrepresentable terms. */
export function buildAdvancedSearchDSL(
  state: PokemonAdvancedSearchState,
  preserved: readonly string[] = [],
): string {
  const parts: string[] = [];
  const keyword = state.keyword.trim();
  const addText = (command: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed !== '') {
      parts.push(`${command}:${quoteSearchValue(trimmed)}`);
    }
  };

  if (keyword !== '') {
    parts.push(quoteSearchValue(keyword));
  }
  addText('name', state.name);
  addText('text', state.text);
  addText('ruby', state.ruby);
  addText('attack', state.attack);
  for (const [command, field] of [
    ['attack-cost', state.attackCost],
    ['attack-damage', state.attackDamage],
  ] as const) {
    const built = buildComparisonField(field, command);
    if (built != null) {
      parts.push(built);
    }
  }
  addText('ability', state.ability);
  addText('rule', state.rule);
  addText('evolves-from', state.evolvesFrom);

  if (state.kind !== '' && isPokemonKindValue(state.kind)) {
    parts.push(`kind:${state.kind}`);
  }

  const type = state.type.trim();
  if (type !== '') {
    parts.push(`type:${quoteBareSearchValue(type)}`);
  }
  addText('subtype', state.subtype);
  addText('marker', state.marker);
  addText('stage', state.stage);

  for (const [command, field] of [
    ['level', state.level],
    ['hp', state.hp],
  ] as const) {
    const built = buildNumericField(field, command);
    if (built != null) {
      parts.push(built);
    }
  }

  const retreat = buildRetreatField(state.retreat);
  if (retreat != null) {
    parts.push(retreat);
  }

  for (const [command, field] of [
    ['weakness', state.weakness],
    ['resistance', state.resistance],
  ] as const) {
    const built = buildModifierField(field, command);
    if (built != null) {
      parts.push(built);
    }
  }

  addText('set', state.set);
  addText('number', state.number);
  addText('rarity', state.rarity);
  addText('regulation-mark', state.regulationMark);
  addText('stamp', state.stamp);
  addText('edition', state.edition);
  addText('artist', state.artist);

  const releaseDate = buildComparisonField(state.releaseDate, 'release-date');
  if (releaseDate != null) {
    parts.push(releaseDate);
  }

  addText('piece-format', state.pieceFormat);
  addText('species', state.species);
  addText('form', state.form);

  if (state.scope !== '') {
    parts.push(`ambit:${state.scope}`);
  }
  if (state.lang !== '' && pokemonLocale.safeParse(state.lang).success) {
    parts.push(`lang:${state.lang}`);
  }

  return [...parts, ...preserved]
    .map(part => part.trim())
    .filter(part => part !== '')
    .join(' ');
}

type ParseContext = {
  keywordUsed: boolean;
  used:        Set<string>;
};

/** Removes surrounding quotes and escapes from one parsed string token. */
function decodeStringToken(token: string): string | null {
  if (token.length < 2) {
    return null;
  }
  const quote = token[0];
  if ((quote !== '"' && quote !== '\'') || token[token.length - 1] !== quote) {
    return null;
  }
  return token
    .slice(1, -1)
    .replace(/\\(["'\\])/g, '$1');
}

/** Returns the plain argument of one simple expression, or null when it cannot map. */
function plainArgument(expr: Extract<Expression, { type: 'simple' }>): string | null {
  if (expr.argType === 'id') {
    return expr.args;
  }
  if (expr.argType === 'string') {
    return decodeStringToken(expr.args);
  }
  return null;
}

type TextCommandTarget
  = | 'name'
    | 'text'
    | 'ruby'
    | 'attack'
    | 'ability'
    | 'rule'
    | 'evolvesFrom'
    | 'set'
    | 'number'
    | 'rarity'
    | 'regulationMark'
    | 'stamp'
    | 'edition'
    | 'artist'
    | 'pieceFormat'
    | 'species'
    | 'form';
type CommandTarget
  = | { kind: 'text', field: TextCommandTarget }
    | { kind: 'kind' }
    | { kind: 'type' }
    | { kind: 'identifier', field: 'subtype' | 'marker' | 'stage' }
    | { kind: 'numeric', field: 'level' | 'hp' }
    | { kind: 'retreat' }
    | { kind: 'comparison', field: 'attackCost' | 'attackDamage' | 'weakness' | 'resistance' | 'releaseDate' }
    | { kind: 'lang' }
    | { kind: 'scope' };

/** Resolves one command name or alias to its advanced form field. */
function resolveCommandTarget(command: string): CommandTarget | null {
  switch (command) {
  case 'name':
    return { kind: 'text', field: 'name' };
  case 'text':
    return { kind: 'text', field: 'text' };
  case 'ruby':
    return { kind: 'text', field: 'ruby' };
  case 'attack':
  case 'atk':
    return { kind: 'text', field: 'attack' };
  case 'attack-cost':
  case 'ac':
    return { kind: 'comparison', field: 'attackCost' };
  case 'attack-damage':
  case 'ad':
    return { kind: 'comparison', field: 'attackDamage' };
  case 'ability':
  case 'ab':
    return { kind: 'text', field: 'ability' };
  case 'rule':
    return { kind: 'text', field: 'rule' };
  case 'evolves-from':
  case 'evolves':
    return { kind: 'text', field: 'evolvesFrom' };
  case 'kind':
  case 'k':
    return { kind: 'kind' };
  case 'type':
  case 't':
    return { kind: 'type' };
  case 'subtype':
  case 'sub':
    return { kind: 'identifier', field: 'subtype' };
  case 'marker':
  case 'mark':
    return { kind: 'identifier', field: 'marker' };
  case 'stage':
    return { kind: 'identifier', field: 'stage' };
  case 'level':
  case 'lv':
    return { kind: 'numeric', field: 'level' };
  case 'hp':
    return { kind: 'numeric', field: 'hp' };
  case 'retreat':
    return { kind: 'retreat' };
  case 'weakness':
    return { kind: 'comparison', field: 'weakness' };
  case 'resistance':
    return { kind: 'comparison', field: 'resistance' };
  case 'set':
  case 's':
    return { kind: 'text', field: 'set' };
  case 'number':
  case 'num':
    return { kind: 'text', field: 'number' };
  case 'rarity':
  case 'r':
    return { kind: 'text', field: 'rarity' };
  case 'regulation-mark':
  case 'reg':
    return { kind: 'text', field: 'regulationMark' };
  case 'stamp':
    return { kind: 'text', field: 'stamp' };
  case 'edition':
    return { kind: 'text', field: 'edition' };
  case 'artist':
  case 'a':
    return { kind: 'text', field: 'artist' };
  case 'release-date':
  case 'date':
    return { kind: 'comparison', field: 'releaseDate' };
  case 'piece-format':
  case 'pieces':
    return { kind: 'text', field: 'pieceFormat' };
  case 'species':
    return { kind: 'text', field: 'species' };
  case 'form':
    return { kind: 'text', field: 'form' };
  case 'lang':
  case 'l':
    return { kind: 'lang' };
  case 'ambit':
    return { kind: 'scope' };
  default:
    return null;
  }
}

/** Applies one simple DSL expression to advanced search state. */
function applySimpleExpression(
  expr: Extract<Expression, { type: 'simple' }>,
  state: PokemonAdvancedSearchState,
  context: ParseContext,
  forceNegative = false,
): boolean {
  const target = resolveCommandTarget(expr.cmd);
  if (target == null) {
    return false;
  }

  const value = plainArgument(expr);
  if (value == null) {
    return false;
  }

  const negatedQualifier = expr.qual?.includes('!') ?? false;
  const negative = negatedQualifier !== forceNegative;
  const usedKey = target.kind === 'text' || target.kind === 'identifier' || target.kind === 'numeric' || target.kind === 'comparison'
    ? target.field
    : target.kind;

  if (!['numeric', 'retreat', 'comparison'].includes(target.kind) && negative) {
    return false;
  }
  if (context.used.has(usedKey)) {
    return false;
  }

  if (target.kind === 'text') {
    if (expr.op !== ':') {
      return false;
    }

    context.used.add(target.field);
    state[target.field] = value;
    return true;
  }

  if (target.kind === 'identifier') {
    if (expr.op !== ':' || value.trim() === '') {
      return false;
    }

    context.used.add(target.field);
    state[target.field] = value;
    return true;
  }

  if (target.kind === 'kind') {
    if (expr.op !== ':' || !isPokemonKindValue(value)) {
      return false;
    }

    context.used.add('kind');
    state.kind = value;
    return true;
  }

  if (target.kind === 'type') {
    if (expr.op !== ':' || value.trim() === '') {
      return false;
    }

    context.used.add('type');
    state.type = value;
    return true;
  }

  if (target.kind === 'numeric') {
    if (![':', '=', '>', '>=', '<', '<='].includes(expr.op)) {
      return false;
    }

    const trimmed = value.trim();
    const isNull = trimmed.toLowerCase() === 'null';
    if (isNull ? expr.op !== ':' : !/^\d+$/.test(trimmed)) {
      return false;
    }

    context.used.add(target.field);
    state[target.field] = {
      operator: expr.op as PokemonNumericOperator,
      value:    isNull ? 'null' : trimmed,
      negative,
    };
    return true;
  }

  if (target.kind === 'retreat') {
    if (![':', '=', '>', '>=', '<', '<='].includes(expr.op)) {
      return false;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
      return false;
    }

    const isNull = trimmed.toLowerCase() === 'null';
    if (isNull && expr.op !== ':') {
      return false;
    }

    context.used.add('retreat');
    state.retreat = {
      operator: expr.op as PokemonNumericOperator,
      value:    isNull ? 'null' : trimmed,
      negative,
    };
    return true;
  }

  if (target.kind === 'comparison') {
    if (![':', '=', '>', '>=', '<', '<='].includes(expr.op)) {
      return false;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
      return false;
    }

    context.used.add(target.field);
    state[target.field] = {
      operator: expr.op as PokemonNumericOperator,
      value:    trimmed,
      negative,
    };
    return true;
  }

  if (target.kind === 'lang') {
    if ((expr.op !== ':' && expr.op !== '=') || value.includes(',') || !pokemonLocale.safeParse(value).success) {
      return false;
    }

    context.used.add('lang');
    state.lang = value;
    return true;
  }

  if (expr.op !== ':' || (value !== 'primary' && value !== 'full')) {
    return false;
  }

  context.used.add('scope');
  state.scope = value;
  return true;
}

/** Returns the source text slice for one expression node. */
function sourceSlice(text: string, expr: Expression): string {
  return text.slice(expr.location[0], expr.location[1]).trim();
}

/** Attempts to apply one expression node, reporting whether the form can represent it. */
function applyExpression(
  expr: Expression,
  state: PokemonAdvancedSearchState,
  context: ParseContext,
): boolean {
  if (expr.type === 'simple') {
    return applySimpleExpression(expr, state, context);
  }

  if (expr.type === 'not') {
    if (expr.expr.type === 'simple') {
      return applySimpleExpression(expr.expr, state, context, true);
    }
    return false;
  }

  if (expr.type === 'raw') {
    if (context.keywordUsed) {
      return false;
    }

    const value = expr.argType === 'id'
      ? expr.args
      : expr.argType === 'string'
        ? decodeStringToken(expr.args)
        : null;
    if (value == null) {
      return false;
    }

    context.keywordUsed = true;
    state.keyword = value;
    return true;
  }

  if (expr.type === 'paren' && expr.expr.type === 'simple') {
    return applySimpleExpression(expr.expr, state, context);
  }

  return false;
}

/** Reverse-parses a DSL query into the advanced form state, preserving other terms. */
export function parseAdvancedSearchDSL(
  text: string,
  state: PokemonAdvancedSearchState,
): PokemonAdvancedParseResult {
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
    used:        new Set(),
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
    complete: preserved.length === 0,
  };
}
