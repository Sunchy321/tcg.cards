import { z } from 'zod';

import { locale } from './schema/basic';

/** Local file formats accepted for Pokémon card images. */
export const format = z.enum(['avif', 'png', 'jpeg', 'webp']);

/** Provenance recorded for one local card image file. */
export const source = z.enum(['cardcorpus', 'manual']);

/** Whether a source variant owns its front picture, borrows another picture, or has none. */
export const pictureStatus = z.enum(['own', 'borrowed', 'missing']);

/** Target slot classification for an unprojected source variant or one projected print slot. */
export const slotKind = z.enum(['source', 'default', 'finish']);

/** Review kinds awaiting maintainer confirmation. */
export const reviewKind = z.enum([
  'source_update_conflict',
  'source_withdrawn',
  'association_ambiguous',
]);

/** Lifecycle of one pending or previously handled image review. */
export const reviewStatus = z.enum(['pending', 'resolved', 'superseded']);

/** Decisions a maintainer can record while resolving an image review. */
export const reviewResolution = z.enum([
  'keep_manual',
  'use_source',
  'keep_current',
  'assign_target',
]);

/** Manual image operations recorded in the target history. */
export const manualAction = z.enum([
  'upload',
  'replace',
  'restore_source',
  'restore_history',
]);

/** Lifecycle states recorded for one source image inside a download task. */
export const downloadItemStatus = z.enum(['pending', 'completed', 'failed']);

/** Compact descriptor of one locally stored card image file. */
export const fileDescriptor = z.strictObject({
  key:        z.string(),
  format,
  source,
  sha256:     z.string().regex(/^[0-9a-f]{64}$/),
  width:      z.int().positive(),
  height:     z.int().positive(),
  byteSize:   z.int().positive(),
  verifiedAt: z.string().nullable(),
});

/** Materialized source variant facts, including its own front picture when present. */
export const sourceVariant = z.strictObject({
  sourceSetId:      z.string(),
  sourceCardId:     z.string(),
  variantId:        z.string(),
  language:         z.string(),
  finish:           z.string(),
  isDefaultVariant: z.boolean(),
  splitKey:         z.string(),
  pictureStatus,
  sourcePictureId:  z.string().nullable(),
});

/** One locatable image target, either an unprojected source variant or a projected print slot. */
export const target = z.strictObject({
  id:              z.uuid(),
  sourceSetId:     z.string(),
  sourceCardId:    z.string(),
  sourceVariantId: z.string(),
  slotKind,
  finish:          z.string().nullable(),
  printCardId:     z.string().nullable(),
  printSet:        z.string().nullable(),
  printNumber:     z.string().nullable(),
  printLang:       z.string().nullable(),
  sourcePictureId: z.string().nullable(),
  active:          z.boolean(),
});

/** Active manual override and accepted source image for one target. */
export const association = z.strictObject({
  targetId:        z.uuid(),
  manualAssetKey:  z.string().nullable(),
  sourcePictureId: z.string().nullable(),
});

/** One manual upload, replacement, restore or source-restore history entry. */
export const manualHistoryEntry = z.strictObject({
  id:                      z.uuid(),
  targetId:                z.uuid(),
  action:                  manualAction,
  printCardId:             z.string().nullable(),
  printSet:                z.string().nullable(),
  printNumber:             z.string().nullable(),
  printLang:               z.string().nullable(),
  sourceSetId:             z.string(),
  sourceCardId:            z.string(),
  sourceVariantId:         z.string(),
  previousAssetKey:        z.string().nullable(),
  previousManualAssetKey:  z.string().nullable(),
  previousSourcePictureId: z.string().nullable(),
  assetKey:                z.string().nullable(),
  sourcePictureId:         z.string().nullable(),
  createdAt:               z.string(),
});

/** One history entry with whether its stored image file is still available for restore. */
export const manualHistoryItem = z.strictObject({
  ...manualHistoryEntry.shape,
  assetAvailable: z.boolean(),
});

/** Result of one manual upload, replacement, source restore or history restore. */
export const manualImageResult = z.strictObject({
  targetId:        z.uuid(),
  action:          manualAction,
  assetKey:        z.string().nullable(),
  sourcePictureId: z.string().nullable(),
});

/** Request to upload one original image file as a manual image for one target. */
export const manualImageUploadInput = z.strictObject({
  targetId:    z.uuid(),
  bytesBase64: z.string().min(1),
});

/** Request selecting one target whose manual history should be listed. */
export const manualHistoryQuery = z.strictObject({
  targetId: z.uuid(),
});

/** Request to restore one still-available historical manual image. */
export const manualHistoryRestoreInput = z.strictObject({
  targetId:  z.uuid(),
  historyId: z.uuid(),
});

/** One candidate target shown when a source image has ambiguous Print ownership. */
export const reviewCandidate = z.strictObject({
  targetId:    z.uuid().nullable(),
  printCardId: z.string().nullable(),
  printSet:    z.string().nullable(),
  printNumber: z.string().nullable(),
  printLang:   z.string().nullable(),
  slotKind,
  finish:      z.string().nullable(),
});

/** One pending or resolved image review with comparison and resolution facts. */
export const review = z.strictObject({
  id:                       z.uuid(),
  targetId:                 z.uuid(),
  kind:                     reviewKind,
  status:                   reviewStatus,
  currentAssetKey:          z.string().nullable(),
  currentSourcePictureId:   z.string().nullable(),
  candidateSourcePictureId: z.string().nullable(),
  candidateAssetKey:        z.string().nullable(),
  candidates:               z.array(reviewCandidate),
  resolution:               reviewResolution.nullable(),
  resolutionDetail:         z.record(z.string(), z.unknown()),
  resolvedAt:               z.string().nullable(),
  createdAt:                z.string(),
  updatedAt:                z.string(),
});

/** Decisions a maintainer can record from the pending confirmation page. */
export const reviewDecision = z.enum(['keep_manual', 'use_source', 'keep_current', 'assign_target']);

/** One pending review enriched with target details and local preview images. */
export const reviewItem = z.strictObject({
  ...review.shape,
  cardName:                z.string().nullable(),
  slotKind,
  finish:                  z.string().nullable(),
  printCardId:             z.string().nullable(),
  printSet:                z.string().nullable(),
  printNumber:             z.string().nullable(),
  printLang:               z.string().nullable(),
  currentReady:            z.boolean(),
  candidateReady:          z.boolean(),
  currentPreviewDataUrl:   z.string().nullable(),
  candidatePreviewDataUrl: z.string().nullable(),
});

/** Pending review payload returned by the desktop confirmation page query. */
export const reviewWorkspace = z.strictObject({
  imageRootConfigured: z.boolean(),
  reviews:             z.array(reviewItem),
});

/** Request resolving one pending card-image review with a maintainer decision. */
export const reviewResolutionInput = z.strictObject({
  reviewId:          z.uuid(),
  resolution:        reviewDecision,
  candidateTargetId: z.uuid().optional(),
});

/** Persisted concurrency, retry and disk-reserve settings for downloads. */
export const downloadSettings = z.strictObject({
  concurrency:  z.int().positive(),
  reserveBytes: z.int().nonnegative(),
  timeoutMs:    z.int().positive(),
  maxRetries:   z.int().nonnegative(),
});

/** Adjustable download limits accepted from the desktop settings card. */
export const downloadSettingsUpdate = z.strictObject({
  concurrency:  z.int().min(1).max(16),
  reserveBytes: z.int().nonnegative(),
});

/** Free-space status for the configured card image volume. */
export const downloadDiskStatus = z.strictObject({
  availableBytes: z.int().nonnegative().nullable(),
  reserveBytes:   z.int().nonnegative(),
  belowReserve:   z.boolean(),
});

/** Per-source item outcome inside one download task. */
export const downloadItem = z.strictObject({
  taskRunId:       z.uuid(),
  sourcePictureId: z.string(),
  status:          downloadItemStatus,
  attempts:        z.int().nonnegative(),
  errorCode:       z.string().nullable(),
  errorMessage:    z.string().nullable(),
  completedAt:     z.string().nullable(),
});

/** Snapshot retained after a local file is removed by manual cleanup. */
export const cleanupHistoryEntry = z.strictObject({
  id:        z.uuid(),
  assetKey:  z.string(),
  sha256:    z.string(),
  format,
  byteSize:  z.int().positive(),
  cleanedAt: z.string(),
});

/** Health outcome reported by a fast existence check or an optional full verification. */
export const fileHealth = z.enum([
  'ok',
  'missing',
  'size_mismatch',
  'hash_mismatch',
  'decode_failed',
]);

/** One local card image file with its ledger facts, protection state and check outcome. */
export const fileEntry = z.strictObject({
  key:              z.string(),
  format,
  source:           source.nullable(),
  sha256:           z.string().regex(/^[0-9a-f]{64}$/),
  byteSize:         z.int().positive(),
  actualByteSize:   z.int().nonnegative().nullable(),
  tracked:          z.boolean(),
  protected:        z.boolean(),
  health:           fileHealth,
  verifiedAt:       z.string().nullable(),
  sourcePictureIds: z.array(z.string()),
});

/** Aggregate local file usage and check counts for the file management page. */
export const fileSummary = z.strictObject({
  totalFiles:          z.int().nonnegative(),
  totalBytes:          z.int().nonnegative(),
  trackedFiles:        z.int().nonnegative(),
  untrackedFiles:      z.int().nonnegative(),
  okFiles:             z.int().nonnegative(),
  missingFiles:        z.int().nonnegative(),
  sizeMismatchedFiles: z.int().nonnegative(),
  hashMismatchedFiles: z.int().nonnegative(),
  decodeFailedFiles:   z.int().nonnegative(),
});

/** File management state returned by the desktop runtime after a fast or full check. */
export const fileWorkspace = z.strictObject({
  imageRootConfigured: z.boolean(),
  checkedAt:           z.string(),
  summary:             fileSummary,
  issues:              z.array(fileEntry),
  cleanupHistory:      z.array(cleanupHistoryEntry),
});

/** One local file without any protecting reference that manual cleanup can remove. */
export const cleanupCandidate = z.strictObject({
  key:            z.string(),
  format,
  source:         source.nullable(),
  sha256:         z.string().regex(/^[0-9a-f]{64}$/),
  byteSize:       z.int().positive(),
  actualByteSize: z.int().nonnegative().nullable(),
  tracked:        z.boolean(),
});

/** Result of scanning the local image root for unreferenced cleanup candidates. */
export const cleanupScan = z.strictObject({
  scannedAt:        z.string(),
  candidates:       z.array(cleanupCandidate),
  reclaimableBytes: z.int().nonnegative(),
});

/** Request to manually clean selected unreferenced local image files. */
export const cleanupInput = z.strictObject({
  keys: z.array(z.string().min(1)).min(1),
});

/** Outcome of one manual cleanup; protected keys are reported as skipped. */
export const cleanupResult = z.strictObject({
  cleanedCount: z.int().nonnegative(),
  cleanedBytes: z.int().nonnegative(),
  skippedCount: z.int().nonnegative(),
  skippedKeys:  z.array(z.string()),
});

/** Request to redownload one corrupted or missing source image. */
export const sourceRedownloadInput = z.strictObject({
  sourcePictureId: z.string().regex(/^[0-9a-f]{32}$/),
});

/** Outcome of manually redownloading one source image. */
export const sourceRedownloadResult = z.strictObject({
  sourcePictureId: z.string(),
  assetKey:        z.string(),
  status:          z.enum(['downloaded', 'skipped']),
});

/** One target row shown on the desktop card-image page. */
export const workspaceTarget = z.strictObject({
  targetId:        z.uuid(),
  slotKind,
  finish:          z.string().nullable(),
  sourcePictureId: z.string().nullable(),
  ready:           z.boolean(),
  sourceReady:     z.boolean(),
  hasManual:       z.boolean(),
  /** True when a finish slot without its own image displays the print's default image. */
  fallback:        z.boolean(),
  resourceKey:     z.string().nullable(),
  previewDataUrl:  z.string().nullable(),
});

/** One print and its available default and finish image targets. */
export const workspacePrint = z.strictObject({
  cardId:      z.string(),
  cardName:    z.string().nullable(),
  set:         z.string(),
  number:      z.string(),
  lang:        z.string(),
  releaseDate: z.string().nullable(),
  rarity:      z.string().nullable(),
  targets:     z.array(workspaceTarget),
});

/** Card-image page workspace state returned by the desktop runtime. */
export const workspace = z.strictObject({
  imageRootConfigured:     z.boolean(),
  sourceTemplateAvailable: z.boolean(),
  availableFinishes:       z.array(z.string()),
  prints:                  z.array(workspacePrint),
});

/** Filter accepted by the card-image workspace query; finish accepts `default` or a finish code. */
export const workspaceQuery = z.strictObject({
  lang:        z.string().trim().min(1).optional(),
  set:         z.string().trim().min(1).optional(),
  number:      z.string().trim().min(1).optional(),
  finish:      z.string().trim().min(1).optional(),
  missingOnly: z.boolean().optional(),
  limit:       z.int().min(1).max(100).optional(),
});

/** Result returned after one single-target source download. */
export const downloadTargetResult = z.strictObject({
  targetId: z.uuid(),
  status:   z.enum(['downloaded', 'skipped']),
});

/** Which print slot kinds a batch download scope includes. */
export const downloadSlotScope = z.enum(['all', 'default', 'finish']);

/** Per-target lifecycle states selectable in the download status filter. */
export const downloadStatusFilter = z.enum(['missing', 'update', 'failed']);

/** Filters that select the batch download scope shared by preview and execution. */
export const downloadScope = z.strictObject({
  langs:              z.array(locale).optional(),
  sets:               z.array(z.string().min(1)).optional(),
  releaseDateFrom:    z.iso.date().nullable().optional(),
  releaseDateTo:      z.iso.date().nullable().optional(),
  slotScope:          downloadSlotScope.optional(),
  includeUnprojected: z.boolean().optional(),
  statuses:           z.array(downloadStatusFilter).optional(),
});

/** Aggregate preflight facts shown before a batch download starts. */
export const downloadPreview = z.strictObject({
  targetCount:              z.int().nonnegative(),
  noSourceTargetCount:      z.int().nonnegative(),
  sourcedTargetCount:       z.int().nonnegative(),
  notDownloadedTargetCount: z.int().nonnegative(),
  uniqueSourceCount:        z.int().nonnegative(),
  existingSourceCount:      z.int().nonnegative(),
  downloadSourceCount:      z.int().nonnegative(),
  estimatedBytes:           z.int().nonnegative(),
});

/** Covered-over-total ratio used by the download coverage summary. */
export const coverageRatio = z.strictObject({
  covered: z.int().nonnegative(),
  total:   z.int().nonnegative(),
});

/**
 * Coverage facts for one download scope. Default, finish and displayable
 * ratios count target associations; unique sources count deduplicated source
 * picture ids.
 */
export const downloadCoverage = z.strictObject({
  defaultImages:     coverageRatio,
  finishImages:      coverageRatio,
  displayableImages: coverageRatio,
  uniqueSources:     coverageRatio,
});

/** Preflight target counts, coverage ratios and target-volume space sufficiency. */
export const downloadPreflight = z.strictObject({
  preview:    downloadPreview,
  coverage:   downloadCoverage,
  disk:       downloadDiskStatus,
  sufficient: z.boolean().nullable(),
});

/** One selectable set in the batch download filters. */
export const downloadSetOption = z.strictObject({
  setId: z.string().min(1),
  name:  z.string(),
});

/** Filter options and readiness facts for the desktop batch download page. */
export const downloadOptions = z.strictObject({
  imageRootConfigured:     z.boolean(),
  sourceTemplateAvailable: z.boolean(),
  languages:               z.array(locale),
  sets:                    z.array(downloadSetOption),
});

/** Summary saved as the result of one batch download task run. */
export const downloadTaskResult = z.strictObject({
  targetCount:           z.int().nonnegative(),
  noSourceTargetCount:   z.int().nonnegative(),
  sourcedTargetCount:    z.int().nonnegative(),
  uniqueSourceCount:     z.int().nonnegative(),
  downloadedSourceCount: z.int().nonnegative(),
  skippedSourceCount:    z.int().nonnegative(),
  failedSourceCount:     z.int().nonnegative(),
  targetsUpdated:        z.int().nonnegative(),
});

export type Format = z.infer<typeof format>;
export type Source = z.infer<typeof source>;
export type PictureStatus = z.infer<typeof pictureStatus>;
export type SlotKind = z.infer<typeof slotKind>;
export type ReviewKind = z.infer<typeof reviewKind>;
export type ReviewStatus = z.infer<typeof reviewStatus>;
export type ReviewResolution = z.infer<typeof reviewResolution>;
export type ManualAction = z.infer<typeof manualAction>;
export type DownloadItemStatus = z.infer<typeof downloadItemStatus>;
export type FileDescriptor = z.infer<typeof fileDescriptor>;
export type SourceVariant = z.infer<typeof sourceVariant>;
export type Target = z.infer<typeof target>;
export type Association = z.infer<typeof association>;
export type ManualHistoryEntry = z.infer<typeof manualHistoryEntry>;
export type ManualHistoryItem = z.infer<typeof manualHistoryItem>;
export type ManualImageResult = z.infer<typeof manualImageResult>;
export type ManualImageUploadInput = z.infer<typeof manualImageUploadInput>;
export type ManualHistoryQuery = z.infer<typeof manualHistoryQuery>;
export type ManualHistoryRestoreInput = z.infer<typeof manualHistoryRestoreInput>;
export type ReviewCandidate = z.infer<typeof reviewCandidate>;
export type Review = z.infer<typeof review>;
export type ReviewDecision = z.infer<typeof reviewDecision>;
export type ReviewItem = z.infer<typeof reviewItem>;
export type ReviewWorkspace = z.infer<typeof reviewWorkspace>;
export type ReviewResolutionInput = z.infer<typeof reviewResolutionInput>;
export type DownloadSettings = z.infer<typeof downloadSettings>;
export type DownloadSettingsUpdate = z.infer<typeof downloadSettingsUpdate>;
export type DownloadDiskStatus = z.infer<typeof downloadDiskStatus>;
export type CoverageRatio = z.infer<typeof coverageRatio>;
export type DownloadCoverage = z.infer<typeof downloadCoverage>;
export type DownloadPreflight = z.infer<typeof downloadPreflight>;
export type DownloadItem = z.infer<typeof downloadItem>;
export type CleanupHistoryEntry = z.infer<typeof cleanupHistoryEntry>;
export type FileHealth = z.infer<typeof fileHealth>;
export type FileEntry = z.infer<typeof fileEntry>;
export type FileSummary = z.infer<typeof fileSummary>;
export type FileWorkspace = z.infer<typeof fileWorkspace>;
export type CleanupCandidate = z.infer<typeof cleanupCandidate>;
export type CleanupScan = z.infer<typeof cleanupScan>;
export type CleanupInput = z.infer<typeof cleanupInput>;
export type CleanupResult = z.infer<typeof cleanupResult>;
export type SourceRedownloadInput = z.infer<typeof sourceRedownloadInput>;
export type SourceRedownloadResult = z.infer<typeof sourceRedownloadResult>;
export type WorkspaceTarget = z.infer<typeof workspaceTarget>;
export type WorkspacePrint = z.infer<typeof workspacePrint>;
export type Workspace = z.infer<typeof workspace>;
export type WorkspaceQuery = z.infer<typeof workspaceQuery>;
export type DownloadTargetResult = z.infer<typeof downloadTargetResult>;
export type DownloadSlotScope = z.infer<typeof downloadSlotScope>;
export type DownloadStatusFilter = z.infer<typeof downloadStatusFilter>;
export type DownloadScope = z.infer<typeof downloadScope>;
export type DownloadPreview = z.infer<typeof downloadPreview>;
export type DownloadSetOption = z.infer<typeof downloadSetOption>;
export type DownloadOptions = z.infer<typeof downloadOptions>;
export type DownloadTaskResult = z.infer<typeof downloadTaskResult>;
