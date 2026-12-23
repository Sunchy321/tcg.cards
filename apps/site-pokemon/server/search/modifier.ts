import type { SQL, SQLWrapper } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

import type { PokemonModifierKind } from '@tcg-cards/model/pokemon/search/modifier';
import { pokemonTypeLetters } from '@tcg-cards/model/pokemon/search/tokens';

const timesPattern = '^(×[0-9]+|[0-9]+×)$';
const plusPattern = '^(\\+[0-9]+|[0-9]+\\+)$';
const minusPattern = '^(-[0-9]+|[0-9]+-)$';
const integerPattern = '^[0-9]+$';

/** SQL cases mapping Sigilora type letters to canonical English type names. */
const typeLetterCases = Object.entries(pokemonTypeLetters)
  .map(([letter, name]) => sql`WHEN ${letter} THEN ${name}`);

/** Normalizes one stored modifier type name or Sigilora letter to its canonical lowercase English name. */
function modifierTypeSql(type: SQLWrapper): SQL {
  return sql`CASE lower(btrim(coalesce(${type}, '')))
    ${sql.join(typeLetterCases, sql` `)}
    ELSE lower(btrim(coalesce(${type}, '')))
  END`;
}

/** Normalizes one stored modifier value text into compact symbol-and-digits form. */
function modifierValueTextSql(value: SQLWrapper): SQL {
  const firstLine = sql`btrim(split_part(
    replace(coalesce(${value}, ''), chr(13) || chr(10), chr(10)),
    chr(10),
    1
  ))`;
  const symbols = sql`replace(replace(replace(replace(replace(replace(replace(${firstLine},
    '＋', '+'), '－', '-'), '−', '-'), '–', '-'), '—', '-'),
    'X', '×'), 'x', '×')`;

  return sql`regexp_replace(
    regexp_replace(${symbols}, '[[:space:]]+', '', 'g'),
    '\\.0+$',
    ''
  )`;
}

/** Infers one normalized modifier dimension from its compact stored text. */
function modifierValueKindSql(text: SQL, kind: PokemonModifierKind): SQL {
  const kindLiteral = sql.raw(kind === 'weakness' ? '\'weakness\'' : '\'resistance\'');

  return sql`CASE
    WHEN ${text} = '' AND ${kindLiteral} = 'weakness' THEN '×'
    WHEN ${text} ~ ${timesPattern} THEN '×'
    WHEN ${text} ~ ${plusPattern} THEN '+'
    WHEN ${text} ~ ${minusPattern} THEN '-'
    WHEN ${text} ~ ${integerPattern} THEN CASE WHEN ${kindLiteral} = 'weakness' THEN '+' ELSE '-' END
    ELSE NULL
  END`;
}

/** Infers the unsigned magnitude for one normalized modifier entry. */
function modifierValueAmountSql(text: SQL, kind: PokemonModifierKind): SQL {
  const kindLiteral = sql.raw(kind === 'weakness' ? '\'weakness\'' : '\'resistance\'');

  return sql`CASE
    WHEN ${text} = '' AND ${kindLiteral} = 'weakness' THEN 2
    WHEN ${text} ~ ${timesPattern}
      OR ${text} ~ ${plusPattern}
      OR ${text} ~ ${minusPattern}
      OR ${text} ~ ${integerPattern}
      THEN substring(${text} FROM '[0-9]+')::int
    ELSE NULL
  END`;
}

/** Builds a card-level EXISTS predicate over normalized weakness or resistance entries. */
export function modifierEntryExistsSql(
  raw: SQLWrapper,
  kind: PokemonModifierKind,
  where: SQL,
): SQL {
  const valueText = modifierValueTextSql(sql`modifier_entry.item->>'value'`);

  return sql`EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(${raw}, '[]'::jsonb)) AS modifier_entry(item)
    CROSS JOIN LATERAL (
      SELECT
        ${modifierTypeSql(sql`modifier_entry.item->>'type'`)} AS type_name,
        ${valueText} AS value_text
    ) AS entry_value
    CROSS JOIN LATERAL (
      SELECT
        ${modifierValueKindSql(sql`entry_value.value_text`, kind)} AS value_kind,
        ${modifierValueAmountSql(sql`entry_value.value_text`, kind)} AS value_amount
    ) AS normalized
    WHERE ${where}
  )`;
}

/** Counts stored weakness or resistance entries for one card. */
export function modifierCountSql(raw: SQLWrapper): SQL {
  return sql`jsonb_array_length(COALESCE(${raw}, '[]'::jsonb))`;
}
