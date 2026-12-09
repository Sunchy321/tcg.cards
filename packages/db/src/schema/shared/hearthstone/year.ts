import { date, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';

import type { Year as HearthstoneYear } from '@tcg-cards/model/hearthstone/schema/year';

import { schema } from './schema';

/** Stores the exportable dates, names, and display colors of Hearthstone's years. */
export const Year = schema.table('years', {
  id:     text('id').primaryKey(),
  year:   integer('year'),
  start:  date('start', { mode: 'string' }),
  names:  jsonb('names').$type<HearthstoneYear['names']>().notNull(),
  colors: jsonb('colors').$type<HearthstoneYear['colors']>().notNull(),
}, table => [
  unique('hearthstone_years_start_unique').on(table.start).nullsNotDistinct(),
]);
