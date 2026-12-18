import { describe, expect, test } from 'bun:test';

import { computeProjection } from './project';

/** Minimal projection snapshot containing only set/species source rows. */
function computeCatalog(snapshot: {
  sets?: Array<{
    setId:       string;
    language:    string;
    name:        string;
    englishName: string;
    code:        string | null;
    data:        Record<string, unknown>;
  }>;
  species?: Array<{
    dex:        number;
    name:       string;
    generation: number;
    familyId:   string;
    data:       Record<string, unknown>;
  }>;
  families?: Array<{ familyId: string, data: Record<string, unknown> }>;
}) {
  return computeProjection({
    cards:           [],
    texts:           [],
    sets:            snapshot.sets ?? [],
    species:         snapshot.species ?? [],
    families:        snapshot.families ?? [],
    plays:           [],
    playMembers:     [],
    paintingMembers: [],
    counterparts:    [],
    moved:           [],
    mappings:        [],
    identities:      [],
  });
}

describe('Pokémon catalog projection helpers', () => {
  test('maps source sets to one Set per source id with expanded release dates', () => {
    const computed = computeCatalog({
      sets: [
        {
          setId:       'english/base-set',
          language:    'en',
          name:        'Base Set',
          englishName: 'Base Set',
          code:        'BS',
          data:        {
            type:         'expansion',
            code:         'BS',
            printedTotal: 102,
            released:     { date: '1999-01-09' },
          },
        },
        {
          setId:       'japanese/base-set',
          language:    'ja',
          name:        '基本セット',
          englishName: 'Base Set',
          code:        null,
          data:        {
            type:     'expansion',
            released: { date: '1999-01' },
          },
        },
        {
          setId:       'spanish/partial',
          language:    'es',
          name:        'Set Parcial',
          englishName: 'Partial Set',
          code:        null,
          data:        {
            type:     'promo',
            released: { date: '2000' },
          },
        },
      ],
    });

    expect(computed.sets).toEqual([
      {
        setId:       'english/base-set',
        code:        'BS',
        type:        'expansion',
        name:        'Base Set',
        printedSize: 102,
        releaseDate: '1999-01-09',
        langs:       ['en'],
        boosters:    null,
      },
      {
        setId:       'japanese/base-set',
        code:        null,
        type:        'expansion',
        name:        'Base Set',
        printedSize: null,
        releaseDate: '1999-01-01',
        langs:       ['ja'],
        boosters:    null,
      },
      {
        setId:       'spanish/partial',
        code:        null,
        type:        'promo',
        name:        'Partial Set',
        printedSize: null,
        releaseDate: '2000-01-01',
        langs:       ['es'],
        boosters:    null,
      },
    ]);
    expect(computed.setLocalizations).toEqual([
      { setId: 'english/base-set', lang: 'en', name: 'Base Set' },
      { setId: 'japanese/base-set', lang: 'ja', name: '基本セット' },
      { setId: 'spanish/partial', lang: 'es', name: 'Set Parcial' },
    ]);
    expect(computed.sourceSets).toBe(3);
  });

  test('maps species and forms using family fallback and localized names', () => {
    const computed = computeCatalog({
      species: [
        {
          dex:        52,
          name:       'Meowth',
          generation: 1,
          familyId:   'meowth',
          data:       {
            name:     'Meowth',
            category: 'Scratch Cat Pokémon',
            family:   { id: 'meowth' },
            types:    ['normal'],
            names:    {
              'en':      'Meowth',
              'ja':      'ニャース',
              'ja-Hrkt': 'ニャース',
              'zh-Hans': '喵喵',
              'zh-Hant': '喵喵',
              'xx':      'Ignored',
            },
            forms: [
              { id: '52', name: 'Meowth', generation: 1 },
              { id: '52:galar', name: 'Galarian Meowth' },
              { id: '52', name: 'Duplicate Meowth', generation: 1 },
              { id: '52:extra', name: 'Extra Meowth' },
            ],
          },
        },
      ],
      families: [
        {
          familyId: 'meowth',
          data:     {
            id:      'meowth',
            species: [
              {
                dex:   52,
                name:  'Meowth',
                forms: [
                  { id: '52', name: 'Meowth', generation: 1 },
                  {
                    id:         '52:galar',
                    name:       'Galarian Meowth',
                    category:   'regional',
                    generation: 8,
                  },
                  { id: '52:family-only', name: 'Family Form', generation: 2 },
                ],
              },
            ],
          },
        },
      ],
    });

    expect(computed.species).toEqual([
      {
        dex:        52,
        name:       'Meowth',
        generation: 1,
        category:   'Scratch Cat Pokémon',
        family:     'meowth',
        types:      ['normal'],
      },
    ]);
    expect(computed.speciesForms).toEqual([
      {
        dex:        52,
        id:         '52',
        name:       'Meowth',
        category:   null,
        generation: 1,
      },
      {
        dex:        52,
        id:         '52:extra',
        name:       'Extra Meowth',
        category:   null,
        generation: 1,
      },
      {
        dex:        52,
        id:         '52:family-only',
        name:       'Family Form',
        category:   null,
        generation: 2,
      },
      {
        dex:        52,
        id:         '52:galar',
        name:       'Galarian Meowth',
        category:   'regional',
        generation: 8,
      },
    ]);
    expect(computed.speciesLocalizations).toEqual([
      { dex: 52, locale: 'en', name: 'Meowth' },
      { dex: 52, locale: 'ja', name: 'ニャース' },
      { dex: 52, locale: 'zhs', name: '喵喵' },
      { dex: 52, locale: 'zht', name: '喵喵' },
    ]);
    expect(computed.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'duplicate_species_form', total: 1 }),
      expect.objectContaining({ type: 'unsupported_language', total: 1 }),
    ]));
  });
});
