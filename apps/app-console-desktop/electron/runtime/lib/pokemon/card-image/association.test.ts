import { describe, expect, test } from 'bun:test';

import {
  planCardImageAssociations,
  sourceLocatorKey,
  type DesiredTargetFacts,
  type ExistingTargetFacts,
  type VariantFacts,
} from './association';

/** Builds one source variant fixture for association planner tests. */
function variant(overrides: Partial<VariantFacts> = {}): VariantFacts {
  return {
    sourceSetId:      'english/base-set',
    sourceCardId:     '025',
    variantId:        'non-holo',
    language:         'en',
    finish:           'non_holo',
    isDefaultVariant: true,
    splitKey:         '[null,null,null,null,null,null,null,null]',
    pictureStatus:    'own',
    sourcePictureId:  'a'.repeat(32),
    ...overrides,
  };
}

/** Builds one desired target fixture for planner tests. */
function desired(overrides: Partial<DesiredTargetFacts> = {}): DesiredTargetFacts {
  return {
    sourceSetId:     'english/base-set',
    sourceCardId:    '025',
    sourceVariantId: 'non-holo',
    slotKind:        'default',
    finish:          null,
    printCardId:     'pikachu--abcd',
    printSet:        'english/base-set',
    printNumber:     '025/165',
    printLang:       'en',
    sourcePictureId: 'a'.repeat(32),
    ...overrides,
  };
}

/** Builds one existing target fixture for planner tests. */
function existing(overrides: Partial<ExistingTargetFacts> = {}): ExistingTargetFacts {
  return {
    id:                         'target-old',
    active:                     true,
    manualAssetKey:             null,
    associationSourcePictureId: null,
    hasHistory:                 false,
    hasPendingAmbiguityReview:  false,
    ...desired(),
    ...overrides,
  };
}

describe('Pokémon card image association planning', () => {
  test('keeps the target id when an unprojected source target gains its Print slot', () => {
    const oldVariant = variant();
    const oldTarget = existing({
      slotKind:    'source',
      printCardId: null,
      printSet:    null,
      printNumber: null,
      printLang:   null,
    });
    const desiredTarget = desired();

    const plan = planCardImageAssociations({
      desiredVariants:  [oldVariant],
      desiredTargets:   [desiredTarget],
      existingVariants: [oldVariant],
      existingTargets:  [oldTarget],
    });

    expect(plan.matched).toHaveLength(1);
    expect(plan.matched[0]).toMatchObject({
      targetId: oldTarget.id,
      desired:  desiredTarget,
    });
    expect(plan.reassigned).toEqual([]);
    expect(plan.ambiguous).toEqual([]);
    expect(plan.deactivated).toEqual([]);
    expect(plan.inserted).toEqual([]);
  });

  test('reuses the same target on repeated projection without creating inserts', () => {
    const oldVariant = variant();
    const oldTarget = existing();

    const plan = planCardImageAssociations({
      desiredVariants:  [oldVariant],
      desiredTargets:   [desired()],
      existingVariants: [oldVariant],
      existingTargets:  [oldTarget],
    });

    expect(plan.matched).toHaveLength(1);
    expect(plan.inserted).toEqual([]);
    expect(plan.reassigned).toEqual([]);
    expect(plan.ambiguous).toEqual([]);
    expect(plan.deactivated).toEqual([]);
  });

  test('re-associates a uniquely matching target across a card renumbering', () => {
    const oldVariant = variant();
    const newVariant = variant({ sourceCardId: '099', sourcePictureId: 'b'.repeat(32) });
    const oldTarget = existing();
    const newDesired = desired({
      sourceCardId:    '099',
      sourcePictureId: 'b'.repeat(32),
      printNumber:     '099/165',
    });

    const plan = planCardImageAssociations({
      desiredVariants:  [newVariant],
      desiredTargets:   [newDesired],
      existingVariants: [oldVariant],
      existingTargets:  [oldTarget],
    });

    expect(plan.reassigned).toEqual([{
      targetId: oldTarget.id,
      existing: oldTarget,
      desired:  newDesired,
    }]);
    expect(plan.inserted).toEqual([]);
    expect(plan.deactivated).toEqual([]);
    expect(plan.ambiguous).toEqual([]);
  });

  test('leaves multiple compatible Print candidates as an ambiguous image review', () => {
    const oldVariant = variant();
    const oldTarget = existing({ manualAssetKey: 'asset-manual' });
    const first = desired({
      sourceCardId: '099',
      printNumber:  '099/165',
    });
    const second = desired({
      sourceCardId:    '099',
      sourceVariantId: 'non-holo-2',
      printNumber:     '099/165†',
    });

    const plan = planCardImageAssociations({
      desiredVariants: [
        variant({ sourceCardId: '099' }),
        variant({ sourceCardId: '099', variantId: 'non-holo-2' }),
      ],
      desiredTargets:   [first, second],
      existingVariants: [oldVariant],
      existingTargets:  [oldTarget],
    });

    expect(plan.ambiguous).toHaveLength(1);
    expect(plan.ambiguous[0]).toMatchObject({
      targetId:               oldTarget.id,
      preserveExistingReview: false,
      candidates:             [first, second],
    });
    expect(plan.reassigned).toEqual([]);
    expect(plan.inserted).toEqual([first, second]);
  });

  test('treats competing old targets merged into one Print slot as ambiguous', () => {
    const firstVariant = variant({ sourceCardId: '007' });
    const secondVariant = variant({ sourceCardId: '008', variantId: 'non-holo-b' });
    const firstOld = existing({
      id:              'target-a',
      sourceCardId:    '007',
      sourceVariantId: 'non-holo',
      manualAssetKey:  'asset-a',
    });
    const secondOld = existing({
      id:              'target-b',
      sourceCardId:    '008',
      sourceVariantId: 'non-holo-b',
      manualAssetKey:  'asset-b',
    });
    const mergedDesired = desired({
      sourceCardId:    '009',
      sourceVariantId: 'non-holo',
    });

    const plan = planCardImageAssociations({
      desiredVariants:  [variant({ sourceCardId: '009', variantId: 'non-holo' })],
      desiredTargets:   [mergedDesired],
      existingVariants: [firstVariant, secondVariant],
      existingTargets:  [firstOld, secondOld],
    });

    expect(plan.ambiguous).toHaveLength(2);
    expect(plan.ambiguous.map(entry => entry.candidates)).toEqual([
      [mergedDesired],
      [mergedDesired],
    ]);
    expect(plan.reassigned).toEqual([]);
    expect(plan.inserted).toEqual([mergedDesired]);
  });

  test('retires ambiguous targets without image evidence and preserves pending reviews', () => {
    const silentOld = existing({ sourceCardId: '007' });
    const pendingOld = existing({
      id:                        'target-pending',
      sourceCardId:              '008',
      hasPendingAmbiguityReview: true,
    });
    const candidates = [
      desired({ sourceCardId: '099', printNumber: '099/165' }),
      desired({
        sourceCardId:    '099',
        sourceVariantId: 'non-holo-2',
        printNumber:     '099/165†',
      }),
    ];

    const plan = planCardImageAssociations({
      desiredVariants: [
        variant({ sourceCardId: '099' }),
        variant({ sourceCardId: '099', variantId: 'non-holo-2' }),
      ],
      desiredTargets:   candidates,
      existingVariants: [
        variant({ sourceCardId: '007' }),
        variant({ sourceCardId: '008' }),
      ],
      existingTargets: [silentOld, pendingOld],
    });

    expect(plan.deactivated.map(target => target.id)).toEqual([silentOld.id]);
    expect(plan.ambiguous).toEqual([{
      targetId:               pendingOld.id,
      existing:               pendingOld,
      candidates:             [],
      preserveExistingReview: true,
    }]);
    expect(plan.inserted).toEqual(candidates);
  });

  test('does not reuse source locator keys across different card ids', () => {
    expect(sourceLocatorKey('english/base-set', '007', 'plain')).not.toBe(
      sourceLocatorKey('english/base-set', '008', 'plain'),
    );
  });
});
