import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  AssetImage,
  CardImageAssociation,
  CardImageManualHistory,
  CardImageReview,
  CardImageSourceVariant,
  CardImageTarget,
} from '@tcg-cards/db/schema/local/pokemon';
import type {
  DesiredCardImagePrintTarget,
  DesiredCardImageSourceVariant,
} from '../projection/project';

import { syncCardImageCatalog } from './catalog';
import { resolveReview } from './source-changes';
import { createSourceChangeRepository } from './source-changes-repository';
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

/** Builds one projected source variant fixture. */
function variant(
  overrides: Partial<DesiredCardImageSourceVariant> = {},
): DesiredCardImageSourceVariant {
  return {
    sourceSetId:      'english/base-set',
    sourceCardId:     '025',
    variantId:        'non-holo',
    language:         'en',
    finish:           'non_holo',
    isDefaultVariant: true,
    splitKey:         '[null,null,null,null,null,null,null,null]',
    pictureStatus:    'own',
    sourcePictureId:  pictureId('a'),
    ...overrides,
  };
}

/** Builds one projected Print image slot fixture. */
function printTarget(
  overrides: Partial<DesiredCardImagePrintTarget> = {},
): DesiredCardImagePrintTarget {
  return {
    printCardId:     'pikachu--abcd',
    printSet:        'english/base-set',
    printNumber:     '025/165',
    printLang:       'en',
    slotKind:        'default',
    finish:          null,
    sourceSetId:     'english/base-set',
    sourceCardId:    '025',
    sourceVariantId: 'non-holo',
    ...overrides,
  };
}

/** Inserts one asset ledger row and returns its content-addressed key. */
async function seedAsset(sha256: string, source: 'cardcorpus' | 'manual' = 'manual'): Promise<string> {
  const key = `${sha256.slice(0, 2)}/${sha256}.png`;
  await database!.insert(AssetImage).values({
    key,
    format:     'png',
    source,
    sha256,
    width:      868,
    height:     1212,
    byteSize:   111_334,
    verifiedAt: new Date('2026-12-20T00:00:00Z'),
  });
  return key;
}

/** Seeds one upload association and manual history row on a target. */
async function seedManualImage(
  target: typeof CardImageTarget.$inferSelect,
  assetKey: string,
  at: Date,
): Promise<void> {
  await database!.insert(CardImageAssociation).values({
    targetId:       target.id,
    manualAssetKey: assetKey,
    createdAt:      at,
    updatedAt:      at,
  });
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

describe('Pokémon card image reprojection associations', () => {
  test('associates an unprojected target, keeps it across repeated projection and card renumbering', async () => {
    if (!database) return;
    const firstTime = new Date('2026-12-21T00:00:00Z');
    const oldVariant = variant();
    await database.transaction(tx => syncCardImageCatalog(tx, [oldVariant], [], firstTime));

    const [unprojected] = await database.select().from(CardImageTarget);
    expect(unprojected).toMatchObject({
      slotKind:        'source',
      printCardId:     null,
      active:          true,
      sourceSetId:     'english/base-set',
      sourceCardId:    '025',
      sourceVariantId: 'non-holo',
    });
    const manualKey = await seedAsset(digest('f'));
    await seedManualImage(unprojected!, manualKey, firstTime);

    const projectedAt = new Date('2026-12-21T01:00:00Z');
    const firstPrint = printTarget();
    await database.transaction(tx => syncCardImageCatalog(tx, [oldVariant], [firstPrint], projectedAt));

    const afterProjection = await database.select().from(CardImageTarget);
    expect(afterProjection).toHaveLength(1);
    expect(afterProjection[0]).toMatchObject({
      id:              unprojected!.id,
      slotKind:        'default',
      printCardId:     'pikachu--abcd',
      printSet:        'english/base-set',
      printNumber:     '025/165',
      printLang:       'en',
      active:          true,
      sourcePictureId: pictureId('a'),
    });
    const [projectedAssociation] = await database.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, unprojected!.id));
    expect(projectedAssociation).toMatchObject({ manualAssetKey: manualKey });
    const projectedHistory = await database.select().from(CardImageManualHistory)
      .where(eq(CardImageManualHistory.targetId, unprojected!.id));
    expect(projectedHistory).toHaveLength(1);
    expect(projectedHistory[0]).toMatchObject({ action: 'upload', assetKey: manualKey });

    // A repeated projection produces no duplicate targets, reviews or lost associations.
    await database.transaction(tx => syncCardImageCatalog(
      tx,
      [oldVariant],
      [firstPrint],
      new Date('2026-12-21T02:00:00Z'),
    ));
    expect(await database.select().from(CardImageTarget)).toHaveLength(1);
    expect(await database.select().from(CardImageReview)).toHaveLength(0);
    expect(await database.select().from(CardImageManualHistory)).toHaveLength(1);
    expect((await database.select().from(CardImageAssociation))[0]).toMatchObject({
      targetId:       unprojected!.id,
      manualAssetKey: manualKey,
    });

    // The source card address changes; Print coordinates and variant facts identify the same target.
    const renamedVariant = variant({ sourceCardId: '099' });
    const renamedPrint = printTarget({
      sourceCardId: '099',
      printNumber:  '099/165',
    });
    await database.transaction(tx => syncCardImageCatalog(
      tx,
      [renamedVariant],
      [renamedPrint],
      new Date('2026-12-21T03:00:00Z'),
    ));

    const targets = await database.select().from(CardImageTarget);
    expect(targets).toHaveLength(1);
    expect(targets[0]).toMatchObject({
      id:              unprojected!.id,
      sourceSetId:     'english/base-set',
      sourceCardId:    '099',
      sourceVariantId: 'non-holo',
      slotKind:        'default',
      printCardId:     'pikachu--abcd',
      printNumber:     '099/165',
      active:          true,
    });
    expect((await database.select().from(CardImageAssociation))[0]).toMatchObject({
      targetId:       unprojected!.id,
      manualAssetKey: manualKey,
    });
    const history = await database.select().from(CardImageManualHistory);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ targetId: unprojected!.id, assetKey: manualKey });
    expect(await database.select().from(CardImageReview)).toHaveLength(0);
    const variants = await database.select().from(CardImageSourceVariant);
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({ sourceCardId: '099', variantId: 'non-holo' });
  });

  test('queues an ambiguous image once and transfers it after manual ownership confirmation', async () => {
    if (!database) return;
    const initialAt = new Date('2026-12-21T00:00:00Z');
    const oldVariant = variant({
      variantId:       'old-variant',
      sourcePictureId: pictureId('a'),
    });
    const oldPrint = printTarget({ sourceVariantId: 'old-variant' });
    await database.transaction(tx => syncCardImageCatalog(tx, [oldVariant], [oldPrint], initialAt));

    const [oldTarget] = await database.select().from(CardImageTarget);
    const manualKey = await seedAsset(digest('e'));
    await seedManualImage(oldTarget!, manualKey, initialAt);

    // Two renumbered Print slots share the previous Print/variant coordinates,
    // so ownership cannot be decided automatically.
    const firstVariant = variant({ sourceCardId: '099', variantId: 'non-holo-a' });
    const secondVariant = variant({ sourceCardId: '099', variantId: 'non-holo-b' });
    const firstPrint = printTarget({
      sourceCardId:    '099',
      sourceVariantId: 'non-holo-a',
      printNumber:     '099/165',
    });
    const secondPrint = printTarget({
      sourceCardId:    '099',
      sourceVariantId: 'non-holo-b',
      printNumber:     '099/165†',
    });
    const ambiguousAt = new Date('2026-12-21T01:00:00Z');
    await database.transaction(tx => syncCardImageCatalog(
      tx,
      [firstVariant, secondVariant],
      [firstPrint, secondPrint],
      ambiguousAt,
    ));

    const targets = await database.select().from(CardImageTarget);
    expect(targets).toHaveLength(3);
    const oldAfter = targets.find(target => target.id === oldTarget!.id)!;
    expect(oldAfter).toMatchObject({
      active:      false,
      slotKind:    'source',
      printCardId: null,
      printSet:    null,
      printNumber: null,
      printLang:   null,
    });
    const candidateTargets = targets.filter(target => target.id !== oldTarget!.id);
    expect(candidateTargets.map(target => target.printNumber).sort()).toEqual(['099/165', '099/165†']);
    expect(candidateTargets.every(target => target.active && target.slotKind === 'default')).toBe(true);
    expect((await database.select().from(CardImageAssociation))
      .find(row => row.targetId === oldTarget!.id)).toMatchObject({ manualAssetKey: manualKey });

    const reviews = await database.select().from(CardImageReview);
    expect(reviews).toHaveLength(1);
    const review = reviews[0]!;
    expect(review).toMatchObject({
      targetId:        oldTarget!.id,
      kind:            'association_ambiguous',
      status:          'pending',
      currentAssetKey: manualKey,
      resolution:      null,
    });
    expect(review.candidates).toHaveLength(2);
    expect(new Set(review.candidates.map(candidate => candidate.targetId))).toEqual(
      new Set(candidateTargets.map(target => target.id)),
    );

    // Repeating the same projection keeps the queued confirmation instead of duplicating it.
    await database.transaction(tx => syncCardImageCatalog(
      tx,
      [firstVariant, secondVariant],
      [firstPrint, secondPrint],
      new Date('2026-12-21T02:00:00Z'),
    ));
    const repeatedReviews = await database.select().from(CardImageReview);
    expect(repeatedReviews).toHaveLength(1);
    expect(repeatedReviews[0]).toMatchObject({
      id:     review.id,
      status: 'pending',
    });
    expect(await database.select().from(CardImageTarget)).toHaveLength(3);

    const chosenTarget = candidateTargets.find(target => target.printNumber === '099/165')!;
    const resolved = await database.transaction(async tx => resolveReview({
      repository:  createSourceChangeRepository(tx),
      imageRoot:   null,
      now:         () => new Date('2026-12-21T03:00:00Z'),
      isFileReady: async () => false,
    }, {
      reviewId:          review.id,
      resolution:        'assign_target',
      candidateTargetId: chosenTarget.id,
    }));

    expect(resolved).toMatchObject({
      status:     'resolved',
      resolution: 'assign_target',
    });
    expect(resolved.resolutionDetail).toMatchObject({
      candidateTargetId: chosenTarget.id,
      previousTargetId:  oldTarget!.id,
      manualAssetKey:    manualKey,
    });

    const [chosenAssociation] = await database.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, chosenTarget.id));
    expect(chosenAssociation).toMatchObject({
      targetId:       chosenTarget.id,
      manualAssetKey: manualKey,
    });
    const oldAssociations = await database.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, oldTarget!.id));
    expect(oldAssociations).toHaveLength(0);
    const history = await database.select().from(CardImageManualHistory);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ targetId: chosenTarget.id, assetKey: manualKey });
    const [oldFinal] = await database.select().from(CardImageTarget)
      .where(eq(CardImageTarget.id, oldTarget!.id));
    expect(oldFinal).toMatchObject({ active: false, slotKind: 'source', printCardId: null });
    const otherCandidate = candidateTargets.find(target => target.id !== chosenTarget.id)!;
    const otherAssociations = await database.select().from(CardImageAssociation)
      .where(eq(CardImageAssociation.targetId, otherCandidate.id));
    expect(otherAssociations).toHaveLength(0);
    expect(await database.select().from(CardImageReview)
      .where(and(eq(CardImageReview.id, review.id), eq(CardImageReview.status, 'resolved')))).toHaveLength(1);
  });
});
