import { describe, expect, test } from 'bun:test';

import {
  allocateNewCardIds,
  allocatePokemonCardId,
  buildPokemonHashInput,
  compareRepresentativeOrder,
  encodePokemonHashInput,
  languagePriority,
  normalizeMoveName,
  ProjectionIdentityError,
  releaseDateLowerBound,
  releaseDateUpperBound,
  shortHash,
  slugifyPokemonName,
} from './identity';

/** Minimal source text fixture used by encoding tests. */
function sampleText() {
  return {
    hp:         60,
    types:      ['Water'],
    stage:      'Basic Pokémon',
    retreat:    1,
    attacks:    [{ cost: ['Water'], name: 'Water Gun', damage: '10' }],
    abilities:  [{ name: 'Torrent' }],
    weakness:   [{ type: 'Lightning', value: '×2' }],
    resistance: [],
  };
}

describe('Pokémon projection identity helpers', () => {
  test('encodes the fixed 11-item compact JSON hash input', () => {
    const input = buildPokemonHashInput(sampleText());
    expect(encodePokemonHashInput(input)).toBe(
      '[60,["Water"],"Basic Pokémon",1,[[["Water"],"10"]],1,[["Lightning","×2"]],[],["water gun"],["torrent"],null]',
    );
    expect(input).toHaveLength(11);
  });

  test('preserves missing, null, empty list and explicit empty string semantics', () => {
    expect(encodePokemonHashInput(buildPokemonHashInput(null))).toBe(
      '[null,[],null,null,[],0,[],[],[],[],null]',
    );
    expect(encodePokemonHashInput(buildPokemonHashInput({
      hp:         null,
      types:      null,
      stage:      '',
      retreat:    null,
      attacks:    [{ name: '', cost: null, damage: '' }],
      abilities:  null,
      weakness:   null,
      resistance: null,
    }))).toBe(
      '[null,[],"",null,[[[],""]],0,[],[],[""],[],null]',
    );
  });

  test('treats unprinted weakness multipliers as x2 without changing explicit values', () => {
    const blank = buildPokemonHashInput({
      weakness: [{ type: 'Fighting', value: '' }],
    });
    const missing = buildPokemonHashInput({
      weakness: [{ type: 'Fighting' }],
    });
    const explicit = buildPokemonHashInput({
      weakness: [{ type: 'Fighting', value: '×2' }],
    });
    expect(blank[6]).toEqual([['Fighting', '×2']]);
    expect(missing[6]).toEqual([['Fighting', '×2']]);
    expect(encodePokemonHashInput(blank)).toBe(encodePokemonHashInput(explicit));
    expect(buildPokemonHashInput({
      weakness: [{ type: 'Fighting', value: '+20' }],
    })[6]).toEqual([['Fighting', '+20']]);
  });

  test('sorts list fields while preserving attack order', () => {
    const input = buildPokemonHashInput({
      types:   ['Water', 'Fire'],
      attacks: [
        { cost: ['Water', 'Colorless'], damage: '20', name: 'Zeta' },
        { cost: ['Colorless'], damage: null, name: 'Alpha' },
      ],
      weakness:   [{ type: 'Grass', value: '+10' }, { type: 'Fighting', value: '×2' }],
      resistance: [{ type: 'Psychic', value: '-30' }],
    });
    expect(input[1]).toEqual(['Fire', 'Water']);
    expect(input[4]).toEqual([
      [['Colorless', 'Water'], '20'],
      [['Colorless'], null],
    ]);
    expect(input[6]).toEqual([['Fighting', '×2'], ['Grass', '+10']]);
    expect(input[8]).toEqual(['zeta', 'alpha']);
  });

  test('applies Q116 normalization only to move and ability names', () => {
    expect(normalizeMoveName('  ＷＡＴＥＲ—Gun   ‘Special’  ')).toBe('water-gun \'special\'');
    expect(normalizeMoveName(null)).toBeNull();
    expect(normalizeMoveName('')).toBe('');
    const input = buildPokemonHashInput({
      stage:    'Basic Pokémon',
      attacks:  [{ cost: ['Colorless'], damage: '30×', name: '  ＷＡＴＥＲ—Gun  ' }],
      weakness: [{ type: 'Fighting', value: '-20.0' }],
    }, '  Delta  ');
    expect(input[2]).toBe('Basic Pokémon');
    expect(input[4]).toEqual([[['Colorless'], '30×']]);
    expect(input[6]).toEqual([['Fighting', '-20.0']]);
    expect(input[8]).toEqual(['water-gun']);
    expect(input[10]).toBe('delta');
  });

  test('builds Pokémon slugs with symbol mapping and diacritic folding', () => {
    expect(slugifyPokemonName('Nidoran♀')).toBe('nidoran-female');
    expect(slugifyPokemonName('Nidoran♂')).toBe('nidoran-male');
    expect(slugifyPokemonName('Pokémon')).toBe('pokemon');
    expect(slugifyPokemonName('Farfetch\'d')).toBe('farfetchd');
    expect(slugifyPokemonName('Charizard-EX')).toBe('charizard-ex');
    expect(slugifyPokemonName('Charizard ex')).toBe('charizard-ex');
    expect(slugifyPokemonName('Mr. Mime')).toBe('mr-mime');
    expect(slugifyPokemonName('Pokémon ☆ δ ◇ α β γ')).toBe('pokemon-star-delta-prism-alpha-beta-gamma');
  });

  test('orders representative versions by date upper bound, language and source key', () => {
    expect(releaseDateUpperBound('2003')).toBe('2003-12-31');
    expect(releaseDateUpperBound('2004-02')).toBe('2004-02-31');
    expect(releaseDateUpperBound(undefined)).toBe('9999');
    expect(releaseDateLowerBound('2003')).toBe('2003-01-01');
    expect(releaseDateLowerBound('2004-02')).toBe('2004-02-01');
    expect(releaseDateLowerBound('2004-02-03')).toBe('2004-02-03');
    expect(releaseDateLowerBound(undefined)).toBeNull();
    expect(languagePriority('ja')).toBe(0);
    expect(languagePriority('en')).toBe(1);
    expect(languagePriority('fr')).toBe(2);

    const records = [
      { source: { setId: 'english/base-set', cardId: '007' }, releaseDate: '1999-01-09', language: 'en' },
      { source: { setId: 'japanese/base-set', cardId: '006' }, releaseDate: '1999-01', language: 'ja' },
      { source: { setId: 'english/base-set', cardId: '012' }, releaseDate: '1999-01', language: 'en' },
      { source: { setId: 'french/base-set', cardId: '007' }, releaseDate: '1999-01', language: 'fr' },
    ];
    const ordered = [...records].sort(compareRepresentativeOrder);
    expect(ordered.map(record => `${record.source.setId}/${record.source.cardId}`)).toEqual([
      'english/base-set/007',
      'japanese/base-set/006',
      'english/base-set/012',
      'french/base-set/007',
    ]);
  });

  test('computes deterministic short hashes and deterministic collision retries', () => {
    const input = encodePokemonHashInput(buildPokemonHashInput(sampleText()));
    const base = shortHash(input);
    expect(base).toMatch(/^[0-9a-f]{4}$/);
    expect(shortHash(input)).toBe(base);

    const occupied = new Set([`squirtle--${base}`]);
    const first = allocatePokemonCardId('squirtle', input, occupied);
    expect(first.cardId).toBe(`squirtle--${shortHash(`${input}#1`)}`);
    expect(first.retry).toBe(1);
    occupied.add(first.cardId);
    const second = allocatePokemonCardId('squirtle', input, occupied);
    expect(second.cardId).toBe(`squirtle--${shortHash(`${input}#2`)}`);
    expect(second.retry).toBe(2);
  });

  test('allocates new candidates in deterministic order while keeping existing ids', () => {
    const shared = encodePokemonHashInput(buildPokemonHashInput(sampleText()));
    const candidates = [
      {
        key:          'later',
        slug:         'squirtle',
        kind:         'pokemon' as const,
        hashInput:    shared,
        minSourceKey: { setId: 'english/base-set', cardId: '002' },
      },
      {
        key:          'earlier',
        slug:         'squirtle',
        kind:         'pokemon' as const,
        hashInput:    shared,
        minSourceKey: { setId: 'english/base-set', cardId: '001' },
      },
    ];
    const existing = `squirtle--${shortHash(shared)}`;
    const allocated = allocateNewCardIds(candidates, [existing]);
    expect(allocated.get('earlier')?.cardId).toBe(`squirtle--${shortHash(`${shared}#1`)}`);
    expect(allocated.get('later')?.cardId).toBe(`squirtle--${shortHash(`${shared}#2`)}`);
  });

  test('blocks missing trainer/energy duplicates for manual disambiguation', () => {
    const candidates = [
      {
        key:          'one',
        slug:         'potion',
        kind:         'trainer' as const,
        hashInput:    '[]',
        minSourceKey: { setId: 'english/base-set', cardId: '001' },
      },
      {
        key:          'two',
        slug:         'potion',
        kind:         'trainer' as const,
        hashInput:    '[]',
        minSourceKey: { setId: 'english/base-set', cardId: '002' },
      },
    ];
    expect(() => allocateNewCardIds(candidates, [])).toThrow(ProjectionIdentityError);
    expect(allocateNewCardIds([candidates[0]!], [])).toEqual(new Map([
      ['one', { cardId: 'potion', retry: 0 }],
    ]));
  });

  test('disambiguates trainer/energy duplicates with manual labels and hash suffixes', () => {
    const inputA = encodePokemonHashInput(buildPokemonHashInput(null, 'A'));
    const inputB = encodePokemonHashInput(buildPokemonHashInput(null, 'B'));
    const candidates = [
      {
        key:          'one',
        slug:         'potion',
        kind:         'trainer' as const,
        hashInput:    inputA,
        minSourceKey: { setId: 'english/base-set', cardId: '001' },
        manualLabel:  'A',
      },
      {
        key:          'two',
        slug:         'potion',
        kind:         'trainer' as const,
        hashInput:    inputB,
        minSourceKey: { setId: 'english/base-set', cardId: '002' },
        manualLabel:  'B',
      },
    ];
    const allocated = allocateNewCardIds(candidates, []);
    expect(allocated.get('one')).toEqual({ cardId: `potion--${shortHash(inputA)}`, retry: 0 });
    expect(allocated.get('two')).toEqual({ cardId: `potion--${shortHash(inputB)}`, retry: 0 });

    const partiallyConfirmed = [
      candidates[0]!,
      { ...candidates[1]!, manualLabel: null },
    ];
    expect(() => allocateNewCardIds(partiallyConfirmed, [])).toThrow(ProjectionIdentityError);
  });

  test('assigns golden suffixes to missing-text duplicate slug buckets in source-key order', () => {
    const emptyInput = encodePokemonHashInput(buildPokemonHashInput(null));
    expect(emptyInput).toBe('[null,[],null,null,[],0,[],[],[],[],null]');
    const candidates = [
      {
        key:          'zeta',
        slug:         'missingno',
        kind:         'pokemon' as const,
        hashInput:    emptyInput,
        minSourceKey: { setId: 'english/zeta', cardId: '002' },
      },
      {
        key:          'alpha-late',
        slug:         'missingno',
        kind:         'pokemon' as const,
        hashInput:    emptyInput,
        minSourceKey: { setId: 'english/alpha', cardId: '010' },
      },
      {
        key:          'alpha-early',
        slug:         'missingno',
        kind:         'pokemon' as const,
        hashInput:    emptyInput,
        minSourceKey: { setId: 'english/alpha', cardId: '002' },
      },
    ];
    const allocated = allocateNewCardIds(candidates, []);
    expect(allocated.get('alpha-early')?.cardId).toBe('missingno--51e8');
    expect(allocated.get('alpha-late')?.cardId).toBe('missingno--6142');
    expect(allocated.get('zeta')?.cardId).toBe('missingno--d66e');
  });
});
