import { describe, expect, test } from 'bun:test';

import { booster as magicBooster } from '../src/magic/schema/set';
import { card, cardLocalization } from '../src/pokemon/schema/card';
import { print, printedText } from '../src/pokemon/schema/print';
import { booster } from '../src/pokemon/schema/set';

const rules = {
  kind:       'pokemon',
  subtype:    null,
  markers:    [],
  stage:      'Basic',
  level:      null,
  hp:         60,
  types:      ['Lightning'],
  abilities:  [],
  attacks:    [{ label: null, cost: ['Lightning'], damage: '20×' }],
  weakness:   [],
  resistance: [],
  retreat:    0,
};

const wording = {
  name:        'Pikachu',
  rubyName:    null,
  evolvesFrom: null,
  abilities:   [],
  attacks:     [{ name: 'Attack', text: null }],
  effect:      [],
  rules:       [],
};

const identity = { cardId: 'pikachu--abcd', ambit: 'primary' };

describe('Physical Pokémon TCG', () => {
  test('all kinds share the same card shape, including trainers with HP or attacks', () => {
    const pokemon = card.parse({ ...identity, ...rules });
    expect(pokemon.retreat).toBe(0);
    const trainer = {
      ...rules,
      ...identity,
      cardId:  'old-amber',
      kind:    'trainer',
      stage:   null,
      hp:      50,
      types:   [],
      retreat: null,
      attacks: [],
    };
    expect(card.parse(trainer).hp).toBe(50);
    expect(card.parse({ ...trainer, cardId: 'tm', hp: null, attacks: rules.attacks }).attacks).toHaveLength(1);
    expect(card.parse({ ...trainer, cardId: 'water-energy', kind: 'energy', hp: null }).retreat).toBeNull();
    expect(card.parse({ ...trainer, cardId: 'deck-exchange', kind: 'card', hp: null, attacks: [] }).kind)
      .toBe('card');
    expect(card.safeParse({ ...pokemon, species: [25] }).success).toBeFalse();
  });

  test('a printed attack retains its own values and wording', () => {
    const standard = cardLocalization.parse({ ...wording, cardId: identity.cardId, locale: 'en' });
    const text = printedText.parse({
      ...rules,
      ...wording,
      attacks: [{ ...rules.attacks[0], name: 'Earlier wording', text: null, damage: '10×' }],
    });
    expect(standard.attacks[0]?.name).toBe('Attack');
    expect(text.attacks[0]?.damage).toBe('10×');
    expect(text.flavor).toBeUndefined();
  });

  test('prints own species, alternate forms, finish images and cross-set counterparts', () => {
    const base = {
      cardId:         'raichu-and-alolan-raichu-gx--abcd',
      set:            'sample',
      number:         '001†',
      lang:           'en',
      releaseDate:    null,
      rarity:         null,
      regulationMark: null,
      stamp:          null,
      edition:        null,
      artists:        [],
      illustrationId: null,
      printedText:    null,
      species:        [{ id: 26, forms: ['26', '26:alola'] }],
      counterparts:   [{ set: 'another', number: '012', lang: 'ja' }],
      finishes:       ['normal', 'reverse'],
      image:          'front',
      finishImages:   { reverse: 'alternate' },
      imageResources: {
        defaultKey:        'aa/' + 'a'.repeat(64) + '.avif',
        finishKeys:        { reverse: 'bb/' + 'b'.repeat(64) + '.avif' },
        defaultDimensions: { width: 745, height: 1040 },
        finishDimensions:  { reverse: { width: 745, height: 1040 } },
      },
      pieceGroupId:  null,
      pieceFormat:   null,
      piecePosition: null,
    };
    const original = print.parse(base);
    const alternate = print.parse({ ...base, number: '002', species: [{ id: 26, forms: [] }] });
    expect(original.cardId).toBe(alternate.cardId);
    expect(original.species).not.toEqual(alternate.species);
    expect(original.finishImages.reverse).toBe('alternate');
    expect(original.imageResources.finishKeys.reverse).toBe('bb/' + 'b'.repeat(64) + '.avif');
    expect(original.counterparts[0]?.number).toBe('012');
  });

  test('boosters use the existing Magic pack and sheet model', () => {
    expect(booster).toBe(magicBooster);
  });
});
