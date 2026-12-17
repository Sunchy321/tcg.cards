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

import { dataSchema } from '../../shared/pokemon/schema';

/** Terminal and pending states recorded for one table within a CardCorpus import task. */
export const cardCorpusImportStatus = dataSchema.enum('card_corpus_import_status', [
  'completed',
  'failed',
  'skipped',
  'not_run',
]);

/** Per-object change kinds recorded after the first successful table import. */
export const cardCorpusChangeType = dataSchema.enum('card_corpus_change_type', [
  'inserted',
  'updated',
  'deleted',
]);

/** One source-specific diagnostic sample with its file, record identity and reason. */
export interface CardCorpusDiagnosticSample {
  file:     string;
  recordId: string;
  reason:   string;
}

/** Diagnostics for one warning type, retaining the total and the first 20 samples. */
export interface CardCorpusDiagnosticGroup {
  type:    string;
  total:   number;
  samples: CardCorpusDiagnosticSample[];
}

/** Current metadata category snapshots keyed by metadata kind. */
export const CardCorpusMetadata = dataSchema.table('cardcorpus_metadata', {
  kind: text('kind').primaryKey(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash: text('hash').notNull(),
}, table => [
  check('cardcorpus_metadata_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current set snapshots keyed by the complete source set identifier. */
export const CardCorpusSet = dataSchema.table('cardcorpus_sets', {
  setId:       text('set_id').primaryKey(),
  catalog:     text('catalog').notNull(),
  language:    text('language').notNull(),
  name:        text('name').notNull(),
  englishName: text('english_name').notNull(),
  code:        text('code'),
  eraId:       text('era_id'),
  data:        jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:        text('hash').notNull(),
}, table => [
  check('cardcorpus_sets_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current card snapshots keyed by set identifier and leading-zero-preserving card identifier. */
export const CardCorpusCard = dataSchema.table('cardcorpus_cards', {
  setId:       text('set_id').notNull(),
  cardId:      text('card_id').notNull(),
  language:    text('language').notNull(),
  name:        text('name').notNull(),
  englishName: text('english_name'),
  cardType:    text('card_type'),
  number:      text('number'),
  playId:      text('play_id'),
  paintingId:  text('painting_id'),
  data:        jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:        text('hash').notNull(),
}, table => [
  primaryKey({ columns: [table.setId, table.cardId] }),
  check('cardcorpus_cards_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current printed text snapshots keyed by set identifier and source card identifier. */
export const CardCorpusText = dataSchema.table('cardcorpus_texts', {
  setId:   text('set_id').notNull(),
  cardId:  text('card_id').notNull(),
  checked: text('checked').notNull(),
  data:    jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:    text('hash').notNull(),
}, table => [
  primaryKey({ columns: [table.setId, table.cardId] }),
  check('cardcorpus_texts_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current play group snapshots keyed by the source play identifier. */
export const CardCorpusPlay = dataSchema.table('cardcorpus_plays', {
  playId: text('play_id').primaryKey(),
  name:   text('name').notNull(),
  data:   jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:   text('hash').notNull(),
}, table => [
  check('cardcorpus_plays_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Ordered card membership of one play group, compared by structured fields only. */
export const CardCorpusPlayMember = dataSchema.table('cardcorpus_play_members', {
  playId:   text('play_id').notNull(),
  setId:    text('set_id').notNull(),
  cardId:   text('card_id').notNull(),
  position: integer('position').notNull(),
  basis:    text('basis'),
}, table => [
  primaryKey({ columns: [table.playId, table.setId, table.cardId] }),
  check('cardcorpus_play_members_position_nonnegative_chk', sql`${table.position} >= 0`),
]);

/** Current painting snapshots keyed by the source painting identifier. */
export const CardCorpusPainting = dataSchema.table('cardcorpus_paintings', {
  paintingId:       text('painting_id').primaryKey(),
  firstPrintSetId:  text('first_print_set_id').notNull(),
  firstPrintCardId: text('first_print_card_id').notNull(),
  data:             jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:             text('hash').notNull(),
}, table => [
  check('cardcorpus_paintings_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Card groups printed with one painting, retaining snapshot-local subgroup and member order. */
export const CardCorpusPaintingMember = dataSchema.table('cardcorpus_painting_members', {
  paintingId: text('painting_id').notNull(),
  setId:      text('set_id').notNull(),
  cardId:     text('card_id').notNull(),
  groupIndex: integer('group_index').notNull(),
  position:   integer('position').notNull(),
}, table => [
  primaryKey({ columns: [table.paintingId, table.setId, table.cardId] }),
  check('cardcorpus_painting_members_group_index_nonnegative_chk', sql`${table.groupIndex} >= 0`),
  check('cardcorpus_painting_members_position_nonnegative_chk', sql`${table.position} >= 0`),
]);

/** Directed cross-catalog counterparts, keyed by source print and target catalog. */
export const CardCorpusCounterpart = dataSchema.table('cardcorpus_counterparts', {
  setId:         text('set_id').notNull(),
  cardId:        text('card_id').notNull(),
  targetCatalog: text('target_catalog').notNull(),
  targetSetId:   text('target_set_id').notNull(),
  targetCardId:  text('target_card_id').notNull(),
  printCount:    integer('print_count').notNull(),
  via:           text('via'),
}, table => [
  primaryKey({ columns: [table.setId, table.cardId, table.targetCatalog] }),
  check('cardcorpus_counterparts_print_count_positive_chk', sql`${table.printCount} >= 1`),
  check('cardcorpus_counterparts_via_chk', sql`${table.via} is null or ${table.via} in ('original', 'reprint')`),
]);

/** Current species snapshots keyed by National Pokédex number, including their forms. */
export const CardCorpusSpecies = dataSchema.table('cardcorpus_species', {
  dex:        integer('dex').primaryKey(),
  name:       text('name').notNull(),
  generation: integer('generation').notNull(),
  familyId:   text('family_id').notNull(),
  data:       jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:       text('hash').notNull(),
}, table => [
  check('cardcorpus_species_dex_positive_chk', sql`${table.dex} >= 1`),
  check('cardcorpus_species_generation_positive_chk', sql`${table.generation} >= 1`),
  check('cardcorpus_species_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current evolution family snapshots keyed by the source family identifier. */
export const CardCorpusFamily = dataSchema.table('cardcorpus_families', {
  familyId: text('family_id').primaryKey(),
  data:     jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:     text('hash').notNull(),
}, table => [
  check('cardcorpus_families_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current artist snapshots keyed by the source artist identifier. */
export const CardCorpusArtist = dataSchema.table('cardcorpus_artists', {
  artistId: text('artist_id').primaryKey(),
  name:     text('name').notNull(),
  data:     jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:     text('hash').notNull(),
}, table => [
  check('cardcorpus_artists_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current character snapshots keyed by the source character identifier. */
export const CardCorpusCharacter = dataSchema.table('cardcorpus_characters', {
  characterId: text('character_id').primaryKey(),
  name:        text('name').notNull(),
  data:        jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:        text('hash').notNull(),
}, table => [
  check('cardcorpus_characters_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current distribution snapshots keyed by source distribution id, including their series pointer. */
export const CardCorpusDistribution = dataSchema.table('cardcorpus_distributions', {
  distributionId: text('distribution_id').primaryKey(),
  name:           text('name').notNull(),
  category:       text('category').notNull(),
  seriesId:       text('series_id'),
  data:           jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:           text('hash').notNull(),
}, table => [
  check('cardcorpus_distributions_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Current distribution series snapshots keyed by source series id. */
export const CardCorpusDistributionSeries = dataSchema.table('cardcorpus_distribution_series', {
  seriesId: text('series_id').primaryKey(),
  name:     text('name').notNull(),
  category: text('category').notNull(),
  data:     jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:     text('hash').notNull(),
}, table => [
  check('cardcorpus_distribution_series_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** External card identifiers, scoped by platform and optional language, with paired target or unpaired reason. */
export const CardCorpusExternalId = dataSchema.table('cardcorpus_external_ids', {
  platform:        text('platform').notNull(),
  languageScope:   text('language_scope').notNull().default(''),
  externalId:      text('external_id').notNull(),
  status:          text('status').notNull(),
  targetKind:      text('target_kind'),
  targetSetId:     text('target_set_id'),
  targetCardId:    text('target_card_id'),
  targetVariantId: text('target_variant_id'),
  reason:          text('reason'),
  data:            jsonb('data').$type<Record<string, unknown> | string>().notNull(),
  hash:            text('hash').notNull(),
}, table => [
  primaryKey({ columns: [table.platform, table.languageScope, table.externalId] }),
  check(
    'cardcorpus_external_ids_platform_chk',
    sql`${table.platform} in ('pokemontcg-io', 'tcgdex', 'tcgplayer', 'cardmarket')`,
  ),
  check(
    'cardcorpus_external_ids_status_chk',
    sql`${table.status} in ('paired', 'checked', 'not_yet')`,
  ),
  check(
    'cardcorpus_external_ids_target_kind_chk',
    sql`${table.targetKind} is null or ${table.targetKind} in ('card', 'variant')`,
  ),
  check(
    'cardcorpus_external_ids_pairing_chk',
    sql`(
      ${table.status} = 'paired'
      and ${table.targetKind} in ('card', 'variant')
      and ${table.targetSetId} is not null
      and ${table.targetCardId} is not null
      and ${table.reason} is null
      and ((${table.targetKind} = 'variant' and ${table.targetVariantId} is not null)
        or (${table.targetKind} = 'card' and ${table.targetVariantId} is null))
    ) or (
      ${table.status} in ('checked', 'not_yet')
      and ${table.targetKind} is null
      and ${table.targetSetId} is null
      and ${table.targetCardId} is null
      and ${table.targetVariantId} is null
      and ${table.reason} is not null
    )`,
  ),
  check('cardcorpus_external_ids_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Marketplace product associations split into card-level and variant-level rows. */
export const CardCorpusMarketplace = dataSchema.table('cardcorpus_marketplaces', {
  setId:                 text('set_id').notNull(),
  cardId:                text('card_id').notNull(),
  targetKind:            text('target_kind').notNull(),
  variantId:             text('variant_id').notNull(),
  tcgplayerProductIds:   integer('tcgplayer_product_ids').array(),
  cardmarketProductIds:  integer('cardmarket_product_ids').array(),
  tcgplayerProductId:    integer('tcgplayer_product_id'),
  tcgplayerSubtype:      text('tcgplayer_subtype'),
  cardmarketProductId:   integer('cardmarket_product_id'),
  cardmarketReverseHolo: boolean('cardmarket_reverse_holo'),
  data:                  jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:                  text('hash').notNull(),
}, table => [
  primaryKey({ columns: [table.setId, table.cardId, table.targetKind, table.variantId] }),
  check(
    'cardcorpus_marketplaces_target_kind_chk',
    sql`${table.targetKind} in ('card', 'variant')`,
  ),
  check(
    'cardcorpus_marketplaces_shape_chk',
    sql`((
      ${table.targetKind} = 'card'
      and ${table.variantId} = ''
      and ${table.tcgplayerProductId} is null
      and ${table.tcgplayerSubtype} is null
      and ${table.cardmarketProductId} is null
      and ${table.cardmarketReverseHolo} is null
    ) or (
      ${table.targetKind} = 'variant'
      and ${table.variantId} <> ''
      and ${table.tcgplayerProductIds} is null
      and ${table.cardmarketProductIds} is null
    ))`,
  ),
  check('cardcorpus_marketplaces_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** Retired source addresses and their move, merge, split or removal declarations. */
export const CardCorpusMoved = dataSchema.table('cardcorpus_moved', {
  addressKey:      text('address_key').primaryKey(),
  kind:            text('kind').notNull(),
  setId:           text('set_id'),
  cardId:          text('card_id'),
  addressId:       text('address_id').notNull(),
  declaration:     text('declaration').notNull(),
  targetKind:      text('target_kind'),
  targetSetId:     text('target_set_id'),
  targetCardId:    text('target_card_id'),
  targetAddressId: text('target_address_id'),
  targets:         jsonb('targets').$type<Array<Record<string, unknown>>>().notNull(),
  data:            jsonb('data').$type<Record<string, unknown>>().notNull(),
  hash:            text('hash').notNull(),
}, table => [
  check(
    'cardcorpus_moved_kind_chk',
    sql`${table.kind} in ('catalog', 'set', 'card', 'variant', 'painting')`,
  ),
  check(
    'cardcorpus_moved_declaration_chk',
    sql`${table.declaration} in ('merged', 'moved', 'split', 'removed')`,
  ),
  check(
    'cardcorpus_moved_target_kind_chk',
    sql`${table.targetKind} is null or ${table.targetKind} in ('catalog', 'set', 'card', 'variant', 'painting')`,
  ),
  check(
    'cardcorpus_moved_declaration_shape_chk',
    sql`(
      ${table.declaration} in ('merged', 'moved')
      and ${table.targetKind} is not null
      and ${table.targetAddressId} is not null
      and jsonb_array_length(${table.targets}) = 1
    ) or (
      ${table.declaration} = 'split'
      and ${table.targetKind} is null
      and ${table.targetSetId} is null
      and ${table.targetCardId} is null
      and ${table.targetAddressId} is null
      and jsonb_array_length(${table.targets}) >= 2
    ) or (
      ${table.declaration} = 'removed'
      and ${table.targetKind} is null
      and ${table.targetSetId} is null
      and ${table.targetCardId} is null
      and ${table.targetAddressId} is null
      and jsonb_array_length(${table.targets}) = 0
    )`,
  ),
  check('cardcorpus_moved_hash_format_chk', sql`${table.hash} ~ '^[0-9a-f]{64}$'`),
]);

/** One table's execution record inside a desktop CardCorpus import task. */
export const CardCorpusImport = dataSchema.table('cardcorpus_imports', {
  id:        uuid('id').primaryKey().defaultRandom(),
  taskRunId: uuid('task_run_id').notNull(),

  tableName:        text('table_name').notNull(),
  commit:           text('commit').notNull(),
  structureVersion: text('structure_version').notNull(),
  importerVersion:  text('importer_version').notNull(),
  dryRun:           boolean('dry_run').notNull().default(false),
  status:           cardCorpusImportStatus('status').notNull().default('not_run'),

  insertedCount:  integer('inserted_count').notNull().default(0),
  updatedCount:   integer('updated_count').notNull().default(0),
  deletedCount:   integer('deleted_count').notNull().default(0),
  unchangedCount: integer('unchanged_count').notNull().default(0),

  diagnostics: jsonb('diagnostics').$type<CardCorpusDiagnosticGroup[]>().notNull().default([]),
  error:       text('error'),

  fileCount: integer('file_count').notNull().default(0),
  byteCount: bigint('byte_count', { mode: 'number' }).notNull().default(0),
  parseMs:   integer('parse_ms').notNull().default(0),
  stageMs:   integer('stage_ms').notNull().default(0),
  mergeMs:   integer('merge_ms').notNull().default(0),
  totalMs:   integer('total_ms').notNull().default(0),

  startedAt:  timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
}, table => [
  uniqueIndex('cardcorpus_imports_task_run_table_uq').on(table.taskRunId, table.tableName),
  index('cardcorpus_imports_table_success_idx').on(table.tableName, table.status, table.dryRun, table.finishedAt),
  check('cardcorpus_imports_inserted_count_nonnegative_chk', sql`${table.insertedCount} >= 0`),
  check('cardcorpus_imports_updated_count_nonnegative_chk', sql`${table.updatedCount} >= 0`),
  check('cardcorpus_imports_deleted_count_nonnegative_chk', sql`${table.deletedCount} >= 0`),
  check('cardcorpus_imports_unchanged_count_nonnegative_chk', sql`${table.unchangedCount} >= 0`),
  check('cardcorpus_imports_file_count_nonnegative_chk', sql`${table.fileCount} >= 0`),
  check('cardcorpus_imports_byte_count_nonnegative_chk', sql`${table.byteCount} >= 0`),
  check('cardcorpus_imports_parse_ms_nonnegative_chk', sql`${table.parseMs} >= 0`),
  check('cardcorpus_imports_stage_ms_nonnegative_chk', sql`${table.stageMs} >= 0`),
  check('cardcorpus_imports_merge_ms_nonnegative_chk', sql`${table.mergeMs} >= 0`),
  check('cardcorpus_imports_total_ms_nonnegative_chk', sql`${table.totalMs} >= 0`),
]);

/** Per-object source change records; the original payload is recovered from Git by batch commit. */
export const CardCorpusChange = dataSchema.table('cardcorpus_changes', {
  id:       uuid('id').primaryKey().defaultRandom(),
  importId: uuid('import_id')
    .notNull()
    .references(() => CardCorpusImport.id),

  tableName:  text('table_name').notNull(),
  sourceKey:  jsonb('source_key').$type<Record<string, string>>().notNull(),
  changeType: cardCorpusChangeType('change_type').notNull(),
  beforeHash: text('before_hash'),
  afterHash:  text('after_hash'),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index('cardcorpus_changes_import_idx').on(table.importId),
  index('cardcorpus_changes_table_source_key_idx').on(table.tableName, table.sourceKey),
  check(
    'cardcorpus_changes_before_hash_format_chk',
    sql`${table.beforeHash} is null or ${table.beforeHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'cardcorpus_changes_after_hash_format_chk',
    sql`${table.afterHash} is null or ${table.afterHash} ~ '^[0-9a-f]{64}$'`,
  ),
  check(
    'cardcorpus_changes_hash_presence_chk',
    sql`(${table.changeType} = 'inserted' and ${table.beforeHash} is null and ${table.afterHash} is not null)
      or (${table.changeType} = 'updated' and ${table.beforeHash} is not null and ${table.afterHash} is not null)
      or (${table.changeType} = 'deleted' and ${table.beforeHash} is not null and ${table.afterHash} is null)`,
  ),
]);
