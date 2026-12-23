import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  Card,
  CardLocalization,
  Print,
  Set as PokemonSet,
  SetLocalization,
  Species,
  SpeciesForm,
  SpeciesLocalization,
} from '@tcg-cards/db/schema/remote/pokemon';
import type { CardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import { SearchTimingRecorder } from '#search/server/timing';

import { search } from '../server/search';

const testDatabase = process.env.PTCG_SEARCH_TEST_DATABASE_URL
  ?? process.env.PTCG_DETAIL_TEST_DATABASE_URL
  ?? process.env.PTCG_PROJECTION_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;
const describeSearch = database == null ? describe.skip : describe;

const keyA = `aa/${'a'.repeat(64)}.avif`;
const keyB = `bb/${'b'.repeat(64)}.avif`;
const keyC = `cc/${'c'.repeat(64)}.avif`;
const keyD = `dd/${'d'.repeat(64)}.avif`;

const cleanTables = `TRUNCATE
  pokemon.species_localizations,
  pokemon.species_forms,
  pokemon.species,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards
  CASCADE`;

/** Seeds isolated cards, localizations, sets, and prints for search behavior checks. */
async function seedSearchSample() {
  const db = database!;

  await db.insert(PokemonSet).values([
    {
      setId:       'english/test-set',
      code:        'TST',
      type:        'core',
      name:        'Test Set',
      releaseDate: '2024-01-01',
      langs:       ['en'],
    },
    {
      setId:       'english/alt-set',
      code:        'ALT',
      type:        'core',
      name:        'Alternate Set',
      releaseDate: '2024-01-01',
      langs:       ['en'],
    },
    {
      setId:       'japanese/test-set',
      code:        'JP-TST',
      type:        'core',
      name:        'Japanese Test Set',
      releaseDate: '2023-06-01',
      langs:       ['ja'],
    },
  ]);
  await db.insert(SetLocalization).values([
    { setId: 'english/test-set', lang: 'en', name: 'Test Set' },
    { setId: 'english/alt-set', lang: 'en', name: 'Alternate Set' },
    { setId: 'japanese/test-set', lang: 'ja', name: 'Japanese Test Set' },
  ]);
  await db.insert(Species).values([
    {
      dex:        25,
      name:       'Pikachu',
      generation: 1,
      category:   'Mouse Pokémon',
      family:     'pikachu',
      types:      ['Electric'],
    },
    {
      dex:        37,
      name:       'Vulpix',
      generation: 1,
      category:   'Fox Pokémon',
      family:     'vulpix',
      types:      ['Fire'],
    },
    {
      dex:        133,
      name:       'Eevee',
      generation: 1,
      category:   'Evolution Pokémon',
      family:     'eevee',
      types:      ['Normal'],
    },
  ]);
  await db.insert(SpeciesForm).values([
    { dex: 25, id: 'pikachu', name: 'Pikachu', category: null, generation: 1 },
    { dex: 37, id: 'alolan-vulpix', name: 'Alolan Vulpix', category: null, generation: 1 },
    { dex: 133, id: 'eevee', name: 'Eevee', category: null, generation: 1 },
  ]);
  await db.insert(SpeciesLocalization).values([
    { dex: 25, locale: 'en', name: 'Pikachu' },
    { dex: 25, locale: 'ja', name: 'ピカチュウ' },
    { dex: 37, locale: 'en', name: 'Vulpix' },
    { dex: 37, locale: 'ja', name: 'ロコン' },
    { dex: 133, locale: 'en', name: 'Eevee' },
    { dex: 133, locale: 'ja', name: 'イーブイ' },
  ]);

  await db.insert(Card).values([
    {
      cardId:    'alpha-card',
      ambit:     'primary',
      kind:      'pokemon',
      hp:        60,
      types:     ['Lightning'],
      abilities: [{ label: 'Ability' }],
      attacks:   [{ label: null, cost: ['Lightning'], damage: '20' }],
      weakness:  [{ type: 'Fighting', value: '×2' }],
      retreat:   1,
    },
    {
      cardId: 'beta-card',
      ambit:  'primary',
      kind:   'pokemon',
      hp:     50,
    },
    {
      cardId: 'gamma-card',
      ambit:  'primary',
      kind:   'pokemon',
      hp:     70,
    },
    {
      cardId: 'delta-card',
      ambit:  'full',
      kind:   'pokemon',
      hp:     90,
    },
    {
      cardId: 'sort-a',
      ambit:  'primary',
      kind:   'pokemon',
      hp:     10,
    },
    {
      cardId: 'sort-b',
      ambit:  'primary',
      kind:   'pokemon',
      hp:     30,
    },
    {
      cardId: 'sort-c',
      ambit:  'primary',
      kind:   'pokemon',
      hp:     20,
    },
    {
      cardId:  'fact-stage',
      ambit:   'primary',
      kind:    'pokemon',
      subtype: 'Pokémon Tool',
      markers: ['Rapid Strike'],
      stage:   'Stage 1',
      level:   42,
      hp:      110,
      types:   ['Fire', 'Water'],
      attacks: [{ label: null, cost: ['Fire', 'Water'], damage: '50' }],
      retreat: 2,
    },
    {
      cardId:  'fact-trainer',
      ambit:   'primary',
      kind:    'trainer',
      subtype: 'Supporter',
      markers: ['ACE Spec', 'Single Strike'],
      stage:   null,
      level:   null,
      hp:      null,
      types:   [],
      // Historical projection stored placeholder zeroes from source text.
      retreat: 0,
    },
    {
      cardId:  'fact-null',
      ambit:   'primary',
      kind:    'energy',
      subtype: 'Special Energy',
      markers: ['Tera'],
      stage:   null,
      level:   null,
      hp:      null,
      types:   ['Colorless'],
      retreat: null,
    },
    {
      cardId:  'fact-free',
      ambit:   'primary',
      kind:    'pokemon',
      subtype: 'Basic',
      markers: ['Tera'],
      stage:   'Basic',
      level:   0,
      hp:      10,
      types:   ['Grass'],
      retreat: 0,
    },
    {
      cardId:  'attack-combo',
      ambit:   'primary',
      kind:    'pokemon',
      hp:      120,
      types:   ['Fire', 'Water'],
      attacks: [
        { label: null, cost: ['Fire', 'Colorless'], damage: '30+' },
        { label: null, cost: ['Water', 'Colorless'], damage: '60' },
        { label: null, cost: ['Water', 'Water'], damage: '30×' },
        { label: null, cost: ['Colorless'], damage: '100' },
      ],
      retreat: 3,
    },
    {
      cardId:  'attack-special',
      ambit:   'primary',
      kind:    'pokemon',
      hp:      80,
      types:   ['Colorless'],
      attacks: [
        { label: null, cost: [], damage: '?' },
        { label: null, cost: ['FREE'], damage: null },
        { label: null, cost: ['[free]'], damage: '10' },
        { label: null, cost: ['0'], damage: '20' },
      ],
      retreat: 1,
    },
    {
      cardId:   'modifier-dual',
      ambit:    'primary',
      kind:     'pokemon',
      hp:       100,
      types:    ['Fire'],
      weakness: [
        { type: 'Fire', value: '×2' },
        { type: 'Water', value: '×2' },
      ],
      resistance: [
        { type: 'Fighting', value: '-30' },
        { type: 'Psychic', value: '-30' },
      ],
      retreat: 2,
    },
    {
      cardId:   'modifier-old',
      ambit:    'primary',
      kind:     'pokemon',
      hp:       90,
      types:    ['Lightning'],
      weakness: [
        { type: 'Lightning', value: '+20' },
        { type: 'Grass', value: '＋30' },
      ],
      resistance: [{ type: 'Fire', value: '－30' }],
      retreat:    1,
    },
    {
      cardId:     'modifier-variants',
      ambit:      'primary',
      kind:       'pokemon',
      hp:         80,
      types:      ['Fighting'],
      weakness:   [{ type: 'Fighting', value: 'x2\n×2' }],
      resistance: [
        { type: 'Water', value: '-20.0' },
        { type: 'Dragon', value: '' },
      ],
      retreat: 1,
    },
    {
      cardId:     'modifier-bare',
      ambit:      'primary',
      kind:       'pokemon',
      hp:         70,
      types:      ['Metal'],
      weakness:   [{ type: 'Metal', value: '20' }],
      resistance: [{ type: 'Grass', value: '20' }],
      retreat:    1,
    },
    {
      cardId:   'modifier-high',
      ambit:    'primary',
      kind:     'pokemon',
      hp:       110,
      types:    ['Darkness'],
      weakness: [{ type: 'Darkness', value: '×3' }],
      retreat:  2,
    },
    {
      cardId:  'print-multi',
      ambit:   'primary',
      kind:    'pokemon',
      hp:      60,
      types:   ['Lightning'],
      retreat: 1,
    },
    {
      cardId:  'print-number',
      ambit:   'primary',
      kind:    'pokemon',
      hp:      40,
      types:   ['Colorless'],
      retreat: 1,
    },
  ]);

  await db.insert(CardLocalization).values([
    {
      cardId:    'alpha-card',
      locale:    'en',
      name:      'Alpha Mouse',
      rubyName:  'Alpha',
      abilities: [{ name: 'Overcharge', text: 'staticword' }],
      attacks:   [{ name: 'Quick Attack', text: 'attackword' }],
      effect:    ['effectword'],
      rules:     [{ label: 'Rule', text: 'ruleword' }],
    },
    {
      cardId:  'alpha-card',
      locale:  'ja',
      name:    'アルファ',
      attacks: [{ name: 'でんげき', text: 'japaneseword' }],
      effect:  ['japaneseeffect'],
    },
    {
      cardId: 'beta-card',
      locale: 'ja',
      name:   'ベータ',
      effect: ['beta effect'],
    },
    {
      cardId:  'gamma-card',
      locale:  'en',
      name:    'Gamma',
      attacks: [{ name: 'Fire Strike', text: 'en fire attack' }],
      effect:  ['fire effect'],
    },
    {
      cardId:  'gamma-card',
      locale:  'ja',
      name:    'ガンマ',
      attacks: [{ name: 'Water Strike', text: 'ja water attack' }],
      effect:  ['water effect'],
    },
    {
      cardId: 'delta-card',
      locale: 'en',
      name:   'Delta Prize',
      effect: ['prize card'],
    },
    {
      cardId: 'sort-a',
      locale: 'en',
      name:   'SortCard Bravo',
      effect: ['sortingmarker'],
    },
    {
      cardId: 'sort-b',
      locale: 'en',
      name:   'SortCard Charlie',
      effect: ['sortingmarker'],
    },
    {
      cardId: 'sort-c',
      locale: 'en',
      name:   'SortCard Alpha',
      effect: ['sortingmarker'],
    },
    {
      cardId:      'fact-stage',
      locale:      'en',
      name:        'Fact Stage',
      rubyName:    'Stage Ruby',
      evolvesFrom: 'Fact Predecessor',
      abilities:   [{ name: 'Stage Ability', text: 'ability body' }],
      attacks:     [{ name: 'Flame Kick', text: 'flame attack body' }],
      effect:      ['stage effect body'],
      rules:       [{ label: 'Rule', text: 'stage rule body' }],
    },
    {
      cardId:   'fact-trainer',
      locale:   'en',
      name:     'Fact Trainer',
      rubyName: 'Trainer Ruby',
      effect:   ['trainer effect body'],
      rules:    [{ label: 'Rule', text: 'trainer rule body' }],
    },
    {
      cardId: 'fact-null',
      locale: 'en',
      name:   'Fact Energy',
      effect: ['energy effect body'],
    },
    {
      cardId: 'fact-free',
      locale: 'en',
      name:   'Fact Free',
      effect: ['free effect body'],
    },
    {
      cardId:  'attack-combo',
      locale:  'en',
      name:    'Attack Combo',
      attacks: [
        { name: 'Flame Rush', text: 'flame rush body' },
        { name: 'Aqua Wave', text: 'aqua wave body' },
        { name: 'Tidal Boost', text: 'tidal boost body' },
        { name: 'Plain Hit', text: 'plain hit body' },
      ],
    },
    {
      cardId:  'attack-special',
      locale:  'en',
      name:    'Attack Special',
      attacks: [
        { name: 'Mystery Hit', text: 'mystery hit body' },
        { name: 'Silent Hit', text: 'silent hit body' },
        { name: 'Empty Cost Hit', text: 'empty cost hit body' },
        { name: 'Zero Cost Hit', text: 'zero cost hit body' },
      ],
    },
    {
      cardId: 'modifier-dual',
      locale: 'en',
      name:   'Modifier Dual',
    },
    {
      cardId: 'modifier-old',
      locale: 'en',
      name:   'Modifier Old',
    },
    {
      cardId: 'modifier-variants',
      locale: 'en',
      name:   'Modifier Variants',
    },
    {
      cardId: 'modifier-bare',
      locale: 'en',
      name:   'Modifier Bare',
    },
    {
      cardId: 'modifier-high',
      locale: 'en',
      name:   'Modifier High',
    },
    {
      cardId: 'print-multi',
      locale: 'en',
      name:   'Print Sample',
      effect: ['english print sample'],
    },
    {
      cardId: 'print-multi',
      locale: 'ja',
      name:   '印刷見本',
      effect: ['japaneseprintmarker'],
    },
    {
      cardId: 'print-number',
      locale: 'en',
      name:   'Number Suffix',
      effect: ['suffix marker'],
    },
  ]);

  const emptyImage = {
    defaultKey:        null,
    finishKeys:        {},
    defaultDimensions: null,
    finishDimensions:  {},
  };

  await db.insert(Print).values([
    {
      cardId:         'alpha-card',
      set:            'english/test-set',
      number:         '002/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      stamp:          null,
      imageResources: {
        ...emptyImage,
        defaultKey:        keyA,
        defaultDimensions: { width: 745, height: 1040 },
      },
    },
    {
      cardId:         'alpha-card',
      set:            'english/alt-set',
      number:         '001/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      stamp:          'prerelease',
      imageResources: {
        ...emptyImage,
        defaultKey:        keyB,
        defaultDimensions: { width: 700, height: 1000 },
      },
    },
    {
      cardId:         'alpha-card',
      set:            'japanese/test-set',
      number:         '001/010',
      lang:           'ja',
      releaseDate:    '2023-06-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'beta-card',
      set:            'english/test-set',
      number:         '003/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'gamma-card',
      set:            'english/test-set',
      number:         '004/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'delta-card',
      set:            'english/test-set',
      number:         '005/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Ultra Rare',
      imageResources: emptyImage,
    },
    {
      cardId:         'sort-a',
      set:            'english/test-set',
      number:         '006/010',
      lang:           'en',
      releaseDate:    '2024-02-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'sort-b',
      set:            'english/test-set',
      number:         '009/010',
      lang:           'en',
      releaseDate:    '2024-02-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'sort-c',
      set:            'english/test-set',
      number:         '010/010',
      lang:           'en',
      releaseDate:    '2024-03-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'fact-stage',
      set:            'english/test-set',
      number:         '011/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Rare',
      imageResources: emptyImage,
    },
    {
      cardId:         'fact-trainer',
      set:            'english/test-set',
      number:         '012/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'fact-null',
      set:            'english/test-set',
      number:         '013/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'fact-free',
      set:            'english/test-set',
      number:         '014/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'attack-combo',
      set:            'english/test-set',
      number:         '015/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Rare',
      imageResources: emptyImage,
    },
    {
      cardId:         'attack-special',
      set:            'english/test-set',
      number:         '016/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'modifier-dual',
      set:            'english/test-set',
      number:         '017/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Rare',
      imageResources: emptyImage,
    },
    {
      cardId:         'modifier-old',
      set:            'english/test-set',
      number:         '018/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'modifier-variants',
      set:            'english/test-set',
      number:         '019/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'modifier-bare',
      set:            'english/test-set',
      number:         '020/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Common',
      imageResources: emptyImage,
    },
    {
      cardId:         'modifier-high',
      set:            'english/test-set',
      number:         '021/020',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Rare',
      imageResources: emptyImage,
    },
    {
      cardId:         'print-multi',
      set:            'english/test-set',
      number:         '002/010',
      lang:           'en',
      releaseDate:    '2024-06-01',
      rarity:         'Common',
      regulationMark: 'G',
      artists:        ['Test Artist', 'Guest Artist'],
      species:        [{ id: 25, forms: ['pikachu'] }],
      imageResources: {
        ...emptyImage,
        defaultKey:        keyC,
        defaultDimensions: { width: 600, height: 800 },
      },
    },
    {
      cardId:         'print-multi',
      set:            'english/alt-set',
      number:         '001/010',
      lang:           'en',
      releaseDate:    '2024-01-01',
      rarity:         'Ultra Rare',
      regulationMark: 'F',
      stamp:          'prerelease',
      edition:        'first_edition',
      artists:        ['Guest Artist'],
      species:        [
        { id: 25, forms: ['pikachu'] },
        { id: 37, forms: ['alolan-vulpix'] },
      ],
      pieceGroupId:   'legend-group',
      pieceFormat:    'legend',
      piecePosition:  1,
      imageResources: {
        ...emptyImage,
        defaultKey:        keyD,
        defaultDimensions: { width: 610, height: 810 },
      },
    },
    {
      cardId:         'print-multi',
      set:            'japanese/test-set',
      number:         '001/010',
      lang:           'ja',
      releaseDate:    '2023-06-01',
      rarity:         'Illustration Rare',
      regulationMark: 'G',
      stamp:          'play_pokemon_stamp',
      edition:        'unlimited',
      artists:        ['田中'],
      species:        [{ id: 133, forms: ['eevee'] }],
      pieceGroupId:   'vunion-group',
      pieceFormat:    'v_union',
      piecePosition:  1,
      imageResources: emptyImage,
    },
    {
      cardId:         'print-number',
      set:            'english/test-set',
      number:         '007a/020',
      lang:           'en',
      releaseDate:    '2025-02-03',
      rarity:         'Rare',
      regulationMark: 'H',
      artists:        [],
      species:        [],
      imageResources: emptyImage,
    },
  ]);
}

beforeEach(async () => {
  if (database == null) return;
  await assertDisposableTestDatabase(database);
  await database.$client.unsafe(cleanTables);
  await seedSearchSample();
});

afterAll(async () => {
  await database?.$client.end({ timeout: 1 }).catch(() => {});
});

async function find(
  q: string,
  options: Partial<{
    page:     number;
    pageSize: number;
    lang:     any;
    orderBy:  string;
    ambit:    any;
    dsl:      string;
  }> = {},
) {
  const result = await search.search('essential', q, {
    page:     1,
    pageSize: 100,
    lang:     'en',
    dsl:      q,
    database: database!,
    ...options,
  });

  if (result.errors?.length) {
    throw new Error(`Search failed for ${q}: ${JSON.stringify((result.errors[0] as any)?.type ?? result.errors)}`);
  }

  if (result.result == null) {
    throw new Error(`Search returned no result for ${q}`);
  }

  return result.result;
}

describeSearch('Pokémon search behavior', () => {
  test('matches names across languages and picks the display localization and print', async () => {
    const page = await find('name:アルファ');
    const card = page.result.find(item => item.cardId === 'alpha-card');

    expect(card?.locale).toBe('en');
    expect(card?.name).toBe('Alpha Mouse');
    expect(card?.print.set).toBe('english/test-set');
    expect(card?.print.number).toBe('002/010');
    expect(card?.print.lang).toBe('en');
    expect(card?.print.stamp).toBeNull();
    expect(card?.print.image).toEqual({
      key:    keyA,
      width:  745,
      height: 1040,
    });
    expect(card?.print.setCode).toBe('TST');
    expect(card?.print.setName).toBe('Test Set');

    const fallback = await find('name:Alpha', { lang: 'zhs' });
    const fallbackCard = fallback.result.find(item => item.cardId === 'alpha-card');
    expect(fallbackCard?.locale).toBe('ja');
    expect(fallbackCard?.name).toBe('アルファ');
    expect(fallbackCard?.print.lang).toBe('ja');
    expect(fallbackCard?.print.set).toBe('japanese/test-set');
  });

  test('matches every card text body and keeps text conditions on one localization record', async () => {
    for (const term of [
      'staticword',
      'attackword',
      'effectword',
      'ruleword',
      'japaneseword',
      'japaneseeffect',
    ]) {
      const page = await find(`text:${term}`);
      expect(page.result.some(item => item.cardId === 'alpha-card')).toBe(true);
    }

    expect((await find('text:Quick')).result).toHaveLength(0);
    expect((await find('text:Overcharge')).result).toHaveLength(0);
    expect((await find('text:Alpha')).result).toHaveLength(0);

    expect((await find('name:Gamma text:water')).result.some(item => item.cardId === 'gamma-card')).toBe(false);
    expect((await find('name:Gamma text:fire')).result.some(item => item.cardId === 'gamma-card')).toBe(true);
    expect((await find('name:ガンマ text:water')).result.some(item => item.cardId === 'gamma-card')).toBe(true);
  });

  test('deduplicates matching card rows and totals distinct cards', async () => {
    const page = await find('name:Gamma | name:ガンマ');
    expect(page.total).toBe(1);
    expect(page.result).toHaveLength(1);
    expect(page.result[0]?.cardId).toBe('gamma-card');
  });

  test('applies the Magic-style language condition to localization or print languages', async () => {
    const printMatch = await find('lang:en name:ベータ');
    const printCard = printMatch.result.find(item => item.cardId === 'beta-card');
    expect(printCard?.locale).toBe('ja');
    expect(printCard?.name).toBe('ベータ');
    expect(printCard?.print.lang).toBe('en');

    expect((await find('lang:ja name:ベータ')).result.some(item => item.cardId === 'beta-card')).toBe(true);
    expect((await find('!lang:en name:ベータ')).result).toHaveLength(0);
    expect((await find('!lang:ja name:"Alpha Mouse"')).result).toHaveLength(0);
    expect((await find('!lang:en name:"Alpha Mouse"')).result).toHaveLength(0);
    expect((await find('lang:fr name:Alpha')).result).toHaveLength(0);
  });

  test('widens the default primary ambit only when no results match and honours explicit ambit commands', async () => {
    const widened = await find('name:Delta');
    expect(widened.ambit).toBe('full');
    expect(widened.result.some(item => item.cardId === 'delta-card')).toBe(true);

    const pinnedPrimary = await find('ambit:primary name:Delta');
    expect(pinnedPrimary.ambit).toBe('primary');
    expect(pinnedPrimary.result).toHaveLength(0);

    const explicitFull = await find('ambit:full name:Delta');
    expect(explicitFull.ambit).toBe('full');
    expect(explicitFull.result.some(item => item.cardId === 'delta-card')).toBe(true);

    const primary = await find('name:Alpha');
    expect(primary.ambit).toBe('primary');
  });

  test('sorts by name by default and supports pagination and alternate order keys', async () => {
    const first = await find('text:sortingmarker', { page: 1, pageSize: 2 });
    expect(first.total).toBe(3);
    expect(first.totalPage).toBe(2);
    expect(first.result.map(item => item.name)).toEqual(['SortCard Alpha', 'SortCard Bravo']);

    const second = await find('text:sortingmarker', { page: 2, pageSize: 2 });
    expect(second.result.map(item => item.name)).toEqual(['SortCard Charlie']);

    const descending = await find('order:name- text:sortingmarker');
    expect(descending.result.map(item => item.name)).toEqual([
      'SortCard Charlie',
      'SortCard Bravo',
      'SortCard Alpha',
    ]);

    const hpDescending = await find('order:hp- text:sortingmarker');
    expect(hpDescending.result.map(item => item.name)).toEqual([
      'SortCard Charlie',
      'SortCard Alpha',
      'SortCard Bravo',
    ]);

    const newestFirst = await find('order:release-date- text:sortingmarker');
    expect(newestFirst.result.map(item => item.name)).toEqual([
      'SortCard Alpha',
      'SortCard Bravo',
      'SortCard Charlie',
    ]);

    const numberAscending = await find('order:number+ text:sortingmarker');
    expect(numberAscending.result.map(item => item.name)).toEqual([
      'SortCard Bravo',
      'SortCard Charlie',
      'SortCard Alpha',
    ]);

    const bySet = await find('order:set+ text:sortingmarker');
    expect(bySet.result).toHaveLength(3);
  });

  test('returns complete basic rows and records server timing stages', async () => {
    const timing = new SearchTimingRecorder();
    const response = await search.search('search', 'name:Alpha', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'name:Alpha',
      database: database!,
      timing,
    });

    expect(response.errors ?? []).toHaveLength(0);
    const row = response.result?.result[0] as CardSearchItem;
    expect(row.card.cardId).toBe('alpha-card');
    expect(row.localization?.name).toBe('Alpha Mouse');
    expect(row.print.imageResources.defaultKey).toBe(keyA);

    const stages = timing.snapshot().map(stage => stage.key);
    expect(stages).toEqual(expect.arrayContaining([
      'query-preparation',
      'database-result-query',
      'database-count-query',
      'result-shaping',
    ]));
  });

  test('returns product-safe query errors for unknown commands, languages, and order keys', async () => {
    const unknown = await search.search('essential', 'bogus:value', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'bogus:value',
      database: database!,
    });
    expect(unknown.errors?.[0]).toMatchObject({ type: 'unknown-command' });
    expect(unknown.result).toBeUndefined();

    const invalidLang = await search.search('essential', 'lang:xx', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'lang:xx',
      database: database!,
    });
    expect(invalidLang.errors?.[0]).toMatchObject({ type: 'invalid-query' });

    const invalidOrder = await search.search('essential', 'order:unknown name:Alpha', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'order:unknown name:Alpha',
      database: database!,
    });
    expect(invalidOrder.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('supports card wording commands and aliases on one localization record', async () => {
    const cases: Array<[string, string, string]> = [
      ['ruby:"Stage Ruby"', 'fact-stage', 'ruby'],
      ['attack:"Flame Kick"', 'fact-stage', 'attack'],
      ['atk:"Flame Kick"', 'fact-stage', 'atk alias'],
      ['ability:"Stage Ability"', 'fact-stage', 'ability'],
      ['ab:"Stage Ability"', 'fact-stage', 'ab alias'],
      ['rule:"stage rule body"', 'fact-stage', 'rule'],
      ['evolves-from:"Fact Predecessor"', 'fact-stage', 'evolves-from'],
      ['evolves:"Fact Predecessor"', 'fact-stage', 'evolves alias'],
    ];

    for (const [query, cardId, label] of cases) {
      const page = await find(query);
      expect(page.result.some(item => item.cardId === cardId), label).toBe(true);
    }

    expect((await find('atk:"Flame Kick"')).result.map(item => item.cardId))
      .toEqual((await find('attack:"Flame Kick"')).result.map(item => item.cardId));
    expect((await find('ab:"Stage Ability"')).result.map(item => item.cardId))
      .toEqual((await find('ability:"Stage Ability"')).result.map(item => item.cardId));
    expect((await find('evolves:"Fact Predecessor"')).result.map(item => item.cardId))
      .toEqual((await find('evolves-from:"Fact Predecessor"')).result.map(item => item.cardId));

    expect((await find('ruby:Alpha name:アルファ')).result).toHaveLength(0);
    expect((await find('ruby:Alpha name:"Alpha Mouse"')).result.some(item => item.cardId === 'alpha-card')).toBe(true);
    expect((await find('attack:"Quick Attack" name:アルファ')).result).toHaveLength(0);
    expect((await find('attack:でんげき name:アルファ')).result.some(item => item.cardId === 'alpha-card')).toBe(true);
    expect((await find('rule:ruleword name:アルファ')).result).toHaveLength(0);
    expect((await find('rule:ruleword name:"Alpha Mouse"')).result.some(item => item.cardId === 'alpha-card')).toBe(true);
  });

  test('matches card kinds with aliases and rejects unknown kinds', async () => {
    expect((await find('kind:trainer')).result.map(item => item.cardId)).toContain('fact-trainer');
    expect((await find('k:energy')).result.map(item => item.cardId)).toContain('fact-null');

    const nonPokemon = await find('!kind:pokemon');
    expect(nonPokemon.result.map(item => item.cardId)).toContain('fact-trainer');
    expect(nonPokemon.result.map(item => item.cardId)).toContain('fact-null');
    expect(nonPokemon.result.map(item => item.cardId)).not.toContain('fact-stage');

    const invalid = await search.search('essential', 'kind:card', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'kind:card',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('normalizes subtype, marker, and stage identifiers', async () => {
    for (const query of ['subtype:supporter', 'sub:SUPPORTER']) {
      expect((await find(query)).result.map(item => item.cardId)).toContain('fact-trainer');
    }
    for (const query of ['subtype:pokémon-tool', 'subtype:pokemon_tool']) {
      expect((await find(query)).result.map(item => item.cardId)).toContain('fact-stage');
    }
    for (const query of ['marker:ace-spec', 'mark:"ACE Spec"', 'mark:single_strike']) {
      expect((await find(query)).result.map(item => item.cardId)).toContain('fact-trainer');
    }
    expect((await find('marker:"rapid strike"')).result.map(item => item.cardId)).toContain('fact-stage');
    for (const query of ['stage:stage-1', 'stage:STAGE_1']) {
      expect((await find(query)).result.map(item => item.cardId)).toContain('fact-stage');
    }
  });

  test('matches card types by name, Sigilora letter, multi-value, regex, and negation', async () => {
    for (const query of ['type:fire', 't:R', 'type:FiRe', 'type:fire,water', 'type:fire&water', 'type:fire|grass', 'type=fire,water']) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('fact-stage');
    }

    expect((await find('type:fire,grass')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('type=fire')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('type:grass|water')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['fact-stage', 'fact-free']),
    );
    expect((await find('type:/^fi/')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('type=/^water$/')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('!type:fire')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('!type:/^fi/')).result.map(item => item.cardId)).not.toContain('fact-stage');

    const mixed = await search.search('essential', 'type:fire,grass|fire', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'type:fire,grass|fire',
      database: database!,
    });
    expect(mixed.errors?.[0]).toMatchObject({ type: 'mixed-separator' });
  });

  test('compares level, HP, and retreat numerically with null-aware negation', async () => {
    expect((await find('level:42')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('lv>=40')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('level<50')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('!level:42')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('level:null')).result.map(item => item.cardId)).toContain('fact-trainer');

    expect((await find('hp:110')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('hp>100')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('!hp:110')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('!hp:110')).result.map(item => item.cardId)).toContain('fact-null');
    expect((await find('hp:null')).result.map(item => item.cardId)).toContain('fact-null');
    expect((await find('hp>=0')).result.map(item => item.cardId)).not.toContain('fact-null');

    expect((await find('retreat:2')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('retreat>=2')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('retreat:0')).result.map(item => item.cardId)).toContain('fact-free');
    expect((await find('retreat:0')).result.map(item => item.cardId)).not.toContain('fact-null');
    expect((await find('retreat:0')).result.map(item => item.cardId)).not.toContain('fact-trainer');
    expect((await find('retreat:null')).result.map(item => item.cardId)).toContain('fact-null');
    expect((await find('retreat:null')).result.map(item => item.cardId)).toContain('fact-trainer');
    expect((await find('retreat:null')).result.map(item => item.cardId)).not.toContain('fact-free');
    expect((await find('!retreat:0')).result.map(item => item.cardId)).toContain('fact-null');
    expect((await find('!retreat:0')).result.map(item => item.cardId)).toContain('fact-trainer');
    expect((await find('!retreat:0')).result.map(item => item.cardId)).not.toContain('fact-free');
    expect((await find('!retreat>=1')).result.map(item => item.cardId)).toContain('fact-free');
    expect((await find('!retreat>=1')).result.map(item => item.cardId)).toContain('fact-null');
    expect((await find('retreat>=1')).result.map(item => item.cardId)).not.toContain('fact-null');

    const invalid = await search.search('essential', 'hp:abc', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'hp:abc',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('supports braced, unbraced, case-insensitive, and free attack cost forms', async () => {
    for (const query of ['attack-cost:RC', 'ac:{R}{C}', 'ac:rc', 'attack-cost:CR']) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('attack-combo');
    }

    for (const query of ['attack-cost:0', 'attack-cost={0}', 'ac=0', 'ac={0}']) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('attack-special');
    }

    const invalid = await search.search('essential', 'attack-cost:{}', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'attack-cost:{}',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('compares attack costs by partial order and negates at card level', async () => {
    expect((await find('attack-cost:R')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-cost:R')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('attack-cost=RC')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-cost=RC')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('attack-cost>R')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-cost>R')).result.map(item => item.cardId)).toContain('fact-stage');

    expect((await find('!attack-cost:RC')).result.map(item => item.cardId)).not.toContain('attack-combo');
    expect((await find('!attack-cost:RC')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('!attack-cost:RC')).result.map(item => item.cardId)).toContain('attack-special');
    expect((await find('ac:ZZ')).result).toHaveLength(0);
  });

  test('matches retreat costs numerically and as colorless cost expressions', async () => {
    expect((await find('retreat=CC')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('retreat=CC')).result.map(item => item.cardId)).not.toContain('attack-combo');
    expect((await find('retreat=CCC')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('retreat:CC')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['fact-stage', 'attack-combo']),
    );
    expect((await find('retreat:{C}{C}')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['fact-stage', 'attack-combo']),
    );
    expect((await find('retreat={C}{C}')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('retreat={C}{C}')).result.map(item => item.cardId)).not.toContain('attack-combo');
    expect((await find('retreat>CC')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('retreat>CC')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('retreat<CC')).result.map(item => item.cardId)).toContain('alpha-card');
    expect((await find('retreat={0}')).result.map(item => item.cardId)).toContain('fact-free');

    expect((await find('!retreat=CC')).result.map(item => item.cardId)).not.toContain('fact-stage');
    expect((await find('!retreat=CC')).result.map(item => item.cardId)).toContain('fact-free');
    expect((await find('!retreat=CC')).result.map(item => item.cardId)).toContain('fact-null');

    const invalid = await search.search('essential', 'retreat=null', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'retreat=null',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('compares attack damage values and optional printed modifiers', async () => {
    expect((await find('attack-damage:30')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('ad=30')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage:30+')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage=30+')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage:30×')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('ad:30x')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage:30-')).result.map(item => item.cardId)).not.toContain('attack-combo');
    expect((await find('attack-damage>25+')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage>=100')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage<200')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage<200')).result.map(item => item.cardId)).toContain('alpha-card');
    expect((await find('attack-damage>25')).result.map(item => item.cardId)).toContain('fact-stage');

    expect((await find('attack:"Mystery Hit" attack-damage<200')).result.map(item => item.cardId))
      .not.toContain('attack-special');
    expect((await find('attack:"Silent Hit" attack-damage<200')).result.map(item => item.cardId))
      .not.toContain('attack-special');
    expect((await find('attack:"Empty Cost Hit" attack-damage<200')).result.map(item => item.cardId))
      .toContain('attack-special');

    expect((await find('!attack-damage:30')).result.map(item => item.cardId)).not.toContain('attack-combo');
    expect((await find('!attack-damage:30')).result.map(item => item.cardId)).toContain('fact-stage');
    expect((await find('!attack-damage:30')).result.map(item => item.cardId)).toContain('attack-special');

    expect((await find('attack-damage~:^30\\+$')).result.map(item => item.cardId)).toContain('attack-combo');
    expect((await find('attack-damage:/^30\\+$/')).result.map(item => item.cardId)).toContain('attack-combo');

    const invalid = await search.search('essential', 'attack-damage:abc', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'attack-damage:abc',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });

  test('requires attack name, cost, and damage to match one attack in the same branch', async () => {
    expect((await find('attack:"Flame Rush" attack-cost:RC')).result.map(item => item.cardId))
      .toContain('attack-combo');
    expect((await find('attack:"Flame Rush" attack-cost:WC')).result.map(item => item.cardId))
      .not.toContain('attack-combo');
    expect((await find('attack:"Aqua Wave" attack-cost:WC attack-damage:60')).result.map(item => item.cardId))
      .toContain('attack-combo');

    expect((await find('attack-cost:RC attack-damage:60')).result.map(item => item.cardId))
      .not.toContain('attack-combo');
    expect((await find('attack-cost:RC attack-damage:30+')).result.map(item => item.cardId))
      .toContain('attack-combo');
  });

  test('requires attack names and damage modifiers to match one attack and negates attack names', async () => {
    expect((await find('attack:"Flame Rush" attack-damage:30+')).result.map(item => item.cardId))
      .toContain('attack-combo');
    expect((await find('attack:"Flame Rush" attack-damage:30×')).result.map(item => item.cardId))
      .not.toContain('attack-combo');
    expect((await find('attack:"Flame Rush" attack-damage:60')).result.map(item => item.cardId))
      .not.toContain('attack-combo');
    expect((await find('attack:"Tidal Boost" attack-damage:30×')).result.map(item => item.cardId))
      .toContain('attack-combo');
    expect((await find('!attack:"Flame Rush"')).result.map(item => item.cardId))
      .not.toContain('attack-combo');
  });

  test('matches weakness and resistance types, values, and normalized spellings', async () => {
    for (const query of [
      'weakness:R',
      'weakness:r',
      'weakness:Fire',
      'weakness:Rx2',
      'weakness:R×2',
      'weakness:{R}x2',
      'weakness:fire×2',
      'weakness:firex2',
      'weakness=Rx2',
    ]) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('modifier-dual');
    }

    expect((await find('weakness:F')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['alpha-card', 'modifier-variants']),
    );
    expect((await find('weakness:L+20')).result.map(item => item.cardId)).toContain('modifier-old');
    expect((await find('weakness:G＋30')).result.map(item => item.cardId)).toContain('modifier-old');
    expect((await find('weakness:G+30')).result.map(item => item.cardId)).toContain('modifier-old');
    expect((await find('weakness:M+20')).result.map(item => item.cardId)).toContain('modifier-bare');

    for (const query of [
      'resistance:F-30',
      'resistance:f-30',
      'resistance:Fighting-30',
      'resistance:F－30',
      'resistance:F−30',
      'resistance:F-30.0',
      'resistance=F-30',
    ]) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('modifier-dual');
    }

    expect((await find('resistance:R-30')).result.map(item => item.cardId)).toContain('modifier-old');
    expect((await find('resistance:W-20')).result.map(item => item.cardId)).toContain('modifier-variants');
    expect((await find('resistance:G-20')).result.map(item => item.cardId)).toContain('modifier-bare');
    expect((await find('resistance:N')).result.map(item => item.cardId)).toContain('modifier-variants');
    expect((await find('resistance:N-30')).result.map(item => item.cardId)).not.toContain('modifier-variants');
  });

  test('matches modifier wildcards and same-dimension comparisons', async () => {
    for (const query of ['weakness:?x2', 'weakness:?×2', 'weakness:x2', 'weakness:×2']) {
      const ids = (await find(query)).result.map(item => item.cardId);
      expect(ids, query).toEqual(expect.arrayContaining(['alpha-card', 'modifier-dual', 'modifier-variants']));
      expect(ids, query).not.toContain('modifier-old');
      expect(ids, query).not.toContain('modifier-high');
    }

    expect((await find('weakness>x2')).result.map(item => item.cardId)).toContain('modifier-high');
    expect((await find('weakness>x2')).result.map(item => item.cardId)).not.toContain('modifier-old');
    expect((await find('weakness>Dx2')).result.map(item => item.cardId)).toContain('modifier-high');
    expect((await find('weakness>D×2')).result.map(item => item.cardId)).toContain('modifier-high');
    expect((await find('weakness>Rx2')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('weakness>=Rx2')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('weakness<=Rx2')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('weakness<Rx3')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('weakness>+20')).result.map(item => item.cardId)).toContain('modifier-old');
    expect((await find('weakness>+20')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('weakness>+2')).result.map(item => item.cardId)).not.toContain('modifier-dual');

    expect((await find('resistance>F-20')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('resistance>F-30')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('resistance>=F-30')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('resistance<=F-30')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('resistance<F-30')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('resistance<W-30')).result.map(item => item.cardId)).toContain('modifier-variants');
    expect((await find('resistance>W-10')).result.map(item => item.cardId)).toContain('modifier-variants');
  });

  test('matches modifier counts, lists, and negation across dual and single entries', async () => {
    expect((await find('weakness>=2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-old']),
    );
    expect((await find('weakness>=2')).result.map(item => item.cardId)).not.toContain('alpha-card');
    expect((await find('weakness=2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-old']),
    );
    expect((await find('weakness:2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-old']),
    );
    expect((await find('weakness=0')).result.map(item => item.cardId)).toContain('beta-card');
    expect((await find('weakness=0')).result.map(item => item.cardId)).not.toContain('alpha-card');
    expect((await find('!weakness=0')).result.map(item => item.cardId)).toContain('alpha-card');
    expect((await find('!weakness=0')).result.map(item => item.cardId)).not.toContain('beta-card');
    expect((await find('!weakness=2')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('!weakness>=2')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('!weakness>=2')).result.map(item => item.cardId)).toContain('alpha-card');

    expect((await find('resistance>=2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-variants']),
    );
    expect((await find('resistance=2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-variants']),
    );
    expect((await find('resistance:2')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-variants']),
    );
    expect((await find('resistance=0')).result.map(item => item.cardId)).toContain('alpha-card');
    expect((await find('resistance=0')).result.map(item => item.cardId)).not.toContain('modifier-dual');

    for (const query of ['weakness=R,W', 'weakness=Rx2,W×2', 'weakness=Rx2,W', 'weakness=R&W']) {
      expect((await find(query)).result.map(item => item.cardId), query).toContain('modifier-dual');
    }
    expect((await find('weakness=R,L')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('weakness=R|L')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-old']),
    );
    expect((await find('weakness=F,G')).result.map(item => item.cardId)).not.toContain('alpha-card');
    expect((await find('weakness=F|G')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['alpha-card', 'modifier-old']),
    );
    expect((await find('!weakness=R')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('!weakness=R')).result.map(item => item.cardId)).toContain('alpha-card');
    expect((await find('!weakness=F|G')).result.map(item => item.cardId)).not.toContain('alpha-card');
    expect((await find('!weakness=F|G')).result.map(item => item.cardId)).not.toContain('modifier-old');
    expect((await find('!weakness=F|G')).result.map(item => item.cardId)).toContain('modifier-dual');

    expect((await find('resistance=F-30,P-30')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('resistance=F-30,P')).result.map(item => item.cardId)).toContain('modifier-dual');
    expect((await find('resistance=F-30|W-20')).result.map(item => item.cardId)).toEqual(
      expect.arrayContaining(['modifier-dual', 'modifier-variants']),
    );
    expect((await find('resistance=F-30,W-20')).result.map(item => item.cardId)).not.toContain('modifier-dual');
    expect((await find('!resistance=F-30,P-30')).result.map(item => item.cardId))
      .not.toContain('modifier-dual');
    expect((await find('!resistance=F-30|W-20')).result.map(item => item.cardId))
      .not.toContain('modifier-variants');
  });

  test('rejects malformed weakness and resistance conditions', async () => {
    for (const query of [
      'weakness:foo',
      'weakness:R2',
      'weakness>R',
      'weakness>R,L',
      'resistance>F20',
      'resistance:F30',
      'resistance:F+20',
    ]) {
      const response = await search.search('essential', query, {
        page:     1,
        pageSize: 100,
        lang:     'en',
        dsl:      query,
        database: database!,
      });
      expect(response.errors?.[0], query).toMatchObject({ type: 'invalid-query' });
    }

    const mixed = await search.search('essential', 'weakness=R,L|G', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'weakness=R,L|G',
      database: database!,
    });
    expect(mixed.errors?.[0]).toMatchObject({ type: 'mixed-separator' });

    const empty = await search.search('essential', 'weakness:R,', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'weakness:R,',
      database: database!,
    });
    expect(empty.errors?.[0]).toMatchObject({ type: 'empty-term' });
  });

  test('filters prints by set, number, rarity, regulation mark, stamp, edition, and artist', async () => {
    const ids = async (query: string) => (await find(query)).result.map(item => item.cardId);

    for (const query of [
      'set:TST',
      's:tst',
      'set:english/test-set',
      'set:test-set',
      'set:English/Test-Set',
    ]) {
      expect(await ids(query), query).toContain('print-multi');
    }
    for (const query of ['set:ALT', 's:alt-set', 'set:english/alt-set']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('set:japanese/test-set')).toContain('print-multi');
    expect(await ids('set:missing')).not.toContain('print-multi');

    expect(await ids('number:001/010')).toContain('print-multi');
    expect(await ids('num:001/010')).toContain('print-multi');
    expect(await ids('number:001/010')).not.toContain('print-number');
    expect(await ids('number:007a/020')).toContain('print-number');
    expect(await ids('number:007/020')).not.toContain('print-number');
    expect(await ids('number:7a/020')).not.toContain('print-number');

    for (const query of ['rarity:ultra-rare', 'r:"Ultra Rare"', 'r:ULTRA_RARE', 'rarity=ultra-rare']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('rarity:illustration-rare')).toContain('print-multi');
    expect(await ids('rarity:common')).toContain('print-multi');
    expect(await ids('rarity:mythic')).not.toContain('print-multi');

    expect(await ids('regulation-mark:G')).toContain('print-multi');
    expect(await ids('reg:f')).toContain('print-multi');
    expect(await ids('reg:H')).toContain('print-number');

    for (const query of ['stamp:prerelease', 'stamp:"Play Pokemon Stamp"', 'stamp:play_pokemon_stamp']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('stamp:play_pokemon_stamp')).not.toContain('print-number');

    for (const query of ['edition:first_edition', 'edition:"FIRST EDITION"', 'edition=first-edition']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('edition:unlimited')).toContain('print-multi');

    for (const query of ['artist:"Test Artist"', 'a:test_artist', 'a:"guest artist"', 'artist:田中']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('artist:"Test Artist"')).not.toContain('print-number');
  });

  test('requires all print conditions in one branch to match the same print', async () => {
    const ids = async (query: string) => (await find(query)).result.map(item => item.cardId);

    expect(await ids('set:ALT rarity:common')).not.toContain('print-multi');
    expect(await ids('set:ALT rarity:ultra-rare')).toContain('print-multi');
    expect(await ids('set:TST rarity:ultra-rare')).not.toContain('print-multi');
    expect(await ids('set:TST number:001/010')).not.toContain('print-multi');
    expect(await ids('set:ALT number:001/010')).toContain('print-multi');
    expect(await ids('set:TST form:alolan-vulpix')).not.toContain('print-multi');
    expect(await ids('set:ALT form:alolan-vulpix')).toContain('print-multi');
    expect(await ids('set:TST species:37')).not.toContain('print-multi');
    expect(await ids('set:ALT species:37')).toContain('print-multi');
    expect(await ids('set:TST !rarity:common')).not.toContain('print-multi');
    expect(await ids('set:ALT !rarity:common')).toContain('print-multi');
    expect((await find('set:ALT !set:ALT')).result).toHaveLength(0);
  });

  test('displays the matching print with language preference and default print rules', async () => {
    const defaultCard = (await find('name:"Print Sample"')).result.find(item => item.cardId === 'print-multi');
    expect(defaultCard?.print.set).toBe('english/test-set');
    expect(defaultCard?.print.number).toBe('002/010');
    expect(defaultCard?.print.stamp).toBeNull();
    expect(defaultCard?.print.image).toEqual({
      key:    keyC,
      width:  600,
      height: 800,
    });

    const textCard = (await find('text:japaneseprintmarker')).result.find(item => item.cardId === 'print-multi');
    expect(textCard?.locale).toBe('en');
    expect(textCard?.name).toBe('Print Sample');
    expect(textCard?.print.set).toBe('english/test-set');

    const hit = (await find('set:ALT name:"Print Sample"')).result.find(item => item.cardId === 'print-multi');
    expect(hit?.print).toMatchObject({
      set:            'english/alt-set',
      number:         '001/010',
      lang:           'en',
      rarity:         'Ultra Rare',
      regulationMark: 'F',
      stamp:          'prerelease',
      edition:        'first_edition',
      pieceFormat:    'legend',
    });
    expect(hit?.print.image).toEqual({
      key:    keyD,
      width:  610,
      height: 810,
    });
    expect(hit?.locale).toBe('en');

    const jaHit = (await find('set:japanese/test-set name:"Print Sample"')).result
      .find(item => item.cardId === 'print-multi');
    expect(jaHit?.print).toMatchObject({
      set:    'japanese/test-set',
      number: '001/010',
      lang:   'ja',
      stamp:  'play_pokemon_stamp',
    });
    expect(jaHit?.locale).toBe('en');

    const enReg = (await find('reg:G name:"Print Sample"', { lang: 'en' })).result
      .find(item => item.cardId === 'print-multi');
    expect(enReg?.print).toMatchObject({
      set:    'english/test-set',
      number: '002/010',
      lang:   'en',
    });

    const jaReg = (await find('reg:G name:"Print Sample"', { lang: 'ja' })).result
      .find(item => item.cardId === 'print-multi');
    expect(jaReg?.print).toMatchObject({
      set:    'japanese/test-set',
      number: '001/010',
      lang:   'ja',
    });
    expect(jaReg?.locale).toBe('ja');
    expect(jaReg?.name).toBe('印刷見本');

    const zhsReg = (await find('reg:G name:"Print Sample"', { lang: 'zhs' })).result
      .find(item => item.cardId === 'print-multi');
    expect(zhsReg?.print).toMatchObject({
      set:    'japanese/test-set',
      number: '001/010',
      lang:   'ja',
    });
    expect(zhsReg?.locale).toBe('ja');
  });

  test('matches species by dex, localized names, and print-linked forms', async () => {
    const ids = async (query: string) => (await find(query)).result.map(item => item.cardId);

    for (const query of [
      'species:25',
      'species:025',
      'species=25',
      'species:Pikachu',
      'species:pika',
      'species:"ピカチュウ"',
      'species:/^pika/',
    ]) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('species=pika')).not.toContain('print-multi');
    expect(await ids('species:Eevee')).toContain('print-multi');
    expect(await ids('species:999')).not.toContain('print-multi');

    for (const query of [
      'form:alolan-vulpix',
      'form:ALOLAN_VULPIX',
      'form:"Alolan Vulpix"',
      'form=alolan-vulpix',
    ]) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('form:eevee')).toContain('print-multi');
    expect(await ids('form:alolan-vulpix')).not.toContain('print-number');
  });

  test('compares release dates with year, month, and day precision', async () => {
    const ids = async (query: string) => (await find(query)).result.map(item => item.cardId);

    for (const query of [
      'release-date:2024',
      'date:2024-06',
      'date:2024-06-01',
      'date=2024',
      'date>=2024',
      'date<=2024-06-01',
    ]) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('date:2025')).toContain('print-number');
    expect(await ids('date:2025')).not.toContain('print-multi');
    expect(await ids('date>2024')).toContain('print-number');
    expect(await ids('date>2024')).not.toContain('print-multi');
    expect(await ids('date<2024')).toContain('print-multi');
    expect(await ids('date<2024')).not.toContain('print-number');
    expect(await ids('!date:2025')).toContain('print-multi');
    expect(await ids('!date:2025')).not.toContain('print-number');

    const dateHit = (await find('date:2024-06 name:"Print Sample"')).result
      .find(item => item.cardId === 'print-multi');
    expect(dateHit?.print.set).toBe('english/test-set');

    for (const query of ['date:2024-13', 'date:2024-02-30', 'date:2024-1-1']) {
      const response = await search.search('essential', query, {
        page:     1,
        pageSize: 100,
        lang:     'en',
        dsl:      query,
        database: database!,
      });
      expect(response.errors?.[0], query).toMatchObject({ type: 'invalid-query' });
    }
  });

  test('filters piece formats and rejects invalid values', async () => {
    const ids = async (query: string) => (await find(query)).result.map(item => item.cardId);

    for (const query of ['piece-format:legend', 'pieces:LEGEND', 'pieces=legend']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    for (const query of ['piece-format:v-union', 'pieces:v_union', 'pieces:"V UNION"']) {
      expect(await ids(query), query).toContain('print-multi');
    }
    expect(await ids('pieces:legend')).not.toContain('print-number');
    expect(await ids('set:TST pieces:legend')).not.toContain('print-multi');
    expect(await ids('set:ALT pieces:legend')).toContain('print-multi');

    const invalid = await search.search('essential', 'pieces:foo', {
      page:     1,
      pageSize: 100,
      lang:     'en',
      dsl:      'pieces:foo',
      database: database!,
    });
    expect(invalid.errors?.[0]).toMatchObject({ type: 'invalid-query' });
  });
});
