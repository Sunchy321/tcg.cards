import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';

import {
  buildDownloadPlan,
  normalizeDownloadScope,
  type DownloadTargetRecord,
} from './download-plan';
import {
  executeDownloadPlan,
  type DownloadItemPersistence,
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

/** Captures item lifecycle writes and target bindings from a batch run. */
function createPersistence() {
  const items = new Map<string, {
    status:       string;
    attempts:     number;
    errorCode:    string | null;
    errorMessage: string | null;
    completedAt:  Date | null;
  }>();
  const bindings: { sourceId: string, targetIds: string[] }[] = [];
  const persistence: DownloadItemPersistence = {
    async createItems(sourceIds) {
      for (const sourceId of sourceIds) {
        items.set(sourceId, {
          status:       'pending',
          attempts:     0,
          errorCode:    null,
          errorMessage: null,
          completedAt:  null,
        });
      }
    },
    async completeItem(sourceId, attempts, completedAt) {
      const item = items.get(sourceId);
      if (!item) throw new Error(`missing item ${sourceId}`);
      item.status = 'completed';
      item.attempts = attempts;
      item.completedAt = completedAt;
    },
    async failItem(sourceId, attempts, errorCode, errorMessage) {
      const item = items.get(sourceId);
      if (!item) throw new Error(`missing item ${sourceId}`);
      item.status = 'failed';
      item.attempts = attempts;
      item.errorCode = errorCode;
      item.errorMessage = errorMessage;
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
    sourcePictureId,
    associationSourcePictureId: null,
    sourceReady:                false,
    downloadFailed:             false,
  };
}

describe('Pokémon card image batch download execution', () => {
  test('merges duplicate source requests and binds every target sharing the source', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-batch-'));
    roots.push(root);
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
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-batch-'));
    roots.push(root);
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
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-batch-'));
    roots.push(root);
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
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-batch-'));
    roots.push(root);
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
});
