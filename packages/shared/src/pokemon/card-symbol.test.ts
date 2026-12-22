import { describe, expect, test } from 'bun:test';

import { normalizeCardName, normalizeCardWording } from './card-symbol';

describe('Pokémon wording', () => {
  test('normalizes every energy code and preserves consecutive symbols', () => {
    const source = '{Grass}{Fire}{Water}{Lightning}{Psychic}{Fighting}{Darkness}{Metal}{Fairy}{Dragon}{Colorless}';
    expect(normalizeCardWording(source)).toBe('{G}{R}{W}{L}{P}{F}{D}{M}{Y}{N}{C}');
    expect(normalizeCardWording('[Water][W]{W}')).toBe('[Water][W]{W}');
  });

  test('maps verified localized energy labels to canonical symbols', () => {
    for (const [source, expected] of [
      ['{air}', '{W}'],
      ['{bening}', '{C}'],
      ['{Bertarung}', '{F}'],
      ['{Listri}', '{L}'],
      ['Für jedes {G-}-Pokémon', 'Für jedes {G}-Pokémon'],
      ['Pokémon Básicos {p}', 'Pokémon Básicos {P}'],
      ['{air}{bening}{Bertarung}{Listri}{G-}{p}', '{W}{C}{F}{L}{G}{P}'],
    ] as const) {
      expect(normalizeCardWording(source)).toBe(expected);
      expect(normalizeCardWording(expected)).toBe(expected);
    }
  });

  test('keeps explicit tokens stable and ordinary words readable', () => {
    for (const text of [
      'Calyrex, Toxapex, Pokédex, V-create, V Bullet',
      'Pokémon BREAK, Lugia LEGEND, Lucario LV.X, ACE SPEC',
      '{VSTAR Power}{Rainbow}[V-UNION]{W}[EX][ex]【气绝】',
    ]) {
      expect(normalizeCardWording(text)).toBe(text);
    }
  });

  test('interprets contextual marks without consuming punctuation', () => {
    for (const [source, expected] of [
      ['[【ACE SPEC】]', '[ACE SPEC]'],
      ['[悪][闘]【水】[ไฟ]{Air}{ Grass }', '{D}{F}{W}{R}{W}{G}'],
      ['Unown [M] [Metal] [Darkness] [R] [V]', 'Unown [M] [Metal] [Darkness] [R] [V]'],
      ['[โปเกมอน[V]・{GX}]【VMAX】', '[โปเกมอน[V]・[GX]][VMAX]'],
      ['{VSTAR Power}{air}{p}[Ability]', '{VSTAR Power}{W}{P}[Ability]'],
      ['宝可梦GX・EX', '宝可梦[GX]・[EX]'],
      ['ポケモンV・ポケモンex', 'ポケモン[V]・ポケモン[ex]'],
      ['寶可夢【V-UNION】【氣絕】', '寶可夢[V-UNION]【氣絕】'],
      ['Pokémon V and Pokémon ex', 'Pokémon [V] and Pokémon [ex]'],
      ['Pokémon-GX and Pokémon-EX', 'Pokémon-[GX] and Pokémon-[EX]'],
    ] as const) {
      expect(normalizeCardWording(source)).toBe(expected);
      expect(normalizeCardWording(expected)).toBe(expected);
    }
  });
});

describe('Pokémon names and stars', () => {
  test('preserves suffixes and only replaces explicit symbols', () => {
    expect(normalizeCardName('Unit Energy {Grass}{R}{Water}')).toBe('Unit Energy {G}{R}{W}');
    expect(normalizeCardName('Unown [V] / Unown V / Lapras-GX / Pikachu VMAX')).toBe('Unown [V] / Unown V / Lapras-GX / Pikachu VMAX');
    for (const normalize of [normalizeCardName, normalizeCardWording]) {
      expect(normalize('☆ δ [prismstar] {STAR}{☆}{PRISMSTAR}{◇} STAR PRISMSTAR')).toBe('☆ δ ◇ ☆☆◇◇ STAR PRISMSTAR');
    }
  });
});
