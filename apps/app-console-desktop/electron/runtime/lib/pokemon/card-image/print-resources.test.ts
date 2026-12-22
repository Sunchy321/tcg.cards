import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  AssetImage,
  Card,
  CardImageAssociation,
  CardImageReview,
  CardImageSourceFile,
  CardImageTarget,
  Print as PokemonPrint,
} from '@tcg-cards/db/schema/local/pokemon';

import { syncCardImageCatalog } from './catalog';
import type { ManualHistoryWrite } from './manual';
import { createManualCardImageRepository } from './manual-repository';
import { createCardImageRepository } from './repository';
import { bindDownloadedSource, resolveReview } from './source-changes';
import { createSourceChangeRepository } from './source-changes-repository';
import type {
  DesiredCardImagePrintTarget,
  DesiredCardImageSourceVariant,
} from '../projection/project';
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
  pokemon.prints,
  pokemon.cards
CASCADE`;

/** Builds one lowercase picture id filled with a character. */
function pictureId(character: string): string {
  return character.repeat(32);
}

/** Builds one lowercase SHA-256 digest filled with a character. */
function digest(character: string): string {
  return character.repeat(64);
}

/** Builds the content-addressed key for one digest and extension. */
function assetKey(sha256: string, extension = 'avif'): string {
  return `${sha256.slice(0, 2)}/${sha256}.${extension}`;
}

/** Inserts one asset ledger row and returns its key. */
async function seedAsset(
  sha256: string,
  options: { source?: 'cardcorpus' | 'manual', width?: number, height?: number } = {},
): Promise<string> {
  const key = assetKey(sha256);
  await database!.insert(AssetImage).values({
    key,
    format:     'avif',
    source:     options.source ?? 'cardcorpus',
    sha256,
    width:      options.width ?? 600,
    height:     options.height ?? 825,
    byteSize:   123_456,
    verifiedAt: new Date('2026-12-20T00:00:00Z'),
  });
  return key;
}

/** Inserts one source picture mapping and returns its asset key. */
async function seedSourceFile(
  sourcePictureId: string,
  sha256: string,
  width = 600,
  height = 825,
): Promise<string> {
  const key = await seedAsset(sha256, { width, height });
  await database!.insert(CardImageSourceFile).values({
    sourcePictureId,
    assetKey:  key,
    sourceUrl: `https://img.example/960/${sourcePictureId}.avif`,
  });
  return key;
}

/** Inserts one source corpus catalog entry with the minimum Card FK row. */
async function seedCard(cardId: string): Promise<void> {
  await database!.insert(Card).values({ cardId, kind: 'pokemon' });
}

/** Inserts one minimal Print row with optional finishes. */
async function seedPrint(
  cardId: string,
  number: string,
  finishes: string[] = ['non_holo'],
): Promise<void> {
  await database!.insert(PokemonPrint).values({
    cardId,
    set:  'english/set',
    number,
    lang: 'en',
    finishes,
  });
}

/** Builds one source variant fixture. */
function variant(
  sourceCardId: string,
  variantId: string,
  sourcePictureId: string | null,
  overrides: Partial<DesiredCardImageSourceVariant> = {},
): DesiredCardImageSourceVariant {
  return {
    sourceSetId:      'english/set',
    sourceCardId,
    variantId,
    language:         'en',
    finish:           'non_holo',
    isDefaultVariant: true,
    splitKey:         '[null,null,null,null,null,null,null,null]',
    pictureStatus:    sourcePictureId ? 'own' : 'missing',
    sourcePictureId,
    ...overrides,
  };
}

/** Builds one projected Print image target fixture. */
function printTarget(
  printCardId: string,
  printNumber: string,
  sourceCardId: string,
  variantId: string,
  overrides: Partial<DesiredCardImagePrintTarget> = {},
): DesiredCardImagePrintTarget {
  return {
    printCardId,
    printSet:        'english/set',
    printNumber,
    printLang:       'en',
    slotKind:        'default',
    finish:          null,
    sourceSetId:     'english/set',
    sourceCardId,
    sourceVariantId: variantId,
    ...overrides,
  };
}

/** Reads one Print row by card id. */
async function readPrint(cardId: string) {
  const [row] = await database!.select().from(PokemonPrint).where(eq(PokemonPrint.cardId, cardId));
  return row!;
}

/** Builds one manual history write snapshot for a projected target. */
function manualHistory(
  target: typeof CardImageTarget.$inferSelect,
  values: Partial<ManualHistoryWrite>
    & Pick<ManualHistoryWrite, 'action' | 'assetKey' | 'sourcePictureId' | 'createdAt'>,
): ManualHistoryWrite {
  return {
    targetId:                target.id,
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
    ...values,
  };
}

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

describe('Pokémon Print image resources', () => {
  test.skipIf(!database)('projects resources, narrows manual and source updates to one print, and keeps shared images intact', async () => {
    const db = database!;
    const now = new Date('2026-12-22T01:00:00Z');
    const sourceA = pictureId('a');
    const sourceB = pictureId('b');
    const sourceD = pictureId('d');
    const sourceG = pictureId('0');

    await seedCard('card-a');
    await seedCard('card-b');
    await seedCard('card-c');
    await seedPrint('card-a', '001', ['non_holo', 'reverse_holo', 'poke_ball']);
    await seedPrint('card-b', '002', ['non_holo']);
    await seedPrint('card-c', '003', ['non_holo']);

    const keyA = await seedSourceFile(sourceA, digest('a'), 600, 825);
    const keyB = await seedSourceFile(sourceB, digest('b'), 745, 1040);

    const initialVariants: DesiredCardImageSourceVariant[] = [
      variant('sa', 'non-holo', sourceA),
      variant('sa', 'reverse-holo', sourceB, {
        finish:           'reverse_holo',
        isDefaultVariant: false,
      }),
      variant('sb', 'non-holo', sourceA),
      variant('sc', 'non-holo', sourceG),
    ];
    const targets: DesiredCardImagePrintTarget[] = [
      printTarget('card-a', '001', 'sa', 'non-holo'),
      printTarget('card-a', '001', 'sa', 'reverse-holo', {
        slotKind: 'finish',
        finish:   'reverse_holo',
      }),
      printTarget('card-b', '002', 'sb', 'non-holo'),
      printTarget('card-c', '003', 'sc', 'non-holo'),
    ];
    await db.transaction(tx => syncCardImageCatalog(tx, initialVariants, targets, now, {
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }));

    expect((await readPrint('card-a')).imageResources).toEqual({
      defaultKey:        keyA,
      finishKeys:        { non_holo: null, reverse_holo: keyB, poke_ball: null },
      defaultDimensions: { width: 600, height: 825 },
      finishDimensions:  {
        non_holo:     null,
        reverse_holo: { width: 745, height: 1040 },
        poke_ball:    null,
      },
    });
    expect((await readPrint('card-b')).imageResources).toEqual({
      defaultKey:        keyA,
      finishKeys:        { non_holo: null },
      defaultDimensions: { width: 600, height: 825 },
      finishDimensions:  { non_holo: null },
    });
    expect((await readPrint('card-c')).imageResources).toEqual({
      defaultKey:        null,
      finishKeys:        { non_holo: null },
      defaultDimensions: null,
      finishDimensions:  { non_holo: null },
    });

    const untouchedStamp = new Date('2020-01-01T00:00:00Z');
    await db.update(PokemonPrint)
      .set({ updatedAt: untouchedStamp })
      .where(eq(PokemonPrint.cardId, 'card-b'));

    const [targetA] = await db.select().from(CardImageTarget).where(and(
      eq(CardImageTarget.printCardId, 'card-a'),
      eq(CardImageTarget.slotKind, 'default'),
    ));
    const [targetC] = await db.select().from(CardImageTarget).where(and(
      eq(CardImageTarget.printCardId, 'card-c'),
      eq(CardImageTarget.slotKind, 'default'),
    ));

    const manualDigest = digest('e');
    const manualKey = await seedAsset(manualDigest, {
      source: 'manual',
      width:  1200,
      height: 1600,
    });
    const uploadedAt = new Date('2026-12-22T02:00:00Z');
    const manualRepository = createManualCardImageRepository(db);
    await manualRepository.saveManualImage({
      targetId: targetA!.id,
      asset:    {
        key:        manualKey,
        format:     'avif',
        source:     'manual',
        sha256:     manualDigest,
        width:      1200,
        height:     1600,
        byteSize:   123_456,
        verifiedAt: uploadedAt,
      },
      history: manualHistory(targetA!, {
        action:                  'upload',
        previousAssetKey:        keyA,
        previousSourcePictureId: sourceA,
        assetKey:                manualKey,
        sourcePictureId:         null,
        createdAt:               uploadedAt,
      }),
    });

    const afterManual = await readPrint('card-a');
    expect(afterManual.imageResources.defaultKey).toBe(manualKey);
    expect(afterManual.imageResources.defaultDimensions).toEqual({ width: 1200, height: 1600 });
    expect(afterManual.imageResources.finishKeys.reverse_holo).toBe(keyB);
    const unchangedB = await readPrint('card-b');
    expect(unchangedB.imageResources.defaultKey).toBe(keyA);
    expect(unchangedB.updatedAt).toEqual(untouchedStamp);

    const restoredAt = new Date('2026-12-22T03:00:00Z');
    await manualRepository.saveSourceRestore({
      targetId:        targetA!.id,
      sourcePictureId: sourceA,
      history:         manualHistory(targetA!, {
        action:                  'restore_source',
        previousAssetKey:        manualKey,
        previousManualAssetKey:  manualKey,
        previousSourcePictureId: sourceA,
        assetKey:                null,
        sourcePictureId:         sourceA,
        createdAt:               restoredAt,
      }),
    });
    expect((await readPrint('card-a')).imageResources.defaultKey).toBe(keyA);
    expect((await readPrint('card-a')).imageResources.defaultDimensions)
      .toEqual({ width: 600, height: 825 });

    const changedSourceDigest = digest('c');
    const changedSourceKey = assetKey(changedSourceDigest);
    const sourceChangedAt = new Date('2026-12-22T04:00:00Z');
    await createCardImageRepository(db).saveSourceImage({
      key:        changedSourceKey,
      format:     'avif',
      source:     'cardcorpus',
      sha256:     changedSourceDigest,
      width:      1000,
      height:     1400,
      byteSize:   222_333,
      verifiedAt: sourceChangedAt,
    }, {
      sourcePictureId: sourceB,
      assetKey:        changedSourceKey,
      format:          'avif',
      sha256:          changedSourceDigest,
      byteSize:        222_333,
      sourceUrl:       `https://img.example/960/${sourceB}.avif`,
      downloadedAt:    sourceChangedAt,
    });

    const afterSourceChange = await readPrint('card-a');
    expect(afterSourceChange.imageResources.finishKeys.reverse_holo).toBe(changedSourceKey);
    expect(afterSourceChange.imageResources.finishDimensions.reverse_holo)
      .toEqual({ width: 1000, height: 1400 });
    expect(afterSourceChange.imageResources.defaultKey).toBe(keyA);
    expect((await readPrint('card-b')).updatedAt).toEqual(untouchedStamp);

    const keyD = await seedSourceFile(sourceD, digest('d'), 800, 1100);
    const reprojectedAt = new Date('2026-12-22T05:00:00Z');
    await db.transaction(tx => syncCardImageCatalog(tx, [
      variant('sa', 'non-holo', sourceD),
      variant('sa', 'reverse-holo', sourceB, {
        finish:           'reverse_holo',
        isDefaultVariant: false,
      }),
      variant('sb', 'non-holo', sourceA),
      variant('sc', 'non-holo', sourceG),
    ], targets, reprojectedAt, {
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }));

    const afterReprojection = await readPrint('card-a');
    expect(afterReprojection.imageResources.defaultKey).toBe(keyD);
    expect(afterReprojection.imageResources.defaultDimensions).toEqual({ width: 800, height: 1100 });
    expect(afterReprojection.imageResources.finishKeys.reverse_holo).toBe(changedSourceKey);
    expect((await readPrint('card-b')).updatedAt).toEqual(untouchedStamp);

    const sourceGDigest = digest('9');
    const sourceGKey = assetKey(sourceGDigest);
    const downloadedAt = new Date('2026-12-22T06:00:00Z');
    await createCardImageRepository(db).saveSourceImage({
      key:        sourceGKey,
      format:     'avif',
      source:     'cardcorpus',
      sha256:     sourceGDigest,
      width:      640,
      height:     900,
      byteSize:   333_444,
      verifiedAt: downloadedAt,
    }, {
      sourcePictureId: sourceG,
      assetKey:        sourceGKey,
      format:          'avif',
      sha256:          sourceGDigest,
      byteSize:        333_444,
      sourceUrl:       `https://img.example/960/${sourceG}.avif`,
      downloadedAt,
    });
    // Saving the mapping alone cannot display the image until the target binds it.
    expect((await readPrint('card-c')).imageResources.defaultKey).toBeNull();

    const bound = await bindDownloadedSource({
      repository:  createSourceChangeRepository(db),
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }, sourceG, [targetC!.id], new Date('2026-12-22T07:00:00Z'));
    expect(bound).toBe(1);
    const afterDownload = await readPrint('card-c');
    expect(afterDownload.imageResources.defaultKey).toBe(sourceGKey);
    expect(afterDownload.imageResources.defaultDimensions).toEqual({ width: 640, height: 900 });
  });

  test.skipIf(!database)('updates the print image when a pending conflict review switches to the source image', async () => {
    const db = database!;
    await seedCard('card-r');
    await seedPrint('card-r', '010');
    const sourceR = pictureId('1');
    const sourceS = pictureId('2');
    const keyR = await seedSourceFile(sourceR, digest('1'), 600, 825);
    const now = new Date('2026-12-22T08:00:00Z');
    const initialVariant = variant('sr', 'non-holo', sourceR);
    const target = printTarget('card-r', '010', 'sr', 'non-holo');

    await db.transaction(tx => syncCardImageCatalog(tx, [initialVariant], [target], now, {
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }));
    expect((await readPrint('card-r')).imageResources.defaultKey).toBe(keyR);

    const [targetRow] = await db.select().from(CardImageTarget).where(and(
      eq(CardImageTarget.printCardId, 'card-r'),
      eq(CardImageTarget.slotKind, 'default'),
    ));
    const manualDigest = digest('3');
    const manualKey = await seedAsset(manualDigest, { source: 'manual', width: 900, height: 1200 });
    const manualRepository = createManualCardImageRepository(db);
    const manualAt = new Date('2026-12-22T09:00:00Z');
    await manualRepository.saveManualImage({
      targetId: targetRow!.id,
      asset:    {
        key:        manualKey,
        format:     'avif',
        source:     'manual',
        sha256:     manualDigest,
        width:      900,
        height:     1200,
        byteSize:   444_555,
        verifiedAt: manualAt,
      },
      history: manualHistory(targetRow!, {
        action:                  'upload',
        previousAssetKey:        keyR,
        previousSourcePictureId: sourceR,
        assetKey:                manualKey,
        sourcePictureId:         null,
        createdAt:               manualAt,
      }),
    });
    expect((await readPrint('card-r')).imageResources.defaultKey).toBe(manualKey);

    const keyS = await seedSourceFile(sourceS, digest('4'), 700, 925);
    const projectionAt = new Date('2026-12-22T10:00:00Z');
    await db.transaction(tx => syncCardImageCatalog(tx, [
      variant('sr', 'non-holo', sourceS),
    ], [target], projectionAt, {
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }));
    expect((await readPrint('card-r')).imageResources.defaultKey).toBe(manualKey);

    const [review] = await db.select().from(CardImageReview).where(and(
      eq(CardImageReview.status, 'pending'),
      eq(CardImageReview.kind, 'source_update_conflict'),
    ));
    expect(review).toBeDefined();
    const resolved = await resolveReview({
      repository:  createSourceChangeRepository(db),
      imageRoot:   '/tmp',
      isFileReady: async () => true,
    }, {
      reviewId:   review!.id,
      resolution: 'use_source',
    });
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolution).toBe('use_source');

    const associated = await db.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, targetRow!.id));
    expect(associated).toEqual([expect.objectContaining({
      manualAssetKey:  null,
      sourcePictureId: sourceS,
    })]);
    const finalPrint = await readPrint('card-r');
    expect(finalPrint.imageResources.defaultKey).toBe(keyS);
    expect(finalPrint.imageResources.defaultDimensions).toEqual({ width: 700, height: 925 });
  });
});
