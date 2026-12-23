import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { Locale } from '@tcg-cards/model/pokemon/schema/basic';
import type { EssentialNormalResult } from '@tcg-cards/model/pokemon/schema/search';
import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';
import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { CommonServerCommand } from '#search/server/command';
import type { QueryRequest } from '#search/logical';
import { resolveQueryRequest } from '#search/server/logical';

import { setPokemonSearchDataset } from '../accelerated-adapter';
import type { SearchOption } from '../action';
import * as commands from '../command-list';
import { PokemonD1EssentialSearchAdapter } from '../d1/adapter';
import { PokemonLocalEssentialSearchAdapter } from './adapter';
import { assertPokemonLocalPackages, createPokemonLocalSearchViews } from './views';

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

type CandidateSeed = {
  cardId:         string;
  set:            string;
  number:         string;
  lang:           string;
  releaseDate:    string;
  rarity:         string;
  regulationMark: string | null;
  imageKey:       string | null;
  imageWidth:     number | null;
  imageHeight:    number | null;
};

const printsByCard: Record<string, Array<CandidateSeed & { requestLocale: Locale, setName: string, setCode: string }>> = {
  'card-a': [
    {
      requestLocale:  'en', cardId:         'card-a', set:            'english/test-set', setCode:        'TST', setName:        'Test Set',
      number:         '002/010', lang:           'en', releaseDate:    '2024-01-01', rarity:         'Common', regulationMark: 'G',
      imageKey:       'aa/image.avif', imageWidth:     600, imageHeight:    840,
    },
    {
      requestLocale:  'ja', cardId:         'card-a', set:            'japanese/test-set', setCode:        'JP-TST', setName:        'Japanese Test Set',
      number:         '001/010', lang:           'ja', releaseDate:    '2023-06-01', rarity:         'Illustration Rare', regulationMark: 'G',
      imageKey:       null, imageWidth:     null, imageHeight:    null,
    },
  ],
  'card-b': [
    {
      requestLocale:  'en', cardId:         'card-b', set:            'english/test-set', setCode:        'TST', setName:        'Test Set',
      number:         '003/010', lang:           'en', releaseDate:    '2024-01-01', rarity:         'Common', regulationMark: 'H',
      imageKey:       null, imageWidth:     null, imageHeight:    null,
    },
  ],
  'card-c': [
    {
      requestLocale:  'en', cardId:         'card-c', set:            'english/test-set', setCode:        'TST', setName:        'Test Set',
      number:         '004/010', lang:           'en', releaseDate:    '2024-01-01', rarity:         'Common', regulationMark: null,
      imageKey:       null, imageWidth:     null, imageHeight:    null,
    },
  ],
  'card-d': [
    {
      requestLocale:  'en', cardId:         'card-d', set:            'english/test-set', setCode:        'TST', setName:        'Test Set',
      number:         '005/010', lang:           'en', releaseDate:    '2024-02-01', rarity:         'Rare', regulationMark: 'G',
      imageKey:       'bb/image.avif', imageWidth:     600, imageHeight:    840,
    },
    {
      requestLocale:  'ja', cardId:         'card-d', set:            'japanese/test-set', setCode:        'JP-TST', setName:        'Japanese Test Set',
      number:         '002/010', lang:           'ja', releaseDate:    '2023-07-01', rarity:         'Rare', regulationMark: 'G',
      imageKey:       null, imageWidth:     null, imageHeight:    null,
    },
  ],
};

type LocalizationSeed = {
  cardId:      string;
  locale:      Locale;
  name:        string;
  rubyName:    string | null;
  evolvesFrom: string | null;
};

type MoveSeed = {
  cardId:   string;
  locale:   Locale;
  kind:     'attack' | 'ability';
  position: number;
  name:     string;
  text:     string | null;
};

type TextSeed = {
  cardId:   string;
  locale:   Locale;
  kind:     'effect' | 'rule';
  position: number;
  label:    string | null;
  text:     string;
};

const enLocalizations: LocalizationSeed[] = [
  ['card-a', 'Alpha Mouse', 'Alpha', 'Pre'],
  ['card-b', 'Beta Card', null, null],
  ['card-c', 'Delta Prize', null, null],
  ['card-d', 'Delta Dragon', null, 'Beta Card'],
].map(([cardId, name, rubyName, evolvesFrom]) => ({
  cardId:      cardId!, locale:      'en' as const, name:        name!, rubyName:    rubyName as string | null,
  evolvesFrom: evolvesFrom as string | null,
}));

const jaLocalizations: LocalizationSeed[] = [
  { cardId: 'card-a', locale: 'ja', name: 'アルファ', rubyName: null, evolvesFrom: null },
  { cardId: 'card-d', locale: 'ja', name: 'デルタ', rubyName: null, evolvesFrom: null },
];

const enMoves: MoveSeed[] = [
  { cardId: 'card-a', locale: 'en', kind: 'ability', position: 0, name: 'Overcharge', text: 'ability body' },
  { cardId: 'card-a', locale: 'en', kind: 'attack', position: 0, name: 'Quick Attack', text: 'attack body' },
  { cardId: 'card-d', locale: 'en', kind: 'ability', position: 0, name: 'Burning Aura', text: 'ability aura' },
  { cardId: 'card-d', locale: 'en', kind: 'attack', position: 0, name: 'Flare Rush', text: 'flare body' },
  { cardId: 'card-d', locale: 'en', kind: 'attack', position: 1, name: 'Free Move', text: 'free body' },
];
const jaMoves: MoveSeed[] = [
  { cardId: 'card-a', locale: 'ja', kind: 'attack', position: 0, name: 'でんげき', text: 'ja attack' },
  { cardId: 'card-d', locale: 'ja', kind: 'attack', position: 0, name: 'フレア', text: 'ja flare' },
];

const enTexts: TextSeed[] = [
  { cardId: 'card-a', locale: 'en', kind: 'effect', position: 0, label: null, text: 'effect body' },
  { cardId: 'card-a', locale: 'en', kind: 'rule', position: 0, label: 'Rule', text: 'rule body' },
  { cardId: 'card-b', locale: 'en', kind: 'effect', position: 0, label: null, text: 'beta effect' },
  { cardId: 'card-c', locale: 'en', kind: 'effect', position: 0, label: null, text: 'delta effect' },
  { cardId: 'card-d', locale: 'en', kind: 'effect', position: 0, label: null, text: 'effect one' },
  { cardId: 'card-d', locale: 'en', kind: 'effect', position: 1, label: null, text: 'effect two' },
  { cardId: 'card-d', locale: 'en', kind: 'rule', position: 0, label: 'Rule A', text: 'rule alpha' },
  { cardId: 'card-d', locale: 'en', kind: 'rule', position: 1, label: 'Rule B', text: 'rule beta' },
];
const jaTexts: TextSeed[] = [
  { cardId: 'card-a', locale: 'ja', kind: 'effect', position: 0, label: null, text: 'ja effect' },
];

/** Creates one base or locale package file with the shared fixture rows. */
function createPackage(path: string, role: 'base' | 'locale', locale: Locale | null): void {
  const database = new DatabaseSync(path);
  try {
    database.exec(DDL);
    const meta = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
    meta.run('package_role', role);
    meta.run('ready', '1');
    meta.run('data_version', DATA_VERSION);
    meta.run('schema_version', '1');
    if (locale != null) meta.run('locale', locale);

    if (role === 'base') {
      const insertCard = database.prepare(`
        INSERT INTO pokemon_search_cards (card_id, ambit, kind, subtype, stage, level, hp, retreat, retreat_cost)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const row of [
        ['card-a', 'primary', 'pokemon', 'Basic', 'Basic', 0, 60, 1, '{C}'],
        ['card-b', 'primary', 'trainer', 'Supporter', null, null, null, 0, null],
        ['card-c', 'full', 'pokemon', 'Basic', 'Basic', null, 90, null, null],
        ['card-d', 'primary', 'pokemon', 'Stage 1', 'Stage 1', 1, 120, 2, '{C}{C}'],
      ] as const) insertCard.run(...row);
      const insertValue = database.prepare(
        'INSERT INTO pokemon_search_card_values (card_id, field, position, value) VALUES (?, ?, ?, ?)',
      );
      for (const row of [
        ['card-a', 'type', 0, 'Lightning'], ['card-a', 'marker', 0, 'Rapid Strike'],
        ['card-a', 'print-lang', 0, 'en'], ['card-a', 'print-lang', 1, 'ja'],
        ['card-b', 'marker', 0, 'ACE Spec'], ['card-b', 'print-lang', 0, 'en'],
        ['card-c', 'type', 0, 'Colorless'], ['card-c', 'print-lang', 0, 'en'],
        ['card-d', 'type', 0, 'Fire'], ['card-d', 'type', 1, 'Water'],
        ['card-d', 'marker', 0, 'Single Strike'], ['card-d', 'marker', 1, 'Tera'],
        ['card-d', 'print-lang', 0, 'en'], ['card-d', 'print-lang', 1, 'ja'],
      ] as const) insertValue.run(...row);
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
      ] as const) insertModifier.run(...row);
      const insertCost = database.prepare(`
        INSERT INTO pokemon_search_costs (cost, g, r, w, l, p, f, d, m, y, n, c)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const row of [
        ['{C}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
        ['{C}{C}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2],
        ['{L}', 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
        ['{R}{C}', 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1],
        ['{0}', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      ] as const) insertCost.run(...row);
      database.prepare('INSERT INTO pokemon_search_cost_specials (cost, symbol, count) VALUES (?, ?, ?)')
        .run('{0}', '0', 1);
      database.exec('INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\')');
      return;
    }

    const localizations = locale === 'en' ? enLocalizations : locale === 'ja' ? jaLocalizations : [];
    const moves = locale === 'en' ? enMoves : locale === 'ja' ? jaMoves : [];
    const texts = locale === 'en' ? enTexts : locale === 'ja' ? jaTexts : [];
    const insertLocalization = database.prepare(
      'INSERT INTO pokemon_search_card_localizations (card_id, locale, name, ruby_name, evolves_from) VALUES (?, ?, ?, ?, ?)',
    );
    for (const row of localizations) {
      insertLocalization.run(row.cardId, row.locale, row.name, row.rubyName, row.evolvesFrom);
    }
    const insertMove = database.prepare(
      'INSERT INTO pokemon_search_card_localization_moves (card_id, locale, kind, position, name, text) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const row of moves) {
      insertMove.run(row.cardId, row.locale, row.kind, row.position, row.name, row.text);
    }
    const insertText = database.prepare(
      'INSERT INTO pokemon_search_card_localization_texts (card_id, locale, kind, position, label, text) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const row of texts) {
      insertText.run(row.cardId, row.locale, row.kind, row.position, row.label, row.text);
    }
    const insertCandidate = database.prepare(`
      INSERT INTO pokemon_search_card_candidates (
        card_id, request_locale, "set", set_code, set_name, number, lang, rarity,
        regulation_mark, stamp, edition, release_date, piece_format,
        image_key, image_width, image_height
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const cardId of Object.keys(printsByCard)) {
      const candidate = printsByCard[cardId]!.find(item => item.requestLocale === locale);
      if (candidate == null) continue;
      insertCandidate.run(
        candidate.cardId,
        candidate.requestLocale,
        candidate.set,
        candidate.setCode,
        candidate.setName,
        candidate.number,
        candidate.lang,
        candidate.rarity,
        candidate.regulationMark,
        null,
        null,
        candidate.releaseDate,
        null,
        candidate.imageKey,
        candidate.imageWidth,
        candidate.imageHeight,
      );
    }
    const insertTextRow = database.prepare(
      'INSERT INTO pokemon_search_text_rows (text_id, card_id, locale, kind, position, body) VALUES (?, ?, ?, ?, ?, ?)',
    );
    let textId = 0;
    const wordingByCard = new Map<string, string>();
    for (const localization of localizations) {
      const cardMoves = moves.filter(move => move.cardId === localization.cardId);
      const cardTexts = texts.filter(text => text.cardId === localization.cardId);
      const effect = cardTexts.filter(row => row.kind === 'effect')
        .sort((left, right) => Number(left.position) - Number(right.position))
        .map(row => String(row.text)).join('\n');
      const ability = cardMoves.filter(row => row.kind === 'ability')
        .sort((left, right) => Number(left.position) - Number(right.position))
        .map(row => String(row.text ?? '')).join('\n');
      const attack = cardMoves.filter(row => row.kind === 'attack')
        .sort((left, right) => Number(left.position) - Number(right.position))
        .map(row => String(row.text ?? '')).join('\n');
      const rules = cardTexts.filter(row => row.kind === 'rule')
        .sort((left, right) => Number(left.position) - Number(right.position))
        .map(row => String(row.text)).join('\n');
      const body = [effect || null, ability || null, attack || null, rules || null]
        .filter((part): part is string => part != null)
        .join('\n');
      wordingByCard.set(String(localization.cardId), body);
      insertTextRow.run(++textId, localization.cardId, locale, 'name', 0, localization.name);
      if (body !== '') {
        insertTextRow.run(++textId, localization.cardId, locale, 'text', 0, body);
      }
    }
    database.exec('INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\')');
  } finally {
    database.close();
  }
}

/** Copies one table's rows between two SQLite connections with the same schema. */
function copyTable(target: DatabaseSync, source: DatabaseSync, table: string): void {
  const columns = (source.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>)
    .map(row => row.name);
  const rows = source.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
  const statement = target.prepare(
    `INSERT INTO ${table} (${columns.map(name => `"${name}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  );
  for (const row of rows) {
    statement.run(...columns.map(name => row[name] as never));
  }
}

/** Builds one combined D1 snapshot database from the same base and locale packages. */
function combinedSnapshot(basePath: string, localePath: string): DatabaseSync {
  const target = new DatabaseSync(':memory:');
  target.exec(DDL);
  const base = new DatabaseSync(basePath, { readOnly: true });
  const locale = new DatabaseSync(localePath, { readOnly: true });
  try {
    for (const table of [
      'pokemon_search_cards',
      'pokemon_search_card_values',
      'pokemon_search_card_attacks',
      'pokemon_search_card_modifiers',
      'pokemon_search_costs',
      'pokemon_search_cost_specials',
    ]) copyTable(target, base, table);
    for (const table of [
      'pokemon_search_card_localizations',
      'pokemon_search_card_localization_moves',
      'pokemon_search_card_localization_texts',
      'pokemon_search_card_candidates',
      'pokemon_search_text_rows',
    ]) copyTable(target, locale, table);
    target.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)').run('data_version', DATA_VERSION);
    target.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)').run('schema_version', '1');
    target.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)').run('release_hash', 'r'.repeat(64));
    target.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)').run('ready', '1');
    target.exec('INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\')');
    return target;
  } finally {
    base.close();
    locale.close();
  }
}

/** Builds one request for the local adapter from a DSL query. */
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

/** Tracks fallback calls without requiring PostgreSQL. */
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

/** Opens an in-memory connection with attached base and locale packages. */
function openLocal(
  basePath: string,
  localePath: string,
  locale: Locale,
): { database: DatabaseSync, binding: ReturnType<typeof nodeSqliteD1Binding> } {
  const database = new DatabaseSync(':memory:');
  database.prepare('ATTACH DATABASE ? AS search_locale').run(`${pathToFileURL(localePath).href}?mode=ro`);
  database.prepare('ATTACH DATABASE ? AS search_base').run(`${pathToFileURL(basePath).href}?mode=ro`);
  assertPokemonLocalPackages(database, locale);
  createPokemonLocalSearchViews(database);
  database.exec('PRAGMA query_only = ON');
  return { database, binding: nodeSqliteD1Binding(database) };
}

describe('Pokémon local SQLite search adapter', () => {
  let directory = '';
  let basePath = '';
  let enPath = '';
  let jaPath = '';
  let frPath = '';
  let connection: { database: DatabaseSync, binding: ReturnType<typeof nodeSqliteD1Binding> };
  let tracker: ReturnType<typeof fallbackTracker>;
  let adapter: PokemonLocalEssentialSearchAdapter;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'pokemon-local-search-'));
    basePath = join(directory, 'pokemon-base.sqlite');
    enPath = join(directory, 'pokemon-en.sqlite');
    jaPath = join(directory, 'pokemon-ja.sqlite');
    frPath = join(directory, 'pokemon-fr.sqlite');
    createPackage(basePath, 'base', null);
    createPackage(enPath, 'locale', 'en');
    createPackage(jaPath, 'locale', 'ja');
    createPackage(frPath, 'locale', 'fr');
    connection = openLocal(basePath, enPath, 'en');
    tracker = fallbackTracker();
    adapter = new PokemonLocalEssentialSearchAdapter('en', tracker.original);
    setPokemonSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: null,
      releaseHash:   null,
      ready:         true,
    });
  });

  afterEach(async () => {
    setPokemonSearchDataset(null);
    connection.database.close();
    await rm(directory, { recursive: true, force: true });
  });

  function search(dsl: string, overrides: Partial<SearchOption> = {}) {
    const options = optionsFor(dsl, { d1: connection.binding, ...overrides });
    return adapter.execute(requestFor(dsl, options), options);
  }

  test('routes table and FTS reads through the attached base and locale packages', () => {
    const count = (table: string) => Number(
      (connection.database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number }).count,
    );
    expect(count('pokemon_search_cards')).toBe(4);
    expect(count('pokemon_search_card_localizations')).toBe(4);
    expect(count('pokemon_search_card_localization_moves')).toBe(5);
    expect(count('pokemon_search_text_rows')).toBe(8);
    const fts = Number((connection.database.prepare(
      'SELECT count(*) AS count FROM search_locale.pokemon_search_text_fts WHERE pokemon_search_text_fts MATCH ?',
    ).get('attack body') as { count: number }).count);
    expect(fts).toBeGreaterThan(0);
    expect(connection.database.prepare('SELECT locale FROM pokemon_search_card_localizations ORDER BY card_id LIMIT 1').get())
      .toEqual({ locale: 'en' });
  });

  test('plans card facts and attached-locale-scoped localization queries exactly', () => {
    for (const dsl of [
      'type:lightning',
      'attack-cost:L',
      'weakness>=2',
      'level:0',
      'ambit:primary',
      'lang:en',
      '!lang:en',
      'name="Alpha Mouse" lang:en',
      'text:"attack body" lang:en',
      'attack:"Quick Attack" lang:en',
      'ability:Overcharge lang:en',
      'rule:"rule body" lang:en',
      'evolves-from:Pre lang:en',
    ]) {
      expect(adapter.plan(requestFor(dsl, optionsFor(dsl))), dsl).toEqual({ type: 'exact' });
    }
    for (const dsl of [
      'name="Alpha Mouse"',
      'text:"attack body"',
      'name="Alpha Mouse" lang:ja',
      'lang:ja',
      'name:"Alpha Mouse" lang:en,ja',
      'set:TST',
      'number:002/010',
      'name:/Alpha/',
      'ruby:Alpha',
    ]) {
      expect(adapter.plan(requestFor(dsl, optionsFor(dsl))), dsl).toMatchObject({ type: 'original' });
    }
  });

  test('executes language-scoped localization and card-fact queries locally', async () => {
    const byName = await search('name="Alpha Mouse" lang:en');
    expect(byName.total).toBe(1);
    expect(byName.ambit).toBe('primary');
    expect(byName.result[0]).toMatchObject({
      cardId:   'card-a',
      locale:   'en',
      name:     'Alpha Mouse',
      rubyName: 'Alpha',
      kind:     'pokemon',
      types:    ['Lightning'],
      markers:  ['Rapid Strike'],
      print:    {
        set:            'english/test-set',
        setCode:        'TST',
        setName:        'Test Set',
        number:         '002/010',
        lang:           'en',
        regulationMark: 'G',
        image:          { key: 'aa/image.avif', width: 600, height: 840 },
      },
    });

    expect((await search('name="Alpha Mouse" text="ja effect" lang=en')).result).toEqual([]);
    expect((await search('name="Alpha Mouse" text:"attack body" lang=en')).result.map(item => item.cardId))
      .toEqual(['card-a']);
    expect((await search('text:"attack body" lang=en')).result.map(item => item.cardId))
      .toEqual(['card-a']);
    expect((await search('text:"flare body" lang=en')).result.map(item => item.cardId))
      .toEqual(['card-d']);

    const facts = await search('weakness>=2');
    expect(facts.result.map(item => item.cardId)).toEqual(['card-a']);
    const attack = await search('attack:"Flare Rush" attack-cost:RC attack-damage:80× lang:en');
    expect(attack.result.map(item => item.cardId)).toEqual(['card-d']);
  });

  test('honors ordering, pagination, and the ambit widening ladder locally', async () => {
    expect((await search('kind:pokemon order:name+ lang:en')).result.map(item => item.name))
      .toEqual(['Alpha Mouse', 'Delta Dragon']);
    expect((await search('kind:pokemon ambit:full order:name- lang:en')).result.map(item => item.name))
      .toEqual(['Delta Prize', 'Delta Dragon', 'Alpha Mouse']);

    const page = await search('ambit:full order:name+ lang:en', { page: 2, pageSize: 2 });
    expect(page.result.map(item => item.cardId)).toEqual(['card-d', 'card-c']);
    expect(page.total).toBe(4);
    expect(page.totalPage).toBe(2);

    const widened = await search('name="Delta Prize" lang:en');
    expect(widened.total).toBe(1);
    expect(widened.ambit).toBe('full');
    expect(widened.result.map(item => item.cardId)).toEqual(['card-c']);

    const empty = await search('name:Missing lang:en');
    expect(empty.total).toBe(0);
    expect(empty.ambit).toBe('full');
  });

  test('falls back on wrong display language, missing binding, mismatched versions, and release identity', async () => {
    await search('name="Alpha Mouse" lang:en', { lang: 'ja' });
    expect(tracker.calls).toHaveLength(1);

    const options = optionsFor('name="Alpha Mouse" lang:en');
    await adapter.execute(requestFor('name="Alpha Mouse" lang:en', options), options);
    expect(tracker.calls).toHaveLength(2);

    setPokemonSearchDataset({
      dataVersion:   'v2',
      pgFingerprint: null,
      releaseHash:   null,
      ready:         true,
    });
    await search('name="Alpha Mouse" lang:en');
    expect(tracker.calls).toHaveLength(3);

    setPokemonSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: null,
      releaseHash:   'a'.repeat(64),
      ready:         true,
    });
    const mismatchedRelease = new PokemonLocalEssentialSearchAdapter(
      'en',
      tracker.original,
      { expectedReleaseHash: 'b'.repeat(64) },
    );
    expect(mismatchedRelease.plan(requestFor('type:lightning', optionsFor('type:lightning'))).type)
      .toBe('original');
  });

  test('falls back when a matched card has no localization in the attached locale package', async () => {
    const empty = openLocal(basePath, frPath, 'fr');
    try {
      const emptyAdapter = new PokemonLocalEssentialSearchAdapter('fr', tracker.original);
      const result = await emptyAdapter.execute(requestFor('type:lightning', optionsFor('type:lightning', {
        lang: 'fr',
        d1:   empty.binding,
      })), optionsFor('type:lightning', { lang: 'fr', d1: empty.binding }));
      expect(result.result).toEqual([]);
      expect(tracker.calls).toHaveLength(1);
    } finally {
      empty.database.close();
    }

    const ja = openLocal(basePath, jaPath, 'ja');
    try {
      const jaAdapter = new PokemonLocalEssentialSearchAdapter('ja', tracker.original);
      const result = await jaAdapter.execute(requestFor('name=アルファ lang=ja', optionsFor('name=アルファ lang=ja', {
        lang: 'ja',
        d1:   ja.binding,
      })), optionsFor('name=アルファ lang=ja', { lang: 'ja', d1: ja.binding }));
      expect(result.result.map(item => item.cardId)).toEqual(['card-a']);
      expect(result.result[0]).toMatchObject({ locale: 'ja', name: 'アルファ' });
    } finally {
      ja.database.close();
    }
  });

  test('matches the D1 snapshot and query path on the same fixture and locale', async () => {
    const combined = combinedSnapshot(basePath, enPath);
    try {
      setPokemonSearchDataset({
        dataVersion:   DATA_VERSION,
        pgFingerprint: 'f'.repeat(64),
        releaseHash:   'r'.repeat(64),
        ready:         true,
      });
      const d1Adapter = new PokemonD1EssentialSearchAdapter(async () => {
        throw new Error('D1 snapshot should answer this query.');
      });
      const queries = [
        'type:lightning',
        'weakness>=2',
        'attack:"Flare Rush" attack-cost:RC attack-damage:80× lang:en',
        'name="Alpha Mouse" lang:en',
        'text:"attack body" lang:en',
        'kind:pokemon order:name+ lang:en',
        'kind:pokemon ambit:full order:name- lang:en',
      ];
      for (const dsl of queries) {
        const localOptions = optionsFor(dsl, { d1: connection.binding });
        const local = await adapter.execute(requestFor(dsl, localOptions), localOptions);
        const d1Options = optionsFor(dsl, { d1: nodeSqliteD1Binding(combined) });
        const d1 = await d1Adapter.execute(requestFor(dsl, d1Options), d1Options);
        expect({ ...local, elapsed: 0 }, dsl).toEqual({ ...d1, elapsed: 0 });
      }
    } finally {
      combined.close();
    }
  });

  test('rejects mismatched package metadata and empty language package still validates', async () => {
    const emptyMeta = new DatabaseSync(join(directory, 'pokemon-fr.sqlite'));
    try {
      emptyMeta.prepare('UPDATE pokemon_search_meta SET value = ? WHERE key = ?').run('2', 'schema_version');
    } finally {
      emptyMeta.close();
    }
    const database = new DatabaseSync(':memory:');
    try {
      database.prepare('ATTACH DATABASE ? AS search_locale').run(`${pathToFileURL(frPath).href}?mode=ro`);
      database.prepare('ATTACH DATABASE ? AS search_base').run(`${pathToFileURL(basePath).href}?mode=ro`);
      expect(() => assertPokemonLocalPackages(database, 'fr')).toThrow('mismatched versions');
    } finally {
      database.close();
    }
  });
});
