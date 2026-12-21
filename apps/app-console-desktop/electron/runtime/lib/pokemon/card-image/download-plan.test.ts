import { describe, expect, test } from 'bun:test';

import {
  buildDownloadPlan,
  classifyDownloadTarget,
  defaultAverageCardImageBytes,
  estimateDownloadBytes,
  normalizeDownloadScope,
  summarizeDownloadCoverage,
  type DownloadTargetRecord,
} from './download-plan';

/** Builds a 32-character lowercase picture id filled with one character. */
function picture(character: string): string {
  return character.repeat(32);
}

/** Builds one download target fixture with ready and accepted defaults. */
function target(
  targetId: string,
  overrides: Partial<DownloadTargetRecord> = {},
): DownloadTargetRecord {
  return {
    targetId,
    slotKind:                   'default',
    finish:                     null,
    language:                   'en',
    setId:                      'english/base-set',
    releaseDate:                '2023-09-22',
    printKey:                   'print-1',
    sourcePictureId:            picture('a'),
    associationSourcePictureId: picture('a'),
    sourceReady:                true,
    displayReady:               true,
    displayAssetKey:            'asset-1',
    downloadFailed:             false,
    ...overrides,
  };
}

describe('Pokémon card image download scope planning', () => {
  test('combines language, set, date, slot and status filters with a kept no-source count', () => {
    const targets = [
      target('ready', { sourcePictureId: picture('1'), associationSourcePictureId: picture('1') }),
      target('missing-finish', {
        slotKind:                   'finish',
        finish:                     'reverse_holo',
        releaseDate:                '2023-06-01',
        sourcePictureId:            picture('2'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('other-lang', {
        language:                   'ja',
        setId:                      'japanese/base-set',
        sourcePictureId:            picture('3'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('other-set', {
        setId:                      'english/other',
        sourcePictureId:            picture('4'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('after-date', {
        releaseDate:                '2024-06-01',
        sourcePictureId:            picture('5'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('unprojected', {
        slotKind:                   'source',
        sourcePictureId:            picture('6'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('no-source', {
        releaseDate:                '2023-07-01',
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
    ];

    const scope = normalizeDownloadScope({
      langs:           ['en'],
      sets:            ['english/base-set'],
      releaseDateFrom: '2023-01-01',
      releaseDateTo:   '2023-12-31',
      slotScope:       'all',
      statuses:        ['missing'],
    });
    const plan = buildDownloadPlan(targets, scope, 1200);

    expect(plan.preview).toEqual({
      targetCount:              2,
      noSourceTargetCount:      1,
      sourcedTargetCount:       1,
      notDownloadedTargetCount: 1,
      uniqueSourceCount:        1,
      existingSourceCount:      0,
      downloadSourceCount:      1,
      estimatedBytes:           1200,
    });
    expect(plan.sourceIds).toEqual([picture('2')]);
    expect(plan.targetIdsBySource.get(picture('2'))).toEqual(['missing-finish']);
  });

  test('excludes unprojected source targets by default and applies slot scope when included', () => {
    const targets = [
      target('projected', {
        language:                   'zhs',
        setId:                      'chinese/base-set',
        releaseDate:                '2024-05-01',
        sourcePictureId:            picture('a'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('unprojected', {
        slotKind:                   'source',
        language:                   'zhs',
        setId:                      'chinese/base-set',
        releaseDate:                '2024-05-01',
        sourcePictureId:            picture('b'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('unprojected-no-source', {
        slotKind:                   'source',
        language:                   'zhs',
        setId:                      'chinese/base-set',
        releaseDate:                '2024-05-01',
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
    ];

    const projectedOnly = buildDownloadPlan(
      targets,
      normalizeDownloadScope({ statuses: ['missing'] }),
      1024,
    );
    expect(projectedOnly.preview).toMatchObject({
      targetCount:         1,
      noSourceTargetCount: 0,
      uniqueSourceCount:   1,
    });

    const withUnprojected = buildDownloadPlan(
      targets,
      normalizeDownloadScope({ includeUnprojected: true, slotScope: 'all', statuses: ['missing'] }),
      1024,
    );
    expect(withUnprojected.preview).toMatchObject({
      targetCount:         3,
      noSourceTargetCount: 1,
      sourcedTargetCount:  2,
      uniqueSourceCount:   2,
      downloadSourceCount: 2,
    });
    expect(withUnprojected.sourceIds).toEqual([picture('a'), picture('b')]);

    const defaultOnly = buildDownloadPlan(
      targets,
      normalizeDownloadScope({ includeUnprojected: true, slotScope: 'default', statuses: ['missing'] }),
      1024,
    );
    expect(defaultOnly.sourceIds).toEqual([picture('a')]);
    expect(defaultOnly.preview.noSourceTargetCount).toBe(0);
  });

  test('classifies failed, update, missing, ready and no-source targets exclusively', () => {
    expect(classifyDownloadTarget(target('no-source', {
      sourcePictureId:            null,
      associationSourcePictureId: null,
      sourceReady:                false,
    }))).toBe('no_source');

    expect(classifyDownloadTarget(target('failed', {
      sourcePictureId:            picture('b'),
      associationSourcePictureId: picture('a'),
      sourceReady:                false,
      downloadFailed:             true,
    }))).toBe('failed');

    expect(classifyDownloadTarget(target('update', {
      sourcePictureId:            picture('b'),
      associationSourcePictureId: picture('a'),
      sourceReady:                true,
    }))).toBe('update');

    expect(classifyDownloadTarget(target('missing-unaccepted', {
      sourcePictureId:            picture('b'),
      associationSourcePictureId: null,
      sourceReady:                true,
    }))).toBe('missing');

    expect(classifyDownloadTarget(target('missing-file', {
      sourcePictureId:            picture('b'),
      associationSourcePictureId: picture('b'),
      sourceReady:                false,
    }))).toBe('missing');

    expect(classifyDownloadTarget(target('ready'))).toBe('ready');

    const onlyFailed = buildDownloadPlan([
      target('failed', {
        sourcePictureId:            picture('b'),
        associationSourcePictureId: null,
        sourceReady:                false,
        downloadFailed:             true,
      }),
      target('missing', {
        sourcePictureId:            picture('c'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
    ], normalizeDownloadScope({ statuses: ['failed'] }), 1000);
    expect(onlyFailed.sourceIds).toEqual([picture('b')]);
  });

  test('counts deduplicated objects, existing files, shared bindings and zero-new scopes', () => {
    const targets = [
      target('already-ready', {
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
      }),
      target('shared-existing', {
        sourcePictureId:            picture('2'),
        associationSourcePictureId: null,
        sourceReady:                true,
      }),
      target('updated-existing', {
        sourcePictureId:            picture('3'),
        associationSourcePictureId: picture('0'),
        sourceReady:                true,
      }),
      target('missing-new', {
        sourcePictureId:            picture('4'),
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
      target('no-source', {
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
      }),
    ];

    const plan = buildDownloadPlan(targets, normalizeDownloadScope({}), 80_000);
    expect(plan.preview).toEqual({
      targetCount:              4,
      noSourceTargetCount:      1,
      sourcedTargetCount:       3,
      notDownloadedTargetCount: 1,
      uniqueSourceCount:        3,
      existingSourceCount:      2,
      downloadSourceCount:      1,
      estimatedBytes:           80_000,
    });
    expect(plan.sourceIds).toEqual([picture('2'), picture('3'), picture('4')]);
    expect(plan.targetIdsBySource.get(picture('2'))).toEqual(['shared-existing']);
    expect(plan.targetIdsBySource.get(picture('3'))).toEqual(['updated-existing']);
    expect(plan.targetIdsBySource.get(picture('4'))).toEqual(['missing-new']);

    const zeroNew = buildDownloadPlan([
      target('shared-existing', {
        sourcePictureId:            picture('2'),
        associationSourcePictureId: null,
        sourceReady:                true,
      }),
      target('updated-existing', {
        sourcePictureId:            picture('3'),
        associationSourcePictureId: picture('0'),
        sourceReady:                true,
      }),
    ], normalizeDownloadScope({}), 80_000);
    expect(zeroNew.preview).toMatchObject({
      uniqueSourceCount:   2,
      existingSourceCount: 2,
      downloadSourceCount: 0,
      estimatedBytes:      0,
    });
    expect(zeroNew.sourceIds).toEqual([picture('2'), picture('3')]);
  });

  test('falls back to the default per-image estimate before any local files exist', () => {
    expect(estimateDownloadBytes(0, 100_000)).toBe(0);
    expect(estimateDownloadBytes(3, 0)).toBe(3 * defaultAverageCardImageBytes);
    expect(estimateDownloadBytes(2, 1001)).toBe(2002);
  });
});

describe('Pokémon card image coverage', () => {
  test('reports default, finish, displayable and source ratios for fallback finishes', () => {
    const targets = [
      target('default', {
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
        sourceReady:                true,
        displayReady:               true,
      }),
      target('reverse-holo', {
        slotKind:                   'finish',
        finish:                     'reverse_holo',
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
        displayReady:               false,
        displayAssetKey:            null,
      }),
      target('master-ball', {
        slotKind:                   'finish',
        finish:                     'master_ball',
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
        displayReady:               false,
        displayAssetKey:            null,
      }),
    ];

    expect(summarizeDownloadCoverage(targets)).toEqual({
      defaultImages:     { covered: 1, total: 1 },
      finishImages:      { covered: 0, total: 2 },
      displayableImages: { covered: 3, total: 3 },
      uniqueSources:     { covered: 1, total: 1 },
    });
  });

  test('deduplicates shared source pictures and excludes a shared default from finish coverage', () => {
    const targets = [
      target('shared-default', {
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
        sourceReady:                true,
        displayReady:               true,
        displayAssetKey:            'asset-1',
      }),
      target('shared-finish', {
        slotKind:                   'finish',
        finish:                     'reverse_holo',
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
        sourceReady:                true,
        displayReady:               true,
        displayAssetKey:            'asset-1',
      }),
    ];

    expect(summarizeDownloadCoverage(targets)).toEqual({
      defaultImages:     { covered: 1, total: 1 },
      finishImages:      { covered: 0, total: 1 },
      displayableImages: { covered: 2, total: 2 },
      uniqueSources:     { covered: 1, total: 1 },
    });
  });

  test('counts an independent finish image without treating the default as its coverage', () => {
    const targets = [
      target('default', {
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
        sourceReady:                true,
        displayReady:               true,
      }),
      target('master-ball', {
        slotKind:                   'finish',
        finish:                     'master_ball',
        sourcePictureId:            picture('2'),
        associationSourcePictureId: picture('2'),
        sourceReady:                true,
        displayReady:               true,
        displayAssetKey:            'asset-2',
      }),
    ];

    expect(summarizeDownloadCoverage(targets)).toEqual({
      defaultImages:     { covered: 1, total: 1 },
      finishImages:      { covered: 1, total: 1 },
      displayableImages: { covered: 2, total: 2 },
      uniqueSources:     { covered: 2, total: 2 },
    });
  });

  test('handles a print with only a finish image and no default slot', () => {
    const targets = [
      target('only-finish', {
        slotKind:                   'finish',
        finish:                     'poke_ball',
        sourcePictureId:            picture('1'),
        associationSourcePictureId: picture('1'),
        sourceReady:                true,
        displayReady:               true,
        displayAssetKey:            'asset-1',
      }),
    ];

    expect(summarizeDownloadCoverage(targets)).toEqual({
      defaultImages:     { covered: 0, total: 0 },
      finishImages:      { covered: 1, total: 1 },
      displayableImages: { covered: 1, total: 1 },
      uniqueSources:     { covered: 1, total: 1 },
    });
  });

  test('keeps targets without a source in coverage denominators and excludes them from source ratios', () => {
    const targets = [
      target('no-source', {
        sourcePictureId:            null,
        associationSourcePictureId: null,
        sourceReady:                false,
        displayReady:               false,
        displayAssetKey:            null,
      }),
    ];

    expect(summarizeDownloadCoverage(targets)).toEqual({
      defaultImages:     { covered: 0, total: 1 },
      finishImages:      { covered: 0, total: 0 },
      displayableImages: { covered: 0, total: 1 },
      uniqueSources:     { covered: 0, total: 0 },
    });
  });

  test('returns zeroed ratios for an empty scope and ignores status and slot filters', () => {
    expect(summarizeDownloadCoverage([])).toEqual({
      defaultImages:     { covered: 0, total: 0 },
      finishImages:      { covered: 0, total: 0 },
      displayableImages: { covered: 0, total: 0 },
      uniqueSources:     { covered: 0, total: 0 },
    });

    const plan = buildDownloadPlan([
      target('ready-default'),
      target('missing-finish', {
        slotKind:                   'finish',
        finish:                     'reverse_holo',
        sourcePictureId:            picture('2'),
        associationSourcePictureId: null,
        sourceReady:                false,
        displayReady:               false,
        displayAssetKey:            null,
      }),
    ], normalizeDownloadScope({
      slotScope: 'default',
      statuses:  ['missing'],
    }), 1024);

    expect(plan.preview.targetCount).toBe(0);
    expect(plan.coverage).toEqual({
      defaultImages:     { covered: 1, total: 1 },
      finishImages:      { covered: 0, total: 1 },
      displayableImages: { covered: 2, total: 2 },
      uniqueSources:     { covered: 1, total: 2 },
    });
  });
});
