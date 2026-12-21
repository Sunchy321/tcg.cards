import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type { ReviewCandidate } from '#model/pokemon/card-image';

import { locale } from '../../shared/pokemon/card';
import { appSchema } from '../../shared/pokemon/schema';

import { CardImageTarget } from '../../shared/pokemon/card-image';

export * from '../../shared/pokemon/card-image';

/** Why an image review awaits maintainer confirmation. */
export const cardImageReviewKind = appSchema.enum('card_image_review_kind', [
  'source_update_conflict',
  'source_withdrawn',
  'association_ambiguous',
]);

/** Lifecycle state of one persisted image review. */
export const cardImageReviewStatus = appSchema.enum('card_image_review_status', [
  'pending',
  'resolved',
  'superseded',
]);

/** Decision recorded when a maintainer resolves an image review. */
export const cardImageReviewResolution = appSchema.enum('card_image_review_resolution', [
  'keep_manual',
  'use_source',
  'keep_current',
  'assign_target',
]);

/** Manual operation recorded in one target image history row. */
export const cardImageManualAction = appSchema.enum('card_image_manual_action', [
  'upload',
  'replace',
  'restore_source',
  'restore_history',
]);

/** Per-source item outcome recorded inside a download task. */
export const cardImageDownloadItemStatus = appSchema.enum('card_image_download_item_status', [
  'pending',
  'completed',
  'failed',
]);

/**
 * Manual image operation history keyed by target with snapshot locators.
 * Asset keys are plain snapshots, not foreign keys, so history remains
 * queryable after file cleanup and never itself protects an old file.
 */
export const CardImageManualHistory = appSchema.table('card_image_manual_history', {
  id:       uuid('id').primaryKey().defaultRandom(),
  targetId: uuid('target_id')
    .notNull()
    .references(() => CardImageTarget.id),
  action: cardImageManualAction('action').notNull(),

  printCardId:     text('print_card_id'),
  printSet:        text('print_set'),
  printNumber:     text('print_number'),
  printLang:       locale('print_lang'),
  sourceSetId:     text('source_set_id').notNull(),
  sourceCardId:    text('source_card_id').notNull(),
  sourceVariantId: text('source_variant_id').notNull(),

  previousAssetKey:        text('previous_asset_key'),
  previousManualAssetKey:  text('previous_manual_asset_key'),
  previousSourcePictureId: text('previous_source_picture_id'),
  assetKey:                text('asset_key'),
  sourcePictureId:         text('source_picture_id'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('card_image_manual_history_target_idx').on(table.targetId, table.createdAt),
  index('card_image_manual_history_asset_key_idx').on(table.assetKey),
  index('card_image_manual_history_source_picture_id_idx').on(table.sourcePictureId),
  check(
    'card_image_manual_history_action_shape_chk',
    sql`(
      (${table.action} = 'restore_source' and ${table.sourcePictureId} is not null and ${table.assetKey} is null)
      or (${table.action} in ('upload', 'replace', 'restore_history')
        and ${table.assetKey} is not null and ${table.sourcePictureId} is null)
    )`,
  ),
  check(
    'card_image_manual_history_locator_nonempty_chk',
    sql`length(${table.sourceSetId}) > 0 and length(${table.sourceCardId}) > 0 and length(${table.sourceVariantId}) > 0`,
  ),
]);

/**
 * Persisted review queue for source updates under manual override, withdrawn
 * sources retained for display, and ambiguous reprojection associations.
 */
export const CardImageReview = appSchema.table('card_image_reviews', {
  id:       uuid('id').primaryKey().defaultRandom(),
  targetId: uuid('target_id')
    .notNull()
    .references(() => CardImageTarget.id),
  kind:   cardImageReviewKind('kind').notNull(),
  status: cardImageReviewStatus('status').notNull().default('pending'),

  currentAssetKey:          text('current_asset_key'),
  currentSourcePictureId:   text('current_source_picture_id'),
  candidateSourcePictureId: text('candidate_source_picture_id'),
  candidateAssetKey:        text('candidate_asset_key'),
  candidates:               jsonb('candidates').$type<ReviewCandidate[]>().notNull().default([]),

  resolution:       cardImageReviewResolution('resolution'),
  resolutionDetail: jsonb('resolution_detail').$type<Record<string, unknown>>().notNull().default({}),
  resolvedAt:       timestamp('resolved_at', { withTimezone: true }),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  index('card_image_reviews_target_idx').on(table.targetId),
  index('card_image_reviews_status_idx').on(table.status),
  index('card_image_reviews_kind_idx').on(table.kind),
  check(
    'card_image_reviews_status_shape_chk',
    sql`(
      (${table.status} = 'pending' and ${table.resolution} is null and ${table.resolvedAt} is null)
      or (${table.status} = 'resolved' and ${table.resolution} is not null and ${table.resolvedAt} is not null)
      or (${table.status} = 'superseded' and ${table.resolvedAt} is null)
    )`,
  ),
]);

/** Single-row persisted download preferences and fixed request limits. */
export const CardImageDownloadSettings = appSchema.table('card_image_download_settings', {
  id:           text('id').primaryKey().default('global'),
  concurrency:  integer('concurrency').notNull().default(6),
  reserveBytes: bigint('reserve_bytes', { mode: 'number' }).notNull().default(5 * 1024 * 1024 * 1024),
  timeoutMs:    integer('timeout_ms').notNull().default(30_000),
  maxRetries:   integer('max_retries').notNull().default(3),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  check('card_image_download_settings_singleton_chk', sql`${table.id} = 'global'`),
  check('card_image_download_settings_concurrency_chk', sql`${table.concurrency} >= 1`),
  check('card_image_download_settings_reserve_bytes_chk', sql`${table.reserveBytes} >= 0`),
  check('card_image_download_settings_timeout_ms_chk', sql`${table.timeoutMs} > 0`),
  check('card_image_download_settings_max_retries_chk', sql`${table.maxRetries} >= 0`),
]);

/**
 * Durable per-source outcome rows for one download task run. The generic task
 * tables own lifecycle and checkpoints; these rows make completed items
 * skippable after restart and failed items selectable for retry.
 */
export const CardImageDownloadItem = appSchema.table('card_image_download_items', {
  taskRunId:       uuid('task_run_id').notNull(),
  sourcePictureId: text('source_picture_id').notNull(),
  status:          cardImageDownloadItemStatus('status').notNull().default('pending'),
  attempts:        integer('attempts').notNull().default(0),
  errorCode:       text('error_code'),
  errorMessage:    text('error_message'),
  completedAt:     timestamp('completed_at', { withTimezone: true }),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  primaryKey({ columns: [table.taskRunId, table.sourcePictureId] }),
  index('card_image_download_items_run_status_idx').on(table.taskRunId, table.status),
  index('card_image_download_items_status_idx').on(table.status),
  check(
    'card_image_download_items_source_picture_id_format_chk',
    sql`${table.sourcePictureId} ~ '^[0-9a-f]{32}$'`,
  ),
  check('card_image_download_items_attempts_nonnegative_chk', sql`${table.attempts} >= 0`),
  check(
    'card_image_download_items_completion_shape_chk',
    sql`(
      (${table.status} = 'completed' and ${table.completedAt} is not null)
      or (${table.status} <> 'completed' and ${table.completedAt} is null)
    )`,
  ),
  check(
    'card_image_download_items_failed_error_chk',
    sql`${table.status} <> 'failed' or (${table.errorCode} is not null and length(btrim(${table.errorCode})) > 0)`,
  ),
]);

/** Snapshot of one cleaned local file, retained after its asset ledger row is deleted. */
export const CardImageCleanupHistory = appSchema.table('card_image_cleanup_history', {
  id:        uuid('id').primaryKey().defaultRandom(),
  assetKey:  text('asset_key').notNull(),
  sha256:    text('sha256').notNull(),
  format:    text('format').notNull(),
  byteSize:  bigint('byte_size', { mode: 'number' }).notNull(),
  cleanedAt: timestamp('cleaned_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('card_image_cleanup_history_cleaned_at_idx').on(table.cleanedAt),
  index('card_image_cleanup_history_asset_key_idx').on(table.assetKey),
  check(
    'card_image_cleanup_history_sha256_format_chk',
    sql`${table.sha256} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'card_image_cleanup_history_format_chk',
    sql`${table.format} in ('avif', 'png', 'jpeg', 'webp')`,
  ),
  check('card_image_cleanup_history_byte_size_positive_chk', sql`${table.byteSize} > 0`),
]);
