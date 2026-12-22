import { describe, expect, test } from 'bun:test';

import { normalizeCardWording } from './card-symbol';

describe('Pokémon wording', () => {
  test('normalizes every energy code and preserves consecutive symbols', () => {
    const source = '{Grass}{Fire}{Water}{Lightning}{Psychic}{Fighting}{Darkness}{Metal}{Fairy}{Dragon}{Colorless}';
    expect(normalizeCardWording(source)).toBe('{G}{R}{W}{L}{P}{F}{D}{M}{Y}{N}{C}');
    expect(normalizeCardWording('[Water][W]{W}')).toBe('{W}{W}{W}');
  });

  test('keeps explicit tokens stable and ordinary words readable', () => {
    for (const text of [
      'Calyrex, Toxapex, Pokédex, V-create, V Bullet',
      'Pokémon BREAK, Lugia LEGEND, Lucario LV.X, ACE SPEC',
      '{VSTAR Power}{Rainbow}{V-UNION}{W}{EX}{ex}【气绝】',
    ]) {
      expect(normalizeCardWording(text)).toBe(text);
    }
  });

  test('interprets contextual marks without consuming punctuation', () => {
    for (const [source, expected] of [
      ['宝可梦GX・EX', '宝可梦{GX}・{EX}'],
      ['ポケモンV・ポケモンex', 'ポケモン{V}・ポケモン{ex}'],
      ['寶可夢【V-UNION】【氣絕】', '寶可夢{V-UNION}【氣絕】'],
      ['Pokémon V and Pokémon ex', 'Pokémon {V} and Pokémon {ex}'],
      ['Pokémon-GX and Pokémon-EX', 'Pokémon-{GX} and Pokémon-{EX}'],
    ] as const) {
      expect(normalizeCardWording(source)).toBe(expected);
      expect(normalizeCardWording(expected)).toBe(expected);
    }
  });
});
