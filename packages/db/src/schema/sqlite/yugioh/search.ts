import { foreignKey, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { YugiohLocale } from '@tcg-cards/model/user-config';

/** Stores version metadata for an exportable Yu-Gi-Oh! domain search snapshot ({yugioh}). */
export const SearchMeta = sqliteTable(
  'yugioh_search_meta',
  {
    key:   text('key').notNull(),
    value: text('value').notNull(),
  },
  table => [primaryKey({ columns: [table.key] })],
);

/** Stores card-level search fields projected from the shared Yu-Gi-Oh! card facts. */
export const SearchCard = sqliteTable('yugioh_search_cards', {
  cardId:      text('card_id').primaryKey(),
  cid:         integer('cid'),
  password:    text('password'),
  ambit:       text('ambit').notNull(),
  attribute:   integer('attribute'),
  race:        integer('race'),
  level:       integer('level'),
  rank:        integer('rank'),
  link:        integer('link'),
  scaleLeft:   integer('scale_left'),
  scaleRight:  integer('scale_right'),
  linkArrows:  integer('link_arrows').notNull().default(0),
  attack:      integer('attack'),
  defense:     integer('defense'),
  imageKey:    text('image_key'),
  imageSha256: text('image_sha256'),
});

/** Preserves array order and duplicates for card type tokens as relation rows. */
export const SearchCardValue = sqliteTable(
  'yugioh_search_card_values',
  {
    cardId: text('card_id')
      .notNull()
      .references(() => SearchCard.cardId),
    field:    text('field').$type<'typeMain' | 'typeSub'>().notNull(),
    position: integer('position').notNull(),
    value:    text('value').notNull(),
  },
  table => [primaryKey({ columns: [table.cardId, table.field, table.position] })],
);

/** Stores each format's normalized availability status and optional points without querying JSON. */
export const SearchCardLegality = sqliteTable(
  'yugioh_search_card_legalities',
  {
    cardId: text('card_id')
      .notNull()
      .references(() => SearchCard.cardId),
    format: text('format').notNull(),
    status: text('status').notNull(),
    score:  real('score'),
  },
  table => [primaryKey({ columns: [table.cardId, table.format] })],
);

/** Stores each source's localization record for one locale, preserving separate witnesses. */
export const SearchCardLocalization = sqliteTable(
  'yugioh_search_card_localizations',
  {
    cardId:       text('card_id').notNull(),
    locale:       text('locale').$type<YugiohLocale>().notNull(),
    source:       text('source').notNull().default(''),
    name:         text('name'),
    rubyName:     text('ruby_name'),
    typeline:     text('typeline'),
    text:         text('text'),
    pendulumText: text('pendulum_text'),
  },
  table => [primaryKey({ columns: [table.cardId, table.locale, table.source] })],
);

/** Provides stable FTS row identities for one localization field at a time. */
export const SearchTextRow = sqliteTable(
  'yugioh_search_text_rows',
  {
    textId: integer('text_id').primaryKey(),
    cardId: text('card_id').notNull(),
    locale: text('locale').$type<YugiohLocale>().notNull(),
    source: text('source').notNull(),
    kind:   text('kind').$type<'name' | 'text' | 'pendulum-text'>().notNull(),
    body:   text('body').notNull(),
  },
  table => [
    foreignKey({
      columns:        [table.cardId, table.locale, table.source],
      foreignColumns: [
        SearchCardLocalization.cardId,
        SearchCardLocalization.locale,
        SearchCardLocalization.source,
      ],
    }),
  ],
);
