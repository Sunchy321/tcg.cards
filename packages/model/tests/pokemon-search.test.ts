import { describe, expect, test } from 'bun:test';

import {
  cardLocalization,
  card,
} from '../src/pokemon/schema/card';
import {
  normalizePokemonModifierValue,
  parsePokemonModifierQuery,
} from '../src/pokemon/search/modifier';
import {
  normalizePokemonPieceFormat,
  parsePokemonReleaseDate,
  parsePokemonSpeciesDex,
} from '../src/pokemon/search/printing';
import { print } from '../src/pokemon/schema/print';
import {
  essentialCardSearchItem,
  essentialSearchResult,
  cardSearchItem,
  pokemonSearchInput,
  searchPrintSummary,
} from '../src/pokemon/schema/search';
import {
  pokemonAmbitDecision,
  pokemonAmbitDecisionDraft,
} from '../src/pokemon/projection';
import {
  LOCAL_SEARCH_SCHEMA_VERSIONS,
  searchPublicationManifest,
} from '../src/search/publication';

const emptyImages = {
  defaultKey:        null,
  finishKeys:        {},
  defaultDimensions: null,
  finishDimensions:  {},
};

const emptySearchImage = {
  key:    null,
  width:  null,
  height: null,
};

const rules = {
  kind:       'pokemon' as const,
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

const printSummary = {
  set:            'sample',
  setCode:        null,
  setName:        'Sample Set',
  number:         '001',
  lang:           'en' as const,
  rarity:         null,
  regulationMark: null,
  stamp:          null,
  edition:        null,
  releaseDate:    null,
  pieceFormat:    null,
  image:          emptySearchImage,
};

const searchBase = {
  cardId:   'pikachu--abcd',
  ambit:    'primary' as const,
  locale:   'en' as const,
  name:     'Pikachu',
  rubyName: null,
  kind:     rules.kind,
  subtype:  rules.subtype,
  markers:  rules.markers,
  stage:    rules.stage,
  level:    rules.level,
  hp:       rules.hp,
  types:    rules.types,
  retreat:  rules.retreat,
  print:    printSummary,
};

describe('Pokémon search model', () => {
  test('compact and complete search rows parse representative cards', () => {
    const essential = essentialCardSearchItem.parse(searchBase);
    expect(essential.print.image.key).toBeNull();

    const fullPrint = print.parse({
      cardId:         searchBase.cardId,
      set:            'sample',
      number:         '001',
      lang:           'en',
      releaseDate:    null,
      rarity:         null,
      regulationMark: null,
      stamp:          null,
      edition:        null,
      artists:        [],
      illustrationId: null,
      printedText:    null,
      species:        [],
      counterparts:   [],
      finishes:       [],
      image:          null,
      finishImages:   {},
      imageResources: emptyImages,
      pieceGroupId:   null,
      pieceFormat:    null,
      piecePosition:  null,
    });
    const full = cardSearchItem.parse({
      ...searchBase,
      card:         card.parse({ cardId: searchBase.cardId, ambit: 'primary', ...rules }),
      localization: cardLocalization.parse({ ...wording, cardId: searchBase.cardId, locale: 'en' }),
      print:        fullPrint,
    });
    expect(full.card.cardId).toBe('pikachu--abcd');
    expect(full.localization?.name).toBe('Pikachu');

    const result = essentialSearchResult.parse({
      result: {
        result:    [essential],
        total:     1,
        totalPage: 1,
        page:      1,
        elapsed:   3,
        ambit:     'primary',
      },
    });
    expect(result.result?.result).toHaveLength(1);
  });

  test('search input applies the Pokémon language and ordering defaults', () => {
    const parsed = pokemonSearchInput.parse({ q: 'pikachu' });
    expect(parsed.lang).toBe('en');
    expect(parsed.orderBy).toBe('name+');
    expect(parsed.page).toBe(1);
  });

  test('normalizes stored and queried weakness and resistance forms', () => {
    expect(normalizePokemonModifierValue('x2', 'weakness')).toEqual({
      dimension: '×',
      amount:    2,
      text:      '×2',
    });
    expect(normalizePokemonModifierValue('×2\n×2', 'weakness')).toEqual({
      dimension: '×',
      amount:    2,
      text:      '×2',
    });
    expect(normalizePokemonModifierValue('＋10', 'weakness')).toEqual({
      dimension: '+',
      amount:    10,
      text:      '+10',
    });
    expect(normalizePokemonModifierValue('20.0', 'weakness')).toEqual({
      dimension: '+',
      amount:    20,
      text:      '+20',
    });
    expect(normalizePokemonModifierValue('20.0', 'resistance')).toEqual({
      dimension: '-',
      amount:    20,
      text:      '-20',
    });
    expect(normalizePokemonModifierValue('－30', 'resistance')).toEqual({
      dimension: '-',
      amount:    30,
      text:      '-30',
    });
    expect(normalizePokemonModifierValue('', 'weakness')).toEqual({
      dimension: '×',
      amount:    2,
      text:      '×2',
    });
    expect(normalizePokemonModifierValue('', 'resistance')).toBeNull();

    expect(parsePokemonModifierQuery('Rx2', 'weakness')).toEqual({
      ok:    true,
      query: {
        kind:  'terms',
        terms: [{ type: 'fire', value: { dimension: '×', amount: 2, text: '×2' } }],
        union: false,
      },
    });
    expect(parsePokemonModifierQuery('?×2', 'weakness')).toEqual({
      ok:    true,
      query: {
        kind:  'terms',
        terms: [{ type: null, value: { dimension: '×', amount: 2, text: '×2' } }],
        union: false,
      },
    });
    expect(parsePokemonModifierQuery('F-30,P', 'resistance')).toEqual({
      ok:    true,
      query: {
        kind:  'terms',
        terms: [
          { type: 'fighting', value: { dimension: '-', amount: 30, text: '-30' } },
          { type: 'psychic', value: null },
        ],
        union: false,
      },
    });
    expect(parsePokemonModifierQuery('2', 'resistance')).toEqual({
      ok:    true,
      query: { kind: 'count', count: 2 },
    });
    expect(parsePokemonModifierQuery('F30', 'resistance')).toEqual({
      ok:    false,
      error: 'invalid-query',
    });
  });

  test('parses partial and complete release dates into range bounds', () => {
    expect(parsePokemonReleaseDate('2024')).toEqual({
      start:        '2024-01-01',
      endExclusive: '2025-01-01',
      precision:    'year',
    });
    expect(parsePokemonReleaseDate('2024-12')).toEqual({
      start:        '2024-12-01',
      endExclusive: '2025-01-01',
      precision:    'month',
    });
    expect(parsePokemonReleaseDate('2024-02-29')).toEqual({
      start:        '2024-02-29',
      endExclusive: '2024-03-01',
      precision:    'day',
    });
    expect(parsePokemonReleaseDate('2023-12-31')).toEqual({
      start:        '2023-12-31',
      endExclusive: '2024-01-01',
      precision:    'day',
    });

    for (const invalid of ['', '202', '2024-13', '2024-02-30', '2023-02-29', '2024-1-01', '2024-01-01x']) {
      expect(parsePokemonReleaseDate(invalid), invalid).toBeNull();
    }
  });

  test('normalizes piece formats and species dex values', () => {
    expect(normalizePokemonPieceFormat('legend')).toBe('legend');
    expect(normalizePokemonPieceFormat('V-UNION')).toBe('v_union');
    expect(normalizePokemonPieceFormat('v_union')).toBe('v_union');
    expect(normalizePokemonPieceFormat('v union')).toBe('v_union');
    expect(normalizePokemonPieceFormat('unknown')).toBeNull();

    expect(parsePokemonSpeciesDex('25')).toBe(25);
    expect(parsePokemonSpeciesDex('025')).toBe(25);
    expect(parsePokemonSpeciesDex('0')).toBeNull();
    expect(parsePokemonSpeciesDex('pikachu')).toBeNull();
    expect(parsePokemonSpeciesDex('25a')).toBeNull();
  });

  test('print summary requires compact display image shape', () => {
    expect(searchPrintSummary.safeParse(printSummary).success).toBeTrue();
    expect(searchPrintSummary.safeParse({ ...printSummary, image: undefined }).success).toBeFalse();
    expect(searchPrintSummary.safeParse({
      ...printSummary,
      image: { key: 'aa/' + 'a'.repeat(64) + '.avif', width: 745, height: 1040 },
    }).success).toBeTrue();
  });

  test('ambit decisions target either one card or source keys', () => {
    expect(pokemonAmbitDecisionDraft.parse({
      cardId:     'pikachu--abcd',
      sourceKeys: null,
      value:      'full',
      note:       'trophy card',
    }).value).toBe('full');
    expect(pokemonAmbitDecisionDraft.parse({
      cardId:     null,
      sourceKeys: [{ setId: 'english/sample', cardId: '001' }],
      value:      'primary',
      note:       null,
    }).sourceKeys).toHaveLength(1);
    expect(pokemonAmbitDecisionDraft.safeParse({
      cardId:     'pikachu--abcd',
      sourceKeys: [{ setId: 'english/sample', cardId: '001' }],
      value:      'full',
      note:       null,
    }).success).toBeFalse();
    expect(pokemonAmbitDecisionDraft.safeParse({
      cardId:     null,
      sourceKeys: null,
      value:      'full',
      note:       null,
    }).success).toBeFalse();

    expect(pokemonAmbitDecision.parse({
      id:         '00000000-0000-0000-0000-000000000000',
      cardId:     'pikachu--abcd',
      sourceKeys: null,
      value:      'full',
      note:       null,
      enabled:    true,
      createdAt:  '2026-12-22T00:00:00.000Z',
      updatedAt:  '2026-12-22T00:00:00.000Z',
    }).enabled).toBeTrue();
  });

  test('search publication manifest accepts a Pokémon release', () => {
    expect(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon).toBe(1);
    const hash = 'a'.repeat(64);
    const manifest = searchPublicationManifest.parse({
      manifestVersion: 1,
      game:            'pokemon',
      dataVersion:     '2026-12-22',
      schemaVersion:   1,
      releaseHash:     hash,
      pgFingerprint:   hash,
      generatedAt:     '2026-12-22T00:00:00.000Z',
      packages:        [{
        role:   'base',
        key:    `/search/pokemon/objects/${hash}.sqlite`,
        sha256: hash,
        bytes:  1,
      }],
    });
    expect(manifest.game).toBe('pokemon');
  });
});
