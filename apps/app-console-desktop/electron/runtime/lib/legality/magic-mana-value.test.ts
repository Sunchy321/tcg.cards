import { expect, test } from 'bun:test';

import { maxCharacteristicManaValue } from './magic-mana-value';

function part(cost: string | null, text = '') {
  return { cost, text, manaValue: null };
}

test('uses individual costs for multipart cards', () => {
  expect(maxCharacteristicManaValue(4, [part('{1}{R}'), part('{1}{U}')])).toBe(2);
  expect(maxCharacteristicManaValue(3, [part('{1}{G}{G}'), part('{W}{U}{B}{R}{G}')])).toBe(5);
  expect(maxCharacteristicManaValue(1, [part('{G}'), part('{5}{G}{G}')])).toBe(7);
  expect(maxCharacteristicManaValue(3, [part('{2}{G}'), part(null)])).toBe(3);
});

test('includes alternate costs and values variable and hybrid symbols', () => {
  expect(maxCharacteristicManaValue(6, [part('{6}', 'Prototype {1}{W}{W} — 3/3')])).toBe(6);
  expect(maxCharacteristicManaValue(2, [part('{2}', 'Prototype {3}{W} — 3/3')])).toBe(4);
  expect(maxCharacteristicManaValue(2, [part('{G}{U}'), part('{X}{G}{U}')])).toBe(2);
  expect(maxCharacteristicManaValue(0, [part('{2/W}{W/U/P}{HR}')])).toBe(3.5);
  expect(maxCharacteristicManaValue(0, [part('{UNKNOWN}')])).toBeNull();
});
