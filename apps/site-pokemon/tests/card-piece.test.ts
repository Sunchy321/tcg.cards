import { describe, expect, test } from 'bun:test';

import type { CardPiece } from '@tcg-cards/model/pokemon/detail';

import en from '../i18n/locales/en/index';
import zhs from '../i18n/locales/zhs/index';
import {
  cardImageAspectRatio,
  cardImageAspectRatioFor,
  findCurrentPiece,
  isBreakStage,
  landscapeCardAspectRatio,
  pieceAssemblyAspectRatio,
  pieceGridColumns,
  pieceGroupKey,
  piecePositionI18nKey,
  sortPieces,
} from '../app/utils/card-piece';

const keys = {
  defaultKey:        'a'.repeat(64),
  finishKeys:        {},
  defaultDimensions: null,
  finishDimensions:  {},
};

/** Builds one piece fixture for display layout tests. */
function piece(overrides: Partial<CardPiece> = {}): CardPiece {
  return {
    format:   'legend',
    position: 1,
    set:      'english/test-set',
    number:   '001/010',
    lang:     'en',
    images:   keys,
    ...overrides,
  };
}

/** Reads one dotted i18n key from a message object. */
function hasMessage(messages: Record<string, unknown>, key: string): string | null {
  let current: unknown = messages;
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current == null || !(segment in current)) return null;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === 'string' ? current : null;
}

describe('Card piece display helpers', () => {
  test('orders pieces by position and lays out LEGEND in one column and V-UNION in a 2×2 grid', () => {
    const legend = [
      piece({ position: 2, number: '002/010' }),
      piece({ position: 1, number: '001/010' }),
    ];
    expect(sortPieces(legend).map(item => item.position)).toEqual([1, 2]);
    expect(pieceGridColumns('legend')).toBe(1);
    expect(pieceGridColumns('v_union')).toBe(2);
    expect(pieceAssemblyAspectRatio(legend, 'landscape')).toBeCloseTo(landscapeCardAspectRatio / 2);
    expect(pieceAssemblyAspectRatio(legend, 'portrait')).toBeCloseTo(cardImageAspectRatio / 2);

    const vUnion = [1, 4, 2, 3].map(position => piece({
      format: 'v_union',
      position,
      number: `00${position}/013`,
    }));
    expect(sortPieces(vUnion).map(item => item.position)).toEqual([1, 2, 3, 4]);
    expect(pieceAssemblyAspectRatio(vUnion, 'portrait')).toBeCloseTo(cardImageAspectRatio);
    expect(cardImageAspectRatioFor('landscape')).toBeCloseTo(landscapeCardAspectRatio);
    expect(cardImageAspectRatioFor('portrait')).toBeCloseTo(cardImageAspectRatio);
    expect(isBreakStage('BREAK')).toBe(true);
    expect(isBreakStage('break')).toBe(true);
    expect(isBreakStage('LEGEND')).toBe(false);
    expect(isBreakStage('V-UNION')).toBe(false);
    expect(isBreakStage(null)).toBe(false);
  });

  test('matches the selected print to its piece and keeps one stable group key', () => {
    const pieces = [
      piece({ position: 1, number: '063/080' }),
      piece({ position: 2, number: '064/080' }),
    ];
    const reversed = [...pieces].reverse();

    expect(pieceGroupKey(pieces)).toBe(pieceGroupKey(reversed));
    expect(findCurrentPiece(pieces, {
      set:    'english/test-set',
      number: '064/080',
      lang:   'en',
    })).toMatchObject({ position: 2, number: '064/080' });
    expect(findCurrentPiece(pieces, {
      set:    'english/test-set',
      number: '065/080',
      lang:   'en',
    })).toBeNull();
  });

  test('maps every piece position to localized labels in both locales', () => {
    for (const [format, position] of [
      ['legend', 1],
      ['legend', 2],
      ['v_union', 1],
      ['v_union', 2],
      ['v_union', 3],
      ['v_union', 4],
    ] as const) {
      const key = piecePositionI18nKey(format, position);
      expect(key).not.toBeNull();
      expect(hasMessage(en, key!)).not.toBeNull();
      expect(hasMessage(zhs, key!)).not.toBeNull();
    }
    expect(piecePositionI18nKey('legend', 3)).toBeNull();
    expect(piecePositionI18nKey('v_union', 5)).toBeNull();
    expect(hasMessage(en, 'pokemon.detail.pieces.full')).not.toBeNull();
    expect(hasMessage(zhs, 'pokemon.detail.pieces.full')).not.toBeNull();
    expect(hasMessage(en, 'pokemon.detail.rotateImage')).not.toBeNull();
    expect(hasMessage(zhs, 'pokemon.detail.rotateImage')).not.toBeNull();
  });
});
