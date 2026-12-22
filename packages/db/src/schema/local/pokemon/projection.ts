import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { dataSchema } from '../../shared/pokemon/schema';
import { ambit } from '../../shared/ambit';

/** Terminal states recorded for one Pokémon projection task run. */
export const cardProjectionRunStatus = dataSchema.enum('card_projection_run_status', [
  'completed',
  'failed',
]);

/** One persisted projection task run, including previews, for desktop history. */
export const CardProjectionRun = dataSchema.table('card_projection_runs', {
  id:        uuid('id').primaryKey().defaultRandom(),
  taskRunId: uuid('task_run_id').notNull(),

  dryRun: boolean('dry_run').notNull().default(false),
  status: cardProjectionRunStatus('status').notNull(),

  result: jsonb('result').$type<Record<string, unknown> | null>(),
  error:  text('error'),

  startedAt:  timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
  totalMs:    integer('total_ms').notNull().default(0),
}, table => [
  uniqueIndex('card_projection_runs_task_run_id_uq').on(table.taskRunId),
  index('card_projection_runs_finished_at_idx').on(table.finishedAt),
  check('card_projection_runs_total_ms_nonnegative_chk', sql`${table.totalMs} >= 0`),
]);

/** Current source-card to Card mapping, retaining inactive rows for source restoration. */
export const CardSourceMapping = dataSchema.table('card_source_mappings', {
  sourceSetId:  text('source_set_id').notNull(),
  sourceCardId: text('source_card_id').notNull(),
  cardId:       text('card_id').notNull(),
  active:       boolean('active').notNull().default(true),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  primaryKey({ columns: [table.sourceSetId, table.sourceCardId] }),
  index('card_source_mappings_card_id_idx').on(table.cardId),
  check('card_source_mappings_source_set_id_nonempty_chk', sql`length(${table.sourceSetId}) > 0`),
  check('card_source_mappings_source_card_id_nonempty_chk', sql`length(${table.sourceCardId}) > 0`),
  check('card_source_mappings_card_id_nonempty_chk', sql`length(${table.cardId}) > 0`),
]);

/** First cardId allocation record, kept as the stable identity ledger. */
export const CardIdentityAllocation = dataSchema.table('card_identity_allocations', {
  cardId: text('card_id').primaryKey(),
  slug:   text('slug').notNull(),
  kind:   text('kind').notNull(),

  hashInput: text('hash_input').notNull(),

  representativeSetId:  text('representative_set_id').notNull(),
  representativeCardId: text('representative_card_id').notNull(),
  sourceKeys:           jsonb('source_keys').$type<Array<{ setId: string, cardId: string }>>().notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('card_identity_allocations_slug_idx').on(table.slug),
  check(
    'card_identity_allocations_kind_chk',
    sql`${table.kind} in ('pokemon', 'trainer', 'energy', 'card')`,
  ),
  check('card_identity_allocations_card_id_nonempty_chk', sql`length(${table.cardId}) > 0`),
  check('card_identity_allocations_slug_nonempty_chk', sql`length(${table.slug}) > 0`),
]);

/** Kinds of manual identity decisions that take precedence during projection. */
export const cardIdentityDecisionKind = dataSchema.enum('card_identity_decision_kind', [
  'manual_label',
  'trusted_english_name',
  'assignment',
  'force_merge',
  'forbid_merge',
]);

/** One source card addressed by its set identifier and source card number. */
export interface CardIdentitySourceKey {
  setId:  string;
  cardId: string;
}

/** One source card addressed by its set identifier and source card number. */
export type CardIdentityDecisionSourceKey = CardIdentitySourceKey;

/**
 * Unified editable manual identity decisions. Rows are imported-side
 * configuration: projection reads them but never rewrites or deletes them, so
 * decisions survive full rebuilds until a maintainer edits or disables them.
 */
export const CardIdentityDecision = dataSchema.table('card_identity_decisions', {
  id:         uuid('id').primaryKey().defaultRandom(),
  kind:       cardIdentityDecisionKind('kind').notNull(),
  sourceKeys: jsonb('source_keys').$type<CardIdentityDecisionSourceKey[]>().notNull(),
  value:      text('value'),
  targetKey:  jsonb('target_key').$type<CardIdentityDecisionSourceKey | null>(),
  enabled:    boolean('enabled').notNull().default(true),
  note:       text('note'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  index('card_identity_decisions_kind_idx').on(table.kind),
  index('card_identity_decisions_enabled_idx').on(table.enabled),
  check(
    'card_identity_decisions_source_keys_nonempty_chk',
    sql`jsonb_typeof(${table.sourceKeys}) = 'array' and jsonb_array_length(${table.sourceKeys}) > 0`,
  ),
  check(
    'card_identity_decisions_value_chk',
    sql`(${table.kind} in ('manual_label', 'trusted_english_name')
      and ${table.value} is not null
      and length(btrim(${table.value})) > 0)
      or (${table.kind} not in ('manual_label', 'trusted_english_name')
      and ${table.value} is null)`,
  ),
  check(
    'card_identity_decisions_target_chk',
    sql`(${table.kind} = 'assignment' and ${table.targetKey} is not null)
      or (${table.kind} in ('manual_label', 'trusted_english_name', 'forbid_merge') and ${table.targetKey} is null)
      or (${table.kind} = 'force_merge')`,
  ),
]);

/**
 * Manual content completion and correction records applied while reading source
 * rows before projection. Each row targets one source card field and carries a
 * required basis note; rows survive source re-imports until a maintainer edits
 * or disables them.
 */
export const CardContentCorrection = dataSchema.table('card_content_corrections', {
  id:           uuid('id').primaryKey().defaultRandom(),
  sourceSetId:  text('source_set_id').notNull(),
  sourceCardId: text('source_card_id').notNull(),
  field:        text('field').notNull(),
  value:        jsonb('value').$type<unknown>().notNull(),
  basis:        text('basis').notNull(),
  enabled:      boolean('enabled').notNull().default(true),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  uniqueIndex('card_content_corrections_target_field_uq').on(
    table.sourceSetId,
    table.sourceCardId,
    table.field,
  ),
  index('card_content_corrections_enabled_idx').on(table.enabled),
  index('card_content_corrections_source_idx').on(table.sourceSetId, table.sourceCardId),
  check('card_content_corrections_source_set_id_nonempty_chk', sql`length(${table.sourceSetId}) > 0`),
  check('card_content_corrections_source_card_id_nonempty_chk', sql`length(${table.sourceCardId}) > 0`),
  check('card_content_corrections_field_nonempty_chk', sql`length(${table.field}) > 0`),
  check('card_content_corrections_basis_nonempty_chk', sql`length(btrim(${table.basis})) > 0`),
]);

/** Kinds of high-risk identity drift recorded for review. */
export const cardIdentityDriftType = dataSchema.enum('card_identity_drift_type', [
  'identity_input_changed',
  'slug_changed',
  'kind_changed',
  'member_added',
  'member_removed',
  'members_merged',
  'members_split',
  'manual_decision_invalid',
  'allocation_order_changed',
  'short_code_collision_changed',
  'missing_required_data',
]);

/** Review lifecycle of one persisted identity drift event. */
export const cardIdentityDriftStatus = dataSchema.enum('card_identity_drift_status', [
  'pending',
  'confirmed',
  'superseded',
]);

/** Ledger action recorded in the per-card identity history. */
export const cardIdentityHistoryAction = dataSchema.enum('card_identity_history_action', [
  'initial_allocation',
  'manual_decision_updated',
  'source_moved',
  'baseline_confirmed',
  'card_id_changed',
  'card_removed',
  'card_restored',
]);

/** Frozen identity baseline for one allocated Card. */
export const CardIdentityBaseline = dataSchema.table('card_identity_baselines', {
  cardId: text('card_id').primaryKey(),
  slug:   text('slug').notNull(),
  kind:   text('kind').notNull(),

  hashInput: text('hash_input').notNull(),

  representativeSetId:  text('representative_set_id').notNull(),
  representativeCardId: text('representative_card_id').notNull(),
  sourceKeys:           jsonb('source_keys').$type<CardIdentitySourceKey[]>().notNull(),

  minSourceSetId:   text('min_source_set_id').notNull(),
  minSourceCardId:  text('min_source_card_id').notNull(),
  allocationRetry:  integer('allocation_retry').notNull().default(0),
  algorithmVersion: text('algorithm_version').notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  index('card_identity_baselines_slug_idx').on(table.slug),
  check('card_identity_baselines_card_id_nonempty_chk', sql`length(${table.cardId}) > 0`),
  check('card_identity_baselines_slug_nonempty_chk', sql`length(${table.slug}) > 0`),
  check(
    'card_identity_baselines_source_keys_chk',
    sql`jsonb_typeof(${table.sourceKeys}) = 'array' and jsonb_array_length(${table.sourceKeys}) > 0`,
  ),
  check('card_identity_baselines_retry_nonnegative_chk', sql`${table.allocationRetry} >= 0`),
]);

/** One structured high-risk drift event awaiting maintainer review. */
export const CardIdentityDriftEvent = dataSchema.table('card_identity_drift_events', {
  id:          uuid('id').primaryKey().defaultRandom(),
  cardId:      text('card_id'),
  type:        cardIdentityDriftType('type').notNull(),
  status:      cardIdentityDriftStatus('status').notNull().default('pending'),
  fingerprint: text('fingerprint').notNull(),
  taskRunId:   uuid('task_run_id').notNull(),

  message:     text('message').notNull(),
  beforeState: jsonb('before_state').$type<Record<string, unknown> | null>(),
  afterState:  jsonb('after_state').$type<Record<string, unknown> | null>(),
  sourceKeys:  jsonb('source_keys').$type<CardIdentitySourceKey[]>().notNull().default([]),

  confirmedAt:  timestamp('confirmed_at', { withTimezone: true }),
  confirmation: jsonb('confirmation').$type<Record<string, unknown> | null>(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  uniqueIndex('card_identity_drift_events_fingerprint_uq').on(table.fingerprint),
  index('card_identity_drift_events_status_idx').on(table.status),
  index('card_identity_drift_events_card_id_idx').on(table.cardId),
  check('card_identity_drift_events_fingerprint_nonempty_chk', sql`length(${table.fingerprint}) > 0`),
  check('card_identity_drift_events_message_nonempty_chk', sql`length(${table.message}) > 0`),
  check(
    'card_identity_drift_events_source_keys_chk',
    sql`jsonb_typeof(${table.sourceKeys}) = 'array'`,
  ),
]);

/** Per-card identity allocation, update and cardId change history. */
export const CardIdentityHistory = dataSchema.table('card_identity_history', {
  id:             uuid('id').primaryKey().defaultRandom(),
  cardId:         text('card_id').notNull(),
  action:         cardIdentityHistoryAction('action').notNull(),
  taskRunId:      uuid('task_run_id').notNull(),
  previousCardId: text('previous_card_id'),
  detail:         jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('card_identity_history_card_id_idx').on(table.cardId),
  index('card_identity_history_created_at_idx').on(table.createdAt),
  check('card_identity_history_card_id_nonempty_chk', sql`length(${table.cardId}) > 0`),
]);

/** One run-level summary of ordinary content and metadata changes from a formal projection. */
export const CardProjectionChangeHistory = dataSchema.table('card_projection_change_history', {
  id:        uuid('id').primaryKey().defaultRandom(),
  taskRunId: uuid('task_run_id').notNull(),
  summary:   jsonb('summary').$type<Record<string, unknown>>().notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex('card_projection_change_history_task_run_id_uq').on(table.taskRunId),
  index('card_projection_change_history_created_at_idx').on(table.createdAt),
]);

/** One persisted cross-language standard-rule conflict awaiting review. */
export const CardRuleConflict = dataSchema.table('card_rule_conflicts', {
  cardId: text('card_id').notNull(),
  field:  text('field').notNull(),

  chosenValue:       jsonb('chosen_value').$type<unknown>(),
  chosenSource:      jsonb('chosen_source').$type<{ setId: string, cardId: string, language: string }>().notNull(),
  conflictingValues: jsonb('conflicting_values')
    .$type<Array<{ source: { setId: string, cardId: string, language: string }, value: unknown }>>()
    .notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, table => [
  primaryKey({ columns: [table.cardId, table.field] }),
  index('card_rule_conflicts_field_idx').on(table.field),
  index('card_rule_conflicts_deleted_at_idx').on(table.deletedAt),
  check('card_rule_conflicts_card_id_nonempty_chk', sql`length(${table.cardId}) > 0`),
  check('card_rule_conflicts_field_nonempty_chk', sql`length(${table.field}) > 0`),
]);

/**
 * Editable manual card ambit decisions. Rows are import-side configuration:
 * projection reads them but never rewrites or deletes them, so decisions
 * survive full rebuilds until a maintainer edits or disables them. Every card
 * without an applicable decision is projected as `primary`.
 */
export const CardAmbitDecision = dataSchema.table('card_ambit_decisions', {
  id:         uuid('id').primaryKey().defaultRandom(),
  cardId:     text('card_id'),
  sourceKeys: jsonb('source_keys').$type<CardIdentitySourceKey[] | null>(),
  value:      ambit('value').notNull(),
  enabled:    boolean('enabled').notNull().default(true),
  note:       text('note'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, table => [
  index('card_ambit_decisions_card_id_idx').on(table.cardId),
  index('card_ambit_decisions_enabled_idx').on(table.enabled),
  check(
    'card_ambit_decisions_value_chk',
    sql`${table.value} in ('primary', 'full')`,
  ),
  check(
    'card_ambit_decisions_target_chk',
    sql`(
      (${table.cardId} is not null
        and length(btrim(${table.cardId})) > 0
        and ${table.sourceKeys} is null)
      or (${table.cardId} is null
        and ${table.sourceKeys} is not null
        and jsonb_typeof(${table.sourceKeys}) = 'array'
        and jsonb_array_length(${table.sourceKeys}) > 0)
    )`,
  ),
]);
