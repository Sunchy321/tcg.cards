import { describe, expect, test } from 'bun:test';

import { computeProjection } from './project';

/** Builds one source card fixture for card-image target golden tests. */
function card(options: { setId?: string, cardId?: string, language?: string, data?: Record<string, unknown> } = {}) {
  const setId = options.setId ?? 'english/base-set';
  const cardId = options.cardId ?? '025';
  const language = options.language ?? 'en';
  return {
    setId,
    cardId,
    language,
    name:        'Pikachu',
    englishName: 'Pikachu',
    cardType:    'pokemon',
    data:        {
      $kind:          'card',
      set:            setId,
      id:             cardId,
      name:           'Pikachu',
      englishName:    'Pikachu',
      cardType:       'pokemon',
      language,
      number:         { printed: '025/165', short: '025' },
      released:       { date: '2023-09-22', sort: '2023-09-22.00 english/base-set 025' },
      defaultVariant: 'non-holo',
      variants:       [{ id: 'non-holo', name: 'Standard', role: 'standard', finish: 'non_holo' }],
      ...options.data,
    },
  };
}

/** Builds one source text row fixture for card-image target golden tests. */
function text() {
  return {
    setId:  'english/base-set',
    cardId: '025',
    data:   {
      $kind: 'card',
      set:   'english/base-set',
      id:    '025',
      name:  'Pikachu',
      text:  {
        name:      'Pikachu',
        kind:      'pokemon',
        attacks:   [{ label: null, cost: ['Lightning'], name: 'Zap', damage: '10', text: null }],
        abilities: [],
      },
    },
  };
}

describe('Pokémon card image target projection', () => {
  test('materializes source picture ownership and maps default, finish and stamped print slots', () => {
    const imageA = 'a'.repeat(32);
    const imageB = 'b'.repeat(32);
    const imageC = 'c'.repeat(32);
    const computed = computeProjection({
      cards: [card({
        data: {
          defaultVariant: 'non-holo',
          variants:       [
            {
              id:      'non-holo',
              name:    'Standard',
              role:    'standard',
              finish:  'non_holo',
              picture: { front: { image: imageA } },
            },
            {
              id:      'reverse-holo',
              name:    'Reverse holo',
              role:    'parallel',
              finish:  'reverse_holo',
              picture: {
                front: {
                  image: imageA,
                  of:    { $kind: 'variant', set: 'english/base-set', card: '025', id: 'non-holo' },
                },
              },
            },
            {
              id:      'poke-ball',
              name:    'Poké Ball holo',
              role:    'parallel',
              finish:  'poke_ball',
              picture: { front: { image: imageB } },
            },
            {
              id:      'stamp',
              name:    'Event stamp',
              role:    'special',
              finish:  'non_holo',
              stamp:   'event_stamp',
              picture: { front: { image: imageC } },
            },
          ],
        },
      })],
      texts:           [text()],
      sets:            [],
      species:         [],
      families:        [],
      plays:           [],
      playMembers:     [],
      paintingMembers: [],
      counterparts:    [],
      moved:           [],
      mappings:        [],
      identities:      [],
    });

    expect(computed.prints.map(print => print.number)).toEqual(['025/165', '025/165†']);

    const variants = new Map(computed.cardImageSourceVariants.map(row => [row.variantId, row]));
    expect(variants.get('non-holo')).toMatchObject({
      pictureStatus:    'own',
      sourcePictureId:  imageA,
      isDefaultVariant: true,
      finish:           'non_holo',
    });
    expect(variants.get('reverse-holo')).toMatchObject({
      pictureStatus:   'borrowed',
      sourcePictureId: null,
      finish:          'reverse_holo',
    });
    expect(variants.get('poke-ball')).toMatchObject({
      pictureStatus:   'own',
      sourcePictureId: imageB,
      finish:          'poke_ball',
    });
    expect(variants.get('stamp')).toMatchObject({
      pictureStatus:    'own',
      sourcePictureId:  imageC,
      isDefaultVariant: false,
    });

    const targets = computed.cardImagePrintTargets;
    expect(targets).toEqual(expect.arrayContaining([
      expect.objectContaining({
        printNumber:     '025/165',
        slotKind:        'default',
        finish:          null,
        sourceVariantId: 'non-holo',
      }),
      expect.objectContaining({
        printNumber:     '025/165',
        slotKind:        'finish',
        finish:          'reverse_holo',
        sourceVariantId: 'reverse-holo',
      }),
      expect.objectContaining({
        printNumber:     '025/165',
        slotKind:        'finish',
        finish:          'poke_ball',
        sourceVariantId: 'poke-ball',
      }),
      expect.objectContaining({
        printNumber:     '025/165†',
        slotKind:        'default',
        finish:          null,
        sourceVariantId: 'stamp',
      }),
    ]));
    expect(targets).toHaveLength(4);
  });
});
