import { sql } from 'drizzle-orm';
import { index, jsonb, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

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

/** Stores named, reusable card classification lists with no historical state. */
export const LegalityClassificationPool = dataSchema.table('legality_classification_pools', {
  id:   uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
}, table => [
  uniqueIndex('legality_classification_pools_name_uq').on(table.name),
]);

/** Associates a card with one current classification list. */
export const LegalityClassificationPoolMember = dataSchema.table('legality_classification_pool_members', {
  poolId: uuid('pool_id').notNull().references(() => LegalityClassificationPool.id, { onDelete: 'cascade' }),
  cardId: text('card_id').notNull(),
}, table => [
  primaryKey({ columns: [table.poolId, table.cardId] }),
  index('legality_classification_pool_members_card_id_idx').on(table.cardId),
]);
