import { cs as create } from '#search/server/command';

import * as builtin from '#search/server/command/builtin';

import { QueryError } from '#search/command/error';
import type { CommandArgType } from '#search/command/types';
import { parseAmbitValue } from '#search/server/ambit';
import { matchValueGroups, splitValueGroups } from '#search/server/command/terms';
import { costComparison } from '#search/server/cost-order';
import { pgRegexSource } from '#search/regex';

import { and, asc, not, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';

import { model } from '@tcg-cards/model/pokemon/search';
import {
  parsePokemonCostExpression,
  parsePokemonDamageExpression,
  type PokemonCostCounts,
} from '@tcg-cards/model/pokemon/search/cost';
import { parsePokemonOrderValue } from '@tcg-cards/model/pokemon/search/order';
import {
  parsePokemonModifierQuery,
  type PokemonModifierKind,
  type PokemonModifierTerm,
} from '@tcg-cards/model/pokemon/search/modifier';
import {
  isPokemonKindValue,
  normalizePokemonIdentifier,
  normalizePokemonTypeToken,
} from '@tcg-cards/model/pokemon/search/tokens';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { CardLocalization, Print } from '#schema/remote/pokemon';

import {
  attackCostTokensSql,
  attackDamageModifierSql,
  attackDamageValueSql,
  pokemonCostDimensions,
  retreatCostTokensSql,
} from './cost';
import { modifierCountSql, modifierEntryExistsSql } from './modifier';
import { CardSearchView } from './schema';

const cs = create
  .with(model)
  .table([CardSearchView])
  .use({ ...builtin });

/** Carries value matching metadata shared by text command handlers. */
type TextMeta = {
  multiline:     boolean;
  caseSensitive: boolean;
};

/** Carries the normalized arguments passed to the shared text command handler. */
type TextCallArgs = {
  value:     string | RegExp;
  operator:  ':' | '=';
  qualifier: ('!')[];
  argType?:  CommandArgType;
};

/** Builds one text predicate against a search view text column. */
function textColumn(
  ctx: { meta: TextMeta, table: typeof CardSearchView },
  column: (table: typeof CardSearchView) => typeof CardSearchView.name,
  args: TextCallArgs,
) {
  return builtin.text.call({
    column,
    args,
    ctx: {
      meta:  { ...ctx.meta, caseSensitive: ctx.meta.caseSensitive },
      table: ctx.table,
    },
  });
}

/** Matches a bare term against the localized card name across locales. */
export const raw = cs
  .commands.raw
  .handler(({ value, argType }, { table }) => textColumn(
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
    t => t.name,
    {
      value,
      operator:  ':',
      qualifier: [],
      argType:   argType as CommandArgType | undefined,
    },
  ));

/** Matches the localized card name. */
export const name = cs
  .commands.name
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
    t => t.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches the localized ruby/pronunciation text. */
export const ruby = cs
  .commands.ruby
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
    t => t.rubyName as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches every card wording body on one localization record. */
export const text = cs
  .commands.text
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     true,
        caseSensitive: false,
      },
      table,
    },
    t => t.text as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches localized attack names, using all localizations for negation. */
export const attack = cs
  .commands.attack
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     true,
        caseSensitive: false,
      },
      table,
    },
    t => (args.qualifier.includes('!') ? t.allAttackNames : t.attackName) as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Compares one normalized attack cost token array against a parsed cost term. */
function compareAttackCost(
  tokens: SQLWrapper,
  operator: string,
  parsed: PokemonCostCounts,
): SQL {
  return costComparison(pokemonCostDimensions(tokens), operator, {
    genericCount: 0,
    symbolCounts: parsed.symbolCounts,
  });
}

/** Builds the positive per-attack cost predicate on the current attack row. */
function attackCostRowPredicate(
  table: typeof CardSearchView,
  operator: string,
  parsed: PokemonCostCounts,
): SQL {
  return and(
    sql`${table.attackCost} IS NOT NULL`,
    compareAttackCost(table.attackCost, operator, parsed),
  )!;
}

/** Builds the card-level EXISTS predicate over every attack for negated cost conditions. */
function attackCostCardPredicate(
  table: typeof CardSearchView,
  operator: string,
  parsed: PokemonCostCounts,
): SQL {
  return sql`EXISTS (
    SELECT 1
    FROM jsonb_array_elements(${table.cardAttacks}) AS card_attack(item)
    CROSS JOIN LATERAL (
      SELECT ${attackCostTokensSql(sql`card_attack.item`)} AS tokens
    ) AS card_cost
    WHERE ${compareAttackCost(sql`card_cost.tokens`, operator, parsed)}
  )`;
}

/** Matches any attack's energy cost with Magic-style per-symbol partial comparisons. */
export const attackCost = cs
  .commands.attackCost
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (typeof value !== 'string') {
      throw new QueryError({ type: 'invalid-operator', payload: { operator } });
    }

    const groups = argType === 'id' ? splitValueGroups(value) : [[value]];
    const parseTerm = (term: string) => {
      const parsed = parsePokemonCostExpression(term);
      if (parsed == null) {
        throw new QueryError({ type: 'invalid-query' });
      }
      return parsed;
    };

    if (qualifier.includes('!')) {
      return not(matchValueGroups(groups, term => (
        attackCostCardPredicate(table, operator, parseTerm(term))
      )));
    }

    return matchValueGroups(groups, term => (
      attackCostRowPredicate(table, operator, parseTerm(term))
    ));
  });

/** Maps equality-style damage operators to SQL comparison operators. */
function damageComparisonOperator(operator: string): string {
  if (![':', '=', '>', '>=', '<', '<='].includes(operator)) {
    throw new QueryError({ type: 'invalid-operator', payload: { operator } });
  }

  return operator === ':' ? '=' : operator;
}

/** Builds the positive per-attack damage predicate on the current attack row. */
function attackDamageRowPredicate(
  table: typeof CardSearchView,
  operator: string,
  parsed: NonNullable<ReturnType<typeof parsePokemonDamageExpression>>,
): SQL {
  const comparison = sql`${table.attackDamageValue} ${sql.raw(damageComparisonOperator(operator))} ${parsed.value}`;
  const positive = and(
    sql`${table.attackDamageValue} IS NOT NULL`,
    comparison,
    ...(parsed.modifier == null
      ? []
      : [sql`${table.attackDamageModifier} = ${parsed.modifier}`]),
  )!;

  return positive;
}

/** Builds the card-level EXISTS predicate over every attack for negated damage conditions. */
function attackDamageCardPredicate(
  table: typeof CardSearchView,
  operator: string,
  parsed: NonNullable<ReturnType<typeof parsePokemonDamageExpression>>,
): SQL {
  const comparison = sql.raw(damageComparisonOperator(operator));

  return sql`EXISTS (
    SELECT 1
    FROM jsonb_array_elements(${table.cardAttacks}) AS card_attack(item)
    CROSS JOIN LATERAL (
      SELECT
        ${attackDamageValueSql(sql`card_attack.item->>'damage'`)} AS damage_value,
        ${attackDamageModifierSql(sql`card_attack.item->>'damage'`)} AS damage_modifier
    ) AS card_damage
    WHERE card_damage.damage_value IS NOT NULL
      AND card_damage.damage_value ${comparison} ${parsed.value}
      ${parsed.modifier == null
        ? sql``
        : sql`AND card_damage.damage_modifier = ${parsed.modifier}`}
  )`;
}

/** Matches attack damage numerically, with optional printed modifier equality, or by regex. */
export const attackDamage = cs
  .commands.attackDamage
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (value instanceof RegExp || operator === '~:') {
      if (![':', '=', '~:'].includes(operator)) {
        throw new QueryError({ type: 'invalid-operator', payload: { operator } });
      }

      const source = value instanceof RegExp ? value.source : pgRegexSource(String(value));
      const effective = operator === '=' && value instanceof RegExp
        ? (source.startsWith('^') && source.endsWith('$') ? source : `^${source}$`)
        : source;
      const rowMatch = sql`regexp_like(COALESCE(${table.attackDamage}, ''), ${effective}, 'i')`;

      if (!qualifier.includes('!')) {
        return rowMatch;
      }

      const cardMatch = sql`EXISTS (
        SELECT 1
        FROM jsonb_array_elements(${table.cardAttacks}) AS card_attack(item)
        WHERE regexp_like(COALESCE(card_attack.item->>'damage', ''), ${effective}, 'i')
      )`;

      return not(cardMatch);
    }

    if (typeof value !== 'string') {
      throw new QueryError({ type: 'invalid-operator', payload: { operator } });
    }

    const groups = argType === 'id' ? splitValueGroups(value) : [[value]];
    const parseTerm = (term: string) => {
      const parsed = parsePokemonDamageExpression(term);
      if (parsed == null) {
        throw new QueryError({ type: 'invalid-query' });
      }
      return parsed;
    };

    if (qualifier.includes('!')) {
      return not(matchValueGroups(groups, term => (
        attackDamageCardPredicate(table, operator, parseTerm(term))
      )));
    }

    return matchValueGroups(groups, term => (
      attackDamageRowPredicate(table, operator, parseTerm(term))
    ));
  });

/** Matches localized ability names on one localization record. */
export const ability = cs
  .commands.ability
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     true,
        caseSensitive: false,
      },
      table,
    },
    t => t.abilityNames as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches rule box text on one localization record. */
export const rule = cs
  .commands.rule
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     true,
        caseSensitive: false,
      },
      table,
    },
    t => t.rules as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches the localized evolves-from name. */
export const evolvesFrom = cs
  .commands.evolvesFrom
  .handler((args, { table }) => textColumn(
    {
      meta: {
        multiline:     false,
        caseSensitive: false,
      },
      table,
    },
    t => t.evolvesFrom as unknown as typeof CardSearchView.name,
    {
      value:     args.value as string | RegExp,
      operator:  args.operator as ':' | '=',
      qualifier: args.qualifier,
      argType:   args.argType,
    },
  ));

/** Matches the card kind using simple any-of and exact semantics. */
export const kind = cs
  .commands.kind
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    const validateTerm = (term: string) => {
      const values = operator === ':' ? term.split(',') : [term];
      if (values.some(part => !isPokemonKindValue(part))) {
        throw new QueryError({ type: 'invalid-query' });
      }
    };

    if (argType === 'id') {
      const groups = splitValueGroups(value);
      for (const group of groups) {
        for (const term of group) {
          validateTerm(term);
        }
      }
    } else {
      validateTerm(value);
    }

    return builtin.simple.call({
      column: t => t.kind,
      args:   {
        value,
        operator,
        qualifier,
        argType,
      } as any,
      ctx: {
        meta: {},
        table,
      },
    });
  });

/** Normalizes one text column into a kebab-case comparison key inside SQL. */
function normalizedIdentifierSql(column: SQLWrapper): SQL {
  const accentsFrom = 'áàâäãåéèêëíìîïóòôöõúùûüçñýÿ';
  const accentsTo = 'aaaaaaeeeeiiiiooooouuuucnyy';

  return sql`regexp_replace(translate(lower(btrim(coalesce(${column}::text, ''))), ${accentsFrom}, ${accentsTo}), '[[:space:]_-]+', '-', 'g')`;
}

/** Builds one normalized identifier equality predicate. */
function normalizedIdentifierMatch(
  column: SQLWrapper,
  value: string,
  operator: string,
  qualifier: readonly string[],
  argType?: CommandArgType,
): SQL {
  if (operator !== ':' && operator !== '=') {
    throw new QueryError({ type: 'invalid-query' });
  }

  const normalizedColumn = normalizedIdentifierSql(column);
  const matchTerm = (term: string) => {
    const parts = operator === ':'
      ? term.split(',').map(normalizePokemonIdentifier)
      : [normalizePokemonIdentifier(term)];
    if (parts.length === 0 || parts.some(part => part === '')) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const positive = operator === ':'
      ? or(...parts.map(part => sql`${normalizedColumn} = ${part}`))!
      : sql`${normalizedColumn} = ${parts[0]}`;

    return qualifier.includes('!') ? not(positive) : positive;
  };

  return argType === 'id'
    ? matchValueGroups(splitValueGroups(value), matchTerm)
    : matchTerm(value);
}

/** Matches the source subtype identifier after normalizing separators. */
export const subtype = cs
  .commands.subtype
  .handler(({ value, operator, qualifier, argType }, { table }) =>
    normalizedIdentifierMatch(table.subtype, value, operator, qualifier, argType));

/** Matches the source stage identifier after normalizing separators. */
export const stage = cs
  .commands.stage
  .handler(({ value, operator, qualifier, argType }, { table }) =>
    normalizedIdentifierMatch(table.stage, value, operator, qualifier, argType));

/** Reports whether one marker token exists in the card's normalized marker array. */
function markerHasToken(markers: SQLWrapper, token: string): SQL {
  return sql`exists (
    select 1
    from unnest(${markers}) as marker_value(value)
    where ${normalizedIdentifierSql(sql`marker_value.value`)} = ${token}
  )`;
}

/** Reports whether the card's normalized marker set equals the requested tokens. */
function markerEqualsSet(markers: SQLWrapper, tokens: string[]): SQL {
  const unique = [...new Set(tokens)];
  return and(
    ...unique.map(token => markerHasToken(markers, token)),
    sql`(
      select count(distinct ${normalizedIdentifierSql(sql`marker_value.value`)})
      from unnest(${markers}) as marker_value(value)
    ) = ${unique.length}`,
  )!;
}

/** Matches markers after normalizing case, separators, and source identifiers. */
export const marker = cs
  .commands.marker
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    const matchTerm = (term: string) => {
      const tokens = term.split(',').map(normalizePokemonIdentifier);
      if (tokens.length === 0 || tokens.some(token => token === '')) {
        throw new QueryError({ type: 'invalid-query' });
      }

      const positive = operator === ':'
        ? and(...tokens.map(token => markerHasToken(table.markers, token)))!
        : markerEqualsSet(table.markers, tokens);

      return qualifier.includes('!') ? not(positive) : positive;
    };

    return argType === 'id'
      ? matchValueGroups(splitValueGroups(value), matchTerm)
      : matchTerm(value);
  });

/** Parses one non-negative integer search value or throws an invalid-query error. */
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

/** Matches one nullable numeric column with explicit null and negation semantics. */
function numericMatch(
  column: SQLWrapper,
  args: {
    value:     string;
    operator:  string;
    qualifier: string[];
    argType?:  CommandArgType;
  },
): SQL {
  const { value, operator, qualifier, argType } = args;
  if (![':', '=', '>', '>=', '<', '<='].includes(operator)) {
    throw new QueryError({ type: 'invalid-query' });
  }

  const matchTerm = (term: string): SQL => {
    if (term.trim().toLowerCase() === 'null') {
      if (operator !== ':') {
        throw new QueryError({ type: 'invalid-query' });
      }

      return qualifier.includes('!')
        ? sql`${column} is not null`
        : sql`${column} is null`;
    }

    const number = nonNegativeInteger(term);
    const comparison = (() => {
      switch (operator) {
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

    if (!qualifier.includes('!')) {
      return comparison;
    }

    return sql`(${column} is null or not (${comparison}))`;
  };

  return argType === 'id'
    ? matchValueGroups(splitValueGroups(value), matchTerm)
    : matchTerm(value);
}

/** Matches a card level with nullable numeric comparison semantics. */
export const level = cs
  .commands.level
  .handler((args, { table }) => numericMatch(table.level, args as any));

/** Matches card HP with nullable numeric comparison semantics. */
export const hp = cs
  .commands.hp
  .handler((args, { table }) => numericMatch(table.hp, args as any));

/** Returns a retreat expression that treats non-Pokémon cards as having no retreat cost. */
function retreatValue(table: typeof CardSearchView): SQL {
  return sql`case when ${table.kind} = 'pokemon' then ${table.retreat} else null end`;
}

/** Reports whether every retreat term uses the numeric or null form. */
function isNumericRetreatValue(value: string, argType?: CommandArgType): boolean {
  const groups = argType === 'id' ? splitValueGroups(value) : [[value]];
  return groups.every(group => group.every(term => {
    const trimmed = term.trim();
    return /^\d+$/.test(trimmed) || trimmed.toLowerCase() === 'null';
  }));
}

/** Matches retreat numerically or as a color-kinded cost expression. */
export const retreat = cs
  .commands.retreat
  .handler((args, { table }) => {
    if (typeof args.value !== 'string') {
      throw new QueryError({ type: 'invalid-operator', payload: { operator: args.operator } });
    }

    if (isNumericRetreatValue(args.value, args.argType)) {
      return numericMatch(retreatValue(table), args as any);
    }

    if (![':', '=', '>', '>=', '<', '<='].includes(args.operator)) {
      throw new QueryError({ type: 'invalid-operator', payload: { operator: args.operator } });
    }

    const groups = args.argType === 'id' ? splitValueGroups(args.value) : [[args.value]];
    const tokens = retreatCostTokensSql(table.kind, table.retreat);
    const matchTerm = (term: string) => {
      const parsed = parsePokemonCostExpression(term);
      if (parsed == null) {
        throw new QueryError({ type: 'invalid-query' });
      }

      const positive = costComparison(pokemonCostDimensions(tokens), args.operator, {
        genericCount: 0,
        symbolCounts: parsed.symbolCounts,
      });

      return and(sql`${tokens} IS NOT NULL`, positive)!;
    };

    const combined = matchValueGroups(groups, matchTerm);
    return args.qualifier.includes('!') ? not(combined) : combined;
  });

/** Builds one card-level predicate for a weakness or resistance modifier term. */
function modifierTermPredicate(
  table: typeof CardSearchView,
  kind: PokemonModifierKind,
  term: PokemonModifierTerm,
  operator: string,
): SQL {
  const conditions: SQL[] = [];

  if (term.type != null) {
    conditions.push(sql`entry_value.type_name = ${term.type}`);
  }

  if (term.value != null) {
    conditions.push(sql`normalized.value_kind = ${term.value.dimension}`);
    conditions.push(sql`normalized.value_amount IS NOT NULL`);
    if (operator === ':' || operator === '=') {
      conditions.push(sql`normalized.value_amount = ${term.value.amount}`);
    } else {
      conditions.push(sql`normalized.value_amount ${sql.raw(operator)} ${term.value.amount}`);
    }
  }

  return modifierEntryExistsSql(
    kind === 'weakness' ? table.weakness : table.resistance,
    kind,
    and(...conditions)!,
  );
}

/** Matches a card weakness or resistance list by type, value, count, and negation. */
function modifierMatch(
  table: typeof CardSearchView,
  kind: PokemonModifierKind,
  args: {
    value:     string | RegExp;
    operator:  string;
    qualifier: string[];
  },
): SQL {
  if (typeof args.value !== 'string') {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: args.operator } });
  }

  if (![':', '=', '>', '>=', '<', '<='].includes(args.operator)) {
    throw new QueryError({ type: 'invalid-operator', payload: { operator: args.operator } });
  }

  const parsed = parsePokemonModifierQuery(args.value, kind);
  if (!parsed.ok) {
    throw new QueryError({ type: parsed.error, payload: { value: args.value } });
  }

  const raw = kind === 'weakness' ? table.weakness : table.resistance;
  const query = parsed.query;
  let positive: SQL;

  if (query.kind === 'count') {
    const comparison = args.operator === ':' ? '=' : args.operator;
    positive = sql`${modifierCountSql(raw)} ${sql.raw(comparison)} ${query.count}`;
  } else {
    const isEquality = args.operator === ':' || args.operator === '=';
    if (!isEquality && (query.terms.length > 1 || query.terms[0]?.value == null)) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const predicates = query.terms.map(term => (
      modifierTermPredicate(table, kind, term, args.operator)
    ));

    positive = predicates.length === 1
      ? predicates[0]!
      : query.union
        ? or(...predicates)!
        : and(...predicates)!;
  }

  return args.qualifier.includes('!') ? not(positive) : positive;
}

/** Matches card weaknesses by type, multiplier, count, or list. */
export const weakness = cs
  .commands.weakness
  .handler((args, { table }) => modifierMatch(table, 'weakness', args as any));

/** Matches card resistances by type, reduction, count, or list. */
export const resistance = cs
  .commands.resistance
  .handler((args, { table }) => modifierMatch(table, 'resistance', args as any));

/** Builds the normalized type-token membership predicate against one card. */
function typeHasToken(types: SQLWrapper, token: string): SQL {
  return sql`exists (
    select 1
    from unnest(${types}) as type_value(value)
    where lower(btrim(type_value.value)) = ${token}
  )`;
}

/** Builds the exact normalized type-set equality predicate against one card. */
function typeEqualsSet(types: SQLWrapper, tokens: string[]): SQL {
  const unique = [...new Set(tokens)];
  return and(
    ...unique.map(token => typeHasToken(types, token)),
    sql`(
      select count(distinct lower(btrim(type_value.value)))
      from unnest(${types}) as type_value(value)
    ) = ${unique.length}`,
  )!;
}

/** Parses unquoted type list separators into normalized tokens and union mode. */
function parseTypeTerms(value: string, argType?: CommandArgType): {
  tokens: string[];
  union:  boolean;
} {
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

  return {
    tokens: rawTokens.map(normalizePokemonTypeToken),
    union:  hasPipe,
  };
}

/** Matches card attributes by exact normalized token, Sigilora letter, or regex. */
export const type = cs
  .commands.type
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    if (operator !== ':' && operator !== '=') {
      throw new QueryError({ type: 'invalid-query' });
    }

    if (value instanceof RegExp) {
      const pattern = pgRegexSource(value.source);
      const effective = operator === '=' ? `^${pattern}$` : pattern;
      const positive = sql`exists (
        select 1
        from unnest(${table.types}) as type_value(value)
        where regexp_like(type_value.value, ${effective}, 'i')
      )`;

      return qualifier.includes('!') ? not(positive) : positive;
    }

    const parsed = parseTypeTerms(value, argType);
    const positive = operator === ':'
      ? parsed.union
        ? or(...parsed.tokens.map(token => typeHasToken(table.types, token)))!
        : and(...parsed.tokens.map(token => typeHasToken(table.types, token)))!
      : parsed.union
        ? or(...parsed.tokens.map(token => typeEqualsSet(table.types, [token])))!
        : typeEqualsSet(table.types, parsed.tokens);

    return qualifier.includes('!') ? not(positive) : positive;
  });

/** Matches the localization language or any print language of the card. */
export const lang = cs
  .commands.lang
  .handler(({ value, operator, qualifier, argType }, { table }) => {
    const matchTerm = (term: string): SQL => {
      if (operator !== ':' && operator !== '=') {
        throw new QueryError({ type: 'invalid-query' });
      }

      const parts = operator === '=' ? [term] : term.split(',');
      if (parts.length === 0 || parts.some(part => !pokemonLocale.safeParse(part).success)) {
        throw new QueryError({ type: 'invalid-query' });
      }

      const localeList = sql.join(parts.map(part => sql`${part}`), sql`, `);
      const hasPrintLanguage = sql`exists (
        select 1
        from ${Print}
        where ${Print.cardId} = ${table.cardId}
          and ${Print.deletedAt} is null
          and ${Print.lang}::text in (${localeList})
      )`;

      if (!qualifier.includes('!')) {
        return or(
          sql`${table.locale}::text in (${localeList})`,
          hasPrintLanguage,
        )!;
      }

      const hasLocalizationLanguage = sql`exists (
        select 1
        from ${CardLocalization}
        where ${CardLocalization.cardId} = ${table.cardId}
          and ${CardLocalization.deletedAt} is null
          and ${CardLocalization.locale}::text in (${localeList})
      )`;

      return and(
        not(hasLocalizationLanguage),
        not(hasPrintLanguage),
      )!;
    };

    if (argType === 'id') {
      return matchValueGroups(splitValueGroups(value), matchTerm);
    }

    return matchTerm(value);
  });

/** Applies the shared ambit ladder comparison to the card's ambit column. */
export const ambit = cs
  .commands.ambit
  .handler(({ value, operator }, { table }) => {
    const comparison = {
      ':':  '<=',
      '<=': '<=',
      '<':  '<',
      '=':  '=',
      '>':  '>',
      '>=': '>=',
    }[operator];

    if (comparison == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    return sql`${table.ambit} ${sql.raw(comparison)} ${parseAmbitValue(value)}::ambit`;
  });

/** Applies comma-separated card order keys with deterministic tail sorting. */
export const order = cs
  .commands.order
  .action('order-by', ({ value }, { table }) => {
    const parts = parsePokemonOrderValue(value);
    if (parts == null) {
      throw new QueryError({ type: 'invalid-query' });
    }

    const sort = (expression: SQL, direction: 'asc' | 'desc'): SQL => (
      direction === 'asc'
        ? sql`${expression} asc nulls last`
        : sql`${expression} desc nulls last`
    );

    const sorter: SQL[] = [];
    for (const { field, direction } of parts) {
      switch (field) {
      case 'name':
        sorter.push(sort(sql`${table.name}`, direction));
        break;
      case 'release-date':
        sorter.push(sort(sql`${table.displayReleaseDate}`, direction));
        break;
      case 'set':
        sorter.push(sort(sql`${table.displaySet}`, direction));
        break;
      case 'number':
        sorter.push(sort(sql`(case when ${table.displayNumber} ~ '^[0-9]' then 0 else 1 end)`, direction));
        sorter.push(sort(sql`(case when ${table.displayNumber} ~ '^[0-9]' then substring(${table.displayNumber} from '^[0-9]+')::bigint else 0 end)`, direction));
        sorter.push(sort(sql`regexp_replace(${table.displayNumber}, '^[0-9]+', '')`, direction));
        sorter.push(sort(sql`${table.displayNumber}`, direction));
        break;
      case 'hp':
        sorter.push(sort(sql`${table.hp}`, direction));
        break;
      case 'level':
        sorter.push(sort(sql`${table.level}`, direction));
        break;
      case 'retreat':
        sorter.push(sort(retreatValue(table), direction));
        break;
      default:
        throw new QueryError({ type: 'invalid-query' });
      }
    }

    sorter.push(asc(table.cardId));

    return sorter;
  });
