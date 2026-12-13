import { jsonb, text } from 'drizzle-orm/pg-core';
import type { Format as FormatData } from '@tcg-cards/model/yugioh/schema/format';
import { schema } from './schema';

export const Format = schema.table('formats', {
  formatId:     text('format_id').primaryKey(),
  localization: jsonb('localization').$type<FormatData['localization']>().notNull(),
  sets:         text('sets').array(),
  banlist:      jsonb('banlist').$type<FormatData['banlist']>().notNull().default([]),
  birthday:     text('birthday'),
  deathdate:    text('deathdate'),
  tags:         text('tags').array().notNull().default([]),
});
