import type { DownloadPreview } from '@tcg-cards/model/pokemon/card-image';

/** Persisted checkpoint token version for a resumable bulk download stage. */
export const downloadProgressTokenVersion = 1;

/** Reason recorded on a checkpoint when the task paused itself. */
export type DownloadPauseReason = 'disk_reserve';

/** Durable counters and pause reason restored across pause, shutdown and restart. */
export interface DownloadProgressToken {
  version:        1;
  total:          number;
  processed:      number;
  downloaded:     number;
  skipped:        number;
  failed:         number;
  targetsUpdated: number;
  pauseReason:    DownloadPauseReason | null;
  preview: {
    targetCount:         number;
    noSourceTargetCount: number;
    sourcedTargetCount:  number;
  };
}

/** Builds the initial checkpoint counters for one fresh download plan. */
export function createDownloadProgressToken(
  preview: DownloadPreview,
  total: number,
): DownloadProgressToken {
  return {
    version:        downloadProgressTokenVersion,
    total,
    processed:      0,
    downloaded:     0,
    skipped:        0,
    failed:         0,
    targetsUpdated: 0,
    pauseReason:    null,
    preview:        {
      targetCount:         preview.targetCount,
      noSourceTargetCount: preview.noSourceTargetCount,
      sourcedTargetCount:  preview.sourcedTargetCount,
    },
  };
}

/** Reports whether a value is a non-negative safe integer. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Restores a persisted checkpoint token, ignoring malformed legacy values. */
export function parseDownloadProgressToken(value: unknown): DownloadProgressToken | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.version !== downloadProgressTokenVersion) return null;
  if (!isCount(record.total)
    || !isCount(record.processed)
    || !isCount(record.downloaded)
    || !isCount(record.skipped)
    || !isCount(record.failed)
    || !isCount(record.targetsUpdated)) {
    return null;
  }
  const pauseReason = record.pauseReason;
  if (pauseReason !== null && pauseReason !== 'disk_reserve') return null;
  const preview = record.preview;
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) return null;
  const previewRecord = preview as Record<string, unknown>;
  if (!isCount(previewRecord.targetCount)
    || !isCount(previewRecord.noSourceTargetCount)
    || !isCount(previewRecord.sourcedTargetCount)) {
    return null;
  }
  return {
    version:        downloadProgressTokenVersion,
    total:          record.total,
    processed:      record.processed,
    downloaded:     record.downloaded,
    skipped:        record.skipped,
    failed:         record.failed,
    targetsUpdated: record.targetsUpdated,
    pauseReason:    pauseReason as DownloadPauseReason | null,
    preview:        {
      targetCount:         previewRecord.targetCount,
      noSourceTargetCount: previewRecord.noSourceTargetCount,
      sourcedTargetCount:  previewRecord.sourcedTargetCount,
    },
  };
}
