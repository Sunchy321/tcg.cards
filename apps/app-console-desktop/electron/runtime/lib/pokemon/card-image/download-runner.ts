import type {
  DownloadItemStatus,
  DownloadTaskResult,
} from '@tcg-cards/model/pokemon/card-image';

import { TaskBoundarySignal } from '../../../../task/registry';
import type { DownloadPlan } from './download-plan';
import type {
  DownloadPauseReason,
  DownloadProgressToken,
} from './download-progress';
import { downloadProgressTokenVersion } from './download-progress';
import { downloadSourceImage, type Repository } from './pipeline';
import { defaultDownloadSettings, maxDownloadConcurrency } from './settings';
import { CardImageSourceError, type ImageFetcher } from './source';

/** Base delay for exponential backoff between retried download attempts. */
const retryBaseDelayMs = 500;

/** Default interval between target-volume free-space checks while downloading. */
const diskCheckIntervalMs = 5000;

/** Persisted facts for one source item restored after a pause or restart. */
export interface DownloadItemState {
  status:   DownloadItemStatus;
  attempts: number;
}

/** Persistence hooks for download items and target image associations. */
export interface DownloadItemPersistence {
  createItems(sourceIds: readonly string[], at: Date): Promise<void>;
  listItemStates(): Promise<Map<string, DownloadItemState>>;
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

/** Callback saving a durable checkpoint before the task settles a boundary. */
export type DownloadCheckpointHandler = (
  token: DownloadProgressToken,
  progress: { done: number, total: number },
) => Promise<void> | void;

/** Inputs for one batch download execution over a resolved plan. */
export interface ExecuteDownloadPlanOptions {
  plan:                 DownloadPlan;
  imageRoot:            string;
  template:             string;
  repository:           Repository;
  persistence:          DownloadItemPersistence;
  fetcher?:             ImageFetcher;
  concurrency?:         number;
  timeoutMs?:           number;
  maxRetries?:          number;
  reserveBytes?:        number;
  retryBaseDelayMs?:    number;
  diskCheckIntervalMs?: number;
  /** Reads available bytes on the target volume; omitted disables disk checks. */
  diskProbe?:           () => Promise<number | null>;
  /** Restored durable counters from an interrupted or paused stage. */
  token?:               DownloadProgressToken | null;
  checkpoint?:          DownloadCheckpointHandler;
  now?:                 () => Date;
  clock?:               () => number;
  sleep?:               (milliseconds: number) => Promise<void>;
}

/** Concurrency gate that slows down on rate limits and wakes waiting callers on stop. */
export class DownloadConcurrencyLimiter {
  private active = 0;
  private limit:                   number;
  private blockedUntil = 0;
  private successes = 0;
  private waiters:                 (() => void)[] = [];
  private readonly maxConcurrency: number;
  private readonly clock:          () => number;
  private readonly sleep:          (milliseconds: number) => Promise<void>;

  /** Creates a limiter starting at the configured concurrency. */
  constructor(options: {
    maxConcurrency: number;
    clock:          () => number;
    sleep:          (milliseconds: number) => Promise<void>;
  }) {
    this.maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency));
    this.limit = this.maxConcurrency;
    this.clock = options.clock;
    this.sleep = options.sleep;
  }

  /** Reports the current effective concurrency. */
  get currentLimit(): number {
    return this.limit;
  }

  /** Waits for one request slot; returns false when the caller asked to stop. */
  async acquire(stopped?: () => boolean): Promise<boolean> {
    for (;;) {
      if (stopped?.()) return false;
      const wait = this.blockedUntil - this.clock();
      if (wait > 0) {
        await this.sleep(wait);
        continue;
      }
      if (this.active < this.limit) {
        this.active++;
        return true;
      }
      await new Promise<void>(resolve => this.waiters.push(resolve));
    }
  }

  /** Releases one acquired request slot and wakes waiting callers. */
  release(): void {
    this.active = Math.max(0, this.active - 1);
    this.wake();
  }

  /** Counts one successful download and gradually restores lowered concurrency. */
  recordSuccess(): void {
    if (this.limit >= this.maxConcurrency) {
      this.successes = 0;
      return;
    }
    this.successes++;
    while (this.successes >= this.maxConcurrency && this.limit < this.maxConcurrency) {
      this.successes -= this.maxConcurrency;
      this.limit++;
      this.wake();
    }
  }

  /** Lowers concurrency and blocks new requests until the rate-limit delay passes. */
  recordRateLimit(delayMs: number): void {
    this.limit = Math.max(1, Math.floor(this.limit / 2));
    this.successes = 0;
    this.blockedUntil = Math.max(this.blockedUntil, this.clock() + Math.max(0, delayMs));
    this.wake();
  }

  /** Wakes waiting callers so they can observe a stop request or freed capacity. */
  wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) wake();
  }
}

/** Computes exponential backoff after a failed attempt. */
export function computeRetryDelay(attempt: number, baseDelayMs: number = retryBaseDelayMs): number {
  const exponent = Math.max(0, attempt - 1);
  return baseDelayMs * 2 ** exponent;
}

/** Reports whether one thrown value is a task pause, cancel or shutdown boundary. */
function isBoundarySignal(error: unknown): error is Error {
  return error instanceof TaskBoundarySignal || (error instanceof Error && error.name === 'TaskBoundarySignal');
}

/** Validates a configured concurrency before starting worker loops. */
function resolveConcurrency(value: number | undefined): number {
  if (value == null) return defaultDownloadSettings.concurrency;
  if (!Number.isSafeInteger(value) || value < 1 || value > maxDownloadConcurrency) {
    throw new Error(`Download concurrency must be an integer between 1 and ${maxDownloadConcurrency}.`);
  }
  return value;
}

/** Validates the per-request timeout used for each download attempt. */
function resolveTimeout(value: number | undefined): number {
  if (value == null) return defaultDownloadSettings.timeoutMs;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error('Download timeout must be a positive integer.');
  }
  return value;
}

/** Validates how many retries are allowed after the initial attempt. */
function resolveMaxRetries(value: number | undefined): number {
  if (value == null) return defaultDownloadSettings.maxRetries;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Download max retries must be a non-negative integer.');
  }
  return value;
}

/** Validates the target-volume reserve threshold. */
function resolveReserveBytes(value: number | undefined): number {
  if (value == null) return defaultDownloadSettings.reserveBytes;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Download reserve bytes must be a non-negative integer.');
  }
  return value;
}

/**
 * Processes unique source ids with bounded concurrency, per-source retries,
 * rate-limit slowdown, periodic disk checks and durable checkpoints.
 *
 * A ready stored mapping is skipped without a request. Every persisted item is
 * restored on resume so completed or failed sources are not requested again;
 * items left pending by a pause or cancel are never counted as completed.
 */
export async function executeDownloadPlan(
  options: ExecuteDownloadPlanOptions,
): Promise<DownloadTaskResult> {
  const now = options.now ?? (() => new Date());
  const clock = options.clock ?? (() => Date.now());
  const sleep = options.sleep ?? ((milliseconds: number) => new Promise<void>(resolve => {
    setTimeout(resolve, milliseconds);
  }));
  const concurrency = resolveConcurrency(options.concurrency);
  const timeoutMs = resolveTimeout(options.timeoutMs);
  const maxRetries = resolveMaxRetries(options.maxRetries);
  const reserveBytes = resolveReserveBytes(options.reserveBytes);
  const baseDelay = options.retryBaseDelayMs ?? retryBaseDelayMs;
  const checkInterval = options.diskCheckIntervalMs ?? diskCheckIntervalMs;

  await options.persistence.createItems(options.plan.sourceIds, now());
  const states = await options.persistence.listItemStates();
  const restored = options.token;

  const preview = restored
    ? { ...restored.preview }
    : {
      targetCount:         options.plan.preview.targetCount,
      noSourceTargetCount: options.plan.preview.noSourceTargetCount,
      sourcedTargetCount:  options.plan.preview.sourcedTargetCount,
    };
  let total = 0;
  let processed = 0;
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;
  let targetsUpdated = restored?.targetsUpdated ?? 0;
  const skippedSourceIds = new Set<string>();

  if (states.size > 0) {
    for (const [sourceId, state] of states) {
      if (state.status === 'completed') {
        processed++;
        skippedSourceIds.add(sourceId);
        if (state.attempts > 0) downloaded++;
        else skipped++;
      } else if (state.status === 'failed') {
        processed++;
        skippedSourceIds.add(sourceId);
        failed++;
      }
    }
    total = Math.max(restored?.total ?? 0, states.size, options.plan.sourceIds.length, processed);
  } else if (restored) {
    total = Math.max(restored.total, restored.processed, options.plan.sourceIds.length);
    processed = restored.processed;
    downloaded = restored.downloaded;
    skipped = restored.skipped;
    failed = restored.failed;
  } else {
    total = options.plan.sourceIds.length;
  }

  const pendingSourceIds = options.plan.sourceIds.filter(sourceId => !skippedSourceIds.has(sourceId));

  /** Builds one checkpoint token from the latest in-memory counters. */
  function buildToken(pauseReason: DownloadPauseReason | null): DownloadProgressToken {
    total = Math.max(total, processed, options.plan.sourceIds.length);
    return {
      version: downloadProgressTokenVersion,
      total,
      processed,
      downloaded,
      skipped,
      failed,
      targetsUpdated,
      pauseReason,
      preview: { ...preview },
    };
  }

  /** Builds the final task result from the accumulated counters. */
  function buildResult(): DownloadTaskResult {
    return {
      targetCount:           preview.targetCount,
      noSourceTargetCount:   preview.noSourceTargetCount,
      sourcedTargetCount:    preview.sourcedTargetCount,
      uniqueSourceCount:     total,
      downloadedSourceCount: downloaded,
      skippedSourceCount:    skipped,
      failedSourceCount:     failed,
      targetsUpdated,
    };
  }

  if (pendingSourceIds.length === 0) return buildResult();

  const limiter = new DownloadConcurrencyLimiter({ maxConcurrency: concurrency, clock, sleep });
  let checkpointLock: Promise<void> = Promise.resolve();
  let boundaryError: Error | null = null;
  let fatalError: unknown = null;
  let diskPaused = false;
  let pauseReason: DownloadPauseReason | null = null;
  let lastDiskCheckAt = Number.NEGATIVE_INFINITY;
  let diskCheckPromise: Promise<void> | null = null;

  /** Reports whether control or disk checks require workers to stop claiming items. */
  function stopping(): boolean {
    return boundaryError != null || fatalError != null || diskPaused;
  }

  /** Serializes checkpoint writes so token snapshots never overwrite newer counters. */
  async function saveCheckpoint(reason: DownloadPauseReason | null): Promise<void> {
    if (!options.checkpoint) return;
    let release!: () => void;
    const previous = checkpointLock;
    checkpointLock = new Promise<void>(resolve => {
      release = resolve;
    });
    try {
      await previous.catch(() => {});
      const token = buildToken(reason);
      await options.checkpoint(token, { done: token.processed, total: token.total });
    } finally {
      release();
    }
  }

  /** Persists one checkpoint and turns a task boundary rejection into a stop request. */
  async function checkpointOrStop(): Promise<void> {
    try {
      await saveCheckpoint(pauseReason);
    } catch (error) {
      if (isBoundarySignal(error)) {
        if (!boundaryError) boundaryError = error;
        limiter.wake();
        return;
      }
      throw error;
    }
  }

  /** Checks the target volume at most once per interval and requests an auto-pause. */
  async function checkDiskIfDue(): Promise<void> {
    if (!options.diskProbe || stopping()) return;
    if (diskCheckPromise) {
      await diskCheckPromise;
      return;
    }
    if (lastDiskCheckAt !== Number.NEGATIVE_INFINITY && clock() - lastDiskCheckAt < checkInterval) {
      return;
    }
    const probe = options.diskProbe;
    diskCheckPromise = (async () => {
      lastDiskCheckAt = clock();
      let available: number | null;
      try {
        available = await probe();
      } catch {
        available = null;
      }
      if (available != null && available <= reserveBytes) {
        diskPaused = true;
        pauseReason = 'disk_reserve';
        limiter.wake();
      }
    })();
    try {
      await diskCheckPromise;
    } finally {
      diskCheckPromise = null;
    }
  }

  /** Downloads one source with retries, persists its outcome and updates the checkpoint. */
  async function processSource(sourceId: string): Promise<void> {
    let attempts = 0;

    for (;;) {
      if (stopping()) return;
      attempts++;
      const acquired = await limiter.acquire(stopping);
      if (!acquired) return;

      let result: Awaited<ReturnType<typeof downloadSourceImage>> | null = null;
      let caught: unknown = null;
      try {
        result = await downloadSourceImage({
          imageRoot:  options.imageRoot,
          template:   options.template,
          repository: options.repository,
          fetcher:    options.fetcher,
          timeoutMs,
          now,
        }, sourceId);
      } catch (error) {
        caught = error;
      } finally {
        limiter.release();
      }

      if (result) {
        limiter.recordSuccess();
        const targetIds = options.plan.targetIdsBySource.get(sourceId) ?? [];
        const bound = await options.persistence.bindTargets(sourceId, targetIds, now());
        targetsUpdated += bound;
        await options.persistence.completeItem(
          sourceId,
          result.status === 'downloaded' ? Math.max(1, attempts) : 0,
          now(),
        );
        if (result.status === 'downloaded') downloaded++;
        else skipped++;
        processed++;
        await checkpointOrStop();
        return;
      }

      const error = caught instanceof CardImageSourceError
        ? caught
        : new CardImageSourceError(
          'UNEXPECTED_ERROR',
          caught instanceof Error ? caught.message : '下载卡图失败。',
        );
      const rateLimited = error.httpStatus === 429;
      if (rateLimited) {
        limiter.recordRateLimit(error.retryAfterMs ?? computeRetryDelay(attempts, baseDelay));
      }

      const exhausted = !error.retryable || attempts > maxRetries;
      if (exhausted) {
        if (stopping()) return;
        await options.persistence.failItem(sourceId, attempts, error.code, error.message, now());
        failed++;
        processed++;
        await checkpointOrStop();
        return;
      }

      // Check the boundary before sleeping and force a stop when pause/cancel won.
      await checkpointOrStop();
      if (stopping()) return;
      if (!rateLimited) {
        const delay = computeRetryDelay(attempts, baseDelay);
        if (delay > 0) await sleep(delay);
        if (stopping()) return;
        await checkpointOrStop();
        if (stopping()) return;
      }
    }
  }

  let nextIndex = 0;

  /** Claims pending sources until the queue empties or a stop condition wins. */
  async function runWorker(): Promise<void> {
    for (;;) {
      if (stopping()) return;
      await checkDiskIfDue();
      if (stopping()) return;
      if (nextIndex >= pendingSourceIds.length) return;
      const sourceId = pendingSourceIds[nextIndex++];
      if (!sourceId) return;
      await processSource(sourceId);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, async () => {
    try {
      await runWorker();
    } catch (error) {
      if (fatalError == null) fatalError = error;
      limiter.wake();
    }
  }));

  if (fatalError != null) throw fatalError;
  if (boundaryError != null) throw boundaryError;
  if (diskPaused) {
    try {
      await saveCheckpoint('disk_reserve');
    } catch (error) {
      if (isBoundarySignal(error)) throw error;
      throw error;
    }
    throw new TaskBoundarySignal('pause');
  }
  return buildResult();
}
