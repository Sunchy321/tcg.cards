import { describe, expect, test } from 'bun:test';

import { cardImageKey } from '@tcg-cards/shared/pokemon/card-image';

import {
  cardDetailRequestKey,
  hasFinishImage,
  keepFinishForPrint,
  resolveRequestedFinish,
} from '../app/utils/card-finish';
import {
  cardImagePlaceholderUrl,
  resolveCardImageSources,
} from '../app/utils/card-image';

const assetBaseUrl = 'https://asset.example';
const defaultKey = cardImageKey('a'.repeat(64), 'avif');
const finishKey = cardImageKey('b'.repeat(64), 'avif');

describe('Card finish selection', () => {
  test('restores a supported finish from the page URL and ignores unsupported values', () => {
    const finishes = ['non_holo', 'reverse_holo'];

    expect(resolveRequestedFinish('reverse_holo', finishes)).toBe('reverse_holo');
    expect(resolveRequestedFinish('holo', finishes)).toBeNull();
    expect(resolveRequestedFinish('', finishes)).toBeNull();
    expect(resolveRequestedFinish(undefined, finishes)).toBeNull();
    expect(resolveRequestedFinish(['reverse_holo'], finishes)).toBeNull();
  });

  test('keeps a finish across print changes only when the target print supports it', () => {
    expect(keepFinishForPrint('reverse_holo', ['non_holo', 'reverse_holo'])).toBe('reverse_holo');
    expect(keepFinishForPrint('reverse_holo', ['non_holo'])).toBeNull();
    expect(keepFinishForPrint(null, ['reverse_holo'])).toBeNull();
  });

  test('reports missing independent finish images while falling back to the print default', () => {
    const missingFinish = {
      defaultKey,
      finishKeys: { non_holo: null, reverse_holo: finishKey },
    };

    expect(hasFinishImage(assetBaseUrl, missingFinish, 'reverse_holo')).toBe(true);
    expect(hasFinishImage(assetBaseUrl, missingFinish, 'non_holo')).toBe(false);
    expect(hasFinishImage(assetBaseUrl, missingFinish, 'holo')).toBe(false);
    expect(hasFinishImage(assetBaseUrl, missingFinish, null)).toBe(false);
    expect(hasFinishImage(assetBaseUrl, {
      defaultKey,
      finishKeys: { non_holo: '../escape.avif' },
    }, 'non_holo')).toBe(false);
    expect(resolveCardImageSources(assetBaseUrl, missingFinish, 'non_holo')).toEqual([
      `https://asset.example/pokemon/card/${defaultKey}`,
      cardImagePlaceholderUrl,
    ]);
  });

  test('changing the finish keeps the same detail request key', () => {
    const input = {
      cardId: 'pikachu--d6ff',
      locale: 'en',
      set:    'english/scarlet-violet-151',
      number: '025/165',
    };
    const key = cardDetailRequestKey(input);

    expect(resolveRequestedFinish('reverse_holo', ['non_holo', 'reverse_holo']))
      .toBe('reverse_holo');
    expect(cardDetailRequestKey(input)).toBe(key);
    expect(cardDetailRequestKey({ ...input, finish: 'reverse_holo' } as typeof input)).toBe(key);
    expect(cardDetailRequestKey({ ...input, number: '026/165' })).not.toBe(key);
  });
});
