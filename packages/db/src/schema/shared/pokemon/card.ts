import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import type { Ability, Attack, Modifier, MoveLocalization, RuleText } from '#model/pokemon/schema/card';
import * as basicModel from '#model/pokemon/schema/basic';
import * as cardModel from '#model/pokemon/schema/card';

import { ambit } from '../ambit';
import { schema } from './schema';

export const locale = schema.enum('locale', basicModel.locale.enum);
export const cardKind = schema.enum('card_kind', cardModel.kind.enum);

/** Exportable Pokémon card facts shared across every printing and language. */
export const Card = schema.table('cards', {
  cardId:  text('card_id').primaryKey(),
  ambit:   ambit('ambit').notNull().default('full'),
  kind:    cardKind('kind').notNull(),
  subtype: text('subtype'),
  markers: text('markers').array().notNull().default([]),

  stage: text('stage'),
  level: integer('level'),
  hp:    integer('hp'),
  types: text('types').array().notNull().default([]),

  abilities:  jsonb('abilities').$type<Ability[]>().notNull().default([]),
  attacks:    jsonb('attacks').$type<Attack[]>().notNull().default([]),
  weakness:   jsonb('weakness').$type<Modifier[]>().notNull().default([]),
  resistance: jsonb('resistance').$type<Modifier[]>().notNull().default([]),
  retreat:    integer('retreat'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  index('cards_kind_idx').on(table.kind),
  index('cards_deleted_at_idx').on(table.deletedAt),
  check('cards_hp_nonnegative_chk', sql`${table.hp} is null or ${table.hp} >= 0`),
  check('cards_retreat_nonnegative_chk', sql`${table.retreat} is null or ${table.retreat} >= 0`),
]);

/** Standard wording of one card in one language. */
export const CardLocalization = schema.table('card_localizations', {
  cardId: text('card_id')
    .notNull()
    .references(() => Card.cardId, { onDelete: 'cascade' }),
  locale: locale('locale').notNull(),

  name:        text('name').notNull(),
  rubyName:    text('ruby_name'),
  evolvesFrom: text('evolves_from'),

  abilities: jsonb('abilities').$type<MoveLocalization[]>().notNull().default([]),
  attacks:   jsonb('attacks').$type<MoveLocalization[]>().notNull().default([]),
  effect:    text('effect').array().notNull().default([]),
  rules:     jsonb('rules').$type<RuleText[]>().notNull().default([]),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale] }),
  index('card_localizations_locale_name_idx').on(table.locale, table.name),
  index('card_localizations_deleted_at_idx').on(table.deletedAt),
]);
