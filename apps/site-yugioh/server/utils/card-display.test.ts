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
  expect(display.cardStats({
    typeMain: ['monster'], typeSub: ['effect', 'xyz'], level: 4, attack: 0, defense: -2,
  })).toEqual({
    rank: 4, attack: 0, defense: '?',
  });
  expect(display.cardStats({
    typeMain: ['monster'], typeSub: ['effect', 'link'], level: 3, attack: 2300, defense: 0x85,
  })).toEqual({
    link: 3, attack: 2300, linkArrows: ['top', 'bottom-left', 'bottom-right'],
  });
  expect(display.cardStats({
    typeMain: ['monster'], typeSub: ['effect', 'pendulum'], level: 0x08030004, attack: 1500, defense: 1000,
  })).toEqual({
    level: 4, attack: 1500, defense: 1000, scales: [8, 3],
  });
  expect(display.cardStats({
    typeMain: ['spell'], typeSub: ['normal'], level: 0, attack: 0, defense: 0,
  })).toEqual({});
});
