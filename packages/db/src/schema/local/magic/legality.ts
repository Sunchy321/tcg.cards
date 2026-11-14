import { sql } from 'drizzle-orm';
import { check, index, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';

import { dataSchema } from '../../shared/magic/schema';

/** Stores legality settings as one JSONB content value per typed row. */
export const LegalityConfig = dataSchema.table('legality_config', {
  id:      text('id').primaryKey(),
  kind:    text('kind').$type<'format_scope' | 'overall' | 'format' | 'format_keywords'>().notNull(),
  content: jsonb('content').$type<Record<string, unknown>>().notNull(),
}, table => [
  check('legality_config_row_shape_ck', sql`(
    (${table.kind} = 'format_scope' and jsonb_typeof(${table.content}->'formats') = 'array')
    or (${table.kind} = 'format_keywords' and jsonb_typeof(${table.content}->'keywords') = 'array')
    or (${table.kind} = 'overall'
      and jsonb_typeof(${table.content}->'position') = 'number'
      and jsonb_typeof(${table.content}->'cardIds') = 'array'
      and jsonb_typeof(${table.content}->'status') = 'string'
      and jsonb_typeof(${table.content}->'payload') = 'object')
    or (${table.kind} = 'format'
      and (
        (jsonb_typeof(${table.content}->'source') = 'string'
          and ${table.content}->>'source' = 'announcement'
          and jsonb_typeof(${table.content}->'position') = 'number')
        or (jsonb_typeof(${table.content}->'position') = 'number'
          and jsonb_typeof(${table.content}->'formats') = 'array'
          and jsonb_typeof(${table.content}->'cardIds') = 'array'
          and jsonb_typeof(${table.content}->'status') = 'string'
          and jsonb_typeof(${table.content}->'payload') = 'object')
      ))
  )`),
  uniqueIndex('legality_config_scope_uq').on(table.kind).where(sql`${table.kind} = 'format_scope'`),
  uniqueIndex('legality_config_keywords_uq').on(table.kind).where(sql`${table.kind} = 'format_keywords'`),
  index('legality_config_kind_idx').on(table.kind),
]);
