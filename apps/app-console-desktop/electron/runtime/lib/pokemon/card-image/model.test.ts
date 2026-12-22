import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { and, eq } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  AssetImage,
  CardImageAssociation,
  CardImageCleanupHistory,
  CardImageDownloadItem,
  CardImageDownloadSettings,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceFile,
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';

import { syncCardImageCatalog } from './catalog';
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

/** Builds one lowercase picture id filled with a character. */
function pictureId(character: string): string {
  return character.repeat(32);
}

/** Builds one lowercase SHA-256 digest filled with a character. */
function digest(character: string): string {
  return character.repeat(64);
}

/** Builds the content-addressed asset key for one digest and extension. */
function assetKey(sha256: string, extension = 'png'): string {
  return `${sha256.slice(0, 2)}/${sha256}.${extension}`;
}

/** Inserts one asset ledger row and returns its key. */
async function seedAsset(sha256: string, options: { source?: string, extension?: string } = {}) {
  const key = assetKey(sha256, options.extension);
  await database!.insert(AssetImage).values({
    key,
    format:     options.extension === 'avif' ? 'avif' : 'png',
    source:     options.source ?? 'cardcorpus',
    sha256,
    width:      868,
    height:     1212,
    byteSize:   111_334,
    verifiedAt: new Date('2026-12-20T00:00:00Z'),
  });
  return key;
}

/** Inserts one source picture mapping row. */
async function seedSourceFile(sourcePictureId: string, sha256: string, extension = 'png') {
  await seedAsset(sha256, { extension });
  await database!.insert(CardImageSourceFile).values({
    sourcePictureId,
    assetKey:  assetKey(sha256, extension),
    sourceUrl: `https://img.example/s1/960/${sourcePictureId}.avif`,
  });
  return assetKey(sha256, extension);
}

describe('Pokémon card image schema classification', () => {
  test('places file/source facts in pokemon_data and user/review state in pokemon_app', () => {
    const expectations = [
      [CardImageSourceVariant, 'pokemon_data'],
      [CardImageTarget, 'pokemon_data'],
      [AssetImage, 'pokemon_data'],
      [CardImageSourceFile, 'pokemon_data'],
      [CardImageAssociation, 'pokemon_app'],
      [CardImageManualHistory, 'pokemon_app'],
      [CardImageReview, 'pokemon_app'],
      [CardImageDownloadSettings, 'pokemon_app'],
      [CardImageDownloadItem, 'pokemon_app'],
      [CardImageCleanupHistory, 'pokemon_app'],
    ] as const;
    for (const [table, schema] of expectations) {
      expect(getTableConfig(table).schema).toBe(schema);
    }
  });
});

beforeEach(async () => {
  if (!database) return;
  await assertDisposableTestDatabase(database);
  await database.$client.unsafe(cleanTables);
  setLocalDatabaseUrlOverride(testDatabase!);
});

afterEach(() => {
  setLocalDatabaseUrlOverride(null);
});

afterAll(async () => {
  await closeLocalDb();
  setLocalDatabaseUrlOverride(null);
  await database?.$client.end({ timeout: 1 }).catch(() => {});
});

describe('Pokémon card image persisted states', () => {
  test('projects source variants and keeps target ids stable across print renumbering', async () => {
    if (!database) return;
    const now = new Date('2026-12-20T00:00:00Z');
    await syncCardImageCatalog(database, [{
      sourceSetId:      'english/base-set',
      sourceCardId:     '025',
      variantId:        'non-holo',
      language:         'en',
      finish:           'non_holo',
      isDefaultVariant: true,
      splitKey:         JSON.stringify([null, null, null, null, null, null, null, null]),
      pictureStatus:    'own',
      sourcePictureId:  pictureId('a'),
    }], [{
      printCardId:     'pikachu--abcd',
      printSet:        'english/base-set',
      printNumber:     '025/165',
      printLang:       'en',
      slotKind:        'default',
      finish:          null,
      sourceSetId:     'english/base-set',
      sourceCardId:    '025',
      sourceVariantId: 'non-holo',
    }], now);

    const [first] = await database.select().from(CardImageTarget);
    expect(first).toMatchObject({
      slotKind:        'default',
      printNumber:     '025/165',
      sourcePictureId: pictureId('a'),
      active:          true,
    });
    const manualKey = await seedAsset(digest('f'), { source: 'manual' });
    await database.insert(CardImageAssociation).values({
      targetId:       first!.id,
      manualAssetKey: manualKey,
    });

    const renamed = new Date('2026-12-21T00:00:00Z');
    await syncCardImageCatalog(database, [{
      sourceSetId:      'english/base-set',
      sourceCardId:     '025',
      variantId:        'non-holo',
      language:         'en',
      finish:           'non_holo',
      isDefaultVariant: true,
      splitKey:         JSON.stringify([null, null, null, null, null, null, null, null]),
      pictureStatus:    'own',
      sourcePictureId:  pictureId('a'),
    }], [{
      printCardId:     'pikachu--abcd',
      printSet:        'english/base-set',
      printNumber:     '025/165†',
      printLang:       'en',
      slotKind:        'default',
      finish:          null,
      sourceSetId:     'english/base-set',
      sourceCardId:    '025',
      sourceVariantId: 'non-holo',
    }], renamed);

    const targets = await database.select().from(CardImageTarget);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      id:          first!.id,
      printNumber: '025/165†',
    });
    const associations = await database.select().from(CardImageAssociation);
    expect(associations[0]).toMatchObject({ targetId: first!.id, manualAssetKey: manualKey });
  });

  test('records unprojected targets, preserves manual image and source locators, and keeps history after cleanup', async () => {
    if (!database) return;
    const target = await database.insert(CardImageTarget).values({
      sourceSetId:     'english/unprojected',
      sourceCardId:    '999',
      sourceVariantId: 'standard',
      slotKind:        'source',
    }).returning().then(rows => rows[0]!);
    const manualKey = await seedAsset(digest('1'), { source: 'manual' });
    await database.insert(CardImageAssociation).values({
      targetId:       target.id,
      manualAssetKey: manualKey,
    });
    await database.insert(CardImageManualHistory).values({
      targetId:                target.id,
      action:                  'upload',
      sourceSetId:             'english/unprojected',
      sourceCardId:            '999',
      sourceVariantId:         'standard',
      previousAssetKey:        null,
      previousManualAssetKey:  null,
      previousSourcePictureId: null,
      assetKey:                manualKey,
    });

    const [association] = await database.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, target.id));
    expect(association).toMatchObject({ manualAssetKey: manualKey, sourcePictureId: null });

    // Cleaning an unreferenced file removes its ledger row but keeps manual history snapshots.
    await database.delete(CardImageAssociation).where(eq(CardImageAssociation.targetId, target.id));
    await database.delete(AssetImage).where(eq(AssetImage.key, manualKey));
    const history = await database.select().from(CardImageManualHistory)
      .where(eq(CardImageManualHistory.targetId, target.id));
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ assetKey: manualKey, action: 'upload' });
    const files = await database.select().from(AssetImage).where(eq(AssetImage.key, manualKey));
    expect(files).toHaveLength(0);
  });

  test('keeps source A displayed while B awaits download, switches on readiness, and records withdrawal review', async () => {
    if (!database) return;
    const target = await database.insert(CardImageTarget).values({
      sourceSetId:     'english/base-set',
      sourceCardId:    '001',
      sourceVariantId: 'standard',
      sourcePictureId: pictureId('b'),
    }).returning().then(rows => rows[0]!);
    const keyA = await seedSourceFile(pictureId('a'), digest('a'));
    await database.insert(CardImageAssociation).values({
      targetId:        target.id,
      sourcePictureId: pictureId('a'),
    });

    // Source B is latest on the target, while the accepted association still displays A.
    const displayA = await database.select({
      assetKey: CardImageSourceFile.assetKey,
    }).from(CardImageAssociation)
      .innerJoin(CardImageSourceFile, eq(CardImageAssociation.sourcePictureId, CardImageSourceFile.sourcePictureId))
      .where(eq(CardImageAssociation.targetId, target.id));
    expect(displayA).toEqual([{ assetKey: keyA }]);

    const keyB = await seedSourceFile(pictureId('b'), digest('b'));
    await database.update(CardImageAssociation)
      .set({ sourcePictureId: pictureId('b') })
      .where(eq(CardImageAssociation.targetId, target.id));
    const displayB = await database.select({
      assetKey: CardImageSourceFile.assetKey,
    }).from(CardImageAssociation)
      .innerJoin(CardImageSourceFile, eq(CardImageAssociation.sourcePictureId, CardImageSourceFile.sourcePictureId))
      .where(eq(CardImageAssociation.targetId, target.id));
    expect(displayB).toEqual([{ assetKey: keyB }]);

    // Withdrawing the source leaves the accepted image and opens a pending review.
    await database.update(CardImageTarget)
      .set({ sourcePictureId: null })
      .where(eq(CardImageTarget.id, target.id));
    await database.insert(CardImageReview).values({
      targetId:                 target.id,
      kind:                     'source_withdrawn',
      currentSourcePictureId:   pictureId('b'),
      currentAssetKey:          keyB,
      candidateSourcePictureId: null,
    });
    const [review] = await database.select().from(CardImageReview)
      .where(eq(CardImageReview.targetId, target.id));
    expect(review).toMatchObject({ status: 'pending', kind: 'source_withdrawn', currentAssetKey: keyB });
    await database.update(CardImageReview)
      .set({ status: 'resolved', resolution: 'keep_current', resolvedAt: new Date() })
      .where(eq(CardImageReview.id, review!.id));
    expect((await database.select().from(CardImageReview))[0]).toMatchObject({
      status:     'resolved',
      resolution: 'keep_current',
    });
  });

  test('shares one content-addressed file while manual replacement affects one target only', async () => {
    if (!database) return;
    const sharedKey = await seedSourceFile(pictureId('c'), digest('c'), 'avif');
    await database.insert(CardImageSourceFile).values({
      sourcePictureId: pictureId('d'),
      assetKey:        sharedKey,
      sourceUrl:       `https://img.example/s1/960/${pictureId('d')}.avif`,
    });
    const [targetA, targetB] = await database.insert(CardImageTarget).values([
      {
        sourceSetId:     'english/base-set',
        sourceCardId:    '010',
        sourceVariantId: 'non-holo',
        sourcePictureId: pictureId('c'),
      },
      {
        sourceSetId:     'english/base-set',
        sourceCardId:    '011',
        sourceVariantId: 'non-holo',
        sourcePictureId: pictureId('d'),
      },
    ]).returning();
    await database.insert(CardImageAssociation).values([
      { targetId: targetA!.id, sourcePictureId: pictureId('c') },
      { targetId: targetB!.id, sourcePictureId: pictureId('d') },
    ]);

    const manualKey = await seedAsset(digest('e'), { source: 'manual' });
    await database.update(CardImageAssociation)
      .set({ manualAssetKey: manualKey })
      .where(eq(CardImageAssociation.targetId, targetA!.id));

    const associations = await database.select().from(CardImageAssociation);
    expect(associations.find(row => row.targetId === targetA!.id)).toMatchObject({
      manualAssetKey:  manualKey,
      sourcePictureId: pictureId('c'),
    });
    expect(associations.find(row => row.targetId === targetB!.id)).toMatchObject({
      manualAssetKey:  null,
      sourcePictureId: pictureId('d'),
    });
    const sourceFiles = await database.select().from(CardImageSourceFile);
    expect(new Set(sourceFiles.map(row => row.assetKey)).size).toBe(1);
    expect(sourceFiles.every(row => row.assetKey === sharedKey)).toBe(true);
  });

  test('persists download settings, item retry status and cleanup history across restart', async () => {
    if (!database) return;
    const [settings] = await database.insert(CardImageDownloadSettings).values({ id: 'global' }).returning();
    expect(settings).toMatchObject({
      concurrency:  6,
      reserveBytes: 5 * 1024 * 1024 * 1024,
      timeoutMs:    30_000,
      maxRetries:   3,
    });
    await database.update(CardImageDownloadSettings)
      .set({ concurrency: 8, reserveBytes: 1024 })
      .where(eq(CardImageDownloadSettings.id, 'global'));

    const firstRun = crypto.randomUUID();
    await database.insert(CardImageDownloadItem).values([
      { taskRunId: firstRun, sourcePictureId: pictureId('1'), status: 'completed', attempts: 1, completedAt: new Date() },
      { taskRunId: firstRun, sourcePictureId: pictureId('2'), status: 'failed', attempts: 3, errorCode: 'DOWNLOAD_HTTP_ERROR', errorMessage: 'HTTP 500' },
      { taskRunId: firstRun, sourcePictureId: pictureId('3'), status: 'pending' },
    ]);

    const pending = await database.select().from(CardImageDownloadItem)
      .where(and(eq(CardImageDownloadItem.taskRunId, firstRun), eq(CardImageDownloadItem.status, 'pending')));
    expect(pending.map(row => row.sourcePictureId)).toEqual([pictureId('3')]);
    const failed = await database.select().from(CardImageDownloadItem)
      .where(and(eq(CardImageDownloadItem.taskRunId, firstRun), eq(CardImageDownloadItem.status, 'failed')));
    expect(failed).toMatchObject([{ sourcePictureId: pictureId('2'), attempts: 3, errorCode: 'DOWNLOAD_HTTP_ERROR' }]);

    const retryRun = crypto.randomUUID();
    await database.insert(CardImageDownloadItem).values({
      taskRunId:       retryRun,
      sourcePictureId: failed[0]!.sourcePictureId,
    });
    const retried = await database.select().from(CardImageDownloadItem)
      .where(eq(CardImageDownloadItem.taskRunId, retryRun));
    expect(retried).toHaveLength(1);
    expect(retried[0]).toMatchObject({ status: 'pending', attempts: 0 });

    const cleaned = await database.insert(CardImageCleanupHistory).values({
      assetKey: assetKey(digest('9')),
      sha256:   digest('9'),
      format:   'png',
      byteSize: 1234,
    }).returning().then(rows => rows[0]!);
    expect(cleaned).toMatchObject({ assetKey: assetKey(digest('9')), byteSize: 1234 });
  });
});
