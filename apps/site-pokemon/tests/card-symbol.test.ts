import { describe, expect, test } from 'bun:test';

import {
  findEnergySymbol,
  isNoCostToken,
  resolveCostSymbol,
  splitCardText,
} from '../app/utils/card-symbol';

describe('Pokémon energy symbols', () => {
  test('maps every energy name and single-letter code to a Sigilora token', () => {
    const expected: [string, string][] = [
      ['Grass', 'G'],
      ['Fire', 'R'],
      ['Water', 'W'],
      ['Lightning', 'L'],
      ['Psychic', 'P'],
      ['Fighting', 'F'],
      ['Darkness', 'D'],
      ['Metal', 'M'],
      ['Fairy', 'Y'],
      ['Dragon', 'N'],
      ['Colorless', 'C'],
    ];

    for (const [name, letter] of expected) {
      expect(findEnergySymbol(name)).toEqual({ name, letter, token: `{${letter}}` });
      expect(findEnergySymbol(letter)).toEqual({ name, letter, token: `{${letter}}` });
    }

    expect(findEnergySymbol('Watery')).toBeNull();
    expect(findEnergySymbol('free')).toBeNull();
    expect(findEnergySymbol('')).toBeNull();
  });

  test('splits card text around recognized inline energy symbols', () => {
    expect(splitCardText('Attach {Water} or {Lightning} Energy.')).toEqual([
      { type: 'text', text: 'Attach ' },
      { type: 'symbol', energy: 'Water', token: '{W}' },
      { type: 'text', text: ' or ' },
      { type: 'symbol', energy: 'Lightning', token: '{L}' },
      { type: 'text', text: ' Energy.' },
    ]);

    expect(splitCardText('{Water}{Water}')).toEqual([
      { type: 'symbol', energy: 'Water', token: '{W}' },
      { type: 'symbol', energy: 'Water', token: '{W}' },
    ]);
    expect(splitCardText('[W] energy')).toEqual([
      { type: 'symbol', energy: 'Water', token: '{W}' },
      { type: 'text', text: ' energy' },
    ]);
  });

  test('resolves attack cost tokens into energy, plus and no-cost markers', () => {
    expect(resolveCostSymbol('Water')).toEqual({ type: 'energy', energy: 'Water', token: '{W}' });
    expect(resolveCostSymbol('[plus]')).toEqual({ type: 'plus', text: '+' });
    expect(resolveCostSymbol('+')).toEqual({ type: 'plus', text: '+' });
    expect(resolveCostSymbol('unknown')).toEqual({ type: 'text', text: 'unknown' });
    expect(resolveCostSymbol('[free]')).toBeNull();
    expect(resolveCostSymbol('FREE')).toBeNull();
    expect(resolveCostSymbol('0')).toBeNull();
    expect(resolveCostSymbol('')).toBeNull();
    expect(isNoCostToken('[free]')).toBe(true);
    expect(isNoCostToken('FREE')).toBe(true);
    expect(isNoCostToken('0')).toBe(true);
    expect(isNoCostToken('[plus]')).toBe(false);
    expect(isNoCostToken('Water')).toBe(false);
  });

  test('keeps non-energy brackets, braces and plain text intact', () => {
    expect(splitCardText('Ancient Technical Machine [Ice]')).toEqual([
      { type: 'text', text: 'Ancient Technical Machine [Ice]' },
    ]);
    expect(splitCardText('{V} and {Water} energy')).toEqual([
      { type: 'text', text: '{V} and ' },
      { type: 'symbol', energy: 'Water', token: '{W}' },
      { type: 'text', text: ' energy' },
    ]);
    expect(splitCardText('')).toEqual([]);
    expect(splitCardText('plain text')).toEqual([{ type: 'text', text: 'plain text' }]);
  });
});
