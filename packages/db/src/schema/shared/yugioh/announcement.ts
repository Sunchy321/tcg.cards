import { doublePrecision, index, integer, jsonb, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { Announcement as Notice, RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import { schema } from './schema';
import { Card } from './card';

export const Announcement = schema.table('announcements', {
  id:            uuid('id').primaryKey().defaultRandom(),
  format:        text('format').$type<NonNullable<Notice['format']>>().notNull().default('ocg'),
  name:          text('name').notNull(),
  source:        text('source').$type<Notice['source']>().notNull(),
  date:          text('date').notNull(),
  effectiveDate: text('effective_date').notNull(),
  mode:          text('mode').$type<Notice['mode']>().notNull(),
  link:          jsonb('link').$type<Notice['link']>().notNull(),
  // Null means the locally edited stream has not been replayed yet.
  projection:    jsonb('projection').$type<RestrictionChange[]>(),
  createdAt:     timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  deletedAt:     timestamp('deleted_at', { withTimezone: true }),
});

/** Authored card restriction with its optional date override. */
type Item = Notice['items'][number];

export const AnnouncementItem = schema.table('announcement_items', {
  id:             uuid('id').primaryKey().defaultRandom(),
  announcementId: uuid('announcement_id').notNull().references(() => Announcement.id),
  order:          integer('order').notNull(),
  type:           text('type').$type<Item['type']>().notNull(),
  format:         text('format').$type<NonNullable<Notice['format']>>().notNull().default('ocg'),
  cardId:         text('card_id').notNull().references(() => Card.id),
  score:          doublePrecision('score'),
  status:         text('status').$type<Item['status']>().notNull(),
  effectiveDate:  text('effective_date'),
  deletedAt:      timestamp('deleted_at', { withTimezone: true }),
}, table => [
  index('announcement_items_parent_idx').on(table.announcementId, table.order),
]);
