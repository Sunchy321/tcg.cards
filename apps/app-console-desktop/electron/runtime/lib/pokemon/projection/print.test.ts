import { describe, expect, test } from 'bun:test';

import { computeProjection } from './project';

/** Builds one source card fixture for pure projection golden tests. */
function card(options: {
  setId?:       string;
  cardId?:      string;
  language?:    string;
  name?:        string;
  englishName?: string;
  cardType?:    string;
  date?:        string;
  data?:        Record<string, unknown>;
} = {}) {
  const setId = options.setId ?? 'english/base-set';
  const cardId = options.cardId ?? '025';
  const language = options.language ?? 'en';
  return {
    setId,
    cardId,
    language,
    name:        options.name ?? 'Pikachu',
    englishName: options.englishName ?? 'Pikachu',
    cardType:    options.cardType ?? 'pokemon',
    data:        {
      $kind:          'card',
      set:            setId,
      id:             cardId,
      name:           options.name ?? 'Pikachu',
      englishName:    options.englishName ?? 'Pikachu',
      cardType:       options.cardType ?? 'pokemon',
      language,
      released:       { date: options.date ?? '2023-09-22', sort: `${options.date ?? '2023-09-22'}.00 ${setId} ${cardId}` },
      defaultVariant: 'standard',
      variants:       [{ id: 'standard', name: 'Standard', role: 'standard', finish: 'non_holo' }],
      ...options.data,
    },
  };
}

/** Builds one source text row fixture for pure projection golden tests. */
function text(options: {
  setId?:  string;
  cardId?: string;
  name?:   string;
  text?:   Record<string, unknown>;
} = {}) {
  const setId = options.setId ?? 'english/base-set';
  const cardId = options.cardId ?? '025';
  const name = options.name ?? 'Pikachu';
  return {
    setId,
    cardId,
    data: {
      $kind: 'card',
      set:   setId,
      id:    cardId,
      name,
      text:  {
        name,
        kind:        'pokemon',
        subtype:     null,
        stage:       'Basic',
        evolvesFrom: null,
        hp:          60,
        types:       ['Lightning'],
        markers:     [],
        abilities:   [],
        attacks:     [{ label: null, cost: ['Lightning'], name: 'Zap', damage: '10', text: 'Zap text.' }],
        effect:      [],
        rules:       [],
        weakness:    [],
        resistance:  [],
        retreat:     1,
        flavor:      null,
        ...options.text,
      },
    },
  };
}

/** Computes a projection with empty optional relation sources unless overridden. */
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

describe('Pokémon print and localization golden projection', () => {
  test('normalizes both wording outputs without changing source, names, identity or costs', () => {
    const name = 'Lapras-GX';
    const row = text({
      name,
      text: {
        evolvesFrom: 'Mewtwo-EX',
        abilities:   [{ label: 'Ability', name: 'V-create', text: '宝可梦【ex】・【V】' }],
        attacks:     [{ cost: ['Water'], name: 'Ice Beam-GX', text: 'Attach {Water}{Lightning}.', damage: '100' }],
        rules:       [{ label: 'Pokémon-GX rule', text: 'Pokémon-GX and Pokémon-EX' }],
        effect:      ['[悪] Unown [M] Unown [V]', 'Pokémon VMAX, Pokémon VSTAR, TAG TEAM, Pikachu V-UNION', '{Rainbow}'],
        flavor:      '{Fire}',
      },
    });
    const original = structuredClone(row);
    const computed = compute({ cards: [card({ name, englishName: name })], texts: [row] });
    const expected = {
      name,
      evolvesFrom: 'Mewtwo-EX',
      abilities:   [{ name: 'V-create', text: '宝可梦[ex]・[V]' }],
      attacks:     [{ name: 'Ice Beam-[GX]', text: 'Attach {W}{L}.' }],
      rules:       [{ label: 'Pokémon-[GX] rule', text: 'Pokémon-[GX] and Pokémon-[EX]' }],
      effect:      ['{D} Unown [M] Unown [V]', 'Pokémon [VMAX], Pokémon [VSTAR], [TAG TEAM], Pikachu [V-UNION]', '{Rainbow}'],
    };
    expect(computed.localizations[0]).toMatchObject(expected);
    expect(computed.prints[0]!.printedText).toMatchObject({ ...expected, flavor: '{R}' });
    expect(computed.prints[0]!.printedText!.attacks[0]!.cost).toEqual(['Water']);
    expect(computed.cards[0]!.attacks[0]!.cost).toEqual(['Water']);
    expect(computed.warnings.find(group => group.type === 'unknown_text_symbol')?.total).toBe(1);
    expect(row).toEqual(original);
  });

  test('maps verified localized energy tokens in projected standard and printed wording', () => {
    const row = text({
      text: {
        abilities: [{
          label: 'Ability',
          name:  'Localized Energy',
          text:  'Attach {air}{bening}{Bertarung}{Listri}, für jedes {G-}-Pokémon und Pokémon Básicos {p}.',
        }],
      },
    });
    const computed = compute({ cards: [card()], texts: [row] });
    const expectedText = 'Attach {W}{C}{F}{L}, für jedes {G}-Pokémon und Pokémon Básicos {P}.';
    expect(computed.localizations[0]).toMatchObject({
      abilities: [{ name: 'Localized Energy', text: expectedText }],
    });
    expect(computed.prints[0]!.printedText).toMatchObject({
      abilities: [{ name: 'Localized Energy', text: expectedText }],
    });
    expect(computed.warnings.find(group => group.type === 'unknown_text_symbol')).toBeUndefined();
  });

  test('normalizes existing name symbols without inferring missing stars from the catalog', () => {
    for (const [source, name] of [
      ['ダークライ[prismstar]', 'ダークライ◇'],
      ['Unit Energy {Grass}{Fire}{Water}', 'Unit Energy {G}{R}{W}'],
      ['Espeon', 'Espeon'],
      ['Espeon ☆ δ', 'Espeon ☆ δ'],
    ] as const) {
      const row = text({ name: 'Espeon ☆', text: { name: source, evolvesFrom: '【火】', effect: ['[prismstar]'] } });
      const computed = compute({ cards: [card({ name: 'Espeon ☆' })], texts: [row] });
      const expected = { name, evolvesFrom: '{R}', effect: ['◇'] };
      expect(computed.localizations[0]).toMatchObject(expected);
      expect(computed.prints[0]!.printedText).toMatchObject(expected);
      expect(row.data.text.name).toBe(source);
    }
  });

  test('merges finish-only variants and splits stamps into a dagger-numbered print', () => {
    const imageA = 'a'.repeat(32);
    const imageB = 'b'.repeat(32);
    const imageC = 'c'.repeat(32);
    const computed = compute({
      cards: [card({
        data: {
          number: {
            printed: '025/165',
            short:   '025',
          },
          rarity:         'Common',
          regulationMark: 'G',
          artists:        [{ $kind: 'artist', id: 'artist-a', name: 'Artist A' }],
          species:        [{ $kind: 'species', id: 25, name: 'Pikachu', forms: [{ id: '25', name: 'Pikachu' }] }],
          painting:       { $kind: 'painting', id: 'pikachu-painting' },
          released:       { date: '2023-09-22', sort: '2023-09-22.00 english/base-set 025' },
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
              id:                  'reverse-holo',
              name:                'Reverse holo',
              role:                'parallel',
              finish:              'reverse_holo',
              differsFromStandard: { finish: 'reverse_holo' },
              picture:             {
                front: {
                  image: imageA,
                  of:    { $kind: 'variant', set: 'english/base-set', card: '025', id: 'non-holo' },
                },
              },
            },
            {
              id:                  'cosmos',
              name:                'Reverse cosmos holo',
              role:                'special',
              finish:              'reverse_cosmos_holo',
              differsFromStandard: { finish: 'reverse_cosmos_holo' },
              picture:             { front: { image: imageB } },
            },
            {
              id:                  'stamp',
              name:                'Event stamp',
              role:                'special',
              finish:              'non_holo',
              stamp:               'event_stamp',
              differsFromStandard: { stamp: 'event_stamp' },
              picture:             { front: { image: imageC } },
            },
          ],
        },
      })],
      texts: [text()],
    });

    expect(computed.cards).toHaveLength(1);
    expect(computed.prints).toHaveLength(2);
    const [base, stamp] = computed.prints;
    expect(base).toMatchObject({
      set:            'english/base-set',
      number:         '025/165',
      lang:           'en',
      releaseDate:    '2023-09-22',
      rarity:         'Common',
      regulationMark: 'G',
      stamp:          null,
      artists:        ['Artist A'],
      illustrationId: 'pikachu-painting',
      species:        [{ id: 25, forms: ['25'] }],
      finishes:       ['non_holo', 'reverse_holo', 'reverse_cosmos_holo'],
      image:          imageA,
      finishImages:   { reverse_cosmos_holo: imageB },
      counterparts:   [],
    });
    expect(base!.printedText).toMatchObject({
      name:    'Pikachu',
      hp:      60,
      attacks: [{ cost: ['Lightning'], name: 'Zap', damage: '10', text: 'Zap text.' }],
    });
    expect(stamp).toMatchObject({
      set:          'english/base-set',
      number:       '025/165†',
      stamp:        'event_stamp',
      finishes:     ['non_holo'],
      image:        imageC,
      finishImages: {},
    });
    expect(stamp!.printedText).toEqual(base!.printedText);
  });

  test('splits edition, edition mark, print run and error variants into separate prints', () => {
    const cards = [{
      ...card({
        cardId:      '002',
        name:        'Blastoise',
        englishName: 'Blastoise',
      }),
      data: {
        $kind:          'card',
        set:            'english/base-set',
        id:             '002',
        name:           'Blastoise',
        englishName:    'Blastoise',
        cardType:       'pokemon',
        language:       'en',
        number:         { printed: '2/102', short: '2' },
        released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 002' },
        defaultVariant: 'unlimited',
        variants:       [
          {
            id:       'unlimited',
            name:     'Unlimited',
            role:     'standard',
            finish:   'holo',
            edition:  'unlimited',
            printRun: 'unlimited',
            picture:  { front: { image: '1'.repeat(32) } },
          },
          {
            id:          'first-edition',
            name:        '1st Edition',
            role:        'print_run',
            finish:      'holo',
            edition:     'first_edition',
            editionMark: 'first_edition',
            printRun:    'first_edition',
            picture:     { front: { image: '2'.repeat(32) } },
          },
          {
            id:       'shadowless',
            name:     'Shadowless',
            role:     'print_run',
            finish:   'holo',
            edition:  'shadowless',
            printRun: 'shadowless',
            picture:  { front: { image: '3'.repeat(32) } },
          },
          {
            id:         'stage-error',
            name:       'Missing Stage',
            role:       'error',
            finish:     'holo',
            edition:    'unlimited',
            errorState: 'stage_error',
            printRun:   'unlimited',
            picture:    { front: { image: '4'.repeat(32) } },
          },
        ],
      },
    }];
    const first = compute({ cards });
    const second = compute({ cards });
    expect(first.prints).toHaveLength(4);
    expect(first.prints.map(row => row.number)).toEqual([
      '2/102',
      '2/102†',
      '2/102††',
      '2/102†††',
    ]);
    expect(first.prints.map(row => row.edition)).toEqual([
      'unlimited',
      'first_edition',
      'shadowless',
      'unlimited',
    ]);
    expect(first.prints.find(row => row.number === '2/102†')).toMatchObject({
      edition:     'first_edition',
      editionMark: 'first_edition',
      printRun:    'first_edition',
    });
    expect(first.prints.find(row => row.errorState === 'stage_error')).toMatchObject({
      edition:    'unlimited',
      printRun:   'unlimited',
      errorState: 'stage_error',
    });
    expect(second.prints).toEqual(first.prints);
  });

  test('merges standard rules with Japanese priority, fills missing fields and records normalized conflicts', () => {
    const computed = compute({
      cards: [
        card({
          cardId: '025',
          date:   '2023-09-22',
        }),
        card({
          setId:    'japanese/base-set',
          cardId:   '006',
          language: 'ja',
          name:     'ピカチュウ',
          date:     '2023-09-22',
        }),
      ],
      texts: [
        text({
          cardId: '025',
          name:   'Pikachu',
          text:   {
            hp:         70,
            types:      ['Lightning'],
            stage:      'Basic',
            attacks:    [{ label: null, cost: ['Lightning'], name: 'Zap', damage: '10x', text: 'English zap.' }],
            abilities:  [{ label: 'Ability', name: 'Static', text: 'English static.' }],
            weakness:   [{ type: 'Fighting', value: 'x2' }],
            resistance: [],
            retreat:    1,
          },
        }),
        text({
          setId:  'japanese/base-set',
          cardId: '006',
          name:   'ピカチュウ',
          text:   {
            hp:         60,
            types:      ['Lightning'],
            stage:      'Basic',
            attacks:    [{ label: null, cost: ['Lightning'], name: 'でんきショック', damage: '10×', text: 'Japanese zap.' }],
            abilities:  [],
            weakness:   [{ type: 'Fighting', value: '×2' }],
            resistance: [],
            retreat:    null,
          },
        }),
      ],
      plays: [{
        playId: 'pikachu-1234',
        name:   'Pikachu',
      }],
      playMembers: [
        { playId: 'pikachu-1234', setId: 'english/base-set', cardId: '025' },
        { playId: 'pikachu-1234', setId: 'japanese/base-set', cardId: '006' },
      ],
    });

    expect(computed.cards).toHaveLength(1);
    expect(computed.cards[0]).toMatchObject({
      hp:        60,
      retreat:   1,
      types:     ['Lightning'],
      attacks:   [{ label: null, cost: ['Lightning'], damage: '10×' }],
      abilities: [{ label: 'Ability' }],
      weakness:  [{ type: 'Fighting', value: '×2' }],
    });
    expect(computed.ruleConflicts).toHaveLength(1);
    expect(computed.ruleConflicts[0]).toMatchObject({
      cardId:       computed.cards[0]!.cardId,
      field:        'hp',
      chosenValue:  60,
      chosenSource: {
        setId:    'japanese/base-set',
        cardId:   '006',
        language: 'ja',
      },
      conflictingValues: [{
        source: {
          setId:    'english/base-set',
          cardId:   '025',
          language: 'en',
        },
        value: 70,
      }],
    });
    expect(computed.conflictGroups).toEqual([{
      field:   'hp',
      total:   1,
      samples: [{
        cardId:  computed.cards[0]!.cardId,
        message: '已采用日文卡文，与其他来源卡文不一致。',
      }],
    }]);

    expect(computed.localizations.find(row => row.cardId === computed.cards[0]!.cardId && row.locale === 'ja'))
      .toMatchObject({
        name:    'ピカチュウ',
        attacks: [{ name: 'でんきショック', text: 'Japanese zap.' }],
      });
    expect(computed.prints).toHaveLength(2);
    expect(computed.prints.find(row => row.lang === 'en')?.printedText).toMatchObject({
      hp:      70,
      attacks: [{ damage: '10x', name: 'Zap' }],
    });
    expect(computed.prints.find(row => row.lang === 'ja')?.printedText).toMatchObject({
      hp:      60,
      attacks: [{ damage: '10×', name: 'でんきショック' }],
    });
  });

  test('fills blank weakness multipliers with x2 for standard rules while preserving printed text', () => {
    const computed = compute({
      cards: [card({ cardId: '025', name: 'Pikachu', englishName: 'Pikachu' })],
      texts: [text({
        cardId: '025',
        name:   'Pikachu',
        text:   {
          weakness: [{ type: 'Fighting', value: '' }],
        },
      })],
    });
    expect(computed.cards).toHaveLength(1);
    expect(computed.cards[0]).toMatchObject({
      weakness: [{ type: 'Fighting', value: '×2' }],
    });
    expect(computed.prints).toHaveLength(1);
    expect(computed.prints[0]!.printedText!.weakness).toEqual([
      { type: 'Fighting', value: '' },
    ]);
  });

  test('merges a blank weakness with another language x2 without a conflict', () => {
    const computed = compute({
      cards: [
        card({ cardId: '025', date: '2024-01-01', language: 'en' }),
        card({
          setId:    'japanese/base-set',
          cardId:   '006',
          language: 'ja',
          name:     'ピカチュウ',
          date:     '2024-01-01',
        }),
      ],
      texts: [
        text({
          cardId: '025',
          text:   { weakness: [{ type: 'Fighting', value: '×2' }] },
        }),
        text({
          setId:  'japanese/base-set',
          cardId: '006',
          name:   'ピカチュウ',
          text:   { weakness: [{ type: 'Fighting', value: '' }] },
        }),
      ],
      plays: [{
        playId: 'pikachu-1234',
        name:   'Pikachu',
      }],
      playMembers: [
        { playId: 'pikachu-1234', setId: 'english/base-set', cardId: '025' },
        { playId: 'pikachu-1234', setId: 'japanese/base-set', cardId: '006' },
      ],
    });
    expect(computed.cards).toHaveLength(1);
    expect(computed.cards[0]!.weakness).toEqual([{ type: 'Fighting', value: '×2' }]);
    expect(computed.ruleConflicts).toEqual([]);
    expect(computed.prints.find(row => row.lang === 'ja')?.printedText?.weakness).toEqual([
      { type: 'Fighting', value: '' },
    ]);
  });

  test('projects missing text with empty fields and retains counterpart and species references', () => {
    const computed = compute({
      cards: [
        card({
          cardId: '025',
          name:   'Pikachu',
          data:   {
            number:         { printed: '025/165', short: '025' },
            species:        [{ $kind: 'species', id: 25, name: 'Pikachu', forms: [{ id: '25', name: 'Pikachu' }] }],
            defaultVariant: 'plain',
            variants:       [{ id: 'plain', name: 'Standard', role: 'standard', finish: 'non_holo' }],
          },
        }),
        card({
          setId:    'japanese/base-set',
          cardId:   '006',
          language: 'ja',
          name:     'ピカチュウ',
          data:     {
            number:         { printed: '006/165', short: '006' },
            defaultVariant: 'plain',
            variants:       [{ id: 'plain', name: 'Standard', role: 'standard' }],
          },
        }),
      ],
      counterparts: [
        {
          setId:        'english/base-set',
          cardId:       '025',
          targetSetId:  'japanese/base-set',
          targetCardId: '006',
        },
        {
          setId:        'japanese/base-set',
          cardId:       '006',
          targetSetId:  'english/base-set',
          targetCardId: '025',
        },
      ],
    });

    expect(computed.cards).toHaveLength(1);
    const cardId = computed.cards[0]!.cardId;
    expect(computed.localizations).toHaveLength(2);
    expect(computed.localizations.find(row => row.locale === 'en')).toMatchObject({
      cardId,
      name:      'Pikachu',
      abilities: [],
      attacks:   [],
      effect:    [],
      rules:     [],
    });
    expect(computed.localizations.find(row => row.locale === 'ja')).toMatchObject({
      cardId,
      name: 'ピカチュウ',
    });

    expect(computed.prints).toHaveLength(2);
    const enPrint = computed.prints.find(row => row.lang === 'en')!;
    const jaPrint = computed.prints.find(row => row.lang === 'ja')!;
    expect(enPrint).toMatchObject({
      cardId,
      number:       '025/165',
      species:      [{ id: 25, forms: ['25'] }],
      finishes:     ['non_holo'],
      counterparts: [{ set: 'japanese/base-set', number: '006/165', lang: 'ja' }],
    });
    expect(enPrint.printedText).toMatchObject({
      name:        'Pikachu',
      kind:        'pokemon',
      subtype:     null,
      markers:     [],
      stage:       null,
      level:       null,
      hp:          null,
      types:       [],
      abilities:   [],
      attacks:     [],
      weakness:    [],
      resistance:  [],
      retreat:     null,
      evolvesFrom: null,
      effect:      [],
      rules:       [],
      flavor:      null,
    });
    expect(jaPrint).toMatchObject({
      cardId,
      number:       '006/165',
      finishes:     ['unknown'],
      counterparts: [{ set: 'english/base-set', number: '025/165', lang: 'en' }],
    });
    expect(jaPrint.printedText?.name).toBe('ピカチュウ');
  });
});
