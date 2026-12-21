import { afterEach, describe, expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';

import type { Format, ManualHistoryEntry } from '@tcg-cards/model/pokemon/card-image';

import {
  CardImageManualError,
  listManualHistory,
  restoreHistoryImage,
  restoreSourceImage,
  uploadManualImage,
  type ManualHistoryWrite,
  type ManualRepository,
  type ManualTargetState,
} from './manual';
import type { AssetRecord } from './pipeline';
import { CardImageSourceError, writeCardImageFile } from './source';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

/** Builds one 32-character lowercase picture id filled with one character. */
function picture(character: string): string {
  return character.repeat(32);
}

/** Creates one valid image payload in the requested format for deterministic upload tests. */
async function makeImage(format: Format, background: string): Promise<Uint8Array> {
  const image = sharp({ create: { width: 8, height: 8, channels: 3, background } });
  let output: sharp.Sharp;
  switch (format) {
  case 'png':
    output = image.png();
    break;
  case 'jpeg':
    output = image.jpeg();
    break;
  case 'webp':
    output = image.webp();
    break;
  case 'avif':
    output = image.avif();
    break;
  }
  return new Uint8Array(await output.toBuffer());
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

/** Builds one projected target fixture with Print and source locators. */
function targetFixture(id: string, overrides: Partial<ManualTargetState> = {}): ManualTargetState {
  return {
    id,
    active:                     true,
    printCardId:                'pikachu--abcd',
    printSet:                   'english/base-set',
    printNumber:                '025/165',
    printLang:                  'en',
    sourceSetId:                'english/base-set',
    sourceCardId:               '025',
    sourceVariantId:            'non-holo',
    sourcePictureId:            picture('a'),
    manualAssetKey:             null,
    associationSourcePictureId: null,
    ...overrides,
  };
}

/** Creates an in-memory repository mirroring targets, associations, assets and manual history. */
function createMemoryRepository() {
  const targets = new Map<string, Omit<ManualTargetState, 'manualAssetKey' | 'associationSourcePictureId'>>();
  const associations = new Map<string, { manualAssetKey: string | null, sourcePictureId: string | null }>();
  const assets = new Map<string, AssetRecord>();
  const sourceFiles = new Map<string, string>();
  const history: ManualHistoryEntry[] = [];

  /** Persists one history write row with a generated id and ISO timestamp. */
  function appendHistory(write: ManualHistoryWrite): void {
    const row: ManualHistoryEntry = {
      id:                      randomUUID(),
      targetId:                write.targetId,
      action:                  write.action,
      printCardId:             write.printCardId,
      printSet:                write.printSet,
      printNumber:             write.printNumber,
      printLang:               write.printLang,
      sourceSetId:             write.sourceSetId,
      sourceCardId:            write.sourceCardId,
      sourceVariantId:         write.sourceVariantId,
      previousAssetKey:        write.previousAssetKey,
      previousManualAssetKey:  write.previousManualAssetKey,
      previousSourcePictureId: write.previousSourcePictureId,
      assetKey:                write.assetKey,
      sourcePictureId:         write.sourcePictureId,
      createdAt:               write.createdAt.toISOString(),
    };
    history.push(row);
  }

  const repository: ManualRepository = {
    async getTarget(targetId) {
      const base = targets.get(targetId);
      if (!base) {
        return null;
      }
      const association = associations.get(targetId);
      return {
        ...base,
        manualAssetKey:             association?.manualAssetKey ?? null,
        associationSourcePictureId: association?.sourcePictureId ?? null,
      };
    },

    async getSourceFileAsset(sourcePictureId) {
      const key = sourceFiles.get(sourcePictureId);
      if (!key) {
        return null;
      }
      const asset = assets.get(key);
      return asset ? { key: asset.key, format: asset.format, byteSize: asset.byteSize } : null;
    },

    async getAsset(key) {
      const asset = assets.get(key);
      return asset ? { key: asset.key, format: asset.format, byteSize: asset.byteSize } : null;
    },

    async listHistory(targetId) {
      return history
        .filter(entry => entry.targetId === targetId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    },

    async getHistory(targetId, historyId) {
      return history.find(entry => entry.targetId === targetId && entry.id === historyId) ?? null;
    },

    async saveManualImage(input) {
      if (!assets.has(input.asset.key)) {
        assets.set(input.asset.key, input.asset);
      }
      const existing = associations.get(input.targetId);
      associations.set(input.targetId, {
        manualAssetKey:  input.asset.key,
        sourcePictureId: existing?.sourcePictureId ?? null,
      });
      appendHistory(input.history);
    },

    async saveSourceRestore(input) {
      associations.set(input.targetId, {
        manualAssetKey:  null,
        sourcePictureId: input.sourcePictureId,
      });
      appendHistory(input.history);
    },

    async saveHistoryRestore(input) {
      const existing = associations.get(input.targetId);
      associations.set(input.targetId, {
        manualAssetKey:  input.manualAssetKey,
        sourcePictureId: existing?.sourcePictureId ?? null,
      });
      appendHistory(input.history);
    },
  };

  /** Registers one target fixture without an association. */
  function addTarget(target: ManualTargetState): void {
    const { manualAssetKey: _manual, associationSourcePictureId: _source, ...base } = target;
    targets.set(target.id, base);
  }

  /** Registers one content-addressed source file row pointing at an asset. */
  function addSourceFile(sourcePictureId: string, asset: AssetRecord): void {
    assets.set(asset.key, asset);
    sourceFiles.set(sourcePictureId, asset.key);
  }

  return { repository, targets, associations, assets, sourceFiles, history, addTarget, addSourceFile };
}

/** Writes one valid source image file and registers its asset record. */
async function seedSourceFile(
  root: string,
  bundle: ReturnType<typeof createMemoryRepository>,
  sourcePictureId: string,
  format: Format = 'avif',
): Promise<AssetRecord> {
  const bytes = await makeImage(format, '#224466');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const written = await writeCardImageFile({ root, sha256, format, bytes });
  const asset: AssetRecord = {
    key:        written.key,
    format,
    source:     'cardcorpus',
    sha256,
    width:      8,
    height:     8,
    byteSize:   bytes.byteLength,
    verifiedAt: new Date('2026-12-21T00:00:00Z'),
  };
  bundle.addSourceFile(sourcePictureId, asset);
  return asset;
}

/** Seeds a target whose association already displays one source picture. */
async function seedSourcedTarget(
  root: string,
  bundle: ReturnType<typeof createMemoryRepository>,
  target: ManualTargetState,
  sourcePictureId: string,
): Promise<{ target: ManualTargetState, sourceAsset: AssetRecord }> {
  bundle.addTarget({ ...target, sourcePictureId });
  const sourceAsset = await seedSourceFile(root, bundle, sourcePictureId);
  bundle.associations.set(target.id, {
    manualAssetKey: null,
    sourcePictureId,
  });
  return { target, sourceAsset };
}

describe('Pokémon manual card image operations', () => {
  test('supports PNG, JPEG, WebP and AVIF with original bytes, actual extension and recorded locators', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    const { sourceAsset } = await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const context = { repository: bundle.repository, imageRoot: root };
    const formats: Format[] = ['png', 'jpeg', 'webp', 'avif'];
    const extensions: Record<Format, string> = { png: 'png', jpeg: 'jpg', webp: 'webp', avif: 'avif' };
    const expectedFiles: string[] = [];
    let previousManualKey: string | null = null;

    for (const [index, format] of formats.entries()) {
      const bytes = await makeImage(format, `#${String(112233 + index * 1111)}`);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const result = await uploadManualImage(context, target.id, bytes);

      expect(result).toEqual({
        targetId:        target.id,
        action:          index === 0 ? 'upload' : 'replace',
        assetKey:        `${sha256.slice(0, 2)}/${sha256}.${extensions[format]}`,
        sourcePictureId: null,
      });
      expect(await readFile(join(root, result.assetKey!))).toEqual(Buffer.from(bytes));
      expect(await listFiles(root)).toContain(result.assetKey!);
      expectedFiles.push(result.assetKey!);
      expect(bundle.assets.get(result.assetKey!)).toMatchObject({
        key:      result.assetKey,
        format,
        source:   'manual',
        sha256,
        byteSize: bytes.byteLength,
      });
      expect(bundle.associations.get(target.id)).toEqual({
        manualAssetKey:  result.assetKey,
        sourcePictureId: target.sourcePictureId,
      });

      const latest = bundle.history[bundle.history.length - 1]!;
      expect(latest).toMatchObject({
        targetId:                target.id,
        action:                  index === 0 ? 'upload' : 'replace',
        printCardId:             target.printCardId,
        printSet:                target.printSet,
        printNumber:             target.printNumber,
        printLang:               target.printLang,
        sourceSetId:             target.sourceSetId,
        sourceCardId:            target.sourceCardId,
        sourceVariantId:         target.sourceVariantId,
        previousAssetKey:        previousManualKey ?? sourceAsset.key,
        previousManualAssetKey:  previousManualKey,
        previousSourcePictureId: target.sourcePictureId,
        assetKey:                result.assetKey,
        sourcePictureId:         null,
      });
      previousManualKey = result.assetKey;
    }

    expect(bundle.history).toHaveLength(4);
    expect(new Set(expectedFiles).size).toBe(4);
    expect((await listFiles(root)).filter(file => expectedFiles.includes(file))).toHaveLength(4);
  });

  test('rejects invalid or truncated uploads and keeps the current manual image intact', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const context = { repository: bundle.repository, imageRoot: root };
    const validBytes = await makeImage('png', '#336699');
    const initial = await uploadManualImage(context, target.id, validBytes);
    const filesBefore = await listFiles(root);
    const historyBefore = bundle.history.length;

    await expect(uploadManualImage(context, target.id, new Uint8Array()))
      .rejects.toMatchObject({ code: 'EMPTY_IMAGE' });
    await expect(uploadManualImage(context, target.id, Uint8Array.from(Buffer.from('<html>not an image</html>'))))
      .rejects.toBeInstanceOf(CardImageSourceError);
    await expect(uploadManualImage(context, target.id, validBytes.slice(0, Math.floor(validBytes.byteLength / 2))))
      .rejects.toBeInstanceOf(CardImageSourceError);

    expect(bundle.associations.get(target.id)).toEqual({
      manualAssetKey:  initial.assetKey,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.history).toHaveLength(historyBefore);
    expect(await listFiles(root)).toEqual(filesBefore);
  });

  test('keeps the current image when persistence fails after writing a valid upload', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const initial = await uploadManualImage(
      { repository: bundle.repository, imageRoot: root },
      target.id,
      await makeImage('png', '#112233'),
    );
    const failingRepository: ManualRepository = {
      ...bundle.repository,
      async saveManualImage() {
        throw new Error('database unavailable');
      },
    };

    await expect(uploadManualImage(
      { repository: failingRepository, imageRoot: root },
      target.id,
      await makeImage('webp', '#445566'),
    )).rejects.toThrow('database unavailable');

    expect(bundle.associations.get(target.id)).toEqual({
      manualAssetKey:  initial.assetKey,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.history).toHaveLength(1);
  });

  test('replacing one target leaves other prints and finishes sharing the source file unchanged', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const sharedAsset = await seedSourceFile(root, bundle, picture('c'));
    const targetA = targetFixture(randomUUID(), {
      sourcePictureId: picture('c'),
    });
    const targetB = targetFixture(randomUUID(), {
      sourcePictureId: picture('d'),
      printNumber:     '026/165',
    });
    bundle.addTarget(targetA);
    bundle.addTarget(targetB);
    bundle.sourceFiles.set(picture('d'), sharedAsset.key);
    bundle.associations.set(targetA.id, { manualAssetKey: null, sourcePictureId: picture('c') });
    bundle.associations.set(targetB.id, { manualAssetKey: null, sourcePictureId: picture('d') });
    const context = { repository: bundle.repository, imageRoot: root };

    const manualBytes = await makeImage('webp', '#778899');
    const first = await uploadManualImage(context, targetA.id, manualBytes);
    expect(bundle.associations.get(targetA.id)).toEqual({
      manualAssetKey:  first.assetKey,
      sourcePictureId: picture('c'),
    });
    expect(bundle.associations.get(targetB.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('d'),
    });
    expect(bundle.sourceFiles.get(picture('c'))).toBe(sharedAsset.key);
    expect(bundle.sourceFiles.get(picture('d'))).toBe(sharedAsset.key);

    const second = await uploadManualImage(context, targetB.id, manualBytes);
    expect(second.action).toBe('upload');
    expect(second.assetKey).toBe(first.assetKey);
    expect(bundle.associations.get(targetA.id)?.manualAssetKey).toBe(first.assetKey);
    expect(bundle.associations.get(targetB.id)).toEqual({
      manualAssetKey:  first.assetKey,
      sourcePictureId: picture('d'),
    });
    expect(await listFiles(root)).toEqual([sharedAsset.key, first.assetKey!].sort());
    expect(bundle.history.map(entry => entry.targetId)).toEqual([targetA.id, targetB.id]);
  });

  test('restores a ready source image, falls back to the latest source, and preserves manual on failure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const context = { repository: bundle.repository, imageRoot: root };
    const manual = await uploadManualImage(context, target.id, await makeImage('png', '#abcdef'));

    const restored = await restoreSourceImage(context, target.id);
    expect(restored).toEqual({
      targetId:        target.id,
      action:          'restore_source',
      assetKey:        null,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.associations.get(target.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.history[bundle.history.length - 1]).toMatchObject({
      action:                  'restore_source',
      previousAssetKey:        manual.assetKey,
      previousManualAssetKey:  manual.assetKey,
      previousSourcePictureId: target.sourcePictureId,
      assetKey:                null,
      sourcePictureId:         target.sourcePictureId,
    });

    // Uploading before any accepted source still allows restoring the latest ready source.
    const latestTarget = targetFixture(randomUUID(), {
      sourcePictureId: picture('b'),
      printNumber:     '026/165',
    });
    bundle.addTarget(latestTarget);
    const latestSource = await seedSourceFile(root, bundle, picture('b'));
    await uploadManualImage(
      { repository: bundle.repository, imageRoot: root },
      latestTarget.id,
      await makeImage('jpeg', '#fedcba'),
    );
    const latestRestored = await restoreSourceImage(context, latestTarget.id);
    expect(latestRestored.sourcePictureId).toBe(picture('b'));
    expect(bundle.associations.get(latestTarget.id)).toEqual({
      manualAssetKey:  null,
      sourcePictureId: picture('b'),
    });

    // A missing source file fails without changing the current manual override.
    const manualAgain = await uploadManualImage(
      { repository: bundle.repository, imageRoot: root },
      latestTarget.id,
      await makeImage('png', '#123456'),
    );
    await rm(join(root, latestSource.key), { force: true });
    const historyBefore = bundle.history.length;
    await expect(restoreSourceImage(context, latestTarget.id))
      .rejects.toMatchObject({ code: 'SOURCE_UNAVAILABLE' });
    expect(bundle.associations.get(latestTarget.id)).toEqual({
      manualAssetKey:  manualAgain.assetKey,
      sourcePictureId: picture('b'),
    });
    expect(bundle.history).toHaveLength(historyBefore);
  });

  test('restores historical images while present and keeps cleaned history readable but unrestorable', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const context = { repository: bundle.repository, imageRoot: root };
    const first = await uploadManualImage(context, target.id, await makeImage('png', '#101010'));
    const firstHistory = bundle.history[0]!;
    const second = await uploadManualImage(context, target.id, await makeImage('webp', '#202020'));

    const restored = await restoreHistoryImage(context, target.id, firstHistory.id);
    expect(restored).toEqual({
      targetId:        target.id,
      action:          'restore_history',
      assetKey:        first.assetKey,
      sourcePictureId: null,
    });
    expect(bundle.associations.get(target.id)).toEqual({
      manualAssetKey:  first.assetKey,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.history[bundle.history.length - 1]).toMatchObject({
      action:                  'restore_history',
      previousAssetKey:        second.assetKey,
      previousManualAssetKey:  second.assetKey,
      previousSourcePictureId: target.sourcePictureId,
      assetKey:                first.assetKey,
      sourcePictureId:         null,
    });

    // Return to the second image so the first file becomes unreferenced, then simulate cleanup.
    const secondHistory = bundle.history[1]!;
    await restoreHistoryImage(context, target.id, secondHistory.id);
    await rm(join(root, first.assetKey!), { force: true });
    bundle.assets.delete(first.assetKey!);

    const listed = await listManualHistory(context, target.id);
    expect(listed).toHaveLength(4);
    expect(listed.find(item => item.id === firstHistory.id)).toMatchObject({
      action:         'upload',
      assetKey:       first.assetKey,
      assetAvailable: false,
    });
    expect(listed.find(item => item.id === secondHistory.id)).toMatchObject({
      action:         'replace',
      assetKey:       second.assetKey,
      assetAvailable: true,
    });

    const historyBefore = bundle.history.length;
    await expect(restoreHistoryImage(context, target.id, firstHistory.id))
      .rejects.toMatchObject({ code: 'FILE_CLEANED' });
    expect(bundle.associations.get(target.id)).toEqual({
      manualAssetKey:  second.assetKey,
      sourcePictureId: target.sourcePictureId,
    });
    expect(bundle.history).toHaveLength(historyBefore);
    expect(bundle.history.find(entry => entry.id === firstHistory.id)).toBeDefined();
  });

  test('rejects restore requests for targets without manual overrides or missing history', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ptcg-manual-'));
    roots.push(root);
    const bundle = createMemoryRepository();
    const target = targetFixture(randomUUID());
    await seedSourcedTarget(root, bundle, target, target.sourcePictureId!);
    const context = { repository: bundle.repository, imageRoot: root };

    await expect(restoreSourceImage(context, target.id))
      .rejects.toBeInstanceOf(CardImageManualError);
    await expect(restoreHistoryImage(context, target.id, randomUUID()))
      .rejects.toMatchObject({ code: 'HISTORY_NOT_FOUND' });
    await expect(uploadManualImage(
      { repository: bundle.repository, imageRoot: null },
      target.id,
      await makeImage('png', '#303030'),
    )).rejects.toMatchObject({ code: 'ROOT_UNCONFIGURED' });
  });
});
