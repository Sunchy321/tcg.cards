import { and, eq, isNull } from 'drizzle-orm';
import type { createDb } from '@tcg-cards/db';
import { bigint, integer, jsonb, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

import { Card, CardLocalization, locale as localeColumn } from '#schema/remote/yugioh';

/**
 * Shape used to compile shared search queries against one card-localization
 * pair. It is an inline subquery alias, not a database table or view.
 */
export const CardSearchView = pgTable('card_search_view', {
  cardId: text('id').notNull(),
  cid:    bigint('cid', { mode: 'number' }),
  password: varchar('password', { length: 8 }),

  ambit: text('ambit').notNull(),

  typeMain:  text('type_main').array().notNull(),
  typeSub:   text('type_sub').array().notNull(),
  attack:    integer('attack'),
  defense:   integer('defense'),
  level:     integer('level'),
  race:      bigint('race', { mode: 'number' }),
  attribute: bigint('attribute', { mode: 'number' }),

  legalities: jsonb('legalities').$type<string | Record<string, string>>().notNull(),

  primaryImageR2Key:    text('primary_image_r2_key'),
  primaryImageSha256:   varchar('primary_image_sha256', { length: 64 }),
  primaryImageDeletedAt: timestamp('primary_image_deleted_at', { withTimezone: true }),

  locale:       localeColumn('locale'),
  source:       text('source'),
  name:         text('name'),
  rubyName:     text('ruby_name'),
  typeline:     text('typeline'),
  text:         text('text'),
  pendulumText: text('pendulum_text'),
});

/** Builds the card joined to each active localization record for search matching. */
export function cardSearchViewRows(database: ReturnType<typeof createDb>) {
  return database
    .select({
      cardId:               Card.id,
      cid:                  Card.cid,
      password:             Card.password,
      ambit:                Card.ambit,
      typeMain:             Card.typeMain,
      typeSub:              Card.typeSub,
      attack:               Card.attack,
      defense:              Card.defense,
      level:                Card.level,
      race:                 Card.race,
      attribute:            Card.attribute,
      legalities:           Card.legalities,
      primaryImageR2Key:    Card.primaryImageR2Key,
      primaryImageSha256:   Card.primaryImageSha256,
      primaryImageDeletedAt: Card.primaryImageDeletedAt,
      locale:               CardLocalization.locale,
      source:               CardLocalization.source,
      name:                 CardLocalization.name,
      rubyName:             CardLocalization.rubyName,
      typeline:             CardLocalization.typeline,
      text:                 CardLocalization.text,
      pendulumText:         CardLocalization.pendulumText,
    })
    .from(Card)
    .leftJoin(
      CardLocalization,
      and(eq(CardLocalization.cardId, Card.id), isNull(CardLocalization.deletedAt)),
    )
    .where(isNull(Card.deletedAt));
}
