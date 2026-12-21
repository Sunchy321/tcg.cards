import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';

import { CardImageSourceError } from './source';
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

/** Lists every file under one directory, returning paths relative to it. */
async function listFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...await listFiles(root, relative));
    } else {
      files.push(relative);
    }
  }
  return files.sort();
}

describe('Pokémon card image download pipeline', () => {
  test('downloads, validates and stores the original AVIF bytes under the 960 source URL', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-'));
    roots.push(root);
    const bytes = await makeAvif('#228855');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const requests: string[] = [];
    const fetcher = async (input: string | URL | Request) => {
      requests.push(String(input));
      return new Response(Uint8Array.from(bytes), { status: 200, headers: { 'content-type': 'image/avif' } });
    };
    const { repository, files, assets } = createRepository();
    const pictureId = '1'.repeat(32);

    const result = await downloadSourceImage({
      imageRoot: root,
      template,
      repository,
      fetcher,
    }, pictureId);

    expect(result).toMatchObject({
      status:          'downloaded',
      sourcePictureId: pictureId,
      assetKey:        `${sha256.slice(0, 2)}/${sha256}.avif`,
      format:          'avif',
      sha256,
      byteSize:        bytes.byteLength,
      sourceUrl:       `https://img.example/s1/960/${pictureId}.avif`,
    });
    expect(requests).toEqual([`https://img.example/s1/960/${pictureId}.avif`]);
    expect(await listFiles(root)).toEqual([`${sha256.slice(0, 2)}/${sha256}.avif`]);
    expect(createHash('sha256').update(await readFile(join(root, result.assetKey))).digest('hex')).toBe(sha256);
    expect(files.get(pictureId)?.assetKey).toBe(result.assetKey);
    expect(assets.get(result.assetKey)).toMatchObject({
      format:   'avif',
      source:   'cardcorpus',
      sha256,
      byteSize: bytes.byteLength,
    });
  });

  test('skips a ready source mapping without issuing another request', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-'));
    roots.push(root);
    const bytes = await makeAvif('#337799');
    let requestCount = 0;
    const fetcher = async () => {
      requestCount++;
      return new Response(Uint8Array.from(bytes), { status: 200 });
    };
    const { repository } = createRepository();
    const pictureId = '2'.repeat(32);
    const options = { imageRoot: root, template, repository, fetcher };

    const first = await downloadSourceImage(options, pictureId);
    const file = await stat(join(root, first.assetKey));
    const second = await downloadSourceImage(options, pictureId);

    expect(first.status).toBe('downloaded');
    expect(second).toMatchObject({ status: 'skipped', assetKey: first.assetKey, sourcePictureId: pictureId });
    expect(requestCount).toBe(1);
    expect((await stat(join(root, first.assetKey))).mtimeMs).toBe(file.mtimeMs);
    expect(await listFiles(root)).toEqual([first.assetKey]);
  });

  test('reuses one content-addressed file when different source ids return identical bytes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-'));
    roots.push(root);
    const bytes = await makeAvif('#884422');
    const fetcher = async () => new Response(Uint8Array.from(bytes), { status: 200 });
    const { repository, files, assets } = createRepository();
    const firstId = '3'.repeat(32);
    const secondId = '4'.repeat(32);

    const first = await downloadSourceImage({ imageRoot: root, template, repository, fetcher }, firstId);
    const second = await downloadSourceImage({ imageRoot: root, template, repository, fetcher }, secondId);

    expect(first.status).toBe('downloaded');
    expect(second.status).toBe('downloaded');
    expect(second.assetKey).toBe(first.assetKey);
    expect(await listFiles(root)).toEqual([first.assetKey]);
    expect(files.size).toBe(2);
    expect(files.get(firstId)?.assetKey).toBe(first.assetKey);
    expect(files.get(secondId)?.assetKey).toBe(first.assetKey);
    expect(assets.size).toBe(1);
  });

  test('failure responses keep prior usable mappings and create no new file or association', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-'));
    roots.push(root);
    const goodBytes = await makeAvif('#113355');
    const repositoryBundle = createRepository();
    const goodId = '5'.repeat(32);
    const goodFetcher = async () => new Response(Uint8Array.from(goodBytes), { status: 200 });
    const original = await downloadSourceImage({
      imageRoot:  root,
      template,
      repository: repositoryBundle.repository,
      fetcher:    goodFetcher,
    }, goodId);
    const originalFiles = await listFiles(root);
    const originalMapping = repositoryBundle.files.get(goodId);

    const failedId = '6'.repeat(32);
    const httpFailure = async () => new Response('missing', { status: 404 });
    await expect(downloadSourceImage({
      imageRoot:  root,
      template,
      repository: repositoryBundle.repository,
      fetcher:    httpFailure,
    }, failedId)).rejects.toMatchObject({ code: 'DOWNLOAD_HTTP_ERROR' });
    expect(repositoryBundle.files.get(failedId)).toBeUndefined();
    expect(repositoryBundle.files.get(goodId)).toEqual(originalMapping);
    expect(await listFiles(root)).toEqual(originalFiles);

    const invalidBytes = Uint8Array.from(Buffer.from('<html>not an image</html>'));
    const invalidFetcher = async () => new Response(invalidBytes, { status: 200 });
    await expect(downloadSourceImage({
      imageRoot:  root,
      template,
      repository: repositoryBundle.repository,
      fetcher:    invalidFetcher,
    }, failedId)).rejects.toBeInstanceOf(CardImageSourceError);
    expect(repositoryBundle.files.get(failedId)).toBeUndefined();
    expect(repositoryBundle.assets.get(original.assetKey)).toBeDefined();
    expect(await listFiles(root)).toEqual(originalFiles);
  });

  test('maps an aborted timeout to a stable download timeout error without writing files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-'));
    roots.push(root);
    const { repository } = createRepository();
    const fetcher = async (_input: string | URL | Request, init?: RequestInit) => {
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
        });
      });
    };

    await expect(downloadSourceImage({
      imageRoot: root,
      template,
      repository,
      fetcher,
      timeoutMs: 5,
    }, '7'.repeat(32))).rejects.toMatchObject({ code: 'DOWNLOAD_TIMEOUT' });
    expect(await listFiles(root)).toEqual([]);
  });
});
