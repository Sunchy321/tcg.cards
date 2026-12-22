import type { SQL, SQLWrapper } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

import type { CostDimensions } from '#search/server/cost-order';

import { pokemonTypeLetters } from '@tcg-cards/model/pokemon/search/tokens';

/** Canonical uppercase energy letter for each lowercase name and single-letter alias. */
const energyTokenMap: Record<string, string> = {
  grass:     'G',
  fire:      'R',
  water:     'W',
  lightning: 'L',
  psychic:   'P',
  fighting:  'F',
  darkness:  'D',
  metal:     'M',
  fairy:     'Y',
  dragon:    'N',
  colorless: 'C',
  ...Object.fromEntries(
    Object.keys(pokemonTypeLetters).map(letter => [letter, letter.toUpperCase()]),
  ),
};

/** Tokens that mark an attack as having no printed energy cost. */
const noCostTokensSql = sql`('free', '[free]', '0')`;

/** Pattern matching a damage expression that carries a numeric value. */
const damageValuePattern = '^[0-9]+[[:space:]]*([+×xX−–—-])?$';

/** Pattern matching a damage expression with a plus modifier. */
const damagePlusPattern = '^[0-9]+[[:space:]]*\\+$';

/** Pattern matching a damage expression with a multiplication modifier. */
const damageTimesPattern = '^[0-9]+[[:space:]]*[×xX]$';

/** Pattern matching a damage expression with a subtraction modifier. */
const damageMinusPattern = '^[0-9]+[[:space:]]*[−–—-]$';

/**
 * Normalizes one stored `text[]` cost array into symbol tokens in order.
 * Blank and no-cost tokens disappear; an empty result becomes the canonical
 * free-cost token `0`, matching queries such as `attack-cost:0` and `{0}`.
 */
export function normalizedCostTokensSql(rawCost: SQLWrapper): SQL {
  const energyCases = sql.join(
    Object.entries(energyTokenMap).map(([name, letter]) => (
      sql`WHEN lower(btrim(raw_cost.tok)) = ${name} THEN ${letter}`
    )),
    sql` `,
  );

  return sql`CASE
    WHEN ${rawCost} IS NULL THEN NULL
    ELSE (
      SELECT COALESCE(
        array_agg(normalized.token ORDER BY normalized.ord) FILTER (WHERE normalized.token IS NOT NULL),
        ARRAY['0']::text[]
      )
      FROM (
        SELECT
          raw_cost.ord,
          CASE
            WHEN btrim(raw_cost.tok) = '' THEN NULL
            WHEN lower(btrim(raw_cost.tok)) IN ${noCostTokensSql} THEN NULL
            ${energyCases}
            ELSE upper(btrim(raw_cost.tok))
          END AS token
        FROM unnest(${rawCost}) WITH ORDINALITY AS raw_cost(tok, ord)
      ) AS normalized
    )
  END`;
}

/** Normalizes the cost array of one attack JSON object, preserving NULL for absent attacks. */
export function attackCostTokensSql(attack: SQLWrapper): SQL {
  const rawCost = sql`ARRAY(
    SELECT jsonb_array_elements_text(COALESCE(${attack}->'cost', '[]'::jsonb))
  )`;

  return sql`CASE
    WHEN ${attack} IS NULL THEN NULL
    ELSE ${normalizedCostTokensSql(rawCost)}
  END`;
}

/** Extracts the numeric damage value from one printed damage expression. */
export function attackDamageValueSql(damage: SQLWrapper): SQL {
  return sql`CASE
    WHEN ${damage} IS NOT NULL AND btrim(${damage}) ~ ${damageValuePattern}
      THEN substring(btrim(${damage}) from '^[0-9]+')::int
    ELSE NULL
  END`;
}

/** Extracts the canonical printed damage modifier from one damage expression. */
export function attackDamageModifierSql(damage: SQLWrapper): SQL {
  return sql`CASE
    WHEN ${damage} IS NULL THEN NULL
    WHEN btrim(${damage}) ~ ${damagePlusPattern} THEN '+'
    WHEN btrim(${damage}) ~ ${damageTimesPattern} THEN '×'
    WHEN btrim(${damage}) ~ ${damageMinusPattern} THEN '-'
    ELSE NULL
  END`;
}

/** Builds the token array of a Pokémon retreat cost, preserving NULL for no retreat. */
export function retreatCostTokensSql(kind: SQLWrapper, retreat: SQLWrapper): SQL {
  return sql`CASE
    WHEN ${kind} <> 'pokemon' OR ${retreat} IS NULL THEN NULL
    WHEN ${retreat} = 0 THEN ARRAY['0']::text[]
    ELSE array_fill('C'::text, ARRAY[${retreat}]::integer[])
  END`;
}

/**
 * Reads cost comparison dimensions from a normalized symbol-token array.
 * Pokémon costs have no generic dimension, so every stored token is compared
 * as its own symbol count and unknown tokens stay virtual dimensions.
 */
export function pokemonCostDimensions(tokens: SQLWrapper): CostDimensions {
  return {
    symbolCount: symbol =>
      sql<number>`COALESCE(cardinality(array_positions(${tokens}, ${symbol})), 0)`,
    genericSum:      () => sql<number>`0`,
    hasExtraSymbols: queriedSymbols => {
      if (queriedSymbols.length === 0) {
        return sql<boolean>`EXISTS (
          SELECT 1 FROM unnest(${tokens}) AS cost_symbol(symbol)
        )`;
      }

      const queried = sql.join(queriedSymbols.map(symbol => sql`${symbol}`), sql`, `);
      return sql<boolean>`EXISTS (
        SELECT 1 FROM unnest(${tokens}) AS cost_symbol(symbol)
        WHERE cost_symbol.symbol NOT IN (${queried})
      )`;
    },
  };
}
