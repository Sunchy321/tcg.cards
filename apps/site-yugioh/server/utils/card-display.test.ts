import { expect, test } from 'bun:test';

import * as display from './card-display';

const japanese = { locale: 'ja', source: '', name: '青眼の白龍' };
const english = { locale: 'en', source: '', name: 'Blue-Eyes White Dragon' };
const chinese = { locale: 'zhs', source: '', name: '青眼白龙' };
const community = { locale: 'zhs', source: 'ygocdb', name: '青眼白龍' };

test('uses the preferred language with canonical text ahead of alternate sources', () => {
  expect(display.pickCardLocalization([english, japanese, community, chinese], 'zhs')).toEqual(chinese);
  expect(display.pickCardLocalization([english, japanese, chinese], 'en')).toEqual(english);
});

test('falls back to Japanese and English without using Simplified Chinese as a fallback', () => {
  const blank = { locale: 'en', source: '', name: ' ' };

  expect(display.pickCardLocalization([english, japanese], 'zhs')).toEqual(japanese);
  expect(display.pickCardLocalization([blank, community], 'en')).toBeUndefined();
  expect(display.pickCardLocalization([blank], 'en')).toBeUndefined();
});

test('distinguishes Xyz ranks and Link ratings from monster levels', () => {
  expect(display.cardStats({ type: 0x800001, level: 4, attack: 0, defense: -2 })).toEqual({
    rank: 4, attack: 0, defense: '?',
  });
  expect(display.cardStats({ type: 0x4000001, level: 3, attack: 2300, defense: 0x85 })).toEqual({
    link: 3, attack: 2300,
  });
  expect(display.cardStats({ type: 0x1000001, level: 0x08030004, attack: 1500, defense: 1000 })).toEqual({
    level: 4, attack: 1500, defense: 1000, scales: [8, 3],
  });
  expect(display.cardStats({ type: 2, level: 0, attack: 0, defense: 0 })).toEqual({});
});
