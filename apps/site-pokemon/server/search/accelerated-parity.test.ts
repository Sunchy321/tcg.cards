import { DatabaseSync } from 'node:sqlite';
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
import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';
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
const D1_RELEASE_HASH = 'd'.repeat(64);
const activeDataset: PokemonSearchDataset = {
  dataVersion,
  pgFingerprint,
  releaseHash: null,
  ready:       true,
};
const d1Dataset: PokemonSearchDataset = {
  dataVersion,
  pgFingerprint,
  releaseHash: D1_RELEASE_HASH,
  ready:       true,
};

const D1_DDL = `
CREATE TABLE pokemon_search_cards (
  card_id TEXT PRIMARY KEY, ambit TEXT NOT NULL, kind TEXT NOT NULL, subtype TEXT,
  stage TEXT, level INTEGER, hp INTEGER, retreat INTEGER, retreat_cost TEXT
);
CREATE TABLE pokemon_search_card_values (
  card_id TEXT NOT NULL, field TEXT NOT NULL, position INTEGER NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (card_id, field, position)
);
CREATE TABLE pokemon_search_card_attacks (
  card_id TEXT NOT NULL, position INTEGER NOT NULL, cost TEXT NOT NULL, damage TEXT,
  damage_value INTEGER, damage_modifier TEXT, PRIMARY KEY (card_id, position)
);
CREATE TABLE pokemon_search_card_modifiers (
  card_id TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL, type TEXT NOT NULL,
  value_kind TEXT, value_text TEXT, value_amount INTEGER, PRIMARY KEY (card_id, kind, position)
);
CREATE TABLE pokemon_search_costs (
  cost TEXT PRIMARY KEY,
  g INTEGER NOT NULL, r INTEGER NOT NULL, w INTEGER NOT NULL, l INTEGER NOT NULL,
  p INTEGER NOT NULL, f INTEGER NOT NULL, d INTEGER NOT NULL, m INTEGER NOT NULL,
  y INTEGER NOT NULL, n INTEGER NOT NULL, c INTEGER NOT NULL
);
CREATE TABLE pokemon_search_cost_specials (
  cost TEXT NOT NULL, symbol TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (cost, symbol)
);
CREATE TABLE pokemon_search_card_localizations (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, name TEXT NOT NULL, ruby_name TEXT,
  evolves_from TEXT, PRIMARY KEY (card_id, locale)
);
CREATE TABLE pokemon_search_card_localization_moves (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL,
  name TEXT NOT NULL, text TEXT, PRIMARY KEY (card_id, locale, kind, position)
);
CREATE TABLE pokemon_search_card_localization_texts (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL,
  label TEXT, text TEXT NOT NULL, PRIMARY KEY (card_id, locale, kind, position)
);
CREATE TABLE pokemon_search_card_candidates (
  card_id TEXT NOT NULL, request_locale TEXT NOT NULL, "set" TEXT NOT NULL, set_code TEXT,
  set_name TEXT, number TEXT NOT NULL, lang TEXT NOT NULL, rarity TEXT,
  regulation_mark TEXT, stamp TEXT, edition TEXT, release_date TEXT, piece_format TEXT,
  image_key TEXT, image_width INTEGER, image_height INTEGER,
  PRIMARY KEY (card_id, request_locale)
);
CREATE TABLE pokemon_search_text_rows (
  text_id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, locale TEXT NOT NULL,
  kind TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL
);
CREATE TABLE pokemon_search_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

let d1Database: DatabaseSync | null = null;
let d1Binding: ReturnType<typeof nodeSqliteD1Binding> | null = null;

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

/** Seeds the same fixture rows into an in-memory D1 snapshot database. */
function seedD1Fixture(): ReturnType<typeof nodeSqliteD1Binding> {
  const database = new DatabaseSync(':memory:');
  database.exec(D1_DDL);
  const insertCard = database.prepare(`
    INSERT INTO pokemon_search_cards (card_id, ambit, kind, subtype, stage, level, hp, retreat, retreat_cost)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insertCard.run('card-a', 'primary', 'pokemon', 'Basic', 'Basic', 0, 60, 1, '{C}');
  insertCard.run('card-b', 'primary', 'trainer', 'Supporter', null, null, null, 0, null);
  insertCard.run('card-c', 'full', 'pokemon', 'Basic', 'Basic', null, 90, null, null);

  const insertValue = database.prepare(
    'INSERT INTO pokemon_search_card_values (card_id, field, position, value) VALUES (?, ?, ?, ?)',
  );
  for (const row of [
    ['card-a', 'type', 0, 'Lightning'],
    ['card-a', 'marker', 0, 'Rapid Strike'],
    ['card-a', 'print-lang', 0, 'en'],
    ['card-a', 'print-lang', 1, 'ja'],
    ['card-b', 'marker', 0, 'ACE Spec'],
    ['card-b', 'print-lang', 0, 'en'],
    ['card-c', 'type', 0, 'Colorless'],
    ['card-c', 'print-lang', 0, 'en'],
  ] as const) {
    insertValue.run(...row);
  }

  database.prepare(`
    INSERT INTO pokemon_search_card_attacks (card_id, position, cost, damage, damage_value, damage_modifier)
    VALUES (?, ?, ?, ?, ?, ?)`).run('card-a', 0, '{L}', '20', 20, null);

  const insertModifier = database.prepare(`
    INSERT INTO pokemon_search_card_modifiers (card_id, kind, position, type, value_kind, value_text, value_amount)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (const row of [
    ['card-a', 'weakness', 0, 'F', '×', '×2', 2],
    ['card-a', 'weakness', 1, 'W', '×', '×2', 2],
    ['card-a', 'resistance', 0, 'P', '-', '-30', 30],
  ] as const) {
    insertModifier.run(...row);
  }

  const insertCost = database.prepare(`
    INSERT INTO pokemon_search_costs (cost, g, r, w, l, p, f, d, m, y, n, c)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  insertCost.run('{C}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1);
  insertCost.run('{L}', 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0);

  const insertLocalization = database.prepare(`
    INSERT INTO pokemon_search_card_localizations (card_id, locale, name, ruby_name, evolves_from)
    VALUES (?, ?, ?, ?, ?)`);
  for (const row of [
    ['card-a', 'en', 'Alpha Mouse', 'Alpha', 'Pre'],
    ['card-a', 'ja', 'アルファ', null, null],
    ['card-b', 'en', 'Beta Card', null, null],
    ['card-c', 'en', 'Delta Prize', null, null],
  ] as const) {
    insertLocalization.run(...row);
  }

  const insertMove = database.prepare(`
    INSERT INTO pokemon_search_card_localization_moves (card_id, locale, kind, position, name, text)
    VALUES (?, ?, ?, ?, ?, ?)`);
  for (const row of [
    ['card-a', 'en', 'ability', 0, 'Overcharge', 'ability body'],
    ['card-a', 'en', 'attack', 0, 'Quick Attack', 'attack body'],
    ['card-a', 'ja', 'attack', 0, 'でんげき', 'ja attack'],
  ] as const) {
    insertMove.run(...row);
  }

  const insertText = database.prepare(`
    INSERT INTO pokemon_search_card_localization_texts (card_id, locale, kind, position, label, text)
    VALUES (?, ?, ?, ?, ?, ?)`);
  for (const row of [
    ['card-a', 'en', 'effect', 0, null, 'effect body'],
    ['card-a', 'en', 'rule', 0, 'Rule', 'rule body'],
    ['card-a', 'ja', 'effect', 0, null, 'ja effect'],
    ['card-b', 'en', 'effect', 0, null, 'beta effect'],
    ['card-c', 'en', 'effect', 0, null, 'delta effect'],
  ] as const) {
    insertText.run(...row);
  }

  const setNames: Record<string, Record<string, string>> = {
    'english/test-set':  { en: 'Test Set' },
    'japanese/test-set': { ja: 'テストセット', en: 'Japanese Test Set' },
  };
  const insertCandidate = database.prepare(`
    INSERT INTO pokemon_search_card_candidates (
      card_id, request_locale, "set", set_code, set_name, number, lang, rarity,
      regulation_mark, stamp, edition, release_date, piece_format,
      image_key, image_width, image_height
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const card of domainCards) {
    const cardPrints = domainPrints.filter(print => print.cardId === card.cardId);
    for (const requestLocale of mainLocale.options) {
      const selected = selectDefaultPrint(cardPrints, requestLocale);
      if (selected == null) continue;
      insertCandidate.run(
        card.cardId,
        requestLocale,
        selected.set,
        selected.set === 'english/test-set' ? 'TST' : 'JP-TST',
        setNames[selected.set]?.[requestLocale] ?? setNames[selected.set]?.en ?? null,
        selected.number,
        selected.lang,
        selected.rarity,
        selected.regulationMark,
        selected.stamp,
        selected.edition,
        selected.releaseDate,
        selected.pieceFormat,
        selected.imageKey,
        selected.imageWidth,
        selected.imageHeight,
      );
    }
  }

  const insertMeta = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
  insertMeta.run('data_version', dataVersion);
  insertMeta.run('release_hash', D1_RELEASE_HASH);
  insertMeta.run('schema_version', '1');
  insertMeta.run('ready', '1');

  d1Database = database;
  d1Binding = nodeSqliteD1Binding(database);
  return d1Binding;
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
  if (d1Database != null) {
    d1Database.close();
  }
  seedD1Fixture();
});

afterEach(() => setPokemonSearchDataset(null));

afterAll(async () => {
  d1Database?.close();
  d1Database = null;
  d1Binding = null;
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
      const d1 = await run('essential', q, { ...(options ?? {}), d1: d1Binding! }, d1Dataset);
      expect(d1, q).toEqual(original);
    }
  });

  test('keeps complete basic rows identical through projected display print references', async () => {
    for (const q of ['name:Alpha', 'text:ja effect', 'attack:"Quick Attack" attack-cost:L', 'name:Delta Prize']) {
      const original = await run('search', q, { lang: 'zhs' }, null);
      const accelerated = await run('search', q, { lang: 'zhs' }, activeDataset);
      expect(accelerated, q).toEqual(original);
      const d1 = await run('search', q, { lang: 'zhs', d1: d1Binding! }, d1Dataset);
      expect(d1, q).toEqual(original);
    }
  });

  test('falls back without stale results when the D1 snapshot is missing or mismatched', async () => {
    const original = await run('essential', 'name:Alpha', { lang: 'en' }, null);

    d1Database!.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run('m'.repeat(64), 'release_hash');
    const mismatch = await run('essential', 'name:Alpha', { lang: 'en', d1: d1Binding! }, d1Dataset);
    expect(mismatch).toEqual(original);

    const empty = new DatabaseSync(':memory:');
    try {
      const missing = await run('essential', 'name:Alpha', {
        lang: 'en',
        d1:   nodeSqliteD1Binding(empty),
      }, d1Dataset);
      expect(missing).toEqual(original);
    } finally {
      empty.close();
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
