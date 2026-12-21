import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHash } from 'node:crypto';

import sharp from 'sharp';

import { TaskBoundarySignal } from '../../../../task/registry';
import {
  buildDownloadPlan,
  normalizeDownloadScope,
  type DownloadTargetRecord,
} from './download-plan';
import type { DownloadProgressToken } from './download-progress';
import {
  computeRetryDelay,
  DownloadConcurrencyLimiter,
  executeDownloadPlan,
  type DownloadItemPersistence,
  type DownloadItemState,
} from './download-runner';
import {
  downloadSourceImage,
  type AssetRecord,
  type Repository,
  type SourceFileRecord,
} from './pipeline';

const template = 'https://img.example/s1/{width}/{id}.avif';
const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

/** Builds a 32-character lowercase picture id filled with one character. */
function picture(character: string): string {
  return character.repeat(32);
}

/** Builds a unique valid lowercase picture id from an integer index. */
function pictureIndex(index: number): string {
  return index.toString(16).padStart(32, '0');
}

/** Creates one validated AVIF payload for deterministic content-addressing tests. */
async function makeAvif(background: string): Promise<Uint8Array> {
  const buffer = await sharp({
    create: { width: 8, height: 8, channels: 3, background },
  }).avif().toBuffer();
  return new Uint8Array(buffer);
}

/** Creates an in-memory repository mirroring asset and source-file mapping rows. */
function createRepository() {
  const files = new Map<string, SourceFileRecord>();
  const assets = new Map<string, AssetRecord>();
  const repository: Repository = {
    async findSourceFile(sourcePictureId) {
      return files.get(sourcePictureId) ?? null;
    },
    async saveSourceImage(asset, sourceFile) {
      assets.set(asset.key, asset);
      files.set(sourceFile.sourcePictureId, {
        sourcePictureId: sourceFile.sourcePictureId,
        assetKey:        sourceFile.assetKey,
        sourceUrl:       sourceFile.sourceUrl,
        format:          sourceFile.format,
        sha256:          sourceFile.sha256,
        byteSize:        sourceFile.byteSize,
      });
    },
  };
  return { repository, files, assets };
}

/** Captures durable item rows and target bindings across one or more runs. */
function createPersistence() {
  const items = new Map<string, {
    status:       DownloadItemState['status'];
    attempts:     number;
    errorCode:    string | null;
    errorMessage: string | null;
    completedAt:  Date | null;
  }>();
  const bindings: { sourceId: string, targetIds: string[] }[] = [];
  const persistence: DownloadItemPersistence = {
    async createItems(sourceIds) {
      for (const sourceId of sourceIds) {
        if (items.has(sourceId)) continue;
        items.set(sourceId, {
          status:       'pending',
          attempts:     0,
          errorCode:    null,
          errorMessage: null,
          completedAt:  null,
        });
      }
    },
    async listItemStates() {
      return new Map([...items.entries()].map(([sourceId, state]) => [sourceId, {
        status:   state.status,
        attempts: state.attempts,
      }]));
    },
    async completeItem(sourceId, attempts, completedAt) {
      const item = items.get(sourceId);
      if (!item) throw new Error(`missing item ${sourceId}`);
      item.status = 'completed';
      item.attempts = attempts;
      item.errorCode = null;
      item.errorMessage = null;
      item.completedAt = completedAt;
    },
    async failItem(sourceId, attempts, errorCode, errorMessage) {
      const item = items.get(sourceId);
      if (!item) throw new Error(`missing item ${sourceId}`);
      item.status = 'failed';
      item.attempts = attempts;
      item.errorCode = errorCode;
      item.errorMessage = errorMessage;
      item.completedAt = null;
    },
    async bindTargets(sourceId, targetIds) {
      bindings.push({ sourceId, targetIds: [...targetIds] });
      return targetIds.length;
    },
  };
  return { persistence, items, bindings };
}

/** Builds one missing target fixture for batch download tests. */
function missingTarget(targetId: string, sourcePictureId: string): DownloadTargetRecord {
  return {
    targetId,
    slotKind:                   'default',
    finish:                     null,
    language:                   'en',
    setId:                      'english/base-set',
    releaseDate:                '2023-09-22',
    printKey:                   'print-1',
    sourcePictureId,
    associationSourcePictureId: null,
    sourceReady:                false,
    displayReady:               false,
    displayAssetKey:            null,
    downloadFailed:             false,
  };
}

/** Builds a fresh test root that is removed after the test finishes. */
async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-batch-'));
  roots.push(root);
  return root;
}

/** Creates a fetcher that resolves one validated AVIF response after a short delay. */
function delayedFetcher(bytes: Uint8Array, delayMs: number, state: { active: number, max: number }) {
  return async () => {
    state.active++;
    state.max = Math.max(state.max, state.active);
    await new Promise(resolve => setTimeout(resolve, delayMs));
    state.active--;
    return new Response(Uint8Array.from(bytes), { status: 200 });
  };
}

describe('Pokémon card image batch download execution', () => {
  test('merges duplicate source requests and binds every target sharing the source', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#228855');
    const requests: string[] = [];
    const fetcher = async (input: string | URL | Request) => {
      requests.push(String(input));
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const sourceId = picture('1');
    const plan = buildDownloadPlan([
      missingTarget('target-a', sourceId),
      missingTarget('target-b', sourceId),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const { repository } = createRepository();
    const { persistence, items, bindings } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot: root,
      template,
      repository,
      persistence,
      fetcher,
    });

    expect(requests).toEqual([`https://img.example/s1/960/${sourceId}.avif`]);
    expect(bindings).toEqual([{ sourceId, targetIds: ['target-a', 'target-b'] }]);
    expect(items.get(sourceId)).toMatchObject({ status: 'completed', attempts: 1 });
    expect(result).toEqual({
      targetCount:           2,
      noSourceTargetCount:   0,
      sourcedTargetCount:    2,
      uniqueSourceCount:     1,
      downloadedSourceCount: 1,
      skippedSourceCount:    0,
      failedSourceCount:     0,
      targetsUpdated:        2,
    });
  });

  test('skips ready shared files without new requests and still binds their targets', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#337799');
    let requestCount = 0;
    const fetcher = async () => {
      requestCount++;
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const sourceId = picture('2');
    const { repository } = createRepository();
    const first = await downloadSourceImage({ imageRoot: root, template, repository, fetcher }, sourceId);
    expect(first.status).toBe('downloaded');
    expect(requestCount).toBe(1);

    const plan = buildDownloadPlan([
      {
        ...missingTarget('target-a', sourceId),
        sourceReady: true,
      },
      {
        ...missingTarget('target-b', sourceId),
        sourceReady: true,
      },
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const { persistence, items, bindings } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot: root,
      template,
      repository,
      persistence,
      fetcher,
    });

    expect(requestCount).toBe(1);
    expect(bindings).toEqual([{ sourceId, targetIds: ['target-a', 'target-b'] }]);
    expect(items.get(sourceId)).toMatchObject({ status: 'completed', attempts: 0 });
    expect(result).toMatchObject({
      uniqueSourceCount:     1,
      downloadedSourceCount: 0,
      skippedSourceCount:    1,
      failedSourceCount:     0,
      targetsUpdated:        2,
    });
  });

  test('isolates partial failures, keeps successful bindings, and retries only failed sources', async () => {
    const root = await makeRoot();
    const goodBytes = await makeAvif('#884422');
    const retryBytes = await makeAvif('#442288');
    const goodId = picture('3');
    const failedId = picture('4');
    const requests: string[] = [];
    let failFailedId = true;
    const fetcher = async (input: string | URL | Request) => {
      const url = String(input);
      requests.push(url);
      if (url.includes(failedId) && failFailedId) {
        return new Response('missing', { status: 404 });
      }
      const bytes = url.includes(failedId) ? retryBytes : goodBytes;
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const { repository } = createRepository();
    const plan = buildDownloadPlan([
      missingTarget('target-good', goodId),
      missingTarget('target-failed', failedId),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const first = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot:   root,
      template,
      repository,
      persistence: first.persistence,
      fetcher,
    });

    expect(result).toMatchObject({
      uniqueSourceCount:     2,
      downloadedSourceCount: 1,
      skippedSourceCount:    0,
      failedSourceCount:     1,
      targetsUpdated:        1,
    });
    expect(first.items.get(goodId)).toMatchObject({ status: 'completed', attempts: 1 });
    expect(first.items.get(failedId)).toMatchObject({
      status:       'failed',
      attempts:     1,
      errorCode:    'DOWNLOAD_HTTP_ERROR',
      errorMessage: '下载失败（HTTP 404）。',
    });
    expect(first.bindings).toEqual([{ sourceId: goodId, targetIds: ['target-good'] }]);
    expect(requests).toHaveLength(2);

    failFailedId = false;
    const retryPlan = buildDownloadPlan([
      {
        ...missingTarget('target-failed', failedId),
        downloadFailed: true,
      },
    ], normalizeDownloadScope({ statuses: ['failed'] }), 64 * 1024);
    const second = createPersistence();

    const retryResult = await executeDownloadPlan({
      plan:        retryPlan,
      imageRoot:   root,
      template,
      repository,
      persistence: second.persistence,
      fetcher,
    });

    expect(retryPlan.sourceIds).toEqual([failedId]);
    expect(retryResult).toMatchObject({
      uniqueSourceCount:     1,
      downloadedSourceCount: 1,
      failedSourceCount:     0,
      targetsUpdated:        1,
    });
    expect(second.items.get(failedId)).toMatchObject({ status: 'completed', attempts: 1 });
    expect(second.bindings).toEqual([{ sourceId: failedId, targetIds: ['target-failed'] }]);
    expect(requests).toHaveLength(3);
  });

  test('completes an empty plan without requests or item writes', async () => {
    const root = await makeRoot();
    let requestCount = 0;
    const plan = buildDownloadPlan([
      {
        ...missingTarget('already-ready', picture('5')),
        associationSourcePictureId: picture('5'),
        sourceReady:                true,
      },
    ], normalizeDownloadScope({}), 64 * 1024);
    const { repository } = createRepository();
    const { persistence, items, bindings } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot: root,
      template,
      repository,
      persistence,
      fetcher:   async () => {
        requestCount++;
        return new Response('unexpected', { status: 200 });
      },
    });

    expect(requestCount).toBe(0);
    expect(items.size).toBe(0);
    expect(bindings).toEqual([]);
    expect(result).toEqual({
      targetCount:           0,
      noSourceTargetCount:   0,
      sourcedTargetCount:    0,
      uniqueSourceCount:     0,
      downloadedSourceCount: 0,
      skippedSourceCount:    0,
      failedSourceCount:     0,
      targetsUpdated:        0,
    });
  });

  test('limits concurrent downloads to six by default and honors an adjusted limit', async () => {
    const bytes = await makeAvif('#557799');

    const defaultRoot = await makeRoot();
    const defaultState = { active: 0, max: 0 };
    const defaultPlan = buildDownloadPlan(
      Array.from({ length: 12 }, (_, index) => missingTarget(`target-${index}`, pictureIndex(index + 1))),
      normalizeDownloadScope({ statuses: ['missing'] }),
      64 * 1024,
    );
    const defaultRun = createPersistence();
    const defaultResult = await executeDownloadPlan({
      plan:        defaultPlan,
      imageRoot:   defaultRoot,
      template,
      repository:  createRepository().repository,
      persistence: defaultRun.persistence,
      fetcher:     delayedFetcher(bytes, 20, defaultState),
    });
    expect(defaultState.max).toBe(6);
    expect(defaultResult.downloadedSourceCount).toBe(12);

    const adjustedRoot = await makeRoot();
    const adjustedState = { active: 0, max: 0 };
    const adjustedPlan = buildDownloadPlan(
      Array.from({ length: 6 }, (_, index) => missingTarget(`target-${index}`, pictureIndex(index + 50))),
      normalizeDownloadScope({ statuses: ['missing'] }),
      64 * 1024,
    );
    const adjustedRun = createPersistence();
    await executeDownloadPlan({
      plan:        adjustedPlan,
      imageRoot:   adjustedRoot,
      template,
      repository:  createRepository().repository,
      persistence: adjustedRun.persistence,
      fetcher:     delayedFetcher(bytes, 20, adjustedState),
      concurrency: 2,
    });
    expect(adjustedState.max).toBe(2);
  });

  test('retries timed out attempts and records the final attempt count', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#6699aa');
    const sourceId = picture('6');
    let attempts = 0;
    const fetcher = async (_input: string | URL | Request, init?: RequestInit) => {
      attempts++;
      if (attempts <= 2) {
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
          });
        });
      }
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const plan = buildDownloadPlan([
      missingTarget('target-a', sourceId),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const { persistence, items } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot:        root,
      template,
      repository:       createRepository().repository,
      persistence,
      fetcher,
      timeoutMs:        5,
      retryBaseDelayMs: 0,
    });

    expect(attempts).toBe(3);
    expect(items.get(sourceId)).toMatchObject({ status: 'completed', attempts: 3 });
    expect(result).toMatchObject({
      downloadedSourceCount: 1,
      failedSourceCount:     0,
      targetsUpdated:        1,
    });
  });

  test('fails an item after retries are exhausted without storing partial files', async () => {
    const root = await makeRoot();
    const sourceId = picture('7');
    let attempts = 0;
    const fetcher = async (_input: string | URL | Request, init?: RequestInit) => {
      attempts++;
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
        });
      });
    };
    const plan = buildDownloadPlan([
      missingTarget('target-a', sourceId),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const { persistence, items } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot:        root,
      template,
      repository:       createRepository().repository,
      persistence,
      fetcher,
      timeoutMs:        5,
      maxRetries:       2,
      retryBaseDelayMs: 0,
    });

    expect(attempts).toBe(3);
    expect(items.get(sourceId)).toMatchObject({
      status:       'failed',
      attempts:     3,
      errorCode:    'DOWNLOAD_TIMEOUT',
      errorMessage: '下载超时。',
    });
    expect(result).toMatchObject({
      downloadedSourceCount: 0,
      failedSourceCount:     1,
      targetsUpdated:        0,
    });
  });

  test('slows down and waits after a rate-limited response before retrying', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#aa7744');
    const sourceA = picture('8');
    const sourceB = picture('9');
    let callIndex = 0;
    let active = 0;
    let maxRetryActive = 0;
    const fetcher = async () => {
      callIndex++;
      const call = callIndex;
      active++;
      if (call >= 3) maxRetryActive = Math.max(maxRetryActive, active);
      try {
        if (call <= 2) {
          return new Response('rate limited', {
            status:  429,
            headers: { 'retry-after': '2' },
          });
        }
        await new Promise(resolve => setTimeout(resolve, 5));
        return new Response(Uint8Array.from(bytes), { status: 200 });
      } finally {
        active--;
      }
    };
    let nowMs = 0;
    const sleeps: number[] = [];
    const plan = buildDownloadPlan([
      missingTarget('target-a', sourceA),
      missingTarget('target-b', sourceB),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const { persistence, items } = createPersistence();

    const result = await executeDownloadPlan({
      plan,
      imageRoot:        root,
      template,
      repository:       createRepository().repository,
      persistence,
      fetcher,
      concurrency:      2,
      maxRetries:       2,
      retryBaseDelayMs: 0,
      clock:            () => nowMs,
      sleep:            async milliseconds => {
        sleeps.push(milliseconds);
        nowMs += milliseconds;
      },
    });

    expect(sleeps).toContain(2000);
    expect(maxRetryActive).toBe(1);
    expect(items.get(sourceA)).toMatchObject({ status: 'completed', attempts: 2 });
    expect(items.get(sourceB)).toMatchObject({ status: 'completed', attempts: 2 });
    expect(result).toMatchObject({
      downloadedSourceCount: 2,
      failedSourceCount:     0,
      targetsUpdated:        2,
    });
  });

  test('auto-pauses when free space reaches the reserve and resumes completed work', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#44aa88');
    const sourceIds = ['a', 'b', 'c', 'd'].map(character => picture(character));
    const requests: string[] = [];
    const fetcher = async (input: string | URL | Request) => {
      requests.push(String(input));
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const { repository } = createRepository();
    const run = createPersistence();
    const firstPlan = buildDownloadPlan(
      sourceIds.map((sourceId, index) => missingTarget(`target-${index}`, sourceId)),
      normalizeDownloadScope({ statuses: ['missing'] }),
      64 * 1024,
    );
    const checkpoints: DownloadProgressToken[] = [];
    let probeCalls = 0;

    await expect(executeDownloadPlan({
      plan:                firstPlan,
      imageRoot:           root,
      template,
      repository,
      persistence:         run.persistence,
      fetcher,
      concurrency:         1,
      reserveBytes:        1000,
      diskCheckIntervalMs: 0,
      diskProbe:           async () => {
        probeCalls++;
        return probeCalls === 1 ? 5000 : 500;
      },
      checkpoint: async token => {
        checkpoints.push(token);
      },
    })).rejects.toMatchObject({ name: 'TaskBoundarySignal', control: 'pause' });

    expect(requests).toHaveLength(1);
    expect(run.items.get(sourceIds[0])).toMatchObject({ status: 'completed', attempts: 1 });
    expect([...run.items.entries()].slice(1).every(([, item]) => item.status === 'pending')).toBe(true);
    expect(checkpoints.at(-1)).toMatchObject({
      pauseReason: 'disk_reserve',
      total:       4,
      processed:   1,
      downloaded:  1,
      skipped:     0,
      failed:      0,
    });
    expect(checkpoints.at(-1)?.preview.targetCount).toBe(4);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const storedPath = `${root}/${sha256.slice(0, 2)}/${sha256}.avif`;
    expect(await readFile(storedPath)).toEqual(Buffer.from(bytes));

    // A restart restores the saved token and item rows; finished sources stay done.
    const resumeRequests: string[] = [];
    const resumeFetcher = async (input: string | URL | Request) => {
      resumeRequests.push(String(input));
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const secondPlan = buildDownloadPlan(
      sourceIds.slice(1).map((sourceId, index) => missingTarget(`target-${index + 1}`, sourceId)),
      normalizeDownloadScope({ statuses: ['missing'] }),
      64 * 1024,
    );
    const resumed: DownloadProgressToken[] = [];

    const result = await executeDownloadPlan({
      plan:                secondPlan,
      imageRoot:           root,
      template,
      repository,
      persistence:         run.persistence,
      fetcher:             resumeFetcher,
      concurrency:         1,
      reserveBytes:        1000,
      diskCheckIntervalMs: 0,
      diskProbe:           async () => 5000,
      token:               checkpoints.at(-1)!,
      checkpoint:          async token => {
        resumed.push(token);
      },
    });

    expect(resumeRequests).toEqual(sourceIds.slice(1).map(sourceId => `https://img.example/s1/960/${sourceId}.avif`));
    expect(resumed.at(-1)).toMatchObject({
      total:          4,
      processed:      4,
      downloaded:     4,
      skipped:        0,
      failed:         0,
      targetsUpdated: 4,
      pauseReason:    null,
    });
    expect(result).toMatchObject({
      targetCount:           4,
      uniqueSourceCount:     4,
      downloadedSourceCount: 4,
      skippedSourceCount:    0,
      failedSourceCount:     0,
      targetsUpdated:        4,
    });
    expect(await readFile(storedPath)).toEqual(Buffer.from(bytes));
  });

  test('pauses before requesting any item when the volume is already below reserve', async () => {
    const root = await makeRoot();
    const sourceId = picture('e');
    let requestCount = 0;
    const plan = buildDownloadPlan([
      missingTarget('target-a', sourceId),
    ], normalizeDownloadScope({ statuses: ['missing'] }), 64 * 1024);
    const run = createPersistence();
    const checkpoints: DownloadProgressToken[] = [];

    await expect(executeDownloadPlan({
      plan,
      imageRoot:   root,
      template,
      repository:  createRepository().repository,
      persistence: run.persistence,
      fetcher:     async () => {
        requestCount++;
        return new Response('unexpected', { status: 200 });
      },
      reserveBytes: 1000,
      diskProbe:    async () => 500,
      checkpoint:   async token => {
        checkpoints.push(token);
      },
    })).rejects.toMatchObject({ name: 'TaskBoundarySignal', control: 'pause' });

    expect(requestCount).toBe(0);
    expect(run.items.get(sourceId)).toMatchObject({ status: 'pending', attempts: 0 });
    expect(checkpoints.at(-1)).toMatchObject({
      pauseReason: 'disk_reserve',
      processed:   0,
      downloaded:  0,
    });
  });

  test('stops at a cancel boundary without counting pending items and resumes later', async () => {
    const root = await makeRoot();
    const bytes = await makeAvif('#996633');
    const sourceIds = [pictureIndex(31), pictureIndex(32), pictureIndex(33)];
    const requests: string[] = [];
    const fetcher = async (input: string | URL | Request) => {
      requests.push(String(input));
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const plan = buildDownloadPlan(
      sourceIds.map((sourceId, index) => missingTarget(`target-${index}`, sourceId)),
      normalizeDownloadScope({ statuses: ['missing'] }),
      64 * 1024,
    );
    const run = createPersistence();
    const saved: DownloadProgressToken[] = [];

    await expect(executeDownloadPlan({
      plan,
      imageRoot:   root,
      template,
      repository:  createRepository().repository,
      persistence: run.persistence,
      fetcher,
      concurrency: 1,
      checkpoint:  async token => {
        saved.push(token);
        if (token.processed >= 1) throw new TaskBoundarySignal('cancel');
      },
    })).rejects.toMatchObject({ name: 'TaskBoundarySignal', control: 'cancel' });

    expect(requests).toHaveLength(1);
    expect(run.items.get(sourceIds[0])).toMatchObject({ status: 'completed', attempts: 1 });
    expect(run.items.get(sourceIds[1])).toMatchObject({ status: 'pending', attempts: 0 });
    expect(run.items.get(sourceIds[2])).toMatchObject({ status: 'pending', attempts: 0 });
    expect(saved.at(-1)).toMatchObject({ processed: 1, downloaded: 1, total: 3 });

    requests.length = 0;
    const result = await executeDownloadPlan({
      plan,
      imageRoot:   root,
      template,
      repository:  createRepository().repository,
      persistence: run.persistence,
      fetcher,
      concurrency: 1,
      token:       saved.at(-1)!,
    });

    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({
      uniqueSourceCount:     3,
      downloadedSourceCount: 3,
      skippedSourceCount:    0,
      failedSourceCount:     0,
      targetsUpdated:        3,
    });
  });
});

describe('Pokémon card image download concurrency limiter', () => {
  test('halves concurrency on rate limits, blocks requests, and recovers gradually', async () => {
    let nowMs = 0;
    const sleeps: number[] = [];
    const limiter = new DownloadConcurrencyLimiter({
      maxConcurrency: 4,
      clock:          () => nowMs,
      sleep:          async milliseconds => {
        sleeps.push(milliseconds);
        nowMs += milliseconds;
      },
    });
    expect(limiter.currentLimit).toBe(4);

    limiter.recordRateLimit(1000);
    expect(limiter.currentLimit).toBe(2);
    expect(await limiter.acquire()).toBe(true);
    expect(sleeps).toEqual([1000]);
    limiter.release();

    limiter.recordRateLimit(0);
    expect(limiter.currentLimit).toBe(1);
    for (let index = 0; index < 4; index++) {
      limiter.recordSuccess();
    }
    expect(limiter.currentLimit).toBe(2);
    for (let index = 0; index < 4; index++) {
      limiter.recordSuccess();
    }
    expect(limiter.currentLimit).toBe(3);
  });

  test('computes exponential retry delays', () => {
    expect(computeRetryDelay(1, 500)).toBe(500);
    expect(computeRetryDelay(2, 500)).toBe(1000);
    expect(computeRetryDelay(3, 500)).toBe(2000);
  });
});
