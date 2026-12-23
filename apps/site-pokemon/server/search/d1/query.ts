import { and, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { searchCostFixedSymbols } from '@tcg-cards/db/schema/shared/pokemon/search';
import { mainLocale, locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  parsePokemonCostExpression,
  parsePokemonDamageExpression,
} from '@tcg-cards/model/pokemon/search/cost';
import {
  parsePokemonModifierQuery,
  type PokemonModifierKind,
} from '@tcg-cards/model/pokemon/search/modifier';
import { parsePokemonOrderValue } from '@tcg-cards/model/pokemon/search/order';
import {
  isPokemonKindValue,
  normalizePokemonIdentifier,
  normalizePokemonTypeToken,
  pokemonTypeLetters,
} from '@tcg-cards/model/pokemon/search/tokens';

import type { CostDimensions } from '#search/server/cost-order';
import { costComparison } from '#search/server/cost-order';
import { AMBITS } from '#search/ambit';
import { QueryError } from '#search/command/error';
import { describeLogicalCommand } from '#search/command/semantics';
import type { CapabilityGap, DatasetDescriptor, LogicalQuery, QueryRequest, ResolvedCommand } from '#search/logical';
import { parseAmbitValue } from '#search/server/ambit';
import type { CommonServerCommand } from '#search/server/command';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';
import * as commands from '../command-list';
import { localeRankOrder } from '../items';

/** Commands compiled directly against the D1 Pokémon search snapshot. */
const supportedCommandIds = new Set([
  'raw',
  'name',
  'text',
  'attack',
  'attack-cost',
  'attack-damage',
  'ability',
  'rule',
  'evolves-from',
  'kind',
  'type',
  'subtype',
  'marker',
  'stage',
  'level',
  'hp',
  'retreat',
  'weakness',
  'resistance',
  'lang',
  'ambit',
]);

const fixedSymbolSet = new Set<string>(searchCostFixedSymbols);
const modifierTypeLetters = new Map(
  Object.entries(pokemonTypeLetters).map(([letter, name]) => [name, letter.toUpperCase()]),
);

/** Describes only the commands implemented by the D1 SQLite compiler. */
export function pokemonD1Descriptor(): DatasetDescriptor {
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

/** Reads the requested sort value from a resolved request. */
export function pokemonD1OrderValue(request: QueryRequest, options: { orderBy?: string }): string {
  for (const sort of request.result.sort) {
    if (sort.kind === 'dsl' && typeof sort.command.value === 'string') {
      return sort.command.value;
    }
    if (sort.kind === 'request') {
      return sort.value;
    }
  }
  return options.orderBy ?? 'name+';
}

/** Finds sort and value-class cases where SQLite cannot prove PostgreSQL text equivalence. */
export function findPokemonD1Gap(request: QueryRequest, options: { orderBy?: string }): CapabilityGap | null {
  const orderValue = pokemonD1OrderValue(request, options);
  if (parsePokemonOrderValue(orderValue) == null) {
    return { kind: 'result', field: 'sort', detail: 'The sort value is not covered by the D1 projection.' };
  }
  return findNodeGap(request.filter);
}

/** Reports whether some character has case outside the ASCII SQLite LIKE folding range. */
function hasCasedNonAscii(value: string): boolean {
  return [...value].some(char => char.codePointAt(0)! > 127 && /\p{Cased}/u.test(char));
}

/** Inspects one logical query tree for unsupported literal text forms. */
function findNodeGap(query: LogicalQuery | null): CapabilityGap | null {
  if (query == null) {
    return null;
  }
  if (query.kind === 'not') {
    return findNodeGap(query.expr);
  }
  if (query.kind !== 'leaf') {
    for (const child of query.exprs) {
      const gap = findNodeGap(child);
      if (gap != null) {
        return gap;
      }
    }
    return null;
  }

  const command = query.command;
  const id = command.commandId;
  if (!supportedCommandIds.has(id)) {
    return { kind: 'field', field: id, detail: 'The field is not projected in D1.' };
  }
  if (typeof command.value !== 'string') {
    return { kind: 'regex', field: id, detail: 'Regular expressions remain on the original PostgreSQL path.' };
  }
  if (command.value.includes('\0')) {
    return { kind: 'value-class', field: id, detail: 'Embedded NUL requires PostgreSQL validation.' };
  }
  if (['raw', 'name', 'text', 'attack', 'ability', 'rule', 'evolves-from'].includes(id)) {
    if (command.operator === '~:' || command.value.includes('\\')) {
      return { kind: 'text-semantics', field: id, detail: 'Backslash escaping requires PostgreSQL verification.' };
    }
    const terms = command.argType === 'id' ? command.value.split(/[|&]/) : [command.value];
    if (terms.some(hasCasedNonAscii)) {
      return { kind: 'text-semantics', field: id, detail: 'Unicode case folding requires PostgreSQL.' };
    }
  }
  if (id === 'attack-damage' && command.operator === '~:') {
    return { kind: 'regex', field: id, detail: 'Regular expressions remain on the original PostgreSQL path.' };
  }
  if (['subtype', 'stage', 'marker', 'type'].includes(id)) {
    if ([...command.value].some(char => char.codePointAt(0)! > 0x7f)) {
      return { kind: 'text-semantics', field: id, detail: 'Unicode identifiers require PostgreSQL.' };
    }
  }
  return null;
}

/** Builds one validated non-negative integer value or throws the shared query error. */
function nonNegativeInteger(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new QueryError({ type: 'invalid-query' });
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new QueryError({ type: 'invalid-query' });
  }
  return parsed;
}

/** Combines an empty-safe list of predicates with SQL AND. */
function andAll(parts: readonly SQL[]): SQL {
  return parts.length === 0 ? sql`1 = 1` : and(...parts)!;
}

/** Combines predicates with SQL OR while keeping one predicate unchanged. */
function orAll(parts: readonly SQL[]): SQL {
  if (parts.length === 0) {
    return sql`0 = 1`;
  }
  return parts.length === 1 ? parts[0]! : or(...parts)!;
}

/** Builds a bound SQLite IN value list. */
function inList(values: readonly string[]): SQL {
  return sql.join(values.map(value => sql`${value}`), sql`, `);
}

/** Escapes one literal for SQLite LIKE with the explicit backslash escape. */
function escapeLike(term: string): string {
  return term
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}

/** Matches one text expression with PostgreSQL's ILIKE substring/exact and NULL semantics. */
function textPredicate(expression: SQL, term: string, operator: ':' | '=', negated: boolean): SQL {
  if (term === '') {
    return negated
      ? sql`(${expression} IS NOT NULL AND ${expression} <> '')`
      : sql`(${expression} IS NULL OR ${expression} = '')`;
  }
  const escaped = escapeLike(term);
  const pattern = operator === ':' ? `%${escaped}%` : escaped;
  const match = sql`${expression} LIKE ${pattern} ESCAPE '\\'`;
  return negated ? not(match) : match;
}

/** Additional compile modes used by the attached local SQLite runtime. */
export type PokemonD1CompileOptions = {
  /** Attached schema whose FTS table can accelerate positive full-text wording matches. */
  localTextSchema?: string;
};

/** Builds the FTS-backed full-wording candidate predicate on the attached locale package. */
function localTextFtsPredicate(
  term: string,
  operator: ':' | '=',
  schema: string,
): SQL {
  if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) {
    throw new Error('Invalid attached Pokémon text package schema.');
  }
  const escaped = escapeLike(term);
  const pattern = operator === ':' ? `%${escaped}%` : escaped;
  const phrase = `"${term.replaceAll('"', '""')}"`;
  const ftsTable = sql.raw(`"${schema}"."pokemon_search_text_fts"`);
  return sql`EXISTS (
    SELECT 1 FROM pokemon_search_text_rows text_row
    WHERE text_row.card_id = c.card_id
      AND text_row.locale = l.locale
      AND text_row.kind = 'text'
      AND text_row.body LIKE ${pattern} ESCAPE '\\'
      AND text_row.text_id IN (
        SELECT rowid FROM ${ftsTable}
        WHERE ${sql.raw('pokemon_search_text_fts')} MATCH ${phrase}
      )
  )`;
}

/** Compiles one text command using the resolved value groups. */
function compileTextCommand(
  command: ResolvedCommand,
  expression: SQL,
  raw = false,
  options?: PokemonD1CompileOptions,
): SQL {
  if (typeof command.value !== 'string') {
    throw new QueryError({ type: 'invalid-query' });
  }
  const operator = raw ? ':' : command.operator;
  if (operator !== ':' && operator !== '=') {
    throw new QueryError({ type: 'invalid-query' });
  }
  const negated = !raw && command.qualifier.includes('!');
  const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
  const localTextSchema = options?.localTextSchema;
  return matchValueGroups(groups, term => {
    const predicate = textPredicate(expression, term, operator, negated);
    if (localTextSchema == null
      || raw
      || command.commandId !== 'text'
      || negated
      || [...term].length < 3
      || !/^[\x20-\x7e]+$/.test(term)) {
      return predicate;
    }
    return andAll([predicate, localTextFtsPredicate(term, operator, localTextSchema)]);
  });
}

/** Quotes a static identifier or enum literal for a generated SQLite expression. */
function rawStringLiteral(value: string): SQL {
  return sql.raw(`'${value.replaceAll('\'', '\'\'')}'`);
}

/** Builds the SQL expression ranking locales in the display fallback order. */
function localeRankSql(column: SQL, lang: string): SQL {
  const locales = localeRankOrder(lang);
  return sql`CASE ${column} ${sql.join(
    locales.map((locale, index) => sql`WHEN ${rawStringLiteral(locale)} THEN ${sql.raw(String(index))}`),
    sql` `,
  )} ELSE ${sql.raw(String(locales.length))} END`;
}

/** Exposes the locale rank expression used by D1 display localization subqueries. */
export function pokemonD1LocaleRankSql(column: SQL, lang: string): SQL {
  return localeRankSql(column, lang);
}

/** Builds the SQL expression ranking locales in their model enum order. */
function localeEnumRankSql(column: SQL): SQL {
  return sql`CASE ${column} ${sql.join(
    mainLocale.options.map((locale, index) => sql`WHEN ${rawStringLiteral(locale)} THEN ${sql.raw(String(index))}`),
    sql` `,
  )} ELSE ${sql.raw(String(mainLocale.options.length))} END`;
}

/** Builds a grouped ordered text aggregation over a correlated subquery. */
function groupedText(rows: SQL): SQL {
  return sql`(SELECT group_concat(grouped_item.value, char(10)) FROM (${rows}) AS grouped_item)`;
}

/** Concatenates non-null text arguments with newlines, matching PostgreSQL concat_ws. */
function concatWs(parts: readonly SQL[]): SQL {
  let result = parts[0] ?? sql`NULL`;
  for (const part of parts.slice(1)) {
    result = sql`CASE
      WHEN ${result} IS NULL THEN ${part}
      WHEN ${part} IS NULL THEN ${result}
      ELSE ${result} || char(10) || ${part}
    END`;
  }
  return result;
}

/** Mirrors the projected localization full wording expression. */
function localizationTextSql(): SQL {
  const effectRows = sql`SELECT text AS value
    FROM pokemon_search_card_localization_texts t
    WHERE t.card_id = l.card_id AND t.locale = l.locale AND t.kind = 'effect'
    ORDER BY t.position`;
  const abilityRows = sql`SELECT coalesce(text, '') AS value
    FROM pokemon_search_card_localization_moves m
    WHERE m.card_id = l.card_id AND m.locale = l.locale AND m.kind = 'ability'
    ORDER BY m.position`;
  const attackRows = sql`SELECT coalesce(text, '') AS value
    FROM pokemon_search_card_localization_moves m
    WHERE m.card_id = l.card_id AND m.locale = l.locale AND m.kind = 'attack'
    ORDER BY m.position`;
  const ruleRows = sql`SELECT coalesce(text, '') AS value
    FROM pokemon_search_card_localization_texts t
    WHERE t.card_id = l.card_id AND t.locale = l.locale AND t.kind = 'rule'
    ORDER BY t.position`;

  const effect = sql`nullif(${groupedText(effectRows)}, '')`;
  const ability = groupedText(abilityRows);
  const attack = groupedText(attackRows);
  const rules = groupedText(ruleRows);
  return sql`nullif(${concatWs([effect, ability, attack, rules])}, '')`;
}

/** Mirrors the projected ability-name aggregate on one localization row. */
function abilityNamesSql(): SQL {
  return groupedText(sql`SELECT coalesce(m.name, '') AS value
    FROM pokemon_search_card_localization_moves m
    WHERE m.card_id = l.card_id AND m.locale = l.locale AND m.kind = 'ability'
    ORDER BY m.position`);
}

/** Mirrors the projected rule-text aggregate on one localization row. */
function rulesTextSql(): SQL {
  return groupedText(sql`SELECT coalesce(t.text, '') AS value
    FROM pokemon_search_card_localization_texts t
    WHERE t.card_id = l.card_id AND t.locale = l.locale AND t.kind = 'rule'
    ORDER BY t.position`);
}

/** Mirrors the projected attack name aligned with the outer attack position. */
function attackNameSql(): SQL {
  return sql`(SELECT m.name
    FROM pokemon_search_card_localization_moves m
    WHERE m.card_id = c.card_id
      AND m.locale = l.locale
      AND m.kind = 'attack'
      AND m.position = a.position
    LIMIT 1)`;
}

/** Mirrors the projected attack-name aggregate across all localizations of the card. */
function allAttackNamesSql(): SQL {
  const ordered = sql`SELECT m.name AS value
    FROM pokemon_search_card_localization_moves m
    JOIN pokemon_search_card_localizations ml
      ON ml.card_id = m.card_id AND ml.locale = m.locale
    WHERE m.card_id = c.card_id AND m.kind = 'attack'
    ORDER BY ${localeEnumRankSql(sql`ml.locale`)} ASC, m.position ASC`;
  return sql`COALESCE(${groupedText(ordered)}, '')`;
}

/** Normalizes one identifier expression the same way as the model helper. */
function normalizedIdentifierSql(expression: SQL): SQL {
  const accentsFrom = 'áàâäãåéèêëíìîïóòôöõúùûüçñýÿ';
  const accentsTo = 'aaaaaaeeeeiiiiooooouuuucnyy';
  const whitespace = `' ' || char(9) || char(10) || char(13)`;
  let result = sql`lower(trim(coalesce(${expression}, ''), ${sql.raw(whitespace)}))`;
  for (let index = 0; index < accentsFrom.length; index++) {
    result = sql`replace(${result}, ${rawStringLiteral(accentsFrom[index]!)}, ${rawStringLiteral(accentsTo[index]!)})`;
    result = sql`replace(${result}, ${rawStringLiteral(accentsFrom[index]!.toUpperCase())}, ${rawStringLiteral(accentsTo[index]!)})`;
  }
  for (const separator of [' ', '\t', '\n', '\r', '_', '-']) {
    result = sql`replace(${result}, ${rawStringLiteral(separator)}, '-')`;
  }
  for (let pass = 0; pass < 4; pass++) {
    result = sql`replace(${result}, ${rawStringLiteral('--')}, '-')`;
  }
  return result;
}

/** Builds cost dimensions over one aliased D1 cost dictionary row. */
function sqliteCostDimensions(costAlias: string): CostDimensions {
  const column = (name: string): SQL<number> => sql.raw(`${costAlias}.${name}`) as SQL<number>;
  const fixedColumn = (symbol: string): SQL<number> => column(symbol.toLowerCase());
  const specialAlias = 'cost_special';

  return {
    symbolCount: symbol => fixedSymbolSet.has(symbol)
      ? fixedColumn(symbol)
      : sql<number>`COALESCE((
          SELECT ${sql.raw(`${specialAlias}.count`)}
          FROM pokemon_search_cost_specials ${sql.raw(specialAlias)}
          WHERE ${sql.raw(`${specialAlias}.cost`)} = ${column('cost')}
            AND ${sql.raw(`${specialAlias}.symbol`)} = ${symbol}
        ), 0)`,
    genericSum:      () => sql<number>`0`,
    hasExtraSymbols: queriedSymbols => {
      const queried = new Set(queriedSymbols);
      const parts: SQL<boolean>[] = searchCostFixedSymbols
        .filter(symbol => !queried.has(symbol))
        .map(symbol => sql<boolean>`${fixedColumn(symbol)} > 0`);
      const queriedSpecials = queriedSymbols.filter(symbol => !fixedSymbolSet.has(symbol));
      parts.push(queriedSpecials.length === 0
        ? sql<boolean>`EXISTS (
            SELECT 1 FROM pokemon_search_cost_specials ${sql.raw(specialAlias)}
            WHERE ${sql.raw(`${specialAlias}.cost`)} = ${column('cost')}
          )`
        : sql<boolean>`EXISTS (
            SELECT 1 FROM pokemon_search_cost_specials ${sql.raw(specialAlias)}
            WHERE ${sql.raw(`${specialAlias}.cost`)} = ${column('cost')}
              AND ${sql.raw(`${specialAlias}.symbol`)} NOT IN (${inList(queriedSpecials)})
          )`);
      return orAll(parts) as SQL<boolean>;
    },
  };
}

/** Builds the cost comparison SQL for one parsed cost query term. */
function costTermPredicate(operator: string, parsed: NonNullable<ReturnType<typeof parsePokemonCostExpression>>): SQL {
  return costComparison(sqliteCostDimensions('cost_row'), operator, {
    genericCount: 0,
    symbolCounts: parsed.symbolCounts,
  });
}

/** Builds the row-level attack-cost predicate over the outer attack alias. */
function attackCostRowPredicate(operator: string, parsed: NonNullable<ReturnType<typeof parsePokemonCostExpression>>): SQL {
  return sql`(a.cost IS NOT NULL AND EXISTS (
    SELECT 1 FROM pokemon_search_costs cost_row
    WHERE cost_row.cost = a.cost AND ${costTermPredicate(operator, parsed)}
  ))`;
}

/** Builds the card-level attack-cost predicate used by negated conditions. */
function attackCostCardPredicate(operator: string, parsed: NonNullable<ReturnType<typeof parsePokemonCostExpression>>): SQL {
  return sql`EXISTS (
    SELECT 1 FROM pokemon_search_card_attacks ca
    JOIN pokemon_search_costs cost_row ON cost_row.cost = ca.cost
    WHERE ca.card_id = c.card_id AND ${costTermPredicate(operator, parsed)}
  )`;
}

/** Validates the numeric attack-damage comparison operator. */
function damageComparisonOperator(operator: string): string {
  if (![':', '=', '>', '>=', '<', '<='].includes(operator)) {
    throw new QueryError({ type: 'invalid-operator', payload: { operator } });
  }
  return operator === ':' ? '=' : operator;
}

/** Builds the row-level attack-damage predicate over the outer attack alias. */
function attackDamageRowPredicate(
  operator: string,
  parsed: NonNullable<ReturnType<typeof parsePokemonDamageExpression>>,
): SQL {
  const comparison = sql`a.damage_value ${sql.raw(damageComparisonOperator(operator))} ${parsed.value}`;
  return andAll([
    sql`a.damage_value IS NOT NULL`,
    comparison,
    ...(parsed.modifier == null ? [] : [sql`a.damage_modifier = ${parsed.modifier}`]),
  ]);
}

/** Builds the card-level attack-damage predicate used by negated conditions. */
function attackDamageCardPredicate(
  operator: string,
  parsed: NonNullable<ReturnType<typeof parsePokemonDamageExpression>>,
): SQL {
  const comparison = sql`ca.damage_value ${sql.raw(damageComparisonOperator(operator))} ${parsed.value}`;
  return sql`EXISTS (
    SELECT 1 FROM pokemon_search_card_attacks ca
    WHERE ca.card_id = c.card_id
      AND ca.damage_value IS NOT NULL
      AND ${comparison}
      ${parsed.modifier == null ? sql`` : sql`AND ca.damage_modifier = ${parsed.modifier}`}
  )`;
}

/** Matches a nullable numeric column with the same null and negation behavior as PostgreSQL. */
function numericMatchSql(column: SQL, command: ResolvedCommand): SQL {
  if (typeof command.value !== 'string') {
    throw new QueryError({ type: 'invalid-query' });
  }
  if (![':', '=', '>', '>=', '<', '<='].includes(command.operator)) {
    throw new QueryError({ type: 'invalid-query' });
  }
  const matchTerm = (term: string): SQL => {
    if (term.trim().toLowerCase() === 'null') {
      if (command.operator !== ':') {
        throw new QueryError({ type: 'invalid-query' });
      }
      return command.qualifier.includes('!')
        ? sql`${column} IS NOT NULL`
        : sql`${column} IS NULL`;
    }
    const number = nonNegativeInteger(term);
    const comparison = (() => {
      switch (command.operator) {
      case ':':
      case '=':
        return sql`${column} = ${number}`;
      case '>':
        return sql`${column} > ${number}`;
      case '>=':
        return sql`${column} >= ${number}`;
      case '<':
        return sql`${column} < ${number}`;
      case '<=':
        return sql`${column} <= ${number}`;
      default:
        throw new QueryError({ type: 'invalid-query' });
      }
    })();
    return command.qualifier.includes('!')
      ? sql`(${column} IS NULL OR NOT (${comparison}))`
      : comparison;
  };
  return command.argType === 'id'
    ? matchValueGroups(splitValueGroups(command.value), matchTerm)
    : matchTerm(command.value);
}

/** Matches an identifier after normalized separator and accent folding. */
function normalizedIdentifierMatchSql(column: SQL, command: ResolvedCommand): SQL {
  if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
    throw new QueryError({ type: 'invalid-query' });
  }
  const normalizedColumn = normalizedIdentifierSql(column);
  const matchTerm = (term: string): SQL => {
    const parts = command.operator === ':'
      ? term.split(',').map(normalizePokemonIdentifier)
      : [normalizePokemonIdentifier(term)];
    if (parts.length === 0 || parts.some(part => part === '')) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const positive = command.operator === ':'
      ? orAll(parts.map(part => sql`${normalizedColumn} = ${part}`))
      : sql`${normalizedColumn} = ${parts[0]}`;
    return command.qualifier.includes('!') ? not(positive) : positive;
  };
  return command.argType === 'id'
    ? matchValueGroups(splitValueGroups(command.value), matchTerm)
    : matchTerm(command.value);
}

/** Parses type command terms with the same separators and validation as PostgreSQL. */
function parseTypeTerms(value: string, argType?: string): { tokens: string[], union: boolean } {
  if (argType !== 'id') {
    const token = normalizePokemonTypeToken(value);
    if (token === '') {
      throw new QueryError({ type: 'invalid-query' });
    }
    return { tokens: [token], union: false };
  }
  const hasPipe = value.includes('|');
  const hasAnd = value.includes(',') || value.includes('&');
  if (hasPipe && hasAnd) {
    throw new QueryError({ type: 'mixed-separator', payload: { value } });
  }
  const rawTokens = hasPipe ? value.split('|') : value.split(/[,&]/);
  if (rawTokens.length === 0 || rawTokens.some(token => token.trim() === '')) {
    throw new QueryError({ type: 'empty-term', payload: { value } });
  }
  return { tokens: rawTokens.map(normalizePokemonTypeToken), union: hasPipe };
}

/** Tests whether one normalized type token exists on the card. */
function typeHasToken(token: string): SQL {
  return sql`EXISTS (
    SELECT 1 FROM pokemon_search_card_values tv
    WHERE tv.card_id = c.card_id
      AND tv.field = 'type'
      AND lower(trim(tv.value)) = ${token}
  )`;
}

/** Tests exact type-set equality after normalization. */
function typeEqualsSet(tokens: readonly string[]): SQL {
  const unique = [...new Set(tokens)];
  return andAll([
    ...unique.map(token => typeHasToken(token)),
    sql`(
      SELECT COUNT(DISTINCT lower(trim(tv.value)))
      FROM pokemon_search_card_values tv
      WHERE tv.card_id = c.card_id AND tv.field = 'type'
    ) = ${unique.length}`,
  ]);
}

/** Tests whether one normalized marker token exists on the card. */
function markerHasToken(token: string): SQL {
  return sql`EXISTS (
    SELECT 1 FROM pokemon_search_card_values mv
    WHERE mv.card_id = c.card_id
      AND mv.field = 'marker'
      AND ${normalizedIdentifierSql(sql`mv.value`)} = ${token}
  )`;
}

/** Tests exact normalized marker-set equality. */
function markerEqualsSet(tokens: readonly string[]): SQL {
  const unique = [...new Set(tokens)];
  return andAll([
    ...unique.map(token => markerHasToken(token)),
    sql`(
      SELECT COUNT(DISTINCT ${normalizedIdentifierSql(sql`mv.value`)})
      FROM pokemon_search_card_values mv
      WHERE mv.card_id = c.card_id AND mv.field = 'marker'
    ) = ${unique.length}`,
  ]);
}

/** Compiles one weakness or resistance command. */
function compileModifierCommand(kind: PokemonModifierKind, command: ResolvedCommand): SQL {
  if (typeof command.value !== 'string') {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: command.operator } });
  }
  if (![':', '=', '>', '>=', '<', '<='].includes(command.operator)) {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: command.operator } });
  }
  const parsed = parsePokemonModifierQuery(command.value, kind);
  if (!parsed.ok) {
    throw new QueryError({ type: parsed.error, payload: { value: command.value } });
  }

  let positive: SQL;
  if (parsed.query.kind === 'count') {
    const comparison = command.operator === ':' ? '=' : command.operator;
    positive = sql`(
      SELECT COUNT(*) FROM pokemon_search_card_modifiers m
      WHERE m.card_id = c.card_id AND m.kind = ${kind}
    ) ${sql.raw(comparison)} ${parsed.query.count}`;
  } else {
    const equality = command.operator === ':' || command.operator === '=';
    if (!equality && (parsed.query.terms.length > 1 || parsed.query.terms[0]?.value == null)) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const predicates = parsed.query.terms.map(term => {
      const conditions: SQL[] = [];
      if (term.type != null) {
        const letter = modifierTypeLetters.get(term.type);
        if (letter == null) {
          throw new QueryError({ type: 'invalid-query' });
        }
        conditions.push(sql`m.type = ${letter}`);
      }
      if (term.value != null) {
        conditions.push(sql`m.value_kind = ${term.value.dimension}`);
        conditions.push(sql`m.value_amount IS NOT NULL`);
        const comparison = equality ? '=' : command.operator;
        conditions.push(sql`m.value_amount ${sql.raw(comparison)} ${term.value.amount}`);
      }
      return sql`EXISTS (
        SELECT 1 FROM pokemon_search_card_modifiers m
        WHERE m.card_id = c.card_id
          AND m.kind = ${kind}
          AND ${andAll(conditions)}
      )`;
    });
    positive = predicates.length === 1
      ? predicates[0]!
      : parsed.query.union
        ? orAll(predicates)
        : andAll(predicates);
  }
  return command.qualifier.includes('!') ? not(positive) : positive;
}

/** Compiles one leaf command into a SQLite predicate against c/l/a aliases. */
function compileLeaf(command: ResolvedCommand, options?: PokemonD1CompileOptions): SQL {
  const id = command.commandId;
  switch (id) {
  case 'raw':
    return compileTextCommand(command, sql`l.name`, true, options);
  case 'name':
    return compileTextCommand(command, sql`l.name`, false, options);
  case 'text':
    return compileTextCommand(command, localizationTextSql(), false, options);
  case 'attack':
    return compileTextCommand(
      command,
      command.qualifier.includes('!') ? allAttackNamesSql() : attackNameSql(),
      false,
      options,
    );
  case 'ability':
    return compileTextCommand(command, abilityNamesSql(), false, options);
  case 'rule':
    return compileTextCommand(command, rulesTextSql(), false, options);
  case 'evolves-from':
    return compileTextCommand(command, sql`l.evolves_from`, false, options);
  case 'kind': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const validateTerm = (term: string) => {
      const values = command.operator === ':' ? term.split(',') : [term];
      if (values.some(part => !isPokemonKindValue(part))) {
        throw new QueryError({ type: 'invalid-query' });
      }
    };
    if (command.argType === 'id') {
      for (const group of splitValueGroups(command.value)) {
        for (const term of group) validateTerm(term);
      }
    } else {
      validateTerm(command.value);
    }
    const matchTerm = (term: string): SQL => {
      if (command.operator === ':') {
        const values = term.split(',');
        return command.qualifier.includes('!')
          ? sql`c.kind NOT IN (${inList(values)})`
          : sql`c.kind IN (${inList(values)})`;
      }
      return command.qualifier.includes('!')
        ? sql`c.kind <> ${term}`
        : sql`c.kind = ${term}`;
    };
    return command.argType === 'id'
      ? matchValueGroups(splitValueGroups(command.value), matchTerm)
      : matchTerm(command.value);
  }
  case 'type': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const parsed = parseTypeTerms(command.value, command.argType);
    const positive = command.operator === ':'
      ? parsed.union
        ? orAll(parsed.tokens.map(typeHasToken))
        : andAll(parsed.tokens.map(typeHasToken))
      : parsed.union
        ? orAll(parsed.tokens.map(token => typeEqualsSet([token])))
        : typeEqualsSet(parsed.tokens);
    return command.qualifier.includes('!') ? not(positive) : positive;
  }
  case 'subtype':
    return normalizedIdentifierMatchSql(sql`c.subtype`, command);
  case 'stage':
    return normalizedIdentifierMatchSql(sql`c.stage`, command);
  case 'marker': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const matchTerm = (term: string): SQL => {
      const tokens = term.split(',').map(normalizePokemonIdentifier);
      if (tokens.length === 0 || tokens.some(token => token === '')) {
        throw new QueryError({ type: 'invalid-query' });
      }
      const positive = command.operator === ':'
        ? andAll(tokens.map(markerHasToken))
        : markerEqualsSet(tokens);
      return command.qualifier.includes('!') ? not(positive) : positive;
    };
    return command.argType === 'id'
      ? matchValueGroups(splitValueGroups(command.value), matchTerm)
      : matchTerm(command.value);
  }
  case 'level':
    return numericMatchSql(sql`c.level`, command);
  case 'hp':
    return numericMatchSql(sql`c.hp`, command);
  case 'retreat':
    return compileRetreat(command);
  case 'attack-cost': {
    if (typeof command.value !== 'string') {
      throw new QueryError({ type: 'invalid-operator', payload: { operator: command.operator } });
    }
    const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
    const parseTerm = (term: string) => {
      const parsed = parsePokemonCostExpression(term);
      if (parsed == null) {
        throw new QueryError({ type: 'invalid-query' });
      }
      return parsed;
    };
    if (command.qualifier.includes('!')) {
      return not(matchValueGroups(groups, term => attackCostCardPredicate(command.operator, parseTerm(term))));
    }
    return matchValueGroups(groups, term => attackCostRowPredicate(command.operator, parseTerm(term)));
  }
  case 'attack-damage': {
    if (typeof command.value !== 'string') {
      throw new QueryError({ type: 'invalid-query' });
    }
    const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
    const parseTerm = (term: string) => {
      const parsed = parsePokemonDamageExpression(term);
      if (parsed == null) {
        throw new QueryError({ type: 'invalid-query' });
      }
      return parsed;
    };
    if (command.qualifier.includes('!')) {
      return not(matchValueGroups(groups, term => attackDamageCardPredicate(command.operator, parseTerm(term))));
    }
    return matchValueGroups(groups, term => attackDamageRowPredicate(command.operator, parseTerm(term)));
  }
  case 'weakness':
    return compileModifierCommand('weakness', command);
  case 'resistance':
    return compileModifierCommand('resistance', command);
  case 'lang': {
    if (typeof command.value !== 'string' || (command.operator !== ':' && command.operator !== '=')) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const matchTerm = (term: string): SQL => {
      const parts = command.operator === '=' ? [term] : term.split(',');
      if (parts.length === 0 || parts.some(part => !pokemonLocale.safeParse(part).success)) {
        throw new QueryError({ type: 'invalid-query' });
      }
      const hasPrintLanguage = sql`EXISTS (
        SELECT 1 FROM pokemon_search_card_values pv
        WHERE pv.card_id = c.card_id
          AND pv.field = 'print-lang'
          AND pv.value IN (${inList(parts)})
      )`;
      if (!command.qualifier.includes('!')) {
        return orAll([sql`l.locale IN (${inList(parts)})`, hasPrintLanguage]);
      }
      const hasLocalizationLanguage = sql`EXISTS (
        SELECT 1 FROM pokemon_search_card_localizations ll
        WHERE ll.card_id = c.card_id AND ll.locale IN (${inList(parts)})
      )`;
      return andAll([
        sql`NOT (${hasLocalizationLanguage})`,
        sql`NOT (${hasPrintLanguage})`,
      ]);
    };
    return command.argType === 'id'
      ? matchValueGroups(splitValueGroups(command.value), matchTerm)
      : matchTerm(command.value);
  }
  case 'ambit': {
    if (typeof command.value !== 'string') {
      throw new QueryError({ type: 'invalid-query' });
    }
    const comparison = new Map<string, string>([
      [':', '<='],
      ['<=', '<='],
      ['<', '<'],
      ['=', '='],
      ['>', '>'],
      ['>=', '>='],
    ]).get(command.operator);
    if (comparison == null) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const target = AMBITS.indexOf(parseAmbitValue(command.value));
    return sql`(CASE c.ambit WHEN 'primary' THEN 0 WHEN 'additional' THEN 1 WHEN 'full' THEN 2 ELSE 99 END) ${sql.raw(comparison)} ${target}`;
  }
  default:
    throw new QueryError({ type: 'invalid-query' });
  }
}

/** Compiles the retreat command using numeric or braced cost semantics. */
function compileRetreat(command: ResolvedCommand): SQL {
  if (typeof command.value !== 'string') {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: command.operator } });
  }
  const groups = command.argType === 'id' ? splitValueGroups(command.value) : [[command.value]];
  const numericValue = groups.every(group => group.every(term => {
    const trimmed = term.trim();
    return /^\d+$/.test(trimmed) || trimmed.toLowerCase() === 'null';
  }));
  const retreatValue = sql`CASE WHEN c.kind = 'pokemon' THEN c.retreat ELSE NULL END`;
  if (numericValue) {
    return numericMatchSql(retreatValue, command);
  }
  if (![':', '=', '>', '>=', '<', '<='].includes(command.operator)) {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: command.operator } });
  }
  const matchTerm = (term: string): SQL => {
    const parsed = parsePokemonCostExpression(term);
    if (parsed == null) {
      throw new QueryError({ type: 'invalid-query' });
    }
    const positive = sql`(c.retreat_cost IS NOT NULL AND EXISTS (
      SELECT 1 FROM pokemon_search_costs cost_row
      WHERE cost_row.cost = c.retreat_cost AND ${costTermPredicate(command.operator, parsed)}
    ))`;
    return positive;
  };
  const combined = matchValueGroups(groups, matchTerm);
  return command.qualifier.includes('!') ? not(combined) : combined;
}

/** Compiles one logical query tree into a D1 SQLite predicate. */
function compileNode(query: LogicalQuery, options?: PokemonD1CompileOptions): SQL {
  if (query.kind === 'leaf') {
    return compileLeaf(query.command, options);
  }
  if (query.kind === 'not') {
    return not(compileNode(query.expr, options));
  }
  const children = query.exprs.map(child => compileNode(child, options));
  return query.kind === 'and' ? andAll(children) : orAll(children);
}

/** Compiles the full filter tree for the D1 SQLite query. */
export function compilePokemonD1Filter(
  query: LogicalQuery | null,
  options?: PokemonD1CompileOptions,
): SQL {
  return query == null ? sql`1 = 1` : compileNode(query, options);
}

/** Builds the ambit rank ceiling predicate for the D1 card alias. */
export function pokemonAmbitCeilingSql(ceiling: string | null): SQL | null {
  if (ceiling == null) {
    return null;
  }
  const index = AMBITS.indexOf(parseAmbitValue(ceiling));
  return sql`(CASE c.ambit WHEN 'primary' THEN 0 WHEN 'additional' THEN 1 WHEN 'full' THEN 2 ELSE 99 END) <= ${index}`;
}

/** Builds the localized display name subquery used by name ordering. */
function displayNameOrderSql(lang: string): SQL {
  return sql`(
    SELECT dl.name
    FROM pokemon_search_card_localizations dl
    WHERE dl.card_id = oc.card_id
    ORDER BY ${localeRankSql(sql`dl.locale`, lang)} ASC, dl.locale ASC
    LIMIT 1
  )`;
}

/** Compiles the resolved request's multi-key sort into SQLite ORDER BY terms. */
export function compilePokemonD1Order(request: QueryRequest, options: { lang: string, orderBy?: string }): SQL[] {
  const parts = parsePokemonOrderValue(pokemonD1OrderValue(request, options));
  if (parts == null) {
    throw new QueryError({ type: 'invalid-query' });
  }
  const terms: SQL[] = [];
  for (const { field, direction } of parts) {
    const rawDirection = direction === 'asc' ? 'ASC' : 'DESC';
    const sort = (expression: SQL): SQL => sql`(${expression}) ${sql.raw(rawDirection)} NULLS LAST`;
    switch (field) {
    case 'name':
      terms.push(sort(displayNameOrderSql(options.lang)));
      break;
    case 'release-date':
      terms.push(sort(sql`ocn.release_date`));
      break;
    case 'set':
      terms.push(sort(sql`ocn.set`));
      break;
    case 'number': {
      const prefixLength = sql`(length(ocn.number) - length(ltrim(ocn.number, '0123456789')))`;
      terms.push(sort(sql`CASE WHEN substr(ocn.number, 1, 1) BETWEEN '0' AND '9' THEN 0 ELSE 1 END`));
      terms.push(sort(sql`CASE WHEN ocn.number IS NULL THEN 0 ELSE CAST(substr(ocn.number, 1, ${prefixLength}) AS INTEGER) END`));
      terms.push(sort(sql`substr(ocn.number, ${prefixLength} + 1)`));
      terms.push(sort(sql`ocn.number`));
      break;
    }
    case 'hp':
      terms.push(sort(sql`oc.hp`));
      break;
    case 'level':
      terms.push(sort(sql`oc.level`));
      break;
    case 'retreat':
      terms.push(sort(sql`CASE WHEN oc.kind = 'pokemon' THEN oc.retreat ELSE NULL END`));
      break;
    default:
      throw new QueryError({ type: 'invalid-query' });
    }
  }
  terms.push(sql`oc.card_id ASC`);
  return terms;
}
