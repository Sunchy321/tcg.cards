import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  smallint,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import { ambit } from '../ambit';
import { cardKind, locale } from './card';
import { pieceFormat } from './print';
import { schema } from './schema';

/** Energy symbols that own a dedicated count column in the Pokémon cost dictionary. */
export const searchCostFixedSymbols = ['G', 'R', 'W', 'L', 'P', 'F', 'D', 'M', 'Y', 'N', 'C'] as const;

/** Card-level facts projected from the shared Pokémon domain facts for accelerated search. */
export const SearchCard = schema.table('search_cards', {
  cardId:  text('card_id').primaryKey(),
  ambit:   ambit('ambit').notNull(),
  kind:    cardKind('kind').notNull(),
  subtype: text('subtype'),
  markers: text('markers').array().notNull().default([]),
  stage:   text('stage'),
  level:   integer('level'),
  hp:      integer('hp'),
  types:   text('types').array().notNull().default([]),
  retreat: integer('retreat'),

  /** Braced retreat cost expression; NULL means no retreat, `{0}` means free retreat. */
  retreatCost: text('retreat_cost'),

  /** Every language that has at least one Print of this Card. */
  printLangs: locale('print_langs').array().notNull().default([]),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  index('search_cards_kind_idx').on(table.kind),
  index('search_cards_hp_idx').on(table.hp),
  index('search_cards_retreat_idx').on(table.retreat),
  index('search_cards_deleted_at_idx').on(table.deletedAt),
  check('search_cards_hp_nonnegative_chk', sql`${table.hp} is null or ${table.hp} >= 0`),
  check('search_cards_retreat_nonnegative_chk', sql`${table.retreat} is null or ${table.retreat} >= 0`),
  check(
    'search_cards_print_langs_default_chk',
    sql`array_position(${table.printLangs}, null) is null`,
  ),
]);

/** Normalized attack cost and damage facts kept in Card attack order. */
export const SearchCardAttack = schema.table('search_card_attacks', {
  cardId:   text('card_id').notNull(),
  position: integer('position').notNull(),

  /** Braced normalized cost expression; free attacks use `{0}`. */
  cost:           text('cost').notNull(),
  /** Original printed damage expression. */
  damage:         text('damage'),
  /** Numeric part of the damage expression (`30×` stores 30). */
  damageValue:    integer('damage_value'),
  /** Canonical printed modifier (`+`, `×`, `-`). */
  damageModifier: text('damage_modifier'),
}, table => [
  primaryKey({ columns: [table.cardId, table.position] }),
  index('search_card_attacks_card_idx').on(table.cardId),
  check('search_card_attacks_position_nonnegative_chk', sql`${table.position} >= 0`),
  check('search_card_attacks_cost_nonempty_chk', sql`length(${table.cost}) > 0`),
  check(
    'search_card_attacks_damage_value_nonnegative_chk',
    sql`${table.damageValue} is null or ${table.damageValue} >= 0`,
  ),
]);

/** Structured weakness and resistance entries with normalized modifier dimensions. */
export const SearchCardModifier = schema.table('search_card_modifiers', {
  cardId:   text('card_id').notNull(),
  kind:     text('kind').$type<'weakness' | 'resistance'>().notNull(),
  position: integer('position').notNull(),

  /** Canonical energy letter when recognized, otherwise the normalized source value. */
  type:        text('type').notNull(),
  /** Canonical modifier kind (`×`, `+`, `-`), or NULL when the source value is unparsed. */
  valueKind:   text('value_kind'),
  /** Normalized printed modifier text such as `×2`, `+20`, `-30`. */
  valueText:   text('value_text'),
  /** Numeric magnitude used by comparison queries (`×2` stores 2, `-30` stores 30). */
  valueAmount: integer('value_amount'),
}, table => [
  primaryKey({ columns: [table.cardId, table.kind, table.position] }),
  index('search_card_modifiers_card_idx').on(table.cardId, table.kind),
  check('search_card_modifiers_kind_chk', sql`${table.kind} in ('weakness', 'resistance')`),
  check('search_card_modifiers_position_nonnegative_chk', sql`${table.position} >= 0`),
  check('search_card_modifiers_type_nonempty_chk', sql`length(${table.type}) > 0`),
  check(
    'search_card_modifiers_value_shape_chk',
    sql`(${table.valueKind} is null and ${table.valueAmount} is null)
      or (${table.valueKind} in ('×', '+', '-') and ${table.valueAmount} is not null and ${table.valueAmount} >= 0)`,
  ),
]);

/** One localization row per Card and locale, preserving same-record conditions. */
export const SearchCardLocalization = schema.table('search_card_localizations', {
  cardId: text('card_id').notNull(),
  locale: locale('locale').notNull(),

  name:        text('name').notNull(),
  rubyName:    text('ruby_name'),
  evolvesFrom: text('evolves_from'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale] }),
  index('search_card_localizations_locale_name_idx').on(table.locale, table.name),
  index('search_card_localizations_deleted_at_idx').on(table.deletedAt),
]);

/** Localized attack and ability names and wording in card order. */
export const SearchCardLocalizationMove = schema.table('search_card_localization_moves', {
  cardId:   text('card_id').notNull(),
  locale:   locale('locale').notNull(),
  kind:     text('kind').$type<'attack' | 'ability'>().notNull(),
  position: integer('position').notNull(),

  name: text('name').notNull(),
  text: text('text'),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.kind, table.position] }),
  index('search_card_localization_moves_card_idx').on(table.cardId, table.locale),
  check('search_card_localization_moves_kind_chk', sql`${table.kind} in ('attack', 'ability')`),
  check('search_card_localization_moves_position_nonnegative_chk', sql`${table.position} >= 0`),
]);

/** Localized effect lines and rule boxes for one card localization. */
export const SearchCardLocalizationText = schema.table('search_card_localization_texts', {
  cardId:   text('card_id').notNull(),
  locale:   locale('locale').notNull(),
  kind:     text('kind').$type<'effect' | 'rule'>().notNull(),
  position: integer('position').notNull(),

  label: text('label'),
  text:  text('text').notNull(),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.kind, table.position] }),
  index('search_card_localization_texts_card_idx').on(table.cardId, table.locale),
  check('search_card_localization_texts_kind_chk', sql`${table.kind} in ('effect', 'rule')`),
  check('search_card_localization_texts_position_nonnegative_chk', sql`${table.position} >= 0`),
]);

/** Display candidate selected for each request locale, including list image resources. */
export const SearchCardCandidatePrint = schema.table('search_card_candidate_prints', {
  cardId:        text('card_id').notNull(),
  requestLocale: locale('request_locale').notNull(),

  set:            text('set').notNull(),
  setCode:        text('set_code'),
  setName:        text('set_name'),
  number:         text('number').notNull(),
  lang:           locale('lang').notNull(),
  rarity:         text('rarity'),
  regulationMark: text('regulation_mark'),
  stamp:          text('stamp'),
  edition:        text('edition'),
  releaseDate:    text('release_date'),
  pieceFormat:    pieceFormat('piece_format'),

  imageKey:    text('image_key'),
  imageWidth:  integer('image_width'),
  imageHeight: integer('image_height'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.requestLocale] }),
  index('search_card_candidate_prints_locale_idx').on(table.requestLocale),
  index('search_card_candidate_prints_deleted_at_idx').on(table.deletedAt),
  check('search_card_candidate_prints_number_nonempty_chk', sql`length(${table.number}) > 0`),
  check(
    'search_card_candidate_prints_image_shape_chk',
    sql`(${table.imageKey} is null and ${table.imageWidth} is null and ${table.imageHeight} is null)
      or (${table.imageKey} is not null
        and length(${table.imageKey}) > 0
        and ${table.imageWidth} is not null
        and ${table.imageWidth} > 0
        and ${table.imageHeight} is not null
        and ${table.imageHeight} > 0)`,
  ),
]);

/**
 * One row per distinct braced Pokémon cost expression. Fixed energy symbols
 * have dedicated count columns, unknown symbols stay in `specials`, and the
 * original token order is retained in `tokens`.
 */
export const SearchCost = schema.table('search_costs', {
  cost:   text('cost').notNull(),
  tokens: text('tokens').array().notNull(),

  g: smallint('g').notNull(),
  r: smallint('r').notNull(),
  w: smallint('w').notNull(),
  l: smallint('l').notNull(),
  p: smallint('p').notNull(),
  f: smallint('f').notNull(),
  d: smallint('d').notNull(),
  m: smallint('m').notNull(),
  y: smallint('y').notNull(),
  n: smallint('n').notNull(),
  c: smallint('c').notNull(),

  specials: text('specials').array().notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cost] }),
  check(
    'search_costs_counts_nonnegative_chk',
    sql`${table.g} >= 0 and ${table.r} >= 0 and ${table.w} >= 0 and ${table.l} >= 0
      and ${table.p} >= 0 and ${table.f} >= 0 and ${table.d} >= 0 and ${table.m} >= 0
      and ${table.y} >= 0 and ${table.n} >= 0 and ${table.c} >= 0`,
  ),
]);
