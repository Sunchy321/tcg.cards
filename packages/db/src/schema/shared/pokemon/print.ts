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

import type { CardImageResources, PrintedText, PrintReference, PrintSpecies } from '#model/pokemon/schema/print';

import { Card, locale } from './card';
import { schema } from './schema';

export const pieceFormat = schema.enum('piece_format', ['legend', 'v_union']);

/** One language printing of a card, including its printed wording and available finishes. */
export const Print = schema.table('prints', {
  cardId: text('card_id')
    .notNull()
    .references(() => Card.cardId, { onDelete: 'cascade' }),
  set:    text('set').notNull(),
  number: text('number').notNull(),
  lang:   locale('lang').notNull(),

  releaseDate: text('release_date'),
  rarity:      text('rarity'),

  regulationMark: text('regulation_mark'),
  stamp:          text('stamp'),
  edition:        text('edition'),
  editionMark:    text('edition_mark'),
  material:       text('material'),
  errorState:     text('error_state'),
  serialCode:     text('serial_code'),
  printRun:       text('print_run'),
  eReaderStrip:   text('e_reader_strip'),
  artists:        text('artists').array().notNull().default([]),
  illustrationId: text('illustration_id'),

  species:      jsonb('species').$type<PrintSpecies[]>().notNull().default([]),
  printedText:  jsonb('printed_text').$type<PrintedText | null>(),
  counterparts: jsonb('counterparts').$type<PrintReference[]>().notNull().default([]),

  finishes:       text('finishes').array().notNull().default([]),
  image:          text('image'),
  finishImages:   jsonb('finish_images').$type<Record<string, string>>().notNull().default({}),
  imageResources: jsonb('image_resources')
    .$type<CardImageResources>()
    .notNull()
    .default(sql`'{"defaultKey":null,"finishKeys":{},"defaultDimensions":null,"finishDimensions":{}}'::jsonb`),

  pieceGroupId:  text('piece_group_id'),
  pieceFormat:   pieceFormat('piece_format'),
  piecePosition: integer('piece_position'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.set, table.number, table.lang] }),
  index('prints_card_id_idx').on(table.cardId),
  index('prints_set_idx').on(table.set),
  index('prints_deleted_at_idx').on(table.deletedAt),
  index('prints_piece_group_idx').on(table.pieceGroupId),
  check('prints_number_nonempty_chk', sql`length(${table.number}) > 0`),
  check(
    'prints_piece_shape_chk',
    sql`(
      (${table.pieceGroupId} is null and ${table.pieceFormat} is null and ${table.piecePosition} is null)
      or (${table.pieceGroupId} is not null
        and length(${table.pieceGroupId}) > 0
        and ${table.pieceFormat} is not null
        and ${table.piecePosition} is not null
        and ${table.piecePosition} >= 1)
    )`,
  ),
]);
