import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import {
  Card,
  CardLocalization,
  Print,
  SearchCard,
  SearchCardAttack,
  SearchCardCandidatePrint,
  SearchCardLocalization,
  SearchCardLocalizationMove,
  SearchCardLocalizationText,
  SearchCardModifier,
  SearchCost,
  Set as PokemonSet,
  SetLocalization,
} from '#schema/remote/pokemon';
import { SearchPublicationMetadata } from '#schema/shared/search-publication';
import { mainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { selectDefaultPrint } from '@tcg-cards/shared/pokemon/print-selection';

import { search } from './index';
import {
  setPokemonSearchDataset,
  type PokemonSearchDataset,
} from './accelerated-adapter';
import type { SearchOption } from './action';

const connectionString = process.env.PTCG_SEARCH_TEST_DATABASE_URL
  ?? process.env.PTCG_PROJECTION_TEST_DATABASE_URL;
const database = connectionString == null ? null : createDb(connectionString);
const describePostgres = database == null ? describe.skip : describe;

const dataVersion = 'fixture-version';
const pgFingerprint = 'a'.repeat(64);
const activeDataset: PokemonSearchDataset = {
  dataVersion,
  pgFingerprint,
  releaseHash: null,
  ready:       true,
};

const keyA = `aa/${'a'.repeat(64)}.avif`;

const cleanTables = `TRUNCATE
  pokemon.search_costs,
  pokemon.search_card_candidate_prints,
  pokemon.search_card_localization_texts,
  pokemon.search_card_localization_moves,
  pokemon.search_card_localizations,
  pokemon.search_card_modifiers,
  pokemon.search_card_attacks,
  pokemon.search_cards,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards,
  public.search_publication_metadata
  CASCADE`;

/** Prints fixture card facts shared by domain and projection seeds. */
const domainCards = [
  {
    cardId:     'card-a',
    ambit:      'primary' as const,
    kind:       'pokemon' as const,
    subtype:    'Basic',
    markers:    ['Rapid Strike'],
    stage:      'Basic',
    level:      0,
    hp:         60,
    types:      ['Lightning'],
    abilities:  [{ label: 'Ability' }],
    attacks:    [{ label: null, cost: ['Lightning'], damage: '20' }],
    weakness:   [{ type: 'Fighting', value: '×2' }, { type: 'Water', value: '×2' }],
    resistance: [{ type: 'Psychic', value: '-30' }],
    retreat:    1,
  },
  {
    cardId:     'card-b',
    ambit:      'primary' as const,
    kind:       'trainer' as const,
    subtype:    'Supporter',
    markers:    ['ACE Spec'],
    stage:      null,
    level:      null,
    hp:         null,
    types:      [],
    abilities:  [],
    attacks:    [],
    weakness:   [],
    resistance: [],
    retreat:    0,
  },
  {
    cardId:     'card-c',
    ambit:      'full' as const,
    kind:       'pokemon' as const,
    subtype:    'Basic',
    markers:    [],
    stage:      'Basic',
    level:      null,
    hp:         90,
    types:      ['Colorless'],
    abilities:  [],
    attacks:    [],
    weakness:   [],
    resistance: [],
    retreat:    null,
  },
];

/** Prints fixture print facts shared by domain and candidate seeds. */
const domainPrints = [
  {
    cardId:         'card-a',
    set:            'english/test-set',
    number:         '002/010',
    lang:           'en' as const,
    releaseDate:    '2024-01-01',
    rarity:         'Common',
    regulationMark: 'G',
    stamp:          null,
    edition:        null,
    illustrationId: null,
    artists:        [],
    species:        [],
    imageKey:       keyA,
    imageWidth:     600,
    imageHeight:    840,
    pieceFormat:    null,
  },
  {
    cardId:         'card-a',
    set:            'japanese/test-set',
    number:         '001/010',
    lang:           'ja' as const,
    releaseDate:    '2023-06-01',
    rarity:         'Illustration Rare',
    regulationMark: 'G',
    stamp:          'play_pokemon_stamp',
    edition:        null,
    illustrationId: null,
    artists:        [],
    species:        [],
    imageKey:       null,
    imageWidth:     null,
    imageHeight:    null,
    pieceFormat:    null,
  },
  {
    cardId:         'card-b',
    set:            'english/test-set',
    number:         '003/010',
    lang:           'en' as const,
    releaseDate:    '2024-01-01',
    rarity:         'Common',
    regulationMark: 'H',
    stamp:          null,
    edition:        null,
    illustrationId: null,
    artists:        [],
    species:        [],
    imageKey:       null,
    imageWidth:     null,
    imageHeight:    null,
    pieceFormat:    null,
  },
  {
    cardId:         'card-c',
    set:            'english/test-set',
    number:         '004/010',
    lang:           'en' as const,
    releaseDate:    '2024-01-01',
    rarity:         'Common',
    regulationMark: null,
    stamp:          null,
    edition:        null,
    illustrationId: null,
    artists:        [],
    species:        [],
    imageKey:       null,
    imageWidth:     null,
    imageHeight:    null,
    pieceFormat:    null,
  },
];

const domainLocalizations = [
  {
    cardId:      'card-a',
    locale:      'en' as const,
    name:        'Alpha Mouse',
    rubyName:    'Alpha',
    evolvesFrom: 'Pre',
    abilities:   [{ name: 'Overcharge', text: 'ability body' }],
    attacks:     [{ name: 'Quick Attack', text: 'attack body' }],
    effect:      ['effect body'],
    rules:       [{ label: 'Rule', text: 'rule body' }],
  },
  {
    cardId:      'card-a',
    locale:      'ja' as const,
    name:        'アルファ',
    rubyName:    null,
    evolvesFrom: null,
    abilities:   [],
    attacks:     [{ name: 'でんげき', text: 'ja attack' }],
    effect:      ['ja effect'],
    rules:       [],
  },
  {
    cardId:      'card-b',
    locale:      'en' as const,
    name:        'Beta Card',
    rubyName:    null,
    evolvesFrom: null,
    abilities:   [],
    attacks:     [],
    effect:      ['beta effect'],
    rules:       [],
  },
  {
    cardId:      'card-c',
    locale:      'en' as const,
    name:        'Delta Prize',
    rubyName:    null,
    evolvesFrom: null,
    abilities:   [],
    attacks:     [],
    effect:      ['delta effect'],
    rules:       [],
  },
];

/** Seeds matching domain and projection rows for accelerated parity checks. */
async function seedParityFixture() {
  const db = database!;
  const emptyResources = {
    defaultKey:        null,
    finishKeys:        {},
    defaultDimensions: null,
    finishDimensions:  {},
  };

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
    { setId: 'japanese/test-set', lang: 'ja', name: 'テストセット' },
    { setId: 'japanese/test-set', lang: 'en', name: 'Japanese Test Set' },
  ]);
  await db.insert(Card).values(domainCards);
  await db.insert(CardLocalization).values(domainLocalizations);
  await db.insert(Print).values(domainPrints.map(row => ({
    cardId:         row.cardId,
    set:            row.set,
    number:         row.number,
    lang:           row.lang,
    releaseDate:    row.releaseDate,
    rarity:         row.rarity,
    regulationMark: row.regulationMark,
    stamp:          row.stamp,
    edition:        row.edition,
    artists:        row.artists,
    species:        row.species,
    pieceFormat:    row.pieceFormat,
    imageResources: row.imageKey == null
      ? emptyResources
      : {
        ...emptyResources,
        defaultKey:        row.imageKey,
        defaultDimensions: { width: row.imageWidth!, height: row.imageHeight! },
      },
  })));

  await db.insert(SearchCard).values([
    {
      cardId:      'card-a',
      ambit:       'primary',
      kind:        'pokemon',
      subtype:     'Basic',
      markers:     ['Rapid Strike'],
      stage:       'Basic',
      level:       0,
      hp:          60,
      types:       ['Lightning'],
      retreat:     1,
      retreatCost: '{C}',
      printLangs:  ['en', 'ja'],
    },
    {
      cardId:      'card-b',
      ambit:       'primary',
      kind:        'trainer',
      subtype:     'Supporter',
      markers:     ['ACE Spec'],
      stage:       null,
      level:       null,
      hp:          null,
      types:       [],
      retreat:     0,
      retreatCost: null,
      printLangs:  ['en'],
    },
    {
      cardId:      'card-c',
      ambit:       'full',
      kind:        'pokemon',
      subtype:     'Basic',
      markers:     [],
      stage:       'Basic',
      level:       null,
      hp:          90,
      types:       ['Colorless'],
      retreat:     null,
      retreatCost: null,
      printLangs:  ['en'],
    },
  ]);
  await db.insert(SearchCardAttack).values([{
    cardId:         'card-a',
    position:       0,
    cost:           '{L}',
    damage:         '20',
    damageValue:    20,
    damageModifier: null,
  }]);
  await db.insert(SearchCardModifier).values([
    { cardId: 'card-a', kind: 'weakness', position: 0, type: 'F', valueKind: '×', valueText: '×2', valueAmount: 2 },
    { cardId: 'card-a', kind: 'weakness', position: 1, type: 'W', valueKind: '×', valueText: '×2', valueAmount: 2 },
    { cardId: 'card-a', kind: 'resistance', position: 0, type: 'P', valueKind: '-', valueText: '-30', valueAmount: 30 },
  ]);
  await db.insert(SearchCardLocalization).values(domainLocalizations.map(row => ({
    cardId:      row.cardId,
    locale:      row.locale,
    name:        row.name,
    rubyName:    row.rubyName,
    evolvesFrom: row.evolvesFrom,
  })));
  await db.insert(SearchCardLocalizationMove).values([
    { cardId: 'card-a', locale: 'en', kind: 'attack', position: 0, name: 'Quick Attack', text: 'attack body' },
    { cardId: 'card-a', locale: 'en', kind: 'ability', position: 0, name: 'Overcharge', text: 'ability body' },
    { cardId: 'card-a', locale: 'ja', kind: 'attack', position: 0, name: 'でんげき', text: 'ja attack' },
  ]);
  await db.insert(SearchCardLocalizationText).values([
    { cardId: 'card-a', locale: 'en', kind: 'effect', position: 0, label: null, text: 'effect body' },
    { cardId: 'card-a', locale: 'en', kind: 'rule', position: 0, label: 'Rule', text: 'rule body' },
    { cardId: 'card-a', locale: 'ja', kind: 'effect', position: 0, label: null, text: 'ja effect' },
    { cardId: 'card-b', locale: 'en', kind: 'effect', position: 0, label: null, text: 'beta effect' },
    { cardId: 'card-c', locale: 'en', kind: 'effect', position: 0, label: null, text: 'delta effect' },
  ]);

  const setNames: Record<string, Record<string, string>> = {
    'english/test-set':  { en: 'Test Set' },
    'japanese/test-set': { ja: 'テストセット', en: 'Japanese Test Set' },
  };
  const candidateRows: Array<typeof SearchCardCandidatePrint.$inferInsert> = domainCards.flatMap(card => {
    const prints = domainPrints.filter(print => print.cardId === card.cardId);
    if (prints.length === 0) {
      return [];
    }

    return mainLocale.options.flatMap(requestLocale => {
      const selected = selectDefaultPrint(prints, requestLocale);
      if (selected == null) {
        return [];
      }

      return [{
        cardId:         card.cardId,
        requestLocale,
        set:            selected.set,
        setCode:        selected.set === 'english/test-set' ? 'TST' : 'JP-TST',
        setName:        setNames[selected.set]?.[requestLocale] ?? setNames[selected.set]?.en ?? null,
        number:         selected.number,
        lang:           selected.lang,
        rarity:         selected.rarity,
        regulationMark: selected.regulationMark,
        stamp:          selected.stamp,
        edition:        selected.edition,
        releaseDate:    selected.releaseDate,
        pieceFormat:    selected.pieceFormat,
        imageKey:       selected.imageKey,
        imageWidth:     selected.imageWidth,
        imageHeight:    selected.imageHeight,
      }];
    });
  });
  await db.insert(SearchCardCandidatePrint).values(candidateRows);
  await db.insert(SearchCost).values([
    { cost: '{C}', tokens: ['C'], g: 0, r: 0, w: 0, l: 0, p: 0, f: 0, d: 0, m: 0, y: 0, n: 0, c: 1, specials: [] },
    { cost: '{L}', tokens: ['L'], g: 0, r: 0, w: 0, l: 1, p: 0, f: 0, d: 0, m: 0, y: 0, n: 0, c: 0, specials: [] },
  ]);
  await db.insert(SearchPublicationMetadata).values({
    game:            'pokemon',
    dataVersion,
    pgFingerprint,
    releaseHash:     null,
    schemaVersion:   1,
    ready:           true,
    plannerMetadata: {},
  });
}

/** Runs one search action with either the accelerated dataset or the original path. */
async function run(
  mode: 'search' | 'essential',
  q: string,
  options: Partial<SearchOption>,
  dataset: PokemonSearchDataset | null,
) {
  setPokemonSearchDataset(dataset);
  const result = await search.search(mode, q, {
    page:     1,
    pageSize: 20,
    lang:     'en',
    dsl:      q,
    database: database!,
    ...options,
  });
  if (result.result) {
    result.result.elapsed = 0;
  }
  return result;
}

beforeEach(async () => {
  if (database == null) {
    return;
  }

  await assertDisposableTestDatabase(database);
  await database.$client.unsafe(cleanTables);
  await seedParityFixture();
});

afterEach(() => setPokemonSearchDataset(null));

afterAll(async () => {
  await database?.$client.end({ timeout: 1 });
});

describePostgres('Pokémon accelerated search parity', () => {
  test('matches original results, ordering, totals, ambit, and display prints', async () => {
    const cases: Array<{ q: string, options?: Partial<SearchOption> }> = [
      { q: 'name:Alpha' },
      { q: 'name:Alpha', options: { lang: 'zhs' } },
      { q: 'name:アルファ' },
      { q: 'text:attack body' },
      { q: 'text:ja effect' },
      { q: 'ruby:Alpha' },
      { q: 'attack:"Quick Attack" attack-cost:L attack-damage:20' },
      { q: '!attack:"Quick Attack"' },
      { q: 'ability:"Overcharge"' },
      { q: 'rule:rule body' },
      { q: 'evolves-from:Pre' },
      { q: 'kind:pokemon' },
      { q: '!kind:pokemon' },
      { q: 'type:Lightning' },
      { q: 't:L' },
      { q: 'subtype:basic' },
      { q: 'marker:rapid-strike' },
      { q: 'stage:basic' },
      { q: 'level:0' },
      { q: 'hp>=60' },
      { q: 'retreat:0' },
      { q: 'retreat={0}' },
      { q: 'weakness:Fx2,W' },
      { q: 'weakness>Fx2' },
      { q: 'resistance>F-20' },
      { q: 'resistance:P-30' },
      { q: 'lang:ja name:Alpha' },
      { q: '!lang:en name:Alpha' },
      { q: 'name:Alpha order:name-' },
      { q: 'text:body order:hp-' },
      { q: 'name:Alpha', options: { pageSize: 1, page: 2 } },
      { q: 'name:Delta Prize' },
      { q: 'name:Delta Prize ambit:primary' },
      { q: 'set:TST' },
      { q: 'name:Alpha set:TST' },
    ];

    for (const { q, options } of cases) {
      const original = await run('essential', q, options ?? {}, null);
      const accelerated = await run('essential', q, options ?? {}, activeDataset);
      expect(accelerated, q).toEqual(original);
    }
  });

  test('keeps complete basic rows identical through projected display print references', async () => {
    for (const q of ['name:Alpha', 'text:ja effect', 'attack:"Quick Attack" attack-cost:L', 'name:Delta Prize']) {
      const original = await run('search', q, { lang: 'zhs' }, null);
      const accelerated = await run('search', q, { lang: 'zhs' }, activeDataset);
      expect(accelerated, q).toEqual(original);
    }
  });

  test('falls back without stale results when the publication fingerprint does not match', async () => {
    setPokemonSearchDataset({
      dataVersion,
      pgFingerprint: 'b'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });
    const result = await search.search('essential', 'name:Alpha', {
      page:     1,
      pageSize: 20,
      lang:     'en',
      dsl:      'name:Alpha',
      database: database!,
    });
    expect(result.errors ?? []).toHaveLength(0);
    expect(result.result?.result.map(item => item.cardId)).toContain('card-a');
    expect(result.result?.ambit).toBe('primary');
  });
});
