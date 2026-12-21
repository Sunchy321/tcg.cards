import { describe, expect, test } from 'bun:test';

import { computeProjection } from './project';

/** Builds one source piece card with explicit piece pointers and variants. */
function pieceCard(options: {
  setId:    string;
  cardId:   string;
  name:     string;
  format:   'legend' | 'v_union';
  position: number;
  pointers: Array<{ set: string, id: string }>;
  number:   string;
  variants: Array<Record<string, unknown>>;
}) {
  return {
    setId:       options.setId,
    cardId:      options.cardId,
    language:    'en',
    name:        options.name,
    englishName: options.name,
    cardType:    'pokemon',
    data:        {
      $kind:          'card',
      set:            options.setId,
      id:             options.cardId,
      name:           options.name,
      englishName:    options.name,
      cardType:       'pokemon',
      language:       'en',
      number:         { printed: options.number, short: options.cardId },
      released:       { date: '2024-01-01', sort: `2024-01-01.00 ${options.setId} ${options.cardId}` },
      defaultVariant: String(options.variants[0]!.id),
      pieces:         {
        format:   options.format,
        position: options.position,
        cards:    options.pointers.map(pointer => ({ $kind: 'card', set: pointer.set, id: pointer.id })),
      },
      variants: options.variants,
    },
  };
}

/** Computes a projection with empty relation sources unless overridden. */
function compute(overrides: Partial<Parameters<typeof computeProjection>[0]> = {}) {
  return computeProjection({
    cards:           [],
    texts:           [],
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
    ...overrides,
  });
}

describe('Pokémon piece grouping projection', () => {
  test('groups LEGEND halves by explicit relation and separates first edition from unlimited', () => {
    const pointers = [
      { set: 'japanese/reviving-legends', id: '063' },
      { set: 'japanese/reviving-legends', id: '064' },
    ];
    const variant = (edition: string, image: string) => ({
      id:       `${edition}-holo`,
      name:     edition === 'first_edition' ? '1st Edition' : 'Unlimited',
      role:     edition === 'first_edition' ? 'standard' : 'print_run',
      finish:   'holo',
      edition,
      ...(edition === 'first_edition' ? { editionMark: edition } : {}),
      printRun: edition,
      picture:  { front: { image } },
    });
    const computed = compute({
      cards: [
        pieceCard({
          setId:    pointers[0]!.set,
          cardId:   '063',
          name:     'Entei & Raikou LEGEND',
          format:   'legend',
          position: 1,
          pointers,
          number:   '063/080',
          variants: [
            variant('first_edition', '1'.repeat(32)),
            variant('unlimited', '2'.repeat(32)),
          ],
        }),
        pieceCard({
          setId:    pointers[1]!.set,
          cardId:   '064',
          name:     'Entei & Raikou LEGEND',
          format:   'legend',
          position: 2,
          pointers,
          number:   '064/080',
          variants: [
            variant('first_edition', '3'.repeat(32)),
            variant('unlimited', '4'.repeat(32)),
          ],
        }),
      ],
    });

    expect(computed.prints).toHaveLength(4);
    const firstEdition = computed.prints.filter(print => print.edition === 'first_edition');
    const unlimited = computed.prints.filter(print => print.edition === 'unlimited');
    expect(firstEdition.map(print => [print.number, print.piecePosition])).toEqual([
      ['063/080', 1],
      ['064/080', 2],
    ]);
    expect(unlimited.map(print => [print.number, print.piecePosition])).toEqual([
      ['063/080†', 1],
      ['064/080†', 2],
    ]);
    const firstGroup = firstEdition[0]!.pieceGroupId;
    const unlimitedGroup = unlimited[0]!.pieceGroupId;
    expect(firstGroup).not.toBeNull();
    expect(unlimitedGroup).not.toBeNull();
    expect(firstGroup).not.toBe(unlimitedGroup);
    expect(firstEdition.every(print => print.pieceGroupId === firstGroup && print.pieceFormat === 'legend')).toBe(true);
    expect(unlimited.every(print => print.pieceGroupId === unlimitedGroup && print.pieceFormat === 'legend')).toBe(true);
  });

  test('keeps per-piece stamps and finishes in one V-UNION group while excluding Jumbo prints', () => {
    const pointers = ['001', '002', '003', '004'].map(id => ({
      set: 'japanese/v-union-special-card-sets',
      id,
    }));
    const computed = compute({
      cards: [
        pieceCard({
          setId:    pointers[0]!.set,
          cardId:   '001',
          name:     'Greninja V-UNION',
          format:   'v_union',
          position: 1,
          pointers,
          number:   '001/013',
          variants: [
            {
              id:      'holo',
              name:    'Standard',
              role:    'standard',
              finish:  'holo',
              picture: { front: { image: '1'.repeat(32) } },
            },
            {
              id:       'jumbo',
              name:     'Jumbo',
              role:     'oversized',
              finish:   'holo',
              material: 'jumbo',
              picture:  { front: { image: '2'.repeat(32) } },
            },
          ],
        }),
        ...[2, 3, 4].map((position, index) => pieceCard({
          setId:    pointers[position - 1]!.set,
          cardId:   pointers[position - 1]!.id,
          name:     'Greninja V-UNION',
          format:   'v_union',
          position,
          pointers,
          number:   `00${position}/013`,
          variants: [{
            id:     'plain',
            name:   'Standard',
            role:   'standard',
            finish: 'plain',
            ...(position === 2
              ? { stamp: '25th_anniversary_stamp', picture: { front: { image: '3'.repeat(32) } } }
              : { picture: { front: { image: `${index + 4}`.repeat(32) } } }),
          }],
        })),
      ],
    });

    expect(computed.prints).toHaveLength(5);
    const normal = computed.prints.filter(print => print.material !== 'jumbo');
    expect(normal.map(print => print.piecePosition)).toEqual([1, 2, 3, 4]);
    const groupId = normal[0]!.pieceGroupId;
    expect(groupId).not.toBeNull();
    expect(normal.every(print => print.pieceGroupId === groupId && print.pieceFormat === 'v_union')).toBe(true);
    const jumbo = computed.prints.find(print => print.material === 'jumbo')!;
    expect(jumbo.pieceGroupId).toBeNull();
    expect(jumbo.pieceFormat).toBeNull();
    expect(jumbo.piecePosition).toBeNull();
  });

  test('keeps reprints in separate groups and preserves the shared group across stamp differences', () => {
    const original = ['99', '100'].map(id => ({ set: 'english/triumphant', id }));
    const reprint = ['99', '100'].map(id => ({ set: 'english/30th-celebration', id }));
    const cards = [
      pieceCard({
        setId:    'english/triumphant',
        cardId:   '99',
        name:     'Darkrai & Cresselia LEGEND',
        format:   'legend',
        position: 1,
        pointers: original,
        number:   '99/102',
        variants: [{
          id:      'holo',
          name:    'Standard',
          role:    'standard',
          finish:  'holo',
          picture: { front: { image: '1'.repeat(32) } },
        }],
      }),
      pieceCard({
        setId:    'english/triumphant',
        cardId:   '100',
        name:     'Darkrai & Cresselia LEGEND',
        format:   'legend',
        position: 2,
        pointers: original,
        number:   '100/102',
        variants: [{
          id:      'holo',
          name:    'Standard',
          role:    'standard',
          finish:  'holo',
          picture: { front: { image: '2'.repeat(32) } },
        }],
      }),
      pieceCard({
        setId:    'english/30th-celebration',
        cardId:   '99',
        name:     'Darkrai & Cresselia LEGEND',
        format:   'legend',
        position: 1,
        pointers: reprint,
        number:   '99/102',
        variants: [{
          id:      'holo-30th-anniversary-stamp',
          name:    '30th anniversary stamp',
          role:    'special',
          finish:  'holo',
          stamp:   '30th_anniversary_stamp',
          picture: { front: { image: '3'.repeat(32) } },
        }],
      }),
      pieceCard({
        setId:    'english/30th-celebration',
        cardId:   '100',
        name:     'Darkrai & Cresselia LEGEND',
        format:   'legend',
        position: 2,
        pointers: reprint,
        number:   '100/102',
        variants: [{
          id:      'holo',
          name:    'Standard',
          role:    'standard',
          finish:  'holo',
          picture: { front: { image: '4'.repeat(32) } },
        }],
      }),
    ];
    const computed = compute({
      cards,
      plays:       [{ playId: 'darkrai-cresselia-legend', name: 'Darkrai & Cresselia LEGEND' }],
      playMembers: cards.map(card => ({
        playId: 'darkrai-cresselia-legend',
        setId:  card.setId,
        cardId: card.cardId,
      })),
    });

    expect(computed.cards).toHaveLength(1);
    expect(computed.prints).toHaveLength(4);
    const originalPrints = computed.prints
      .filter(print => print.set === 'english/triumphant')
      .sort((left, right) => left.piecePosition! - right.piecePosition!);
    const reprintPrints = computed.prints
      .filter(print => print.set === 'english/30th-celebration')
      .sort((left, right) => left.piecePosition! - right.piecePosition!);
    const originalGroup = originalPrints[0]!.pieceGroupId;
    const reprintGroup = reprintPrints[0]!.pieceGroupId;
    expect(originalGroup).not.toBeNull();
    expect(reprintGroup).not.toBeNull();
    expect(originalGroup).not.toBe(reprintGroup);
    expect(originalPrints.map(print => [print.number, print.piecePosition])).toEqual([
      ['99/102', 1],
      ['100/102', 2],
    ]);
    expect(reprintPrints.map(print => [print.number, print.piecePosition])).toEqual([
      ['99/102', 1],
      ['100/102', 2],
    ]);
    expect(reprintPrints.every(print => print.pieceGroupId === reprintGroup)).toBe(true);
  });
});
