import { expect, test } from 'bun:test';

import {
  cardTypeLabel,
  cardTypeMainOptions,
  cardTypeSubOptions,
  deriveYugiohAmbit,
  deriveYugiohCardTypes,
  isYugiohSkillCard,
} from './card-type';

test('returns empty card categories when the type bitmask is missing', () => {
  expect(deriveYugiohCardTypes(null)).toEqual({ typeMain: [], typeSub: [] });
  expect(deriveYugiohCardTypes(undefined)).toEqual({ typeMain: [], typeSub: [] });
  expect(deriveYugiohCardTypes(0)).toEqual({ typeMain: [], typeSub: [] });
});

test('derives normal and effect monsters with their main category', () => {
  expect(deriveYugiohCardTypes(0x1 | 0x10)).toEqual({ typeMain: ['monster'], typeSub: ['normal'] });
  expect(deriveYugiohCardTypes(0x1 | 0x20)).toEqual({ typeMain: ['monster'], typeSub: ['effect'] });
});

test('derives special summon monsters from the type bitmask', () => {
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x2000000)).toEqual({
    typeMain: ['monster'],
    typeSub:  ['special-summon', 'effect'],
  });
});

test('derives pendulum and link monster frames alongside monster effects', () => {
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x1000000)).toEqual({
    typeMain: ['monster'],
    typeSub:  ['effect', 'pendulum'],
  });
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x4000000)).toEqual({
    typeMain: ['monster'],
    typeSub:  ['effect', 'link'],
  });
});

test('derives extra deck monster frames in stable token order', () => {
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x40)).toEqual({ typeMain: ['monster'], typeSub: ['effect', 'fusion'] });
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x2000)).toEqual({ typeMain: ['monster'], typeSub: ['effect', 'synchro'] });
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x800000)).toEqual({ typeMain: ['monster'], typeSub: ['effect', 'xyz'] });
  expect(deriveYugiohCardTypes(0x1 | 0x80)).toEqual({ typeMain: ['monster'], typeSub: ['ritual'] });
});

test('derives monster abilities and token markers', () => {
  expect(deriveYugiohCardTypes(0x1 | 0x10 | 0x1000)).toEqual({
    typeMain: ['monster'],
    typeSub:  ['normal', 'tuner'],
  });
  expect(deriveYugiohCardTypes(0x1 | 0x20 | 0x200000 | 0x200 | 0x400 | 0x800 | 0x4000)).toEqual({
    typeMain: ['monster'],
    typeSub:  ['effect', 'flip', 'spirit', 'union', 'gemini', 'token'],
  });
});

test('derives normal and typed spell/trap categories', () => {
  expect(deriveYugiohCardTypes(0x2)).toEqual({ typeMain: ['spell'], typeSub: ['normal'] });
  expect(deriveYugiohCardTypes(0x4)).toEqual({ typeMain: ['trap'], typeSub: ['normal'] });
  expect(deriveYugiohCardTypes(0x2 | 0x80)).toEqual({ typeMain: ['spell'], typeSub: ['ritual'] });
  expect(deriveYugiohCardTypes(0x2 | 0x10000)).toEqual({ typeMain: ['spell'], typeSub: ['quick-play'] });
  expect(deriveYugiohCardTypes(0x2 | 0x20000)).toEqual({ typeMain: ['spell'], typeSub: ['continuous'] });
  expect(deriveYugiohCardTypes(0x2 | 0x40000)).toEqual({ typeMain: ['spell'], typeSub: ['equip'] });
  expect(deriveYugiohCardTypes(0x2 | 0x80000)).toEqual({ typeMain: ['spell'], typeSub: ['field'] });
  expect(deriveYugiohCardTypes(0x4 | 0x20000)).toEqual({ typeMain: ['trap'], typeSub: ['continuous'] });
  expect(deriveYugiohCardTypes(0x4 | 0x100000)).toEqual({ typeMain: ['trap'], typeSub: ['counter'] });
});

test('identifies skill card records from the ot flag', () => {
  expect(isYugiohSkillCard(64)).toBe(true);
  expect(isYugiohSkillCard(4160)).toBe(true);
  expect(isYugiohSkillCard(1)).toBe(false);
  expect(isYugiohSkillCard(2)).toBe(false);
  expect(isYugiohSkillCard(3)).toBe(false);
  expect(isYugiohSkillCard(0)).toBe(false);
  expect(isYugiohSkillCard(null)).toBe(false);
  expect(isYugiohSkillCard(undefined)).toBe(false);
});

test('classifies ordinary cards as primary and tokens or skills as additional', () => {
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['normal'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'pendulum'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'fusion'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'synchro'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'xyz'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'link'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['spell'], typeSub: ['quick-play'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['trap'], typeSub: ['counter'] })).toBe('primary');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect', 'token'] })).toBe('additional');
  expect(deriveYugiohAmbit({ typeMain: ['monster'], typeSub: ['effect'], ot: 64 })).toBe('additional');
  expect(deriveYugiohAmbit({ typeMain: ['spell'], typeSub: ['normal'], ot: 4160 })).toBe('additional');
  expect(deriveYugiohAmbit({ typeMain: [], typeSub: [], ot: 64 })).toBe('additional');
  expect(deriveYugiohAmbit({ typeMain: [], typeSub: [] })).toBe('full');
  expect(deriveYugiohAmbit({})).toBe('full');
});

test('provides Chinese category labels while keeping stable option values', () => {
  expect(cardTypeMainOptions).toEqual([
    { value: 'monster', label: '怪兽' },
    { value: 'spell', label: '魔法' },
    { value: 'trap', label: '陷阱' },
  ]);
  expect(cardTypeSubOptions).toContainEqual({ value: 'pendulum', label: '灵摆' });
  expect(cardTypeSubOptions).toContainEqual({ value: 'link', label: '连接' });
  expect(cardTypeLabel('card.typeMain', 'monster')).toBe('怪兽');
  expect(cardTypeLabel('card.typeSub', 'pendulum')).toBe('灵摆');
  expect(cardTypeLabel('card.typeSub', 'unknown')).toBe('unknown');
});
