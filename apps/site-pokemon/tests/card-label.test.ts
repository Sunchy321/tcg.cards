import { describe, expect, test } from 'bun:test';

import en from '../i18n/locales/en/index';
import zhs from '../i18n/locales/zhs/index';
import { cardLabelKey, type CardLabelCategory } from '../app/utils/card-label';

/** Reads one dotted i18n key from a message object. */
function hasMessage(messages: Record<string, unknown>, key: string): string | null {
  let current: unknown = messages;
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current == null || !(segment in current)) return null;
    current = (current as Record<string, unknown>)[segment];
  }
  return typeof current === 'string' ? current : null;
}

describe('Card classification labels', () => {
  test('maps kinds, subtypes and stages to localized message keys', () => {
    expect(cardLabelKey('kind', 'pokemon')).toBe('pokemon.kind.pokemon');
    expect(cardLabelKey('kind', 'trainer')).toBe('pokemon.kind.trainer');
    expect(cardLabelKey('subtype', 'Pokémon Tool')).toBe('pokemon.subtype.pokemonTool');
    expect(cardLabelKey('subtype', 'Supporter')).toBe('pokemon.subtype.supporter');
    expect(cardLabelKey('subtype', 'Technical Machine')).toBe('pokemon.subtype.technicalMachine');
    expect(cardLabelKey('stage', 'Stage 1')).toBe('pokemon.stage.stage1');
    expect(cardLabelKey('stage', 'PODST.')).toBe('pokemon.stage.basic');
    expect(cardLabelKey('stage', 'BÁSICO')).toBe('pokemon.stage.basic');
    expect(cardLabelKey('stage', 'たね')).toBe('pokemon.stage.basic');
    expect(cardLabelKey('stage', 'Basic Pokémon')).toBe('pokemon.stage.basicPokemon');
    expect(cardLabelKey('stage', 'V-UNION')).toBe('pokemon.stage.vunion');
  });

  test('normalizes multilingual ability and attack labels', () => {
    expect(cardLabelKey('move', 'Ability')).toBe('pokemon.moveLabel.ability');
    expect(cardLabelKey('move', '特性')).toBe('pokemon.moveLabel.ability');
    expect(cardLabelKey('move', 'Abilità')).toBe('pokemon.moveLabel.ability');
    expect(cardLabelKey('move', 'Talent')).toBe('pokemon.moveLabel.ability');
    expect(cardLabelKey('move', 'Poké-BODY')).toBe('pokemon.moveLabel.pokeBody');
    expect(cardLabelKey('move', 'ポケボディー')).toBe('pokemon.moveLabel.pokeBody');
    expect(cardLabelKey('move', 'Pokémon Power')).toBe('pokemon.moveLabel.pokePower');
    expect(cardLabelKey('move', 'ポケパワー')).toBe('pokemon.moveLabel.pokePower');
    expect(cardLabelKey('move', 'VSTAR力量')).toBe('pokemon.moveLabel.vstarPower');
    expect(cardLabelKey('move', 'GX')).toBe('pokemon.moveLabel.gx');
    expect(cardLabelKey('move', 'きのみ')).toBe('pokemon.moveLabel.berry');
    expect(cardLabelKey('move', 'どうぐ')).toBe('pokemon.moveLabel.item');
  });

  test('every mapped source value resolves in both locale files', () => {
    const samples: [CardLabelCategory, string][] = [
      ['kind', 'pokemon'],
      ['kind', 'trainer'],
      ['kind', 'energy'],
      ['kind', 'card'],
      ['subtype', 'Basic Energy'],
      ['subtype', 'Item'],
      ['subtype', 'Pokémon Tool'],
      ['subtype', 'Rocket\'s Secret Machine'],
      ['subtype', 'Special Energy'],
      ['subtype', 'Special Energy Card'],
      ['subtype', 'Stadium'],
      ['subtype', 'Stadium Card'],
      ['subtype', 'Supporter'],
      ['subtype', 'Technical Machine'],
      ['subtype', 'Trainer'],
      ['stage', 'Baby'],
      ['stage', 'Basic'],
      ['stage', 'BASE'],
      ['stage', 'BÁSICO'],
      ['stage', 'Basic Pokémon'],
      ['stage', 'Basis'],
      ['stage', 'PODST.'],
      ['stage', 'たね'],
      ['stage', 'BREAK'],
      ['stage', 'LEGEND'],
      ['stage', 'Level 2'],
      ['stage', 'LV.X'],
      ['stage', 'MEGA'],
      ['stage', 'Restored'],
      ['stage', 'Stage 1'],
      ['stage', 'Stage 2'],
      ['stage', 'VMAX'],
      ['stage', 'VSTAR'],
      ['stage', 'V-UNION'],
      ['move', 'Ability'],
      ['move', 'Abilty'],
      ['move', 'Abilità'],
      ['move', 'Fähigkeit'],
      ['move', 'Habilidad'],
      ['move', 'Habilidade'],
      ['move', 'Kemampuan Spesial'],
      ['move', 'Talent'],
      ['move', 'ความสามารถ'],
      ['move', 'ความสามารถพิเศษ'],
      ['move', '특성'],
      ['move', '特性'],
      ['move', '特殊能力'],
      ['move', 'Ancient Trait'],
      ['move', '古代能力'],
      ['move', '고대능력'],
      ['move', 'GX'],
      ['move', 'Held Item'],
      ['move', 'Poké-Body'],
      ['move', 'Poké-BODY'],
      ['move', '포켓바디'],
      ['move', 'โปเกมอนบอดี้'],
      ['move', 'ポケボディー'],
      ['move', '寶可體質'],
      ['move', 'Pokemon Power'],
      ['move', 'Pokémon Power'],
      ['move', 'Poké-Power'],
      ['move', 'Poké-POWER'],
      ['move', 'Special Powers'],
      ['move', '포켓파워'],
      ['move', 'โปเกมอนพาวเวอร์'],
      ['move', 'ポケパワー'],
      ['move', '寶可力量'],
      ['move', 'VSTAR'],
      ['move', 'VSTAR Power'],
      ['move', 'VSTARパワー'],
      ['move', 'VSTAR力量'],
      ['move', 'พลังVSTAR'],
      ['move', 'きのみ'],
      ['move', 'どうぐ'],
    ];

    for (const [category, value] of samples) {
      const key = cardLabelKey(category, value);
      expect(key).not.toBeNull();
      expect(hasMessage(en, key!)).not.toBeNull();
      expect(hasMessage(zhs, key!)).not.toBeNull();
    }
  });

  test('leaves unknown source values unmapped', () => {
    expect(cardLabelKey('kind', 'unknown')).toBeNull();
    expect(cardLabelKey('subtype', 'Something Else')).toBeNull();
    expect(cardLabelKey('stage', 'Stage 9')).toBeNull();
    expect(cardLabelKey('move', 'Custom Label')).toBeNull();
  });
});
