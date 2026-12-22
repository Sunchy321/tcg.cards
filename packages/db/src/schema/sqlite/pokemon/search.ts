import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

import type { Locale } from '#model/pokemon/schema/basic';

/** Exportable Pokémon search-domain projection ({pokemon}); it contains no user state. */
export const SearchMeta = sqliteTable('pokemon_search_meta', {
  key:   text('key').notNull(),
  value: text('value').notNull(),
}, table => [
  primaryKey({ columns: [table.key] }),
]);

/** Stores card-level Pokémon search facts. */
export const SearchCard = sqliteTable('pokemon_search_cards', {
  cardId:  text('card_id').primaryKey(),
  ambit:   text('ambit').notNull(),
  kind:    text('kind').notNull(),
  subtype: text('subtype'),
  stage:   text('stage'),
  level:   integer('level'),
  hp:      integer('hp'),
  retreat: integer('retreat'),

  /** Braced retreat cost expression; NULL means no retreat, `{0}` means free retreat. */
  retreatCost: text('retreat_cost'),
}, table => [
  index('pokemon_search_cards_kind_idx').on(table.kind),
  index('pokemon_search_cards_hp_idx').on(table.hp),
  check('pokemon_search_cards_hp_nonnegative_chk', sql`${table.hp} is null or ${table.hp} >= 0`),
  check('pokemon_search_cards_retreat_nonnegative_chk', sql`${table.retreat} is null or ${table.retreat} >= 0`),
]);

/** Stores multi-valued card facts (types, markers, print languages) in stable order. */
export const SearchCardValue = sqliteTable('pokemon_search_card_values', {
  cardId:   text('card_id').notNull(),
  field:    text('field').$type<'type' | 'marker' | 'print-lang'>().notNull(),
  position: integer('position').notNull(),
  value:    text('value').notNull(),
}, table => [
  primaryKey({ columns: [table.cardId, table.field, table.position] }),
  index('pokemon_search_card_values_lookup_idx').on(table.field, table.value),
  check('pokemon_search_card_values_field_chk', sql`${table.field} in ('type', 'marker', 'print-lang')`),
  check('pokemon_search_card_values_position_nonnegative_chk', sql`${table.position} >= 0`),
  foreignKey({
    columns:        [table.cardId],
    foreignColumns: [SearchCard.cardId],
  }),
]);

/** Stores normalized attack costs and damages in card attack order. */
export const SearchCardAttack = sqliteTable('pokemon_search_card_attacks', {
  cardId:   text('card_id').notNull(),
  position: integer('position').notNull(),

  cost:           text('cost').notNull(),
  damage:         text('damage'),
  damageValue:    integer('damage_value'),
  damageModifier: text('damage_modifier'),
}, table => [
  primaryKey({ columns: [table.cardId, table.position] }),
  index('pokemon_search_card_attacks_card_idx').on(table.cardId),
  check('pokemon_search_card_attacks_position_nonnegative_chk', sql`${table.position} >= 0`),
  check('pokemon_search_card_attacks_cost_nonempty_chk', sql`length(${table.cost}) > 0`),
  check(
    'pokemon_search_card_attacks_damage_value_nonnegative_chk',
    sql`${table.damageValue} is null or ${table.damageValue} >= 0`,
  ),
  foreignKey({
    columns:        [table.cardId],
    foreignColumns: [SearchCard.cardId],
  }),
]);

/** Stores structured weakness and resistance entries with normalized modifiers. */
export const SearchCardModifier = sqliteTable('pokemon_search_card_modifiers', {
  cardId:   text('card_id').notNull(),
  kind:     text('kind').$type<'weakness' | 'resistance'>().notNull(),
  position: integer('position').notNull(),

  type:        text('type').notNull(),
  valueKind:   text('value_kind'),
  valueText:   text('value_text'),
  valueAmount: integer('value_amount'),
}, table => [
  primaryKey({ columns: [table.cardId, table.kind, table.position] }),
  index('pokemon_search_card_modifiers_card_idx').on(table.cardId, table.kind),
  check('pokemon_search_card_modifiers_kind_chk', sql`${table.kind} in ('weakness', 'resistance')`),
  check('pokemon_search_card_modifiers_position_nonnegative_chk', sql`${table.position} >= 0`),
  check('pokemon_search_card_modifiers_type_nonempty_chk', sql`length(${table.type}) > 0`),
  check(
    'pokemon_search_card_modifiers_value_shape_chk',
    sql`(${table.valueKind} is null and ${table.valueAmount} is null)
      or (${table.valueKind} in ('×', '+', '-') and ${table.valueAmount} is not null and ${table.valueAmount} >= 0)`,
  ),
  foreignKey({
    columns:        [table.cardId],
    foreignColumns: [SearchCard.cardId],
  }),
]);

/** Stores each language's localized name and related wording. */
export const SearchCardLocalization = sqliteTable('pokemon_search_card_localizations', {
  cardId: text('card_id').notNull(),
  locale: text('locale').$type<Locale>().notNull(),

  name:        text('name').notNull(),
  rubyName:    text('ruby_name'),
  evolvesFrom: text('evolves_from'),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale] }),
  index('pokemon_search_card_localizations_locale_name_idx').on(table.locale, table.name),
]);

/** Stores localized attack and ability names and wording in card order. */
export const SearchCardLocalizationMove = sqliteTable('pokemon_search_card_localization_moves', {
  cardId:   text('card_id').notNull(),
  locale:   text('locale').$type<Locale>().notNull(),
  kind:     text('kind').$type<'attack' | 'ability'>().notNull(),
  position: integer('position').notNull(),

  name: text('name').notNull(),
  text: text('text'),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.kind, table.position] }),
  index('pokemon_search_card_localization_moves_card_idx').on(table.cardId, table.locale),
  check('pokemon_search_card_localization_moves_kind_chk', sql`${table.kind} in ('attack', 'ability')`),
  check('pokemon_search_card_localization_moves_position_nonnegative_chk', sql`${table.position} >= 0`),
  foreignKey({
    columns:        [table.cardId, table.locale],
    foreignColumns: [SearchCardLocalization.cardId, SearchCardLocalization.locale],
  }),
]);

/** Stores localized effect lines and rule boxes. */
export const SearchCardLocalizationText = sqliteTable('pokemon_search_card_localization_texts', {
  cardId:   text('card_id').notNull(),
  locale:   text('locale').$type<Locale>().notNull(),
  kind:     text('kind').$type<'effect' | 'rule'>().notNull(),
  position: integer('position').notNull(),

  label: text('label'),
  text:  text('text').notNull(),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.kind, table.position] }),
  index('pokemon_search_card_localization_texts_card_idx').on(table.cardId, table.locale),
  check('pokemon_search_card_localization_texts_kind_chk', sql`${table.kind} in ('effect', 'rule')`),
  check('pokemon_search_card_localization_texts_position_nonnegative_chk', sql`${table.position} >= 0`),
  foreignKey({
    columns:        [table.cardId, table.locale],
    foreignColumns: [SearchCardLocalization.cardId, SearchCardLocalization.locale],
  }),
]);

/** Stores the display candidate selected for each request locale. */
export const SearchCardCandidate = sqliteTable('pokemon_search_card_candidates', {
  cardId:        text('card_id').notNull(),
  requestLocale: text('request_locale').$type<Locale>().notNull(),

  set:            text('set').notNull(),
  setCode:        text('set_code'),
  setName:        text('set_name'),
  number:         text('number').notNull(),
  lang:           text('lang').$type<Locale>().notNull(),
  rarity:         text('rarity'),
  regulationMark: text('regulation_mark'),
  stamp:          text('stamp'),
  edition:        text('edition'),
  releaseDate:    text('release_date'),
  pieceFormat:    text('piece_format'),

  imageKey:    text('image_key'),
  imageWidth:  integer('image_width'),
  imageHeight: integer('image_height'),
}, table => [
  primaryKey({ columns: [table.cardId, table.requestLocale] }),
  index('pokemon_search_card_candidates_locale_idx').on(table.requestLocale),
  check('pokemon_search_card_candidates_number_nonempty_chk', sql`length(${table.number}) > 0`),
  check(
    'pokemon_search_card_candidates_image_shape_chk',
    sql`(${table.imageKey} is null and ${table.imageWidth} is null and ${table.imageHeight} is null)
      or (${table.imageKey} is not null
        and length(${table.imageKey}) > 0
        and ${table.imageWidth} is not null
        and ${table.imageWidth} > 0
        and ${table.imageHeight} is not null
        and ${table.imageHeight} > 0)`,
  ),
  foreignKey({
    columns:        [table.cardId],
    foreignColumns: [SearchCard.cardId],
  }),
]);

/** Stores each searchable text body independently of other fields and locales. */
export const SearchTextRow = sqliteTable('pokemon_search_text_rows', {
  textId:   integer('text_id').primaryKey(),
  cardId:   text('card_id').notNull(),
  locale:   text('locale').$type<Locale>().notNull(),
  kind:     text('kind').$type<'name' | 'ruby' | 'evolves-from' | 'text' | 'attack' | 'ability' | 'rule'>().notNull(),
  position: integer('position').notNull().default(0),
  body:     text('body').notNull(),
}, table => [
  index('pokemon_search_text_rows_card_idx').on(table.cardId, table.locale),
  index('pokemon_search_text_rows_kind_idx').on(table.kind),
  check(
    'pokemon_search_text_rows_kind_chk',
    sql`${table.kind} in ('name', 'ruby', 'evolves-from', 'text', 'attack', 'ability', 'rule')`,
  ),
  check('pokemon_search_text_rows_position_nonnegative_chk', sql`${table.position} >= 0`),
  foreignKey({
    columns:        [table.cardId, table.locale],
    foreignColumns: [SearchCardLocalization.cardId, SearchCardLocalization.locale],
  }),
]);

/** One row per distinct braced Pokémon cost expression, mirroring the PG comparison columns. */
export const SearchCost = sqliteTable('pokemon_search_costs', {
  cost: text('cost').notNull(),

  g: integer('g').notNull(),
  r: integer('r').notNull(),
  w: integer('w').notNull(),
  l: integer('l').notNull(),
  p: integer('p').notNull(),
  f: integer('f').notNull(),
  d: integer('d').notNull(),
  m: integer('m').notNull(),
  y: integer('y').notNull(),
  n: integer('n').notNull(),
  c: integer('c').notNull(),
}, table => [
  primaryKey({ columns: [table.cost] }),
  check(
    'pokemon_search_costs_counts_nonnegative_chk',
    sql`${table.g} >= 0 and ${table.r} >= 0 and ${table.w} >= 0 and ${table.l} >= 0
      and ${table.p} >= 0 and ${table.f} >= 0 and ${table.d} >= 0 and ${table.m} >= 0
      and ${table.y} >= 0 and ${table.n} >= 0 and ${table.c} >= 0`,
  ),
]);

/** Stores each unknown symbol of one cost with its repetition count. */
export const SearchCostSpecial = sqliteTable('pokemon_search_cost_specials', {
  cost:   text('cost').notNull(),
  symbol: text('symbol').notNull(),
  count:  integer('count').notNull(),
}, table => [
  primaryKey({ columns: [table.cost, table.symbol] }),
  check('pokemon_search_cost_specials_count_positive_chk', sql`${table.count} > 0`),
  foreignKey({
    columns:        [table.cost],
    foreignColumns: [SearchCost.cost],
  }),
]);
