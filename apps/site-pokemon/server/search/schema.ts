import { and, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';

import type { createDb } from '@tcg-cards/db';
import { Card, CardLocalization, locale as localeColumn } from '#schema/remote/pokemon';

/**
 * Shape used to compile shared search queries against one card-localization
 * pair. It is an inline subquery alias, not a database table or view.
 */
export const CardSearchView = pgTable('card_search_view', {
  cardId:  text('card_id').notNull(),
  ambit:   text('ambit').notNull(),
  kind:    text('kind').notNull(),
  subtype: text('subtype'),
  markers: text('markers').array().notNull(),
  stage:   text('stage'),
  level:   integer('level'),
  hp:      integer('hp'),
  types:   text('types').array().notNull(),
  retreat: integer('retreat'),

  locale:       localeColumn('locale'),
  name:         text('name'),
  rubyName:     text('ruby_name'),
  evolvesFrom:  text('evolves_from'),
  text:         text('text'),
  attackNames:  text('attack_names'),
  abilityNames: text('ability_names'),
  rules:        text('rules'),

  displaySet:         text('display_set'),
  displayNumber:      text('display_number'),
  displayReleaseDate: text('display_release_date'),
});

const newline = sql.raw(`E'\\n'`);

/** Aggregates the wording text of moves stored as JSON arrays. */
function moveTextSql(column: SQL): SQL {
  return sql`(
    select string_agg(coalesce(item->>'text', ''), ${newline} order by ord)
    from jsonb_array_elements(${column}) with ordinality as t(item, ord)
  )`;
}

/** Aggregates the localized names of moves stored as JSON arrays. */
function moveNamesSql(column: SQL): SQL {
  return sql`(
    select string_agg(coalesce(item->>'name', ''), ${newline} order by ord)
    from jsonb_array_elements(${column}) with ordinality as t(item, ord)
  )`;
}

/** Aggregates rule box text from one localization record. */
const rulesTextSql = sql`(
  select string_agg(coalesce(item->>'text', ''), ${newline} order by ord)
  from jsonb_array_elements(${CardLocalization.rules}) with ordinality as t(item, ord)
)`;

/** Aggregates every searchable wording body from one localization record. */
const allCardTextSql = sql<string | null>`nullif(concat_ws(
  ${newline},
  nullif(array_to_string(${CardLocalization.effect}, ${newline}), ''),
  nullif(${moveTextSql(sql`${CardLocalization.abilities}`)}, ''),
  nullif(${moveTextSql(sql`${CardLocalization.attacks}`)}, ''),
  nullif(${rulesTextSql}, '')
), '')`;

/** Builds the card joined to each active localization record for search matching. */
export function cardSearchViewRows(database: ReturnType<typeof createDb>) {
  return database
    .select({
      cardId:  Card.cardId,
      ambit:   Card.ambit,
      kind:    Card.kind,
      subtype: Card.subtype,
      markers: Card.markers,
      stage:   Card.stage,
      level:   Card.level,
      hp:      Card.hp,
      types:   Card.types,
      retreat: Card.retreat,

      locale:       CardLocalization.locale,
      name:         CardLocalization.name,
      rubyName:     CardLocalization.rubyName,
      evolvesFrom:  CardLocalization.evolvesFrom,
      text:         allCardTextSql.as('text'),
      attackNames:  moveNamesSql(sql`${CardLocalization.attacks}`).as('attack_names'),
      abilityNames: moveNamesSql(sql`${CardLocalization.abilities}`).as('ability_names'),
      rules:        rulesTextSql.as('rules'),
    })
    .from(Card)
    .leftJoin(
      CardLocalization,
      and(
        eq(CardLocalization.cardId, Card.cardId),
        isNull(CardLocalization.deletedAt),
      ),
    )
    .where(isNull(Card.deletedAt));
}
