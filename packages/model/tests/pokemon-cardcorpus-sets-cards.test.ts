import { describe, expect, test } from 'bun:test';

import { card } from '../src/pokemon/schema/data/cardcorpus/card';
import { set, sets } from '../src/pokemon/schema/data/cardcorpus/set';

/** Minimal valid card fixture with unknown fields and two variants. */
function cardFixture() {
  return {
    $kind:          'card',
    set:            'english/base-set',
    id:             '007',
    name:           'Squirtle',
    englishName:    'Squirtle',
    number:         { printed: '007/102', short: '007' },
    rarity:         'Common',
    cardType:       'pokemon',
    language:       'en',
    released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00007' },
    defaultVariant: 'plain',
    variants:       [
      { id: 'plain', name: 'Plain', role: 'standard', finish: 'non_holo', extraVariant: 'kept' },
      { id: 'reverse', name: 'Reverse holo', role: 'parallel', finish: 'reverse_holo' },
    ],
    extraCardField: 'kept',
  };
}

/** Minimal valid full set fixture with two cards. */
function setFixture() {
  return {
    id:            'english/base-set',
    catalog:       'english',
    name:          'Base Set',
    englishName:   'Base Set',
    era:           { $kind: 'era', id: 'english/original-series', name: 'Original Series', extraEra: true },
    type:          'expansion',
    language:      'en',
    cardCount:     2,
    released:      { date: '1999-01-09' },
    code:          'BS',
    extraSetField: { nested: true },
    cards:         [
      cardFixture(),
      {
        ...cardFixture(),
        id:     '012',
        number: { printed: '012/102', short: '012' },
      },
    ],
  };
}

/** Minimal valid catalog listing fixture. */
function listingFixture() {
  return {
    catalog:  'english',
    setCount: 1,
    sets:     [{
      id:           'english/base-set',
      catalog:      'english',
      name:         'Base Set',
      englishName:  'Base Set',
      era:          { $kind: 'era', id: 'english/original-series', name: 'Original Series' },
      type:         'expansion',
      language:     'en',
      cardCount:    2,
      code:         'BS',
      linkCount:    0,
      extraSummary: 'kept',
    }],
  };
}

describe('CardCorpus set and card models', () => {
  test('parses full set files with cards, variants and unknown fields preserved', () => {
    const parsedSet = set.parse(setFixture());
    expect(parsedSet.extraSetField).toEqual({ nested: true });
    expect(parsedSet.era?.extraEra).toBe(true);
    expect(parsedSet.cards).toHaveLength(2);
    expect(parsedSet.cards?.[0]?.id).toBe('007');
    expect(parsedSet.cards?.[0]?.number?.short).toBe('007');
    expect(parsedSet.cards?.[0]?.extraCardField).toBe('kept');
    expect(parsedSet.cards?.[0]?.variants).toHaveLength(2);
    expect(parsedSet.cards?.[0]?.variants[0]?.extraVariant).toBe('kept');
    expect(parsedSet.cards?.[0]?.variants[1]?.role).toBe('parallel');

    const parsedCard = card.parse(cardFixture());
    expect(parsedCard.variants[0]?.finish).toBe('non_holo');
    expect(card.parse({
      ...cardFixture(),
      variants: [{ id: 'code', name: 'Serial code', role: 'serial_code', serialCode: 'C-12-a' }],
    }).variants[0]?.serialCode).toBe('C-12-a');

    const parsedListing = sets.parse(listingFixture());
    expect(parsedListing.sets[0]?.extraSummary).toBe('kept');
    expect(parsedListing.sets[0]?.linkCount).toBe(0);
  });

  test('rejects missing required fields and invalid enum values', () => {
    expect(card.safeParse({ ...cardFixture(), variants: undefined }).success).toBe(false);
    expect(card.safeParse({ ...cardFixture(), language: 'xx' }).success).toBe(false);
    expect(card.safeParse({
      ...cardFixture(),
      variants: [{ id: 'plain', name: 'Plain', role: 'unknown' }],
    }).success).toBe(false);

    expect(set.safeParse({ ...setFixture(), id: undefined }).success).toBe(false);
    expect(set.safeParse({ ...setFixture(), type: 'unknown' }).success).toBe(false);
    expect(sets.safeParse({ ...listingFixture(), catalog: 'unknown' }).success).toBe(false);
  });
});
