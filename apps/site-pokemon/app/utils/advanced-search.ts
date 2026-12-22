import Parser from '#search/parser';
import type { Expression } from '#search/parser';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';

/** Card pool scopes offered by the advanced search panel. */
export type PokemonSearchScope = '' | 'primary' | 'full';

/** Form state mirrored from and into the search DSL. */
export type PokemonAdvancedSearchState = {
  keyword: string;
  name:    string;
  text:    string;
  scope:   PokemonSearchScope;
  lang:    string;
};

/** Result of reverse-parsing a DSL query into the minimal advanced form state. */
export type PokemonAdvancedParseResult = {
  preserved: string[];
  complete:  boolean;
};

/** Creates a blank advanced search state. */
export function createAdvancedSearchState(): PokemonAdvancedSearchState {
  return {
    keyword: '',
    name:    '',
    text:    '',
    scope:   '',
    lang:    '',
  };
}

/** Quotes one text value when the DSL would otherwise split or misparse it. */
export function quoteSearchValue(value: string): string {
  if (!/[\s"()\\:!&|<>#=]/.test(value)) {
    return value;
  }

  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Builds DSL text from the advanced form state plus preserved unrepresentable terms. */
export function buildAdvancedSearchDSL(
  state: PokemonAdvancedSearchState,
  preserved: readonly string[] = [],
): string {
  const parts: string[] = [];
  const keyword = state.keyword.trim();
  const name = state.name.trim();
  const text = state.text.trim();

  if (keyword !== '') {
    parts.push(quoteSearchValue(keyword));
  }
  if (name !== '') {
    parts.push(`name:${quoteSearchValue(name)}`);
  }
  if (text !== '') {
    parts.push(`text:${quoteSearchValue(text)}`);
  }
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
  nameUsed:    boolean;
  textUsed:    boolean;
  scopeUsed:   boolean;
  langUsed:    boolean;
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

/** Applies one simple DSL expression to advanced search state. */
function applySimpleExpression(
  expr: Extract<Expression, { type: 'simple' }>,
  state: PokemonAdvancedSearchState,
  context: ParseContext,
): boolean {
  if (expr.qual?.includes('!')) {
    return false;
  }

  const value = plainArgument(expr);
  if (value == null) {
    return false;
  }

  if (expr.cmd === 'name' || expr.cmd === 'text') {
    if (expr.op !== ':') {
      return false;
    }

    if (expr.cmd === 'name') {
      if (context.nameUsed) return false;
      context.nameUsed = true;
      state.name = value;
      return true;
    }

    if (context.textUsed) return false;
    context.textUsed = true;
    state.text = value;
    return true;
  }

  if (expr.cmd === 'lang' || expr.cmd === 'l') {
    if (expr.op !== ':' && expr.op !== '=') {
      return false;
    }
    if (context.langUsed || value.includes(',') || !pokemonLocale.safeParse(value).success) {
      return false;
    }

    context.langUsed = true;
    state.lang = value;
    return true;
  }

  if (expr.cmd === 'ambit') {
    if (expr.op !== ':') {
      return false;
    }
    if (context.scopeUsed || (value !== 'primary' && value !== 'full')) {
      return false;
    }

    context.scopeUsed = true;
    state.scope = value;
    return true;
  }

  return false;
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

/** Reverse-parses a DSL query into the minimal advanced form state, preserving other terms. */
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
    nameUsed:    false,
    textUsed:    false,
    scopeUsed:   false,
    langUsed:    false,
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
