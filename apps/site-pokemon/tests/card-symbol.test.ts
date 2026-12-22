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
    expect(splitCardText('[W] energy')).toEqual([{ type: 'text', text: '[W] energy' }]);
  });

  test('distinguishes Unown letters from V marks inside the same text', () => {
    expect(splitCardText('Unown [M] [Metal] Unown [V] [โปเกมอน[V]] [悪]', 'inline')).toEqual([
      { type: 'text', text: 'Unown ' },
      { type: 'unown', text: '[M]' },
      { type: 'text', text: ' [Metal] Unown ' },
      { type: 'unown', text: '[V]' },
      { type: 'text', text: ' [โปเกมอน' },
      { type: 'mark', mark: 'V' },
      { type: 'text', text: '] ' },
      { type: 'symbol', energy: 'Darkness', token: '{D}' },
    ]);
    expect(splitCardText('Unown V', 'name').at(-1)).toEqual({ type: 'mark', mark: 'V' });
  });

  test('keeps all 28 Unown ligatures selectable in names and references', () => {
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!?') {
      const token = `[${letter}]`;
      for (const prefix of ['Unown ', 'アンノーン', `Unown ${letter} `]) {
        for (const context of ['name', 'inline'] as const) {
          expect(splitCardText(prefix + token, context)).toEqual([
            { type: 'text', text: prefix },
            { type: 'unown', text: token },
          ]);
        }
      }
    }
    const plain = 'Unown [Metal] [Darkness] Unown M [G] [E] Unown [a]';
    expect(splitCardText(plain, 'inline')).toEqual([{ type: 'text', text: plain }]);
    expect(splitCardText('a {Metal} Pokémon and Unown [M]', 'inline')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'symbol', energy: 'Metal', token: '{M}' },
      { type: 'text', text: ' Pokémon and Unown ' },
      { type: 'unown', text: '[M]' },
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

describe('Sigilora card marks', () => {
  test('renders name energy without losing suffixes or Unown letters', () => {
    expect(splitCardText('[ไฟ]{Water}-GX', 'name')).toEqual([
      { type: 'symbol', energy: 'Fire', token: '{R}' },
      { type: 'symbol', energy: 'Water', token: '{W}' },
      { type: 'separator' },
      { type: 'mark', mark: 'GX' },
    ]);
    expect(splitCardText('Unown [V]', 'name')).toEqual([
      { type: 'text', text: 'Unown ' },
      { type: 'unown', text: '[V]' },
    ]);
  });

  test('uses the original star characters in names and rule text', () => {
    expect(splitCardText('ダークライ[prismstar]', 'name')).toEqual([
      { type: 'text', text: 'ダークライ' },
      { type: 'mark', mark: '◇' },
    ]);
    expect(splitCardText('Charizard ☆ δ', 'name')).toEqual([
      { type: 'text', text: 'Charizard ' },
      { type: 'mark', mark: '☆' },
      { type: 'text', text: ' δ' },
    ]);
    expect(splitCardText('◇ (Prism Star) Rule', 'inline')[0]).toEqual({ type: 'mark', mark: '◇' });
    expect(splitCardText('Pokémon ☆ rule', 'inline')[1]).toEqual({ type: 'mark', mark: '☆' });
    expect(splitCardText('2 ◇ (Prism Star) cards', 'effect')[1]).toEqual({ type: 'mark', mark: '◇' });
  });

  test('keeps effect bullets and decorative flavor stars in the surrounding font', () => {
    const line = '◇ Draw cards until you have 5 cards in your hand.';
    expect(splitCardText(line, 'effect')).toEqual([{ type: 'text', text: line }]);
    expect(splitCardText('キャンディテイスト☆', 'flavor')).toEqual([{ type: 'text', text: 'キャンディテイスト☆' }]);
  });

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
