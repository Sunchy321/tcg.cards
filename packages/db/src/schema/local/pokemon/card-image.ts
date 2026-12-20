import { sql } from 'drizzle-orm';
import {
  bigint,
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

import type { ReviewCandidate } from '#model/pokemon/card-image';

import { assetImageColumns } from '../asset-image';
import { locale } from '../../shared/pokemon/card';
import { appSchema, dataSchema } from '../../shared/pokemon/schema';

/** How a source variant's front picture relates to its own source record. */
export const cardImagePictureStatus = dataSchema.enum('card_image_picture_status', [
  'own',
  'borrowed',
  'missing',
]);

/** Which slot a materialized card image target describes. */
export const cardImageTargetSlot = dataSchema.enum('card_image_target_slot', [
  'source',
  'default',
  'finish',
]);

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
 * Materialized source variant facts from the CardCorpus snapshot, including the
 * variant's own front picture id. Borrowed pictures stay null so they are never
 * treated as the print's own image. Rows are rebuilt by projection from raw
 * source data and may survive independent of any projected Print.
 */
export const CardImageSourceVariant = dataSchema.table('card_image_source_variants', {
  sourceSetId:      text('source_set_id').notNull(),
  sourceCardId:     text('source_card_id').notNull(),
  variantId:        text('variant_id').notNull(),
  language:         text('language').notNull(),
  finish:           text('finish').notNull(),
  isDefaultVariant: boolean('is_default_variant').notNull().default(false),
  splitKey:         text('split_key').notNull(),
  pictureStatus:    cardImagePictureStatus('picture_status').notNull(),
  sourcePictureId:  text('source_picture_id'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  primaryKey({ columns: [table.sourceSetId, table.sourceCardId, table.variantId] }),
  index('card_image_source_variants_source_picture_id_idx').on(table.sourcePictureId),
  index('card_image_source_variants_language_idx').on(table.language),
  index('card_image_source_variants_finish_idx').on(table.finish),
  check(
    'card_image_source_variants_locator_nonempty_chk',
    sql`length(${table.sourceSetId}) > 0 and length(${table.sourceCardId}) > 0 and length(${table.variantId}) > 0`,
  ),
  check(
    'card_image_source_variants_language_nonempty_chk',
    sql`length(${table.language}) > 0`,
  ),
  check(
    'card_image_source_variants_finish_nonempty_chk',
    sql`length(${table.finish}) > 0`,
  ),
  check(
    'card_image_source_variants_split_key_nonempty_chk',
    sql`length(${table.splitKey}) > 0`,
  ),
  check(
    'card_image_source_variants_picture_shape_chk',
    sql`(
      (${table.pictureStatus} = 'own'
        and ${table.sourcePictureId} is not null
        and ${table.sourcePictureId} ~ '^[0-9a-f]{32}$')
      or (${table.pictureStatus} <> 'own' and ${table.sourcePictureId} is null)
    )`,
  ),
]);

/**
 * One locatable image target. Every source variant owns a target row keyed by
 * its source locator; projection fills the optional Print slot locator for the
 * variant selected as a default or finish image. The surrogate id stays stable
 * across renumbering and reprojection so manual choices and history follow it.
 */
export const CardImageTarget = dataSchema.table('card_image_targets', {
  id:              uuid('id').primaryKey().defaultRandom(),
  sourceSetId:     text('source_set_id').notNull(),
  sourceCardId:    text('source_card_id').notNull(),
  sourceVariantId: text('source_variant_id').notNull(),
  slotKind:        cardImageTargetSlot('slot_kind').notNull().default('source'),
  finish:          text('finish'),
  printCardId:     text('print_card_id'),
  printSet:        text('print_set'),
  printNumber:     text('print_number'),
  printLang:       locale('print_lang'),
  sourcePictureId: text('source_picture_id'),
  active:          boolean('active').notNull().default(true),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  uniqueIndex('card_image_targets_source_locator_uq')
    .on(table.sourceSetId, table.sourceCardId, table.sourceVariantId),
  uniqueIndex('card_image_targets_print_default_uq')
    .on(table.printCardId, table.printSet, table.printNumber, table.printLang)
    .where(sql`${table.slotKind} = 'default'`),
  uniqueIndex('card_image_targets_print_finish_uq')
    .on(table.printCardId, table.printSet, table.printNumber, table.printLang, table.finish)
    .where(sql`${table.slotKind} = 'finish'`),
  index('card_image_targets_print_locator_idx')
    .on(table.printCardId, table.printSet, table.printNumber, table.printLang),
  index('card_image_targets_source_picture_id_idx').on(table.sourcePictureId),
  index('card_image_targets_active_idx').on(table.active),
  check(
    'card_image_targets_locator_nonempty_chk',
    sql`length(${table.sourceSetId}) > 0 and length(${table.sourceCardId}) > 0 and length(${table.sourceVariantId}) > 0`,
  ),
  check(
    'card_image_targets_slot_shape_chk',
    sql`(
      (${table.printCardId} is null
        and ${table.printSet} is null
        and ${table.printNumber} is null
        and ${table.printLang} is null
        and ${table.slotKind} = 'source'
        and ${table.finish} is null)
      or (${table.printCardId} is not null
        and length(${table.printCardId}) > 0
        and ${table.printSet} is not null
        and length(${table.printSet}) > 0
        and ${table.printNumber} is not null
        and length(${table.printNumber}) > 0
        and ${table.printLang} is not null
        and (
          (${table.slotKind} = 'default' and ${table.finish} is null)
          or (${table.slotKind} = 'finish' and ${table.finish} is not null and length(${table.finish}) > 0)
        ))
    )`,
  ),
  check(
    'card_image_targets_source_picture_id_format_chk',
    sql`${table.sourcePictureId} is null or ${table.sourcePictureId} ~ '^[0-9a-f]{32}$'`,
  ),
]);

/**
 * Content-addressed local Pokémon card image ledger, one row per canonical
 * file under the Pokémon/card asset root. Deletion is hard because a row
 * asserts file existence; manual history and cleanup snapshots retain metadata
 * after cleanup.
 */
export const AssetImage = dataSchema.table('asset_images', {
  ...assetImageColumns,
}, table => [
  index('asset_images_sha256_idx').on(table.sha256),
  check(
    'asset_images_sha256_format_chk',
    sql`${table.sha256} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'asset_images_key_format_chk',
    sql`${table.key} ~ '^[0-9a-f]{2}/[0-9a-f]{64}\\.(avif|png|jpg|webp)$'`,
  ),
  check(
    'asset_images_format_chk',
    sql`${table.format} in ('avif', 'png', 'jpeg', 'webp')`,
  ),
  check(
    'asset_images_source_chk',
    sql`${table.source} in ('cardcorpus', 'manual')`,
  ),
  check('asset_images_dimensions_positive_chk', sql`${table.width} > 0 and ${table.height} > 0`),
  check('asset_images_byte_size_positive_chk', sql`${table.byteSize} > 0`),
]);

/** Mapping from one CardCorpus picture id to the content-addressed local file that satisfies it. */
export const CardImageSourceFile = dataSchema.table('card_image_source_files', {
  sourcePictureId: text('source_picture_id').primaryKey(),
  assetKey:        text('asset_key')
    .notNull()
    .references(() => AssetImage.key, { onDelete: 'cascade' }),
  sourceUrl:    text('source_url').notNull(),
  downloadedAt: timestamp('downloaded_at', { withTimezone: true }).defaultNow().notNull(),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  index('card_image_source_files_asset_key_idx').on(table.assetKey),
  check(
    'card_image_source_files_source_picture_id_format_chk',
    sql`${table.sourcePictureId} ~ '^[0-9a-f]{32}$'`,
  ),
  check(
    'card_image_source_files_source_url_nonempty_chk',
    sql`length(btrim(${table.sourceUrl})) > 0`,
  ),
]);

/**
 * Current image association for one target: the active manual override (when
 * present) plus the last accepted source picture id. The effective displayed
 * file is derived from the manual key first, then the source-file mapping, so
 * a manual image and a source image can coexist.
 */
export const CardImageAssociation = appSchema.table('card_image_associations', {
  targetId: uuid('target_id')
    .primaryKey()
    .references(() => CardImageTarget.id),
  manualAssetKey: text('manual_asset_key')
    .references(() => AssetImage.key),
  sourcePictureId: text('source_picture_id')
    .references(() => CardImageSourceFile.sourcePictureId),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
}, table => [
  index('card_image_associations_manual_asset_key_idx').on(table.manualAssetKey),
  index('card_image_associations_source_picture_id_idx').on(table.sourcePictureId),
  check(
    'card_image_associations_has_image_chk',
    sql`${table.manualAssetKey} is not null or ${table.sourcePictureId} is not null`,
  ),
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
