import { describe, expect, test } from 'bun:test';

import { painting, paintings } from '../src/pokemon/schema/data/cardcorpus/painting';

/** Minimal printed card entry used inside painting files. */
function printFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:           'card',
    set:             'japanese/pokemon-card-151',
    id:              '006',
    name:            'リザードンex',
    englishName:     'Charizard ex',
    language:        'ja',
    released:        { date: '2023-06-16', sort: '2023-06-16.00 japanese/pokemon-card-151 00005' },
    defaultVariant:  'holo',
    cardType:        'pokemon',
    painting:        { $kind: 'painting', id: 'charizard-ex-omex' },
    extraPrintField: 'kept',
    ...overrides,
  };
}

/** Minimal valid painting file with one card group and one print. */
function paintingFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:         'charizard-ex-omex',
    firstPrint: { $kind: 'card', set: 'japanese/pokemon-card-151', id: '006' },
    printCount: 1,
    cardCount:  1,
    cards:      [[
      { $kind: 'card', set: 'japanese/pokemon-card-151', id: '006' },
    ]],
    prints: {
      'japanese/pokemon-card-151': {
        '006': printFixture(),
      },
    },
    extraRootField: 'kept',
    ...overrides,
  };
}

describe('CardCorpus painting models', () => {
  test('parses first print, same-card subgroups and directed print links with unknown fields preserved', () => {
    const parsed = painting.parse(paintingFixture({
      printCount: 2,
      prints:     {
        'japanese/pokemon-card-151': {
          '006': printFixture({
            links: {
              counterparts: {
                english: {
                  $kind:      'card',
                  set:        'english/scarlet-violet-151',
                  id:         '006',
                  printCount: 3,
                  via:        'original',
                  extraLink:  'kept',
                },
              },
              reprintOf: {
                $kind:   'card',
                set:     'japanese/expansion-pack',
                id:      '006',
                differs: ['stamp'],
              },
              reprints: [{
                $kind:   'card',
                set:     'japanese/copy',
                id:      '006',
                differs: [],
              }],
              parallels: [{ $kind: 'card', set: 'japanese/pokemon-card-151', id: '007' }],
            },
          }),
        },
        'english/scarlet-violet-151': {
          '006': printFixture({
            set:      'english/scarlet-violet-151',
            id:       '006',
            language: 'en',
          }),
        },
      },
    }));

    expect(parsed.id).toBe('charizard-ex-omex');
    expect(parsed.firstPrint).toMatchObject({ set: 'japanese/pokemon-card-151', id: '006' });
    expect(parsed.cards).toHaveLength(1);
    expect(parsed.cards[0]?.map(card => `${card.set}/${card.id}`)).toEqual(['japanese/pokemon-card-151/006']);
    expect(parsed.extraRootField).toBe('kept');

    const japanesePrint = parsed.prints['japanese/pokemon-card-151']?.['006'];
    expect(japanesePrint?.extraPrintField).toBe('kept');
    expect(japanesePrint?.links?.counterparts?.english).toMatchObject({
      set:        'english/scarlet-violet-151',
      id:         '006',
      printCount: 3,
      via:        'original',
      extraLink:  'kept',
    });
    expect(japanesePrint?.links?.reprintOf?.differs).toEqual(['stamp']);
    expect(japanesePrint?.links?.reprints?.[0]?.differs).toEqual([]);
    expect(japanesePrint?.links?.parallels?.[0]?.id).toBe('007');
  });

  test('parses the painting index listing with unknown fields preserved', () => {
    const indexFixture = {
      paintingCount: 1,
      paintings:     [{
        $kind:      'painting',
        id:         'charizard-ex-omex',
        printCount: 2,
        extraEntry: 'kept',
      }],
      extraRootField: 'kept',
    };
    const parsed = paintings.parse(indexFixture);
    expect(parsed.paintingCount).toBe(1);
    expect(parsed.paintings[0]).toMatchObject({ id: 'charizard-ex-omex', printCount: 2, extraEntry: 'kept' });
    expect(parsed.extraRootField).toBe('kept');
    expect(paintings.safeParse({ ...indexFixture, paintingCount: 'one' }).success).toBe(false);
    expect(paintings.safeParse({
      ...indexFixture,
      paintings: [{ $kind: 'painting', id: 'single', printCount: 1 }],
    }).success).toBe(false);
  });

  test('rejects missing required fields and invalid link values', () => {
    expect(painting.safeParse({ ...paintingFixture(), firstPrint: undefined }).success).toBe(false);
    expect(painting.safeParse({ ...paintingFixture(), cards: [] }).success).toBe(false);
    expect(painting.safeParse({ ...paintingFixture(), prints: {} }).success).toBe(false);
    expect(painting.safeParse({
      ...paintingFixture(),
      prints: {
        'japanese/pokemon-card-151': {
          '006': printFixture({
            links: {
              counterparts: {
                english: { $kind: 'card', set: 'english/x', id: '006', printCount: 1, via: 'other' },
              },
            },
          }),
        },
      },
    }).success).toBe(false);
    expect(painting.safeParse({
      ...paintingFixture(),
      prints: {
        'japanese/pokemon-card-151': {
          '006': printFixture({ language: 'xx' }),
        },
      },
    }).success).toBe(false);
  });
});
