import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';
import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { QueryRequest } from '#search/logical';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';

import { mainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { EssentialNormalResult } from '@tcg-cards/model/pokemon/schema/search';
import { selectDefaultPrint } from '@tcg-cards/shared/pokemon/print-selection';

import { setPokemonSearchDataset } from '../accelerated-adapter';
import type { SearchOption } from '../action';
import * as commands from '../command-list';
import { PokemonD1EssentialSearchAdapter } from './adapter';

const DDL = `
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
CREATE VIRTUAL TABLE pokemon_search_text_fts USING fts5(
  body, content='pokemon_search_text_rows', content_rowid='text_id', tokenize='trigram'
);
`;

const DATA_VERSION = 'v1';
const RELEASE_HASH = 'r'.repeat(64);

type PrintFixture = {
  cardId:         string;
  set:            string;
  number:         string;
  lang:           string;
  releaseDate:    string;
  rarity:         string;
  stamp:          string | null;
  regulationMark: string | null;
  illustrationId: string | null;
  imageKey:       string | null;
  imageWidth:     number | null;
  imageHeight:    number | null;
};

const prints: PrintFixture[] = [
  {
    cardId:         'card-a', set:            'english/test-set', number:         '002/010', lang:           'en',
    releaseDate:    '2024-01-01', rarity:         'Common', stamp:          null, regulationMark: 'G',
    illustrationId: null,
    imageKey:       'aa/image.avif', imageWidth:     600, imageHeight:    840,
  },
  {
    cardId:         'card-a', set:            'japanese/test-set', number:         '001/010', lang:           'ja',
    releaseDate:    '2023-06-01', rarity:         'Illustration Rare', stamp:          'play_pokemon_stamp',
    regulationMark: 'G', imageKey:       null, imageWidth:     null, imageHeight:    null,
    illustrationId: null,
  },
  {
    cardId:         'card-b', set:            'english/test-set', number:         '003/010', lang:           'en',
    releaseDate:    '2024-01-01', rarity:         'Common', stamp:          null, regulationMark: 'H',
    illustrationId: null,
    imageKey:       null, imageWidth:     null, imageHeight:    null,
  },
  {
    cardId:         'card-c', set:            'english/test-set', number:         '004/010', lang:           'en',
    releaseDate:    '2024-01-01', rarity:         'Common', stamp:          null, regulationMark: null,
    illustrationId: null,
    imageKey:       null, imageWidth:     null, imageHeight:    null,
  },
  {
    cardId:         'card-d', set:            'english/test-set', number:         '005/010', lang:           'en',
    releaseDate:    '2024-02-01', rarity:         'Rare', stamp:          null, regulationMark: 'G',
    illustrationId: null,
    imageKey:       'bb/image.avif', imageWidth:     600, imageHeight:    840,
  },
  {
    cardId:         'card-d', set:            'japanese/test-set', number:         '002/010', lang:           'ja',
    releaseDate:    '2023-07-01', rarity:         'Rare', stamp:          null, regulationMark: 'G',
    illustrationId: null,
    imageKey:       null, imageWidth:     null, imageHeight:    null,
  },
];

const setInfo = new Map([
  ['english/test-set', { code: 'TST', names: { en: 'Test Set', ja: 'Test Set' } }],
  ['japanese/test-set', { code: 'JP-TST', names: { en: 'Japanese Test Set', ja: 'テストセット' } }],
]);

/** Builds one populated in-memory D1 snapshot fixture. */
function createFixture(): { database: DatabaseSync, binding: ReturnType<typeof nodeSqliteD1Binding> } {
  const database = new DatabaseSync(':memory:');
  database.exec(DDL);

  const insertCard = database.prepare(`
    INSERT INTO pokemon_search_cards (card_id, ambit, kind, subtype, stage, level, hp, retreat, retreat_cost)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const row of [
    ['card-a', 'primary', 'pokemon', 'Basic', 'Basic', 0, 60, 1, '{C}'],
    ['card-b', 'primary', 'trainer', 'Supporter', null, null, null, 0, null],
    ['card-c', 'full', 'pokemon', 'Basic', 'Basic', null, 90, null, null],
    ['card-d', 'primary', 'pokemon', 'Stage 1', 'Stage 1', 1, 120, 2, '{C}{C}'],
  ] as const) {
    insertCard.run(...row);
  }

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
    ['card-d', 'type', 0, 'Fire'],
    ['card-d', 'type', 1, 'Water'],
    ['card-d', 'marker', 0, 'Single Strike'],
    ['card-d', 'marker', 1, 'Tera'],
    ['card-d', 'print-lang', 0, 'en'],
    ['card-d', 'print-lang', 1, 'ja'],
  ] as const) {
    insertValue.run(...row);
  }

  const insertAttack = database.prepare(
    'INSERT INTO pokemon_search_card_attacks (card_id, position, cost, damage, damage_value, damage_modifier) VALUES (?, ?, ?, ?, ?, ?)',
  );
  insertAttack.run('card-a', 0, '{L}', '20', 20, null);
  insertAttack.run('card-d', 0, '{R}{C}', '80×', 80, '×');
  insertAttack.run('card-d', 1, '{0}', null, null, null);

  const insertModifier = database.prepare(
    'INSERT INTO pokemon_search_card_modifiers (card_id, kind, position, type, value_kind, value_text, value_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  for (const row of [
    ['card-a', 'weakness', 0, 'F', '×', '×2', 2],
    ['card-a', 'weakness', 1, 'W', '×', '×2', 2],
    ['card-a', 'resistance', 0, 'P', '-', '-30', 30],
    ['card-d', 'weakness', 0, 'W', '×', '×2', 2],
    ['card-d', 'resistance', 0, 'F', '-', '-20', 20],
    ['card-d', 'resistance', 1, 'P', '-', '-30', 30],
  ] as const) {
    insertModifier.run(...row);
  }

  const insertCost = database.prepare(
    'INSERT INTO pokemon_search_costs (cost, g, r, w, l, p, f, d, m, y, n, c) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  for (const row of [
    ['{C}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    ['{C}{C}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
    ['{L}', 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    ['{R}{C}', 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    ['{0}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ] as const) {
    insertCost.run(...row);
  }
  database.prepare('INSERT INTO pokemon_search_cost_specials (cost, symbol, count) VALUES (?, ?, ?)')
    .run('{0}', '0', 1);

  const insertLocalization = database.prepare(
    'INSERT INTO pokemon_search_card_localizations (card_id, locale, name, ruby_name, evolves_from) VALUES (?, ?, ?, ?, ?)',
  );
  for (const row of [
    ['card-a', 'en', 'Alpha Mouse', 'Alpha', 'Pre'],
    ['card-a', 'ja', 'アルファ', null, null],
    ['card-b', 'en', 'Beta Card', null, null],
    ['card-c', 'en', 'Delta Prize', null, null],
    ['card-d', 'en', 'Delta Dragon', null, 'Beta Card'],
    ['card-d', 'ja', 'デルタ', null, null],
  ] as const) {
    insertLocalization.run(...row);
  }

  const insertMove = database.prepare(
    'INSERT INTO pokemon_search_card_localization_moves (card_id, locale, kind, position, name, text) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const row of [
    ['card-a', 'en', 'ability', 0, 'Overcharge', 'ability body'],
    ['card-a', 'en', 'attack', 0, 'Quick Attack', 'attack body'],
    ['card-a', 'ja', 'attack', 0, 'でんげき', 'ja attack'],
    ['card-d', 'en', 'ability', 0, 'Burning Aura', 'ability aura'],
    ['card-d', 'en', 'attack', 0, 'Flare Rush', 'flare body'],
    ['card-d', 'en', 'attack', 1, 'Free Move', 'free body'],
    ['card-d', 'ja', 'attack', 0, 'フレア', 'ja flare'],
  ] as const) {
    insertMove.run(...row);
  }

  const insertText = database.prepare(
    'INSERT INTO pokemon_search_card_localization_texts (card_id, locale, kind, position, label, text) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const row of [
    ['card-a', 'en', 'effect', 0, null, 'effect body'],
    ['card-a', 'en', 'rule', 0, 'Rule', 'rule body'],
    ['card-a', 'ja', 'effect', 0, null, 'ja effect'],
    ['card-b', 'en', 'effect', 0, null, 'beta effect'],
    ['card-c', 'en', 'effect', 0, null, 'delta effect'],
    ['card-d', 'en', 'effect', 0, null, 'effect one'],
    ['card-d', 'en', 'effect', 1, null, 'effect two'],
    ['card-d', 'en', 'rule', 0, 'Rule A', 'rule alpha'],
    ['card-d', 'en', 'rule', 1, 'Rule B', 'rule beta'],
  ] as const) {
    insertText.run(...row);
  }

  const insertCandidate = database.prepare(`
    INSERT INTO pokemon_search_card_candidates (
      card_id, request_locale, "set", set_code, set_name, number, lang, rarity,
      regulation_mark, stamp, edition, release_date, piece_format,
      image_key, image_width, image_height
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const cardIds = ['card-a', 'card-b', 'card-c', 'card-d'];
  for (const cardId of cardIds) {
    const cardPrints = prints.filter(print => print.cardId === cardId);
    for (const requestLocale of mainLocale.options) {
      const selected = selectDefaultPrint(cardPrints, requestLocale);
      if (selected == null) continue;
      const info = setInfo.get(selected.set)!;
      insertCandidate.run(
        cardId,
        requestLocale,
        selected.set,
        info.code,
        info.names[requestLocale as 'en' | 'ja'] ?? info.names.en,
        selected.number,
        selected.lang,
        selected.rarity,
        selected.regulationMark,
        selected.stamp,
        null,
        selected.releaseDate,
        null,
        selected.imageKey,
        selected.imageWidth,
        selected.imageHeight,
      );
    }
  }

  const insertMeta = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
  insertMeta.run('data_version', DATA_VERSION);
  insertMeta.run('release_hash', RELEASE_HASH);
  insertMeta.run('schema_version', '1');
  insertMeta.run('ready', '1');

  return { database, binding: nodeSqliteD1Binding(database) };
}

/** Resolves one DSL query into the request supplied to the adapter. */
function requestFor(dsl: string, options: Partial<SearchOption> = {}): QueryRequest {
  return resolveQueryRequest(
    simplify(new Parser(dsl).parse()),
    Object.values(commands) as CommonServerCommand[],
    {
      sort:     [{ kind: 'request', field: 'order', value: options.orderBy ?? 'name+' }],
      lang:     options.lang ?? 'en',
      page:     options.page ?? 1,
      pageSize: options.pageSize ?? 20,
      total:    true,
      group:    null,
      ambit:    options.ambit ?? null,
    },
  );
}

/** Builds adapter options matching the site search procedure defaults. */
function optionsFor(dsl: string, overrides: Partial<SearchOption> = {}): SearchOption {
  return {
    page:     1,
    pageSize: 20,
    lang:     'en',
    dsl,
    ...overrides,
  };
}

/** Tracks PostgreSQL fallback calls without requiring a live database. */
function fallbackTracker() {
  const calls: QueryRequest[] = [];
  const original = async (request: QueryRequest, options: SearchOption): Promise<EssentialNormalResult> => {
    calls.push(request);
    return {
      result:    [],
      total:     0,
      page:      options.page,
      totalPage: 0,
      elapsed:   0,
      ambit:     'primary',
    };
  };
  return { calls, original };
}

describe('Pokémon D1 search adapter', () => {
  let fixture: { database: DatabaseSync, binding: ReturnType<typeof nodeSqliteD1Binding> };
  let tracker: ReturnType<typeof fallbackTracker>;
  let adapter: PokemonD1EssentialSearchAdapter;

  beforeEach(() => {
    fixture = createFixture();
    tracker = fallbackTracker();
    adapter = new PokemonD1EssentialSearchAdapter(tracker.original);
    setPokemonSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: 'f'.repeat(64),
      releaseHash:   RELEASE_HASH,
      ready:         true,
    });
  });

  afterEach(() => {
    fixture.database.close();
    setPokemonSearchDataset(null);
  });

  /** Runs one query against the fixture with the D1 binding. */
  function search(dsl: string, overrides: Partial<SearchOption> = {}) {
    const options = optionsFor(dsl, { d1: fixture.binding, ...overrides });
    return adapter.execute(requestFor(dsl, options), options);
  }

  test('plans exact coverage for supported card, text, cost, modifier, and language queries', () => {
    for (const dsl of [
      'alpha',
      'name:Alpha',
      'text:attack body',
      'attack:"Quick Attack"',
      'attack-cost:RC',
      'attack-damage:80×',
      'ability:"Burning Aura"',
      'rule:"rule alpha"',
      'evolves-from:"Beta Card"',
      'kind:pokemon',
      'type:fire',
      't:W',
      'subtype:stage-1',
      'marker:tera',
      'stage:basic',
      'level:0',
      'hp>=60',
      'retreat=CC',
      'weakness=Fx2,W',
      'resistance>P-20',
      'lang:ja',
      'ambit:primary',
      'name:Alpha order:name-,hp+',
    ]) {
      expect(adapter.plan(requestFor(dsl, optionsFor(dsl))), dsl).toEqual({ type: 'exact' });
    }
  });

  test('routes print conditions, ruby, regex, and unsupported formats to the original PG path', () => {
    for (const dsl of [
      'set:TST',
      'number:001/010',
      'rarity:common',
      'regulation-mark:G',
      'stamp:prerelease',
      'edition:first_edition',
      'artist:someone',
      'release-date:2024',
      'piece-format:legend',
      'species:25',
      'form:pikachu',
      'ruby:Alpha',
      'name:/Alpha/',
      'text:/body/',
      'attack-damage~:^80',
      'name:Alpha set:TST',
      '!stamp:prerelease',
    ]) {
      const request = requestFor(dsl, optionsFor(dsl));
      expect(adapter.plan(request), dsl).toMatchObject({ type: 'original' });
    }
  });

  test('returns matching cards with localized names, projection arrays, and display print fields', async () => {
    const result = await search('name:Alpha');
    expect(result.total).toBe(1);
    expect(result.ambit).toBe('primary');
    expect(result.result).toEqual([{
      cardId:   'card-a',
      ambit:    'primary',
      locale:   'en',
      name:     'Alpha Mouse',
      rubyName: 'Alpha',
      kind:     'pokemon',
      subtype:  'Basic',
      markers:  ['Rapid Strike'],
      stage:    'Basic',
      level:    0,
      hp:       60,
      types:    ['Lightning'],
      retreat:  1,
      print:    {
        set:            'english/test-set',
        setCode:        'TST',
        setName:        'Test Set',
        number:         '002/010',
        lang:           'en',
        rarity:         'Common',
        regulationMark: 'G',
        stamp:          null,
        edition:        null,
        releaseDate:    '2024-01-01',
        pieceFormat:    null,
        image:          { key: 'aa/image.avif', width: 600, height: 840 },
      },
    }]);

    const fallbackDisplay = await search('name:Alpha', { lang: 'zhs' });
    expect(fallbackDisplay.result[0]).toMatchObject({ locale: 'ja', name: 'アルファ' });
    expect(fallbackDisplay.result[0]?.print).toMatchObject({
      set:     'japanese/test-set',
      lang:    'ja',
      setCode: 'JP-TST',
    });
  });

  test('matches literal text, names, attacks, abilities, rules, and evolves-from with same-record semantics', async () => {
    expect((await search('text:"attack body"')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('rule:"rule beta"')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('ability:"Burning Aura"')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('evolves-from:"Beta Card"')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('name:"Alpha Mouse"')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('name="Alpha Mouse"')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('name:alpha mouse')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('name:アルファ text:"ja effect"')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('name:Alpha text:"ja effect"')).result).toEqual([]);
    expect((await search('text:"effect one\neffect two"')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('rule:"rule alpha\nrule beta"')).result.map(item => item.cardId)).toEqual(['card-d']);
  });

  test('matches attack name, cost, and damage on the same attack row', async () => {
    expect((await search('attack:"Flare Rush" attack-cost:RC attack-damage:80×')).result.map(item => item.cardId))
      .toEqual(['card-d']);
    expect((await search('attack:"Flare Rush" attack-cost:0')).result).toEqual([]);
    expect((await search('attack:"Free Move" attack-cost:{0}')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('attack-cost:0')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('attack-cost>=R')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('attack-damage>=30')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('attack-damage:80×')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('!attack-cost:R kind:pokemon ambit:full')).result.map(item => item.cardId))
      .toEqual(['card-a', 'card-c']);
    expect((await search('!attack:"Quick Attack" kind:pokemon ambit:full')).result.map(item => item.cardId))
      .toEqual(['card-d', 'card-c']);
  });

  test('matches card facts, types, markers, stages, numbers, and retreat forms', async () => {
    expect((await search('kind:pokemon')).result.map(item => item.cardId)).toEqual(['card-a', 'card-d']);
    expect((await search('!kind:pokemon')).result.map(item => item.cardId)).toEqual(['card-b']);
    expect((await search('type:fire')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('t:W')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('type=fire')).result).toEqual([]);
    expect((await search('type=fire,water')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('type:F|W')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('marker:rapid-strike')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('marker:tera')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('marker=single-strike,tera')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('marker=single-strike')).result).toEqual([]);
    expect((await search('subtype:stage-1')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('subtype:stage_1')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('stage:basic')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('level:0')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('level>=1')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('level:null')).result.map(item => item.cardId)).toEqual(['card-b']);
    expect((await search('!level:0')).result.map(item => item.cardId)).toEqual(['card-b', 'card-d']);
    expect((await search('hp>=60')).result.map(item => item.cardId)).toEqual(['card-a', 'card-d']);
    expect((await search('retreat:0')).result).toEqual([]);
    expect((await search('retreat>=2')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('retreat=CC')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('retreat:null')).result.map(item => item.cardId)).toEqual(['card-b']);
  });

  test('matches weakness and resistance entries by type, value, count, and list', async () => {
    expect((await search('weakness:F')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('weakness>=2')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('weakness>=3')).result).toEqual([]);
    expect((await search('weakness=Fx2,W')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('weakness=W')).result.map(item => item.cardId)).toEqual(['card-a', 'card-d']);
    expect((await search('weakness=0')).result.map(item => item.cardId)).toEqual(['card-b']);
    expect((await search('resistance>P-20')).result.map(item => item.cardId)).toEqual(['card-a', 'card-d']);
    expect((await search('resistance:F')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('resistance=0')).result.map(item => item.cardId)).toEqual(['card-b']);
    expect((await search('resistance=F,P')).result.map(item => item.cardId)).toEqual(['card-d']);
    expect((await search('resistance>=2')).result.map(item => item.cardId)).toEqual(['card-d']);
  });

  test('matches localization and print languages with the Magic-style language oracle', async () => {
    expect((await search('lang:ja')).result.map(item => item.cardId)).toEqual(['card-a', 'card-d']);
    expect((await search('lang:en')).result.map(item => item.cardId))
      .toEqual(['card-a', 'card-b', 'card-d']);
    expect((await search('!lang:zhs')).result.map(item => item.cardId))
      .toEqual(['card-a', 'card-b', 'card-d']);
    expect((await search('lang:ja name:Alpha')).result.map(item => item.cardId)).toEqual(['card-a']);
    expect((await search('!lang:en name:Alpha')).result).toEqual([]);
  });

  test('orders by display names, release dates, HP, and paginates deterministically', async () => {
    expect((await search('kind:pokemon ambit:full order:name+')).result.map(item => item.name))
      .toEqual(['Alpha Mouse', 'Delta Dragon', 'Delta Prize']);
    expect((await search('kind:pokemon ambit:full order:name-')).result.map(item => item.name))
      .toEqual(['Delta Prize', 'Delta Dragon', 'Alpha Mouse']);
    expect((await search('ambit:full order:release-date-')).result.map(item => item.cardId))
      .toEqual(['card-d', 'card-a', 'card-b', 'card-c']);
    expect((await search('ambit:full order:hp-')).result.map(item => item.cardId))
      .toEqual(['card-d', 'card-c', 'card-a', 'card-b']);

    const page = await search('ambit:full order:hp-', { page: 2, pageSize: 2 });
    expect(page.result.map(item => item.cardId)).toEqual(['card-a', 'card-b']);
    expect(page.total).toBe(4);
    expect(page.totalPage).toBe(2);
  });

  test('applies the shared ambit widening ladder', async () => {
    const widened = await search('name:"Delta Prize"');
    expect(widened.total).toBe(1);
    expect(widened.ambit).toBe('full');
    expect(widened.result.map(item => item.cardId)).toEqual(['card-c']);

    const pinned = await search('name:"Delta Prize" ambit:primary');
    expect(pinned.total).toBe(0);
    expect(pinned.ambit).toBe('primary');

    const empty = await search('name:Missing');
    expect(empty.total).toBe(0);
    expect(empty.ambit).toBe('full');
    expect(tracker.calls).toHaveLength(0);
  });

  test('falls back whole-request on print conditions, missing bindings, and dataset state', async () => {
    const printQuery = 'set:TST';
    await search(printQuery);
    expect(tracker.calls).toHaveLength(1);

    setPokemonSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: 'f'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });
    expect(adapter.plan(requestFor('name:Alpha', optionsFor('name:Alpha'))).type).toBe('original');

    setPokemonSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: 'f'.repeat(64),
      releaseHash:   RELEASE_HASH,
      ready:         true,
    });
    const options = optionsFor('name:Alpha');
    await adapter.execute(requestFor('name:Alpha', options), options);
    expect(tracker.calls).toHaveLength(2);
  });

  test('falls back on missing, mismatched, and stale snapshots without returning stale rows', async () => {
    const empty = new DatabaseSync(':memory:');
    try {
      const result = await search('name:Alpha', { d1: nodeSqliteD1Binding(empty) });
      expect(result.result).toEqual([]);
      expect(tracker.calls).toHaveLength(1);
    } finally {
      empty.close();
    }

    fixture.database.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run('other-version', 'data_version');
    await search('name:Alpha');
    expect(tracker.calls).toHaveLength(2);

    fixture.database.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run(DATA_VERSION, 'data_version');
    fixture.database.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run('x'.repeat(64), 'release_hash');
    await search('name:Alpha');
    expect(tracker.calls).toHaveLength(3);

    fixture.database.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run(RELEASE_HASH, 'release_hash');
    fixture.database.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?')
      .run('2', 'schema_version');
    await search('name:Alpha');
    expect(tracker.calls).toHaveLength(4);
  });

  test('executes read-only queries without writing to the snapshot', async () => {
    fixture.database.exec('PRAGMA query_only = ON;');
    const result = await search('name:Alpha & text:"attack body"');
    expect(result.result.map(item => item.cardId)).toEqual(['card-a']);
    expect(tracker.calls).toHaveLength(0);
  });
});
