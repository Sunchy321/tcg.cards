import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import { createDb } from '@tcg-cards/db';
import {
  Card,
  CardLocalization,
  Print,
  Set as PokemonSet,
  SetLocalization,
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

const cleanTables = `TRUNCATE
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
  ]);
}

beforeEach(async () => {
  if (database == null) return;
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
});
