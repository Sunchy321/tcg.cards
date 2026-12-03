import { sql } from 'drizzle-orm';
import { index, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { dataSchema } from '../../shared/magic/schema';

/** Stores legality settings as one JSONB content value per typed row. */
export const LegalityConfig = dataSchema.table('legality_config', {
  id:      text('id').primaryKey(),
  kind:    text('kind').$type<'format_scope' | 'overall' | 'format' | 'format_keywords' | 'print_overall' | 'print' | 'scryfall_exception'>().notNull(),
  content: jsonb('content').$type<Record<string, unknown>>().notNull(),
}, table => [
  uniqueIndex('legality_config_scope_uq').on(table.kind).where(sql`${table.kind} = 'format_scope'`),
  uniqueIndex('legality_config_keywords_uq').on(table.kind).where(sql`${table.kind} = 'format_keywords'`),
  index('legality_config_kind_idx').on(table.kind),
]);
