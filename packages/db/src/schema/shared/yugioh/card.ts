import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { ambit } from '../ambit';
import { schema } from './schema';

/** Locales with normalized card names supplied by the current import source. */
export const locale = schema.enum('locale', ['zhs', 'ja', 'en']);

/** Named Chinese card-name variants supplied by the current import source. */
export const cardNameVariantKind = schema.enum('card_name_variant_kind', [
  'official',
  'master_duel',
  'nwbbs',
  'cnocg',
]);

/** Exportable Yu-Gi-Oh! card facts produced by the desktop import workflow. */
export const Card = schema.table('cards', {
  id: text('id').primaryKey(),

  cid:      bigint('cid', { mode: 'number' }),
  password: varchar('password', { length: 8 }),

  ambit: ambit('ambit').notNull().default('full'),

  ot:        integer('ot'),
  setcode:   bigint('setcode', { mode: 'bigint' }),
  typeMain:  text('type_main').array().notNull().default([]),
  typeSub:   text('type_sub').array().notNull().default([]),
  attack:    integer('attack'),
  defense:   integer('defense'),
  level:     integer('level'),
  race:      bigint('race', { mode: 'number' }),
  attribute: bigint('attribute', { mode: 'number' }),

  legalities: jsonb('legalities').$type<string | Record<string, string>>().notNull().default({}),

  primaryImageR2Bucket:    text('primary_image_r2_bucket'),
  primaryImageR2Key:       text('primary_image_r2_key'),
  primaryImageContentType: text('primary_image_content_type'),
  primaryImageByteSize:    integer('primary_image_byte_size'),
  primaryImageWidth:       integer('primary_image_width'),
  primaryImageHeight:      integer('primary_image_height'),
  primaryImageSha256:      varchar('primary_image_sha256', { length: 64 }),
  primaryImageDeletedAt:   timestamp('primary_image_deleted_at', { withTimezone: true }),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  uniqueIndex('cards_cid_uidx').on(table.cid),
  uniqueIndex('cards_password_uidx').on(table.password),
  uniqueIndex('cards_primary_image_r2_key_uidx').on(table.primaryImageR2Key),
  index('cards_deleted_at_idx').on(table.deletedAt),
  index('cards_primary_image_deleted_at_idx').on(table.primaryImageDeletedAt),
  check('cards_cid_positive_chk', sql`${table.cid} is null or ${table.cid} > 0`),
  check('cards_password_format_chk', sql`${table.password} is null or ${table.password} ~ '^[0-9]{8}$'`),
  check('cards_primary_image_sha256_format_chk', sql`${table.primaryImageSha256} is null or ${table.primaryImageSha256} ~ '^[a-f0-9]{64}$'`),
  check('cards_primary_image_byte_size_positive_chk', sql`${table.primaryImageByteSize} is null or ${table.primaryImageByteSize} > 0`),
  check('cards_primary_image_width_positive_chk', sql`${table.primaryImageWidth} is null or ${table.primaryImageWidth} > 0`),
  check('cards_primary_image_height_positive_chk', sql`${table.primaryImageHeight} is null or ${table.primaryImageHeight} > 0`),
  check('cards_primary_image_fields_complete_chk', sql`
    (${table.primaryImageR2Key} is null
      and ${table.primaryImageR2Bucket} is null
      and ${table.primaryImageContentType} is null
      and ${table.primaryImageByteSize} is null
      and ${table.primaryImageWidth} is null
      and ${table.primaryImageHeight} is null
      and ${table.primaryImageSha256} is null)
    or
    (${table.primaryImageR2Key} is not null
      and ${table.primaryImageR2Bucket} is not null
      and ${table.primaryImageContentType} is not null
      and ${table.primaryImageByteSize} is not null
      and ${table.primaryImageWidth} is not null
      and ${table.primaryImageHeight} is not null
      and ${table.primaryImageSha256} is not null)
  `),
]);

/** One card's normalized content from one translation source in one locale. */
export const CardLocalization = schema.table('card_localizations', {
  cardId: text('card_id')
    .notNull()
    .references(() => Card.id, { onDelete: 'cascade' }),
  locale: locale('locale').notNull(),
  source: text('source').notNull().default(''),

  name:         text('name'),
  rubyName:     text('ruby_name'),
  typeline:     text('typeline'),
  pendulumText: text('pendulum_text'),
  text:         text('text'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.source] }),
  index('card_localizations_locale_name_idx').on(table.locale, table.name),
  index('card_localizations_deleted_at_idx').on(table.deletedAt),
]);

/** One named alternative card name that must remain searchable in its locale. */
export const CardNameVariant = schema.table('card_name_variants', {
  cardId: text('card_id')
    .notNull()
    .references(() => Card.id, { onDelete: 'cascade' }),
  locale: locale('locale').notNull(),
  kind:   cardNameVariantKind('kind').notNull(),
  name:   text('name').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.locale, table.kind] }),
  index('card_name_variants_locale_name_idx').on(table.locale, table.name),
  index('card_name_variants_deleted_at_idx').on(table.deletedAt),
  check('card_name_variants_name_nonempty_chk', sql`length(${table.name}) > 0`),
]);
