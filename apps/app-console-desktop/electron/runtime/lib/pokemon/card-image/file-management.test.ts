import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import sharp from 'sharp';
import { eq } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  AssetImage,
  CardImageAssociation,
  CardImageCleanupHistory,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceFile,
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';
import type { Format } from '@tcg-cards/model/pokemon/card-image';
import { cardImageKey } from '@tcg-cards/shared/pokemon/card-image';

import {
  cleanupCardImageFiles,
  readCardImageFileWorkspace,
  redownloadCardImageSource,
  runFullCardImageFileCheck,
  scanCardImageCleanup,
  type FileManagementOptions,
} from './file-management';
import { listManualHistory, restoreHistoryImage } from './manual';
import { createManualCardImageRepository } from './manual-repository';
import { cardImageFilePath } from './paths';
import { closeLocalDb } from '../../local-db';
import { setLocalDatabaseUrlOverride } from '../../../runtime-config';

const testDatabase = process.env.PTCG_CARD_IMAGE_TEST_DATABASE_URL
  ?? process.env.PTCG_PROJECTION_TEST_DATABASE_URL
  ?? process.env.PTCG_CARDCORPUS_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;

const cleanTables = `TRUNCATE
  pokemon_data.card_image_source_variants,
  pokemon_data.card_image_targets,
  pokemon_data.card_image_source_files,
  pokemon_data.asset_images,
  pokemon_app.card_image_associations,
  pokemon_app.card_image_manual_history,
  pokemon_app.card_image_reviews,
  pokemon_app.card_image_download_settings,
  pokemon_app.card_image_download_items,
  pokemon_app.card_image_cleanup_history
CASCADE`;

const roots: string[] = [];

/** Creates one temporary image root removed after the test. */
async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ptcg-card-image-files-'));
  roots.push(root);
  return root;
}

/** Builds one lowercase picture id filled with one character. */
function pictureId(character: string): string {
  return character.repeat(32);
}

/** One valid image payload and its content-addressed facts. */
interface ImageFixture {
  bytes:  Uint8Array;
  sha256: string;
  format: Format;
  width:  number;
  height: number;
  key:    string;
}

/** Creates one valid image fixture in the requested format. */
async function makeImage(format: Format, background: string): Promise<ImageFixture> {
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
  const bytes = new Uint8Array(await output.toBuffer());
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  return {
    bytes,
    sha256,
    format,
    width:  8,
    height: 8,
    key:    cardImageKey(sha256, format),
  };
}

/** Writes one fixture's bytes to its content-addressed path under the image root. */
async function writeFixture(root: string, fixture: ImageFixture): Promise<void> {
  const path = cardImageFilePath(root, fixture.key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, fixture.bytes);
}

/** Inserts one asset ledger row for a fixture. */
async function seedLedger(
  fixture: ImageFixture,
  options: { source?: 'cardcorpus' | 'manual', verifiedAt?: Date | null } = {},
): Promise<string> {
  await database!.insert(AssetImage).values({
    key:        fixture.key,
    format:     fixture.format,
    source:     options.source ?? 'cardcorpus',
    sha256:     fixture.sha256,
    width:      fixture.width,
    height:     fixture.height,
    byteSize:   fixture.bytes.byteLength,
    verifiedAt: options.verifiedAt === undefined ? new Date('2026-12-20T00:00:00Z') : options.verifiedAt,
  });
  return fixture.key;
}

/** Inserts one source-picture mapping row for an asset key. */
async function seedSourceFile(sourcePictureId: string, assetKey: string): Promise<void> {
  await database!.insert(CardImageSourceFile).values({
    sourcePictureId,
    assetKey,
    sourceUrl: `https://img.example/s1/960/${sourcePictureId}.avif`,
  });
}

/** Inserts one active target row with unique source locators. */
async function seedTarget(
  overrides: Partial<typeof CardImageTarget.$inferInsert> = {},
): Promise<typeof CardImageTarget.$inferSelect> {
  const [row] = await database!.insert(CardImageTarget).values({
    sourceSetId:     'english/base-set',
    sourceCardId:    '025',
    sourceVariantId: 'non-holo',
    slotKind:        'source',
    finish:          null,
    printCardId:     null,
    printSet:        null,
    printNumber:     null,
    printLang:       null,
    sourcePictureId: null,
    active:          true,
    ...overrides,
  }).returning();
  return row!;
}

/** Inserts one active association row for a target. */
async function seedAssociation(
  targetId: string,
  values: { manualAssetKey?: string | null, sourcePictureId?: string | null },
): Promise<void> {
  await database!.insert(CardImageAssociation).values({
    targetId,
    manualAssetKey:  values.manualAssetKey ?? null,
    sourcePictureId: values.sourcePictureId ?? null,
  });
}

/** Inserts one manual history snapshot pointing at an asset key. */
async function seedManualHistory(
  target: typeof CardImageTarget.$inferSelect,
  assetKey: string,
  at: Date,
): Promise<void> {
  await database!.insert(CardImageManualHistory).values({
    targetId:                target.id,
    action:                  'upload',
    printCardId:             target.printCardId,
    printSet:                target.printSet,
    printNumber:             target.printNumber,
    printLang:               target.printLang,
    sourceSetId:             target.sourceSetId,
    sourceCardId:            target.sourceCardId,
    sourceVariantId:         target.sourceVariantId,
    previousAssetKey:        null,
    previousManualAssetKey:  null,
    previousSourcePictureId: null,
    assetKey,
    sourcePictureId:         null,
    createdAt:               at,
  });
}

/** Reports whether a path still exists. */
async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) != null;
}

beforeEach(async () => {
  if (!database) return;
  await assertDisposableTestDatabase(database);
  await database.$client.unsafe(cleanTables);
  setLocalDatabaseUrlOverride(testDatabase!);
});

afterEach(async () => {
  setLocalDatabaseUrlOverride(null);
  for (const root of roots.splice(0)) {
    await rm(root, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await closeLocalDb();
  setLocalDatabaseUrlOverride(null);
  await database?.$client.end({ timeout: 1 }).catch(() => {});
});

describe('Pokémon card image file management', () => {
  test('fast check reports actual usage, missing files and size mismatches', async () => {
    if (!database) return;
    const root = await makeRoot();
    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => new Date('2026-12-21T00:00:00Z'),
    };

    const healthy = await makeImage('png', '#ff0000');
    await writeFixture(root, healthy);
    await seedLedger(healthy);

    const missing = await makeImage('png', '#00ff00');
    await seedLedger(missing);

    const sized = await makeImage('png', '#0000ff');
    await seedLedger(sized);
    const sizedPath = cardImageFilePath(root, sized.key);
    await mkdir(dirname(sizedPath), { recursive: true });
    await writeFile(sizedPath, sized.bytes.slice(0, sized.bytes.byteLength - 1));

    const untracked = await makeImage('png', '#ffff00');
    await writeFixture(root, untracked);

    const workspace = await readCardImageFileWorkspace(options);
    expect(workspace.imageRootConfigured).toBe(true);
    expect(workspace.checkedAt).toBe('2026-12-21T00:00:00.000Z');
    expect(workspace.summary.totalFiles).toBe(3);
    expect(workspace.summary.totalBytes).toBe(
      healthy.bytes.byteLength
      + (sized.bytes.byteLength - 1)
      + untracked.bytes.byteLength,
    );
    expect(workspace.summary.trackedFiles).toBe(3);
    expect(workspace.summary.untrackedFiles).toBe(1);
    expect(workspace.summary.missingFiles).toBe(1);
    expect(workspace.summary.sizeMismatchedFiles).toBe(1);
    expect(workspace.summary.okFiles).toBe(2);

    const issues = new Map(workspace.issues.map(issue => [issue.key, issue]));
    expect(issues.get(missing.key)?.health).toBe('missing');
    expect(issues.get(missing.key)?.actualByteSize).toBeNull();
    expect(issues.get(sized.key)?.health).toBe('size_mismatch');
    expect(issues.get(sized.key)?.actualByteSize).toBe(sized.bytes.byteLength - 1);
    expect(issues.has(healthy.key)).toBe(false);
    expect(issues.has(untracked.key)).toBe(false);
  });

  test('full check detects same-size corruption, decode failure and records verification time', async () => {
    if (!database) return;
    const root = await makeRoot();
    const verifiedAt = new Date('2026-12-21T01:02:03Z');
    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => verifiedAt,
    };

    const healthy = await makeImage('png', '#123456');
    await writeFixture(root, healthy);
    await seedLedger(healthy, { verifiedAt: new Date('2026-12-01T00:00:00Z') });

    // Corrupt one byte in place while keeping the same byte length.
    const corrupted = await makeImage('png', '#654321');
    await seedLedger(corrupted);
    const corruptedBytes = new Uint8Array(corrupted.bytes);
    corruptedBytes[Math.floor(corruptedBytes.byteLength / 2)]! ^= 0xff;
    const corruptedPath = cardImageFilePath(root, corrupted.key);
    await mkdir(dirname(corruptedPath), { recursive: true });
    await writeFile(corruptedPath, corruptedBytes);

    // Ledger metadata intentionally matches these undecodable bytes.
    const invalidBytes = new TextEncoder().encode('definitely not an image');
    const invalidSha = createHash('sha256').update(invalidBytes).digest('hex');
    const undecodable: ImageFixture = {
      bytes:  invalidBytes,
      sha256: invalidSha,
      format: 'png',
      width:  1,
      height: 1,
      key:    cardImageKey(invalidSha, 'png'),
    };
    await writeFixture(root, undecodable);
    await seedLedger(undecodable);

    const missing = await makeImage('png', '#abcdef');
    await seedLedger(missing);

    // Fast check only sees matching sizes, so corruption stays hidden until the full check.
    const fast = await readCardImageFileWorkspace(options);
    expect(fast.issues.map(issue => issue.key).sort()).toEqual([missing.key]);

    const full = await runFullCardImageFileCheck(options);
    expect(full.summary.okFiles).toBe(1);
    expect(full.summary.missingFiles).toBe(1);
    expect(full.summary.hashMismatchedFiles).toBe(1);
    expect(full.summary.decodeFailedFiles).toBe(1);

    const issues = new Map(full.issues.map(issue => [issue.key, issue]));
    expect(issues.get(corrupted.key)?.health).toBe('hash_mismatch');
    expect(issues.get(undecodable.key)?.health).toBe('decode_failed');
    expect(issues.get(missing.key)?.health).toBe('missing');
    expect(issues.has(healthy.key)).toBe(false);

    const [healthyRow] = await database.select().from(AssetImage)
      .where(eq(AssetImage.key, healthy.key));
    expect(healthyRow?.verifiedAt?.toISOString()).toBe(verifiedAt.toISOString());

    const [corruptedRow] = await database.select().from(AssetImage)
      .where(eq(AssetImage.key, corrupted.key));
    expect(corruptedRow?.verifiedAt?.toISOString()).toBe('2026-12-20T00:00:00.000Z');
  });

  test('cleanup scan protects live images, pending reviews and unprojected sources but not history only', async () => {
    if (!database) return;
    const root = await makeRoot();
    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => new Date('2026-12-21T03:00:00Z'),
    };

    const manualCurrent = await makeImage('png', '#101010');
    await writeFixture(root, manualCurrent);
    await seedLedger(manualCurrent, { source: 'manual' });
    const currentTarget = await seedTarget({ sourceCardId: '001' });
    await seedAssociation(currentTarget.id, { manualAssetKey: manualCurrent.key });

    const manualOverridden = await makeImage('png', '#202020');
    await writeFixture(root, manualOverridden);
    await seedLedger(manualOverridden, { source: 'manual' });
    const latestSource = await makeImage('png', '#303030');
    await writeFixture(root, latestSource);
    await seedLedger(latestSource);
    const latestSourceId = pictureId('b');
    await seedSourceFile(latestSourceId, latestSource.key);
    // A stale source id sharing the same content-addressed file keeps it protected.
    await seedSourceFile(pictureId('a'), latestSource.key);
    const overriddenTarget = await seedTarget({
      sourceCardId:    '002',
      sourcePictureId: latestSourceId,
    });
    await seedAssociation(overriddenTarget.id, { manualAssetKey: manualOverridden.key });

    const reviewCurrent = await makeImage('png', '#404040');
    await writeFixture(root, reviewCurrent);
    await seedLedger(reviewCurrent);
    const reviewCandidate = await makeImage('png', '#505050');
    await writeFixture(root, reviewCandidate);
    await seedLedger(reviewCandidate);
    const reviewTarget = await seedTarget({ sourceCardId: '003' });
    await database.insert(CardImageReview).values({
      targetId:                 reviewTarget.id,
      kind:                     'source_update_conflict',
      status:                   'pending',
      currentAssetKey:          reviewCurrent.key,
      currentSourcePictureId:   null,
      candidateSourcePictureId: null,
      candidateAssetKey:        reviewCandidate.key,
      candidates:               [],
      resolution:               null,
      resolutionDetail:         {},
      resolvedAt:               null,
    });

    const unprojected = await makeImage('png', '#606060');
    await writeFixture(root, unprojected);
    await seedLedger(unprojected);
    const unprojectedSourceId = pictureId('c');
    await seedSourceFile(unprojectedSourceId, unprojected.key);
    await seedTarget({
      sourceCardId:    '004',
      sourcePictureId: unprojectedSourceId,
    });
    await database.insert(CardImageSourceVariant).values({
      sourceSetId:      'english/base-set',
      sourceCardId:     '005',
      variantId:        'non-holo',
      language:         'en',
      finish:           'non_holo',
      isDefaultVariant: true,
      splitKey:         '[null,null,null,null,null,null,null,null]',
      pictureStatus:    'own',
      sourcePictureId:  pictureId('d'),
    });
    const variantSource = await makeImage('png', '#707070');
    await writeFixture(root, variantSource);
    await seedLedger(variantSource);
    await seedSourceFile(pictureId('d'), variantSource.key);

    // One shared asset key used by both an active source and a stale source id.
    const historyOnly = await makeImage('png', '#808080');
    await writeFixture(root, historyOnly);
    await seedLedger(historyOnly, { source: 'manual' });
    const historyTarget = await seedTarget({ sourceCardId: '006' });
    await seedManualHistory(historyTarget, historyOnly.key, new Date('2026-12-20T00:00:00Z'));

    const stale = await makeImage('png', '#909090');
    await writeFixture(root, stale);
    await seedLedger(stale);

    const untracked = await makeImage('png', '#a0a0a0');
    await writeFixture(root, untracked);

    const scan = await scanCardImageCleanup(options);
    const candidateKeys = scan.candidates.map(candidate => candidate.key).sort();
    expect(candidateKeys).toEqual([historyOnly.key, stale.key, untracked.key].sort());
    expect(scan.reclaimableBytes).toBe(
      historyOnly.bytes.byteLength
      + stale.bytes.byteLength
      + untracked.bytes.byteLength,
    );

    const candidates = new Map(scan.candidates.map(candidate => [candidate.key, candidate]));
    expect(candidates.get(historyOnly.key)?.source).toBe('manual');
    expect(candidates.get(historyOnly.key)?.tracked).toBe(true);
    expect(candidates.get(untracked.key)?.source).toBeNull();
    expect(candidates.get(untracked.key)?.tracked).toBe(false);
    expect(candidates.get(untracked.key)?.format).toBe('png');
    expect(candidates.get(untracked.key)?.actualByteSize).toBe(untracked.bytes.byteLength);
  });

  test('cleanup rechecks references, preserves history rows and makes cleaned history unrestorable', async () => {
    if (!database) return;
    const root = await makeRoot();
    const cleanedAt = new Date('2026-12-21T04:00:00Z');
    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => cleanedAt,
    };

    const historyOnly = await makeImage('png', '#b0b0b0');
    await writeFixture(root, historyOnly);
    await seedLedger(historyOnly, { source: 'manual' });
    const target = await seedTarget({ sourceCardId: '007' });
    await seedManualHistory(target, historyOnly.key, new Date('2026-12-20T00:00:00Z'));

    const stale = await makeImage('png', '#c0c0c0');
    await writeFixture(root, stale);
    await seedLedger(stale);

    const untracked = await makeImage('png', '#d0d0d0');
    await writeFixture(root, untracked);

    const scan = await scanCardImageCleanup(options);
    expect(scan.candidates.map(candidate => candidate.key).sort()).toEqual(
      [historyOnly.key, stale.key, untracked.key].sort(),
    );

    // A new live association arrives after the scan and must block cleanup.
    await seedAssociation(target.id, { manualAssetKey: stale.key });

    const result = await cleanupCardImageFiles(options, {
      keys: [historyOnly.key, stale.key, untracked.key],
    });
    expect(result.cleanedCount).toBe(2);
    expect(result.skippedCount).toBe(1);
    expect(result.skippedKeys).toEqual([stale.key]);
    expect(result.cleanedBytes).toBe(
      historyOnly.bytes.byteLength + untracked.bytes.byteLength,
    );

    expect(await exists(cardImageFilePath(root, historyOnly.key))).toBe(false);
    expect(await exists(cardImageFilePath(root, untracked.key))).toBe(false);
    expect(await exists(cardImageFilePath(root, stale.key))).toBe(true);

    const ledgerKeys = (await database.select({ key: AssetImage.key }).from(AssetImage))
      .map(row => row.key)
      .sort();
    expect(ledgerKeys).toEqual([stale.key]);

    const cleanupRows = await database.select().from(CardImageCleanupHistory);
    expect(cleanupRows).toHaveLength(2);
    const cleanedByKey = new Map(cleanupRows.map(row => [row.assetKey, row]));
    expect(cleanedByKey.get(historyOnly.key)?.sha256).toBe(historyOnly.sha256);
    expect(cleanedByKey.get(historyOnly.key)?.format).toBe('png');
    expect(cleanedByKey.get(historyOnly.key)?.byteSize).toBe(historyOnly.bytes.byteLength);
    expect(cleanedByKey.get(historyOnly.key)?.cleanedAt.toISOString()).toBe(cleanedAt.toISOString());
    expect(cleanedByKey.get(untracked.key)?.sha256).toBe(untracked.sha256);
    expect(cleanedByKey.get(untracked.key)?.byteSize).toBe(untracked.bytes.byteLength);

    const historyRows = await database.select().from(CardImageManualHistory);
    expect(historyRows).toHaveLength(1);
    expect(historyRows[0]?.assetKey).toBe(historyOnly.key);

    const context = {
      repository: createManualCardImageRepository(database),
      imageRoot:  root,
    };
    const items = await listManualHistory(context, target.id);
    expect(items).toHaveLength(1);
    expect(items[0]?.assetAvailable).toBe(false);
    const failure = await restoreHistoryImage(context, target.id, items[0]!.id)
      .then(() => null)
      .catch((error: unknown) => error as { code?: string });
    expect(failure?.code).toBe('FILE_CLEANED');

    const workspace = await readCardImageFileWorkspace(options);
    expect(workspace.cleanupHistory).toHaveLength(2);
    expect(workspace.cleanupHistory.every(entry => entry.cleanedAt === cleanedAt.toISOString())).toBe(true);
  });

  test('redownloading a corrupted source image overwrites the same-size file and restores it', async () => {
    if (!database) return;
    const root = await makeRoot();
    const valid = await makeImage('avif', '#00aaee');
    const sourceId = pictureId('e');
    await seedLedger(valid, { verifiedAt: null });
    await seedSourceFile(sourceId, valid.key);
    await writeFixture(root, valid);

    const filePath = cardImageFilePath(root, valid.key);
    const originalBytes = await readFile(filePath);
    const corruptedBytes = new Uint8Array(originalBytes);
    corruptedBytes[Math.floor(corruptedBytes.byteLength / 2)]! ^= 0xff;
    await writeFile(filePath, corruptedBytes);
    expect((await stat(filePath)).size).toBe(valid.bytes.byteLength);

    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => new Date('2026-12-21T05:00:00Z'),
    };
    const before = await runFullCardImageFileCheck(options);
    expect(before.issues.find(issue => issue.key === valid.key)?.health).toBe('hash_mismatch');
    expect(before.issues.find(issue => issue.key === valid.key)?.sourcePictureIds).toEqual([sourceId]);

    const result = await redownloadCardImageSource({
      ...options,
      template: 'https://img.example/{width}/{id}.avif',
      fetcher:  async () => new Response(valid.bytes as BodyInit, { status: 200 }),
    }, { sourcePictureId: sourceId });
    expect(result).toEqual({
      sourcePictureId: sourceId,
      assetKey:        valid.key,
      status:          'downloaded',
    });

    const repairedBytes = await readFile(filePath);
    expect(Array.from(repairedBytes)).toEqual(Array.from(valid.bytes));

    const after = await runFullCardImageFileCheck(options);
    expect(after.issues).toHaveLength(0);
    expect(after.summary.okFiles).toBe(1);
    const [assetRow] = await database.select().from(AssetImage)
      .where(eq(AssetImage.key, valid.key));
    expect(assetRow?.verifiedAt?.toISOString()).toBe('2026-12-21T05:00:00.000Z');
  });

  test('redownloading a missing source image recreates the stored file', async () => {
    if (!database) return;
    const root = await makeRoot();
    const valid = await makeImage('avif', '#aa00ee');
    const sourceId = pictureId('f');
    await seedLedger(valid);
    await seedSourceFile(sourceId, valid.key);

    const options: FileManagementOptions = {
      db:        database,
      imageRoot: root,
      now:       () => new Date('2026-12-21T06:00:00Z'),
    };
    const missing = await runFullCardImageFileCheck(options);
    expect(missing.issues.find(issue => issue.key === valid.key)?.health).toBe('missing');

    await redownloadCardImageSource({
      ...options,
      template: 'https://img.example/{width}/{id}.avif',
      fetcher:  async () => new Response(valid.bytes as BodyInit, { status: 200 }),
    }, { sourcePictureId: sourceId });

    expect(await exists(cardImageFilePath(root, valid.key))).toBe(true);
    const healthy = await runFullCardImageFileCheck(options);
    expect(healthy.issues).toHaveLength(0);
  });
});
