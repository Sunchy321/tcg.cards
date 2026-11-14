import { sql } from 'drizzle-orm';
import { index, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { dataSchema } from '../../shared/hearthstone/schema';

/** Stores legality settings as one JSONB content value per typed row. */
export const LegalityConfig = dataSchema.table('legality_config', {
  id:      text('id').primaryKey(),
  kind:    text('kind').$type<'format_scope' | 'overall' | 'format'>().notNull(),
  content: jsonb('content').$type<Record<string, unknown>>().notNull(),
}, table => [
  uniqueIndex('legality_config_scope_uq').on(table.kind).where(sql`${table.kind} = 'format_scope'`),
  index('legality_config_kind_idx').on(table.kind),
]);
