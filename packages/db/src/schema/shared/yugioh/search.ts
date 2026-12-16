import { bigint, integer, jsonb, primaryKey, text, timestamp, varchar } from 'drizzle-orm/pg-core';

import { ambit } from '../ambit';
import { schema } from './schema';

/** Card-level facts projected for accelerated Yu-Gi-Oh! search. */
export const SearchCard = schema.table('search_cards', {
  cardId:   text('card_id').primaryKey(),
  cid:      bigint('cid', { mode: 'number' }),
  password: varchar('password', { length: 8 }),

  ambit:     ambit('ambit').notNull(),
  typeMain:  text('type_main').array().notNull(),
  typeSub:   text('type_sub').array().notNull(),
  attribute: bigint('attribute', { mode: 'number' }),
  race:      bigint('race', { mode: 'number' }),

  /** Decoded monster stats; packed source bytes are split into searchable columns. */
  level:      integer('level'),
  rank:       integer('rank'),
  link:       integer('link'),
  scaleLeft:  integer('scale_left'),
  scaleRight: integer('scale_right'),
  linkArrows: integer('link_arrows').notNull().default(0),

  /** Negative values are printed unknown (`?`); NULL means the stat does not apply. */
  attack:  integer('attack'),
  defense: integer('defense'),

  legalities: jsonb('legalities').$type<string | Record<string, string>>().notNull(),

  primaryImageR2Key:  text('primary_image_r2_key'),
  primaryImageSha256: varchar('primary_image_sha256', { length: 64 }),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

/** Per-source localization rows projected for accelerated Yu-Gi-Oh! search. */
export const SearchCardLocalization = schema.table('search_card_localizations', {
  cardId: text('card_id').notNull(),
  locale: text('locale').notNull(),
  source: text('source').notNull().default(''),

  name:         text('name'),
  rubyName:     text('ruby_name'),
  typeline:     text('typeline'),
  text:         text('text'),
  pendulumText: text('pendulum_text'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.source] }),
]);
