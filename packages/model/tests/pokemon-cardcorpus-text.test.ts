import { describe, expect, test } from 'bun:test';

import { cards } from '../src/pokemon/schema/data/cardcorpus/card';
import { textSet } from '../src/pokemon/schema/data/cardcorpus/text';

/** Minimal printed text file fixture with unknown fields and a partially omitted text object. */
function textFixture() {
  return {
    set:       { $kind: 'set', id: 'english/base-set', extraPointer: 'kept' },
    cardCount: 2,
    extraRoot: 'kept',
    cards:     [
      {
        $kind:  'card',
        set:    'english/base-set',
        id:     '007',
        name:   'Squirtle',
        number: { printed: '007/102', short: '007', extraNumber: 'kept' },
        text:   {
          name:    'Squirtle',
          kind:    'pokemon',
          hp:      60,
          types:   ['Water'],
          attacks: [{
            label:       null,
            cost:        ['Water'],
            name:        'Water Gun',
            damage:      '10',
            text:        'Extra text.',
            extraAttack: 'kept',
          }],
          retreat:   null,
          extraText: 'kept',
        },
        checked:   'agreed',
        unsure:    ['attack1 text'],
        extraCard: 'kept',
      },
      {
        $kind:   'card',
        set:     'english/base-set',
        id:      '012',
        name:    'Blastoise',
        text:    { name: 'Blastoise' },
        checked: 'source',
      },
    ],
  };
}

/** Minimal catalog card list fixture with unknown fields retained. */
function cardListFixture() {
  return {
    catalog:   'english',
    cardCount: 1,
    extraRoot: 'kept',
    cards:     [{
      $kind:       'card',
      set:         'english/base-set',
      id:          '007',
      name:        'Squirtle',
      englishName: 'Squirtle',
      language:    'en',
      extraCard:   'kept',
    }],
  };
}

describe('CardCorpus printed text and card list models', () => {
  test('parses printed text files while preserving optional omissions and unknown fields', () => {
    const parsed = textSet.parse(textFixture());
    expect(parsed.extraRoot).toBe('kept');
    expect(parsed.set.extraPointer).toBe('kept');

    const first = parsed.cards[0]!;
    expect(first.extraCard).toBe('kept');
    expect(first.number?.extraNumber).toBe('kept');
    expect(first.text.extraText).toBe('kept');
    expect(first.text.attacks?.[0]?.extraAttack).toBe('kept');
    expect(first.text.retreat).toBeNull();
    expect(first.checked).toBe('agreed');

    const second = parsed.cards[1]!;
    expect(second.checked).toBe('source');
    expect(second).not.toHaveProperty('number');
    expect(second).not.toHaveProperty('unsure');
    expect(second.text).not.toHaveProperty('hp');
    expect(second.text).not.toHaveProperty('attacks');
  });

  test('rejects missing required fields and invalid checked values', () => {
    expect(textSet.safeParse({ ...textFixture(), cards: undefined }).success).toBe(false);
    expect(textSet.safeParse({ ...textFixture(), set: { id: 'english/base-set' } }).success).toBe(false);
    expect(textSet.safeParse({
      ...textFixture(),
      cards: [{ ...textFixture().cards[0], text: undefined }],
    }).success).toBe(false);
    expect(textSet.safeParse({
      ...textFixture(),
      cards: [{ ...textFixture().cards[0], checked: 'unknown' }],
    }).success).toBe(false);
  });

  test('parses catalog card lists with unknown fields retained', () => {
    const parsed = cards.parse(cardListFixture());
    expect(parsed.extraRoot).toBe('kept');
    expect(parsed.cards[0]?.extraCard).toBe('kept');
    expect(parsed.cards[0]?.id).toBe('007');
    expect(cards.safeParse({ ...cardListFixture(), catalog: 'unknown' }).success).toBe(false);
    expect(cards.safeParse({
      ...cardListFixture(),
      cards: [{ ...cardListFixture().cards[0], language: 'xx' }],
    }).success).toBe(false);
  });
});
