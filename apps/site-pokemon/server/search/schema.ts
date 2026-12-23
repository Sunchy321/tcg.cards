import { and, eq, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';

import type { createDb } from '@tcg-cards/db';
import { Card, CardLocalization, Print, locale as localeColumn } from '#schema/remote/pokemon';

import { attackCostTokensSql, attackDamageModifierSql, attackDamageValueSql } from './cost';

/**
 * Shape used to compile shared search queries against one card, localization
 * and attack row. It is an inline subquery alias, not a database table or view.
 */
export const CardSearchView = pgTable('card_search_view', {
  cardId:     text('card_id').notNull(),
  ambit:      text('ambit').notNull(),
  kind:       text('kind').notNull(),
  subtype:    text('subtype'),
  markers:    text('markers').array().notNull(),
  stage:      text('stage'),
  level:      integer('level'),
  hp:         integer('hp'),
  types:      text('types').array().notNull(),
  weakness:   jsonb('weakness'),
  resistance: jsonb('resistance'),
  retreat:    integer('retreat'),

  locale:       localeColumn('locale'),
  name:         text('name'),
  rubyName:     text('ruby_name'),
  evolvesFrom:  text('evolves_from'),
  text:         text('text'),
  abilityNames: text('ability_names'),
  rules:        text('rules'),

  attackPosition:       integer('attack_position'),
  attackName:           text('attack_name'),
  attackCost:           text('attack_cost').array(),
  attackDamage:         text('attack_damage'),
  attackDamageValue:    integer('attack_damage_value'),
  attackDamageModifier: text('attack_damage_modifier'),
  allAttackNames:       text('all_attack_names'),
  cardAttacks:          jsonb('card_attacks'),

  printSet:            text('print_set'),
  printNumber:         text('print_number'),
  printLang:           localeColumn('print_lang'),
  printReleaseDate:    text('print_release_date'),
  printRarity:         text('print_rarity'),
  printRegulationMark: text('print_regulation_mark'),
  printStamp:          text('print_stamp'),
  printEdition:        text('print_edition'),
  printArtists:        text('print_artists').array(),
  printPieceFormat:    text('print_piece_format'),
  printSpecies:        jsonb('print_species'),

  displaySet:         text('display_set'),
  displayNumber:      text('display_number'),
  displayReleaseDate: text('display_release_date'),
  displayLang:        localeColumn('display_lang'),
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

/** Builds the card joined to each active localization and attack row for search matching. */
export function cardSearchViewRows(database: ReturnType<typeof createDb>) {
  return database
    .select({
      cardId:     Card.cardId,
      ambit:      Card.ambit,
      kind:       Card.kind,
      subtype:    Card.subtype,
      markers:    Card.markers,
      stage:      Card.stage,
      level:      Card.level,
      hp:         Card.hp,
      types:      Card.types,
      weakness:   Card.weakness,
      resistance: Card.resistance,
      retreat:    Card.retreat,

      locale:       CardLocalization.locale,
      name:         CardLocalization.name,
      rubyName:     CardLocalization.rubyName,
      evolvesFrom:  CardLocalization.evolvesFrom,
      text:         allCardTextSql.as('text'),
      abilityNames: moveNamesSql(sql`${CardLocalization.abilities}`).as('ability_names'),
      rules:        rulesTextSql.as('rules'),

      attackPosition: sql<number | null>`card_attack.ord::int`.as('attack_position'),
      attackName:     sql<string | null>`(
        select loc_attack.item->>'name'
        from jsonb_array_elements(${CardLocalization.attacks}) with ordinality as loc_attack(item, ord)
        where loc_attack.ord = card_attack.ord
        limit 1
      )`.as('attack_name'),
      attackCost:           attackCostTokensSql(sql`card_attack.item`).as('attack_cost'),
      attackDamage:         sql<string | null>`card_attack.item->>'damage'`.as('attack_damage'),
      attackDamageValue:    attackDamageValueSql(sql`card_attack.item->>'damage'`).as('attack_damage_value'),
      attackDamageModifier: attackDamageModifierSql(sql`card_attack.item->>'damage'`).as('attack_damage_modifier'),
      allAttackNames:       sql<string>`COALESCE((
        select string_agg(loc_attack.item->>'name', ${newline})
        from ${CardLocalization} as all_card_localizations
        cross join lateral jsonb_array_elements(all_card_localizations.attacks) as loc_attack(item)
        where all_card_localizations.card_id = ${Card.cardId}
          and all_card_localizations.deleted_at is null
      ), '')`.as('all_attack_names'),
      cardAttacks: sql`${Card.attacks}`.as('card_attacks'),

      printSet:            sql<string | null>`${Print.set}`.as('print_set'),
      printNumber:         sql<string | null>`${Print.number}`.as('print_number'),
      printLang:           sql<string | null>`${Print.lang}`.as('print_lang'),
      printReleaseDate:    sql<string | null>`${Print.releaseDate}`.as('print_release_date'),
      printRarity:         sql<string | null>`${Print.rarity}`.as('print_rarity'),
      printRegulationMark: sql<string | null>`${Print.regulationMark}`.as('print_regulation_mark'),
      printStamp:          sql<string | null>`${Print.stamp}`.as('print_stamp'),
      printEdition:        sql<string | null>`${Print.edition}`.as('print_edition'),
      printArtists:        sql<string[] | null>`${Print.artists}`.as('print_artists'),
      printPieceFormat:    sql<string | null>`${Print.pieceFormat}`.as('print_piece_format'),
      printSpecies:        sql`${Print.species}`.as('print_species'),
    })
    .from(Card)
    .leftJoin(
      CardLocalization,
      and(
        eq(CardLocalization.cardId, Card.cardId),
        isNull(CardLocalization.deletedAt),
      ),
    )
    .leftJoinLateral(
      sql`jsonb_array_elements(${Card.attacks}) with ordinality as card_attack(item, ord)`,
      sql`true`,
    )
    .leftJoin(
      Print,
      and(
        eq(Print.cardId, Card.cardId),
        isNull(Print.deletedAt),
      ),
    )
    .where(isNull(Card.deletedAt));
}
