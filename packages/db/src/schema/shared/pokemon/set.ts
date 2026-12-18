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

import type { Booster as BoosterModel } from '#model/pokemon/schema/set';

import { locale } from './card';
import { schema } from './schema';

/** Exportable Pokémon set facts shared by its localized names. */
export const Set = schema.table('sets', {
  setId: text('set_id').primaryKey(),
  code:  text('code'),
  type:  text('type').notNull(),
  name:  text('name').notNull(),

  printedSize: integer('printed_size'),
  releaseDate: text('release_date'),

  langs:    locale('langs').array().notNull().default([]),
  boosters: jsonb('boosters').$type<BoosterModel[] | null>(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  index('sets_deleted_at_idx').on(table.deletedAt),
  check('sets_printed_size_nonnegative_chk', sql`${table.printedSize} is null or ${table.printedSize} >= 0`),
]);

/** Name of one set in one language. */
export const SetLocalization = schema.table('set_localizations', {
  setId: text('set_id')
    .notNull()
    .references(() => Set.setId, { onDelete: 'cascade' }),
  lang: locale('lang').notNull(),
  name: text('name').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.setId, table.lang] }),
  index('set_localizations_deleted_at_idx').on(table.deletedAt),
]);
