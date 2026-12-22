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

describe('Sigilora card mark preview', () => {
  test('preserves name separators and distinguishes case and compound marks', () => {
    for (const [prefix, mark] of [
      ['烈空坐', 'EX'], ['皮卡丘', 'ex'], ['Pikachu ', 'V'],
      ['皮卡丘', 'VMAX'], ['Arceus ', 'VSTAR'], ['皮卡丘', 'V-UNION'],
      ['Greninja ', 'BREAK'], ['Lugia ', 'LEGEND'], ['Lucario ', 'LV.X'],
    ] as const) {
      expect(splitCardText(prefix + mark, 'name')).toEqual([
        { type: 'text', text: prefix },
        { type: 'mark', mark },
      ]);
    }
    for (const mark of ['TAG TEAM', 'ACE SPEC']) {
      expect(splitCardText(mark, 'badge')).toEqual([{ type: 'mark', mark }]);
    }
  });

  test('retains only the EX and GX name separator as a hidden, selectable hyphen', () => {
    for (const [name, mark] of [['Mewtwo', 'EX'], ['Lapras', 'GX']] as const) {
      expect(splitCardText(`${name}-${mark}`, 'name')).toEqual([
        { type: 'text', text: name },
        { type: 'separator' },
        { type: 'mark', mark },
      ]);
    }
    expect(splitCardText('Pokémon-{GX}', 'inline')).toEqual([
      { type: 'text', text: 'Pokémon-' },
      { type: 'mark', mark: 'GX' },
    ]);
  });

  test('supports projected tokens and existing wording alongside energy', () => {
    expect(splitCardText('宝可梦【ex】・【V】{Water}', 'inline')).toEqual([
      { type: 'text', text: '宝可梦' },
      { type: 'mark', mark: 'ex' },
      { type: 'text', text: '・' },
      { type: 'mark', mark: 'V' },
      { type: 'symbol', energy: 'Water', token: '{W}' },
    ]);
    for (const text of ['Pikachu V-UNION', 'Pikachu {V-UNION}']) {
      expect(splitCardText(text, 'inline')).toEqual([
        { type: 'text', text: 'Pikachu ' },
        { type: 'mark', mark: 'V-UNION' },
      ]);
    }
  });

  test('keeps ordinary words and name-only marks in prose', () => {
    for (const text of ['Victini', 'Calyrex', 'Pokédex', 'V-create']) {
      expect(splitCardText(text, 'name')).toEqual([{ type: 'text', text }]);
    }
    const text = 'Pokémon BREAK, Lugia LEGEND, Lucario LV.X, ACE SPEC cards and V-create';
    expect(splitCardText(text, 'inline')).toEqual([{ type: 'text', text }]);
  });
});
