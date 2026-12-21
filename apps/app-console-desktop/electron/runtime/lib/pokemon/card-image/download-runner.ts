import type { DownloadTaskResult } from '@tcg-cards/model/pokemon/card-image';

import type { DownloadPlan } from './download-plan';
import { downloadSourceImage, type Repository } from './pipeline';
import { CardImageSourceError, type ImageFetcher } from './source';

/** Persistence hooks for download items and target image associations. */
export interface DownloadItemPersistence {
  createItems(sourceIds: readonly string[], at: Date): Promise<void>;
  completeItem(sourceId: string, attempts: number, completedAt: Date): Promise<void>;
  failItem(
    sourceId: string,
    attempts: number,
    errorCode: string,
    errorMessage: string,
    at: Date,
  ): Promise<void>;
  bindTargets(sourceId: string, targetIds: readonly string[], now: Date): Promise<number>;
}

/** Inputs for one batch download execution over a resolved plan. */
export interface ExecuteDownloadPlanOptions {
  plan:        DownloadPlan;
  imageRoot:   string;
  template:    string;
  repository:  Repository;
  persistence: DownloadItemPersistence;
  fetcher?:    ImageFetcher;
  timeoutMs?:  number;
  now?:        () => Date;
  onProgress?: (done: number, total: number) => Promise<void> | void;
}

/**
 * Processes unique source ids once, skipping ready files, isolating failures per
 * source and binding every target sharing a downloaded source to its file.
 */
export async function executeDownloadPlan(
  options: ExecuteDownloadPlanOptions,
): Promise<DownloadTaskResult> {
  const now = options.now ?? (() => new Date());
  const total = options.plan.sourceIds.length;
  await options.persistence.createItems(options.plan.sourceIds, now());

  let downloadedSourceCount = 0;
  let skippedSourceCount = 0;
  let failedSourceCount = 0;
  let targetsUpdated = 0;

  for (const [index, sourceId] of options.plan.sourceIds.entries()) {
    const targetIds = options.plan.targetIdsBySource.get(sourceId) ?? [];
    try {
      const result = await downloadSourceImage({
        imageRoot:  options.imageRoot,
        template:   options.template,
        repository: options.repository,
        fetcher:    options.fetcher,
        timeoutMs:  options.timeoutMs,
        now,
      }, sourceId);
      const attempts = result.status === 'downloaded' ? 1 : 0;
      targetsUpdated += await options.persistence.bindTargets(sourceId, targetIds, now());
      await options.persistence.completeItem(sourceId, attempts, now());
      if (result.status === 'downloaded') {
        downloadedSourceCount++;
      } else {
        skippedSourceCount++;
      }
    } catch (error) {
      failedSourceCount++;
      const errorCode = error instanceof CardImageSourceError ? error.code : 'UNEXPECTED_ERROR';
      const errorMessage = error instanceof Error ? error.message : '下载卡图失败。';
      await options.persistence.failItem(sourceId, 1, errorCode, errorMessage, now());
    }
    await options.onProgress?.(index + 1, total);
  }

  return {
    targetCount:         options.plan.preview.targetCount,
    noSourceTargetCount: options.plan.preview.noSourceTargetCount,
    sourcedTargetCount:  options.plan.preview.sourcedTargetCount,
    uniqueSourceCount:   total,
    downloadedSourceCount,
    skippedSourceCount,
    failedSourceCount,
    targetsUpdated,
  };
}
