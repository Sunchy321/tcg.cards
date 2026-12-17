import { describe, expect, test } from 'bun:test';

import { play, playCard } from '../src/pokemon/schema/data/cardcorpus/play';

/** Minimal valid card entry inside a play file. */
function playCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:       'card',
    set:         'english/base-set',
    id:          '007',
    name:        'Squirtle',
    englishName: 'Squirtle',
    number:      { printed: '007/102', short: '007' },
    picture:     { front: { image: 'a'.repeat(32) } },
    painting:    { $kind: 'painting', id: 'squirtle-abcd' },
    basis:       'identical',
    extraField:  'kept',
    ...overrides,
  };
}

/** Minimal valid play file with two members. */
function playFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:        'squirtle-1234',
    name:      'Squirtle',
    cardCount: 2,
    cards:     [
      playCardFixture(),
      playCardFixture({ id: '012', name: 'Wartortle', basis: 'wording' }),
    ],
    ...overrides,
  };
}

describe('CardCorpus play models', () => {
  test('parses a play with member order, basis and open errata values preserved', () => {
    const parsed = play.parse(playFixture({
      errata: [
        {
          id:     'squirtle-errata',
          scope:  'name',
          name:   'Squirtle',
          text:   ['Corrected text.'],
          change: 'Wording fixed.',
          listed: '2024-01-01',
          extra:  'kept',
        },
        {
          id:    'squirtle-printing',
          scope: 'printing',
          name:  'Squirtle',
          parts: {
            'attack1 text': 'String value.',
            'effect':       ['Array value.'],
            'retreat':      1,
          },
          change: 'Printing fixed.',
          listed: '2024-01-02',
        },
        {
          id:     'squirtle-string-text',
          scope:  'rule',
          name:   'Squirtle',
          text:   'Single string value.',
          change: 'Rule fixed.',
          listed: '2024-01-03',
        },
      ],
      extraRoot: { kept: true },
    }));

    expect(parsed.id).toBe('squirtle-1234');
    expect(parsed.cardCount).toBe(2);
    expect(parsed.cards.map(card => card.id)).toEqual(['007', '012']);
    expect(parsed.cards[1]?.basis).toBe('wording');
    expect(parsed.cards[0]?.extraField).toBe('kept');
    expect(parsed.errata).toHaveLength(3);
    expect(parsed.errata?.[0]?.extra).toBe('kept');
    expect(parsed.errata?.[1]?.parts?.['attack1 text']).toBe('String value.');
    expect(parsed.errata?.[1]?.parts?.effect).toEqual(['Array value.']);
    expect(parsed.errata?.[2]?.text).toBe('Single string value.');
    expect(parsed.extraRoot).toEqual({ kept: true });

    const withoutNumber = playCard.parse({ ...playCardFixture(), number: undefined });
    expect(withoutNumber.number).toBeUndefined();
  });

  test('rejects missing required fields and invalid enum values', () => {
    expect(play.safeParse({ ...playFixture(), cards: undefined }).success).toBe(false);
    expect(play.safeParse({ ...playFixture(), cardCount: 1 }).success).toBe(false);
    expect(playCard.safeParse({ ...playCardFixture(), id: undefined }).success).toBe(false);
    expect(playCard.safeParse({ ...playCardFixture(), basis: 'unknown' }).success).toBe(false);
    expect(play.safeParse({
      ...playFixture(),
      errata: [{ id: 'e', scope: 'unknown', name: 'Squirtle', change: 'x', listed: '2024-01-01' }],
    }).success).toBe(false);
  });
});
