import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

import { locale } from './card';
import { schema } from './schema';

/** Pokédex facts shared across every print of a species. */
export const Species = schema.table('species', {
  dex:        integer('dex').primaryKey(),
  name:       text('name').notNull(),
  generation: integer('generation').notNull(),
  category:   text('category').notNull(),
  family:     text('family').notNull(),
  types:      text('types').array().notNull().default([]),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  index('species_deleted_at_idx').on(table.deletedAt),
  check('species_dex_positive_chk', sql`${table.dex} >= 1`),
  check('species_generation_positive_chk', sql`${table.generation} >= 1`),
]);

/** One named form of a Pokédex species. */
export const SpeciesForm = schema.table('species_forms', {
  dex: integer('dex')
    .notNull()
    .references(() => Species.dex, { onDelete: 'cascade' }),
  id:         text('id').notNull(),
  name:       text('name').notNull(),
  category:   text('category'),
  generation: integer('generation').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.dex, table.id] }),
  index('species_forms_deleted_at_idx').on(table.deletedAt),
  check('species_forms_generation_positive_chk', sql`${table.generation} >= 1`),
]);

/** A localized Pokédex name. */
export const SpeciesLocalization = schema.table('species_localizations', {
  dex: integer('dex')
    .notNull()
    .references(() => Species.dex, { onDelete: 'cascade' }),
  locale: locale('locale').notNull(),
  name:   text('name').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.dex, table.locale] }),
  index('species_localizations_deleted_at_idx').on(table.deletedAt),
]);
