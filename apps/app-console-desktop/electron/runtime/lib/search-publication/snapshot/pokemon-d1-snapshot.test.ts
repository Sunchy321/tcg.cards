import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import type { SearchPublicationManifest } from '@tcg-cards/model/search/publication';

import { generatePokemonD1SnapshotBatches } from './pokemon-d1-snapshot';
import type { SearchSnapshotBatch } from './snapshot-batch';
import type { SearchSnapshotReader } from './snapshot-reader';

const DDL = `
CREATE TABLE pokemon_search_cards (
  card_id TEXT PRIMARY KEY, ambit TEXT NOT NULL, kind TEXT NOT NULL, subtype TEXT,
  stage TEXT, level INTEGER, hp INTEGER, retreat INTEGER, retreat_cost TEXT
);
CREATE TABLE pokemon_search_card_values (
  card_id TEXT NOT NULL, field TEXT NOT NULL, position INTEGER NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (card_id, field, position),
  FOREIGN KEY (card_id) REFERENCES pokemon_search_cards (card_id)
);
CREATE TABLE pokemon_search_card_attacks (
  card_id TEXT NOT NULL, position INTEGER NOT NULL, cost TEXT NOT NULL, damage TEXT,
  damage_value INTEGER, damage_modifier TEXT,
  PRIMARY KEY (card_id, position),
  FOREIGN KEY (card_id) REFERENCES pokemon_search_cards (card_id)
);
CREATE TABLE pokemon_search_card_modifiers (
  card_id TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL, type TEXT NOT NULL,
  value_kind TEXT, value_text TEXT, value_amount INTEGER,
  PRIMARY KEY (card_id, kind, position),
  FOREIGN KEY (card_id) REFERENCES pokemon_search_cards (card_id)
);
CREATE TABLE pokemon_search_costs (
  cost TEXT PRIMARY KEY,
  g INTEGER NOT NULL, r INTEGER NOT NULL, w INTEGER NOT NULL, l INTEGER NOT NULL,
  p INTEGER NOT NULL, f INTEGER NOT NULL, d INTEGER NOT NULL, m INTEGER NOT NULL,
  y INTEGER NOT NULL, n INTEGER NOT NULL, c INTEGER NOT NULL
);
CREATE TABLE pokemon_search_cost_specials (
  cost TEXT NOT NULL, symbol TEXT NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY (cost, symbol),
  FOREIGN KEY (cost) REFERENCES pokemon_search_costs (cost)
);
CREATE TABLE pokemon_search_card_localizations (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, name TEXT NOT NULL, ruby_name TEXT,
  evolves_from TEXT, PRIMARY KEY (card_id, locale),
  FOREIGN KEY (card_id) REFERENCES pokemon_search_cards (card_id)
);
CREATE TABLE pokemon_search_card_localization_moves (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL,
  name TEXT NOT NULL, text TEXT,
  PRIMARY KEY (card_id, locale, kind, position),
  FOREIGN KEY (card_id, locale) REFERENCES pokemon_search_card_localizations (card_id, locale)
);
CREATE TABLE pokemon_search_card_localization_texts (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, kind TEXT NOT NULL, position INTEGER NOT NULL,
  label TEXT, text TEXT NOT NULL,
  PRIMARY KEY (card_id, locale, kind, position),
  FOREIGN KEY (card_id, locale) REFERENCES pokemon_search_card_localizations (card_id, locale)
);
CREATE TABLE pokemon_search_card_candidates (
  card_id TEXT NOT NULL, request_locale TEXT NOT NULL, "set" TEXT NOT NULL, set_code TEXT,
  set_name TEXT, number TEXT NOT NULL, lang TEXT NOT NULL, rarity TEXT,
  regulation_mark TEXT, stamp TEXT, edition TEXT, release_date TEXT, piece_format TEXT,
  image_key TEXT, image_width INTEGER, image_height INTEGER,
  PRIMARY KEY (card_id, request_locale),
  FOREIGN KEY (card_id) REFERENCES pokemon_search_cards (card_id)
);
CREATE TABLE pokemon_search_text_rows (
  text_id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, locale TEXT NOT NULL,
  kind TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL,
  FOREIGN KEY (card_id, locale) REFERENCES pokemon_search_card_localizations (card_id, locale)
);
CREATE TABLE pokemon_search_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const COLUMNS: Record<string, string[]> = {
  pokemon_search_cards:                   ['card_id', 'ambit', 'kind', 'subtype', 'stage', 'level', 'hp', 'retreat', 'retreat_cost'],
  pokemon_search_card_values:             ['card_id', 'field', 'position', 'value'],
  pokemon_search_card_attacks:            ['card_id', 'position', 'cost', 'damage', 'damage_value', 'damage_modifier'],
  pokemon_search_card_modifiers:          ['card_id', 'kind', 'position', 'type', 'value_kind', 'value_text', 'value_amount'],
  pokemon_search_costs:                   ['cost', 'g', 'r', 'w', 'l', 'p', 'f', 'd', 'm', 'y', 'n', 'c'],
  pokemon_search_cost_specials:           ['cost', 'symbol', 'count'],
  pokemon_search_card_localizations:      ['card_id', 'locale', 'name', 'ruby_name', 'evolves_from'],
  pokemon_search_card_localization_moves: ['card_id', 'locale', 'kind', 'position', 'name', 'text'],
  pokemon_search_card_localization_texts: ['card_id', 'locale', 'kind', 'position', 'label', 'text'],
  pokemon_search_card_candidates:         [
    'card_id', 'request_locale', 'set', 'set_code', 'set_name', 'number', 'lang', 'rarity',
    'regulation_mark', 'stamp', 'edition', 'release_date', 'piece_format',
    'image_key', 'image_width', 'image_height',
  ],
  pokemon_search_text_rows: ['text_id', 'card_id', 'locale', 'kind', 'position', 'body'],
};

/** Builds an in-memory reader over fixed rows and metadatas. */
function reader(tables: Record<string, Array<Record<string, unknown>>>, meta: Record<string, string>): SearchSnapshotReader {
  return {
    readMeta: () => new Map(Object.entries(meta)),
    tableColumns(table) {
      const columns = COLUMNS[table];
      if (columns == null) throw new Error(`Unknown table ${table}`);
      return columns;
    },
    iterateRows(table, where) {
      const rows = tables[table] ?? [];
      if (where == null) return rows;
      const match = /^(\w+) = '((?:[^']|'')*)'$/.exec(where);
      if (match == null) throw new Error(`Unsupported test filter ${where}`);
      const [, column, literal] = match;
      const value = literal!.replaceAll('\'\'', '\'');
      return rows.filter(row => row[column!] === value);
    },
    close() {},
  };
}

const baseMeta = {
  ready: '1', data_version: 'v1', schema_version: '1', package_role: 'base',
};
const localeMeta = (locale: string) => ({
  ready: '1', data_version: 'v1', schema_version: '1', package_role: 'locale', locale,
});

const baseTables = {
  pokemon_search_cards: [
    {
      card_id:      'card-a', ambit:        'primary', kind:         'pokemon', subtype:      'Basic', stage:        'Basic',
      level:        0, hp:           60, retreat:      1, retreat_cost: '{C}',
    },
    {
      card_id:      'card-b', ambit:        'primary', kind:         'trainer', subtype:      'Supporter', stage:        null,
      level:        null, hp:           null, retreat:      0, retreat_cost: null,
    },
  ],
  pokemon_search_card_values: [
    { card_id: 'card-a', field: 'type', position: 0, value: 'Lightning' },
    { card_id: 'card-a', field: 'marker', position: 0, value: 'Rapid Strike' },
    { card_id: 'card-a', field: 'print-lang', position: 0, value: 'en' },
    { card_id: 'card-a', field: 'print-lang', position: 1, value: 'ja' },
  ],
  pokemon_search_card_attacks: [
    { card_id: 'card-a', position: 0, cost: '{L}', damage: '20', damage_value: 20, damage_modifier: null },
  ],
  pokemon_search_card_modifiers: [
    { card_id: 'card-a', kind: 'weakness', position: 0, type: 'F', value_kind: '×', value_text: '×2', value_amount: 2 },
    { card_id: 'card-a', kind: 'resistance', position: 0, type: 'P', value_kind: '-', value_text: '-30', value_amount: 30 },
  ],
  pokemon_search_costs: [
    { cost: '{C}', g: 0, r: 0, w: 0, l: 0, p: 0, f: 0, d: 0, m: 0, y: 0, n: 0, c: 1 },
    { cost: '{L}', g: 0, r: 0, w: 0, l: 1, p: 0, f: 0, d: 0, m: 0, y: 0, n: 0, c: 0 },
    { cost: '{0}', g: 0, r: 0, w: 0, l: 0, p: 0, f: 0, d: 0, m: 0, y: 0, n: 0, c: 0 },
  ],
  pokemon_search_cost_specials: [
    { cost: '{0}', symbol: '0', count: 1 },
  ],
};

const localeTables: Record<string, Record<string, Array<Record<string, unknown>>>> = {
  en: {
    pokemon_search_card_localizations: [
      { card_id: 'card-a', locale: 'en', name: 'Alpha Mouse', ruby_name: 'Alpha', evolves_from: 'Pre' },
      { card_id: 'card-b', locale: 'en', name: 'Beta Card', ruby_name: null, evolves_from: null },
    ],
    pokemon_search_card_localization_moves: [
      { card_id: 'card-a', locale: 'en', kind: 'attack', position: 0, name: 'Quick Attack', text: 'attack body' },
      { card_id: 'card-a', locale: 'en', kind: 'ability', position: 0, name: 'Overcharge', text: 'ability body' },
    ],
    pokemon_search_card_localization_texts: [
      { card_id: 'card-a', locale: 'en', kind: 'effect', position: 0, label: null, text: 'effect body' },
      { card_id: 'card-a', locale: 'en', kind: 'rule', position: 0, label: 'Rule', text: 'rule body' },
    ],
    pokemon_search_card_candidates: [
      {
        card_id:         'card-a', request_locale:  'en', set:             'english/test-set', set_code:        'TST',
        set_name:        'Test Set', number:          '001/010', lang:            'en', rarity:          'Common',
        regulation_mark: 'G', stamp:           null, edition:         null, release_date:    '2024-01-01',
        piece_format:    null, image_key:       'aa/image.avif', image_width:     600, image_height:    840,
      },
    ],
    pokemon_search_text_rows: [
      { text_id: 1, card_id: 'card-a', locale: 'en', kind: 'name', position: 0, body: 'Alpha Mouse' },
      { text_id: 2, card_id: 'card-a', locale: 'en', kind: 'text', position: 0, body: 'effect body' },
    ],
  },
  ja: {
    pokemon_search_card_localizations: [
      { card_id: 'card-a', locale: 'ja', name: 'アルファ', ruby_name: null, evolves_from: null },
    ],
    pokemon_search_card_localization_moves: [
      { card_id: 'card-a', locale: 'ja', kind: 'attack', position: 0, name: 'でんげき', text: 'ja attack' },
    ],
    pokemon_search_card_localization_texts: [
      { card_id: 'card-a', locale: 'ja', kind: 'effect', position: 0, label: null, text: 'ja effect' },
    ],
    pokemon_search_card_candidates: [
      {
        card_id:         'card-a', request_locale:  'ja', set:             'japanese/test-set', set_code:        'JP-TST',
        set_name:        'Japanese Test Set', number:          '001/010', lang:            'ja', rarity:          'Common',
        regulation_mark: 'G', stamp:           null, edition:         null, release_date:    '2023-06-01',
        piece_format:    null, image_key:       'aa/image.avif', image_width:     600, image_height:    840,
      },
    ],
    pokemon_search_text_rows: [
      { text_id: 1, card_id: 'card-a', locale: 'ja', kind: 'name', position: 0, body: 'アルファ' },
    ],
  },
};

/** Builds a manifest plus readers for the base and every supported locale. */
function buildPackages() {
  const packages: Array<
    | { role: 'base', key: string, sha256: string, bytes: number }
    | { role: 'locale', locale: string, key: string, sha256: string, bytes: number }
  > = [{
    role: 'base', key: `/search/pokemon/objects/${'a'.repeat(64)}.sqlite`, sha256: 'a'.repeat(64), bytes: 1,
  }];
  const locales: Record<string, SearchSnapshotReader> = {};
  for (const [index, locale] of pokemonLocale.options.entries()) {
    const digest = (index + 1).toString(16).padStart(2, '0').repeat(32);
    packages.push({ role: 'locale', locale, key: `/search/pokemon/objects/${digest}.sqlite`, sha256: digest, bytes: 1 });
    locales[locale] = reader(localeTables[locale] ?? {}, localeMeta(locale));
  }
  const manifest = {
    manifestVersion: 1,
    game:            'pokemon',
    dataVersion:     'v1',
    schemaVersion:   LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
    releaseHash:     'r'.repeat(64),
    pgFingerprint:   'f'.repeat(64),
    generatedAt:     '2026-12-23T00:00:00.000Z',
    packages,
  } satisfies SearchPublicationManifest & { game: 'pokemon' };
  return {
    manifest,
    packages: { base: reader(baseTables, baseMeta), locales },
  };
}

/** Collects all batches from one generation. */
async function collect(
  manifest: SearchPublicationManifest & { game: 'pokemon' },
  packages: { base: SearchSnapshotReader, locales: Record<string, SearchSnapshotReader> },
  ftsMode: 'rebuild' | 'incremental',
): Promise<SearchSnapshotBatch[]> {
  const batches: SearchSnapshotBatch[] = [];
  for await (const batch of generatePokemonD1SnapshotBatches({ manifest, packages, ftsMode })) {
    batches.push(batch);
  }
  return batches;
}

/** Applies a generated batch stream to an empty SQLite database with foreign keys enforced. */
function applyBatches(batches: SearchSnapshotBatch[]): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON;');
  database.exec(DDL);
  for (const batch of batches) {
    for (const statement of batch.deleteStatements ?? []) database.exec(statement);
    for (const statement of batch.statements) database.exec(statement);
  }
  return database;
}

/** Counts rows of one table in a fixture database. */
function count(database: DatabaseSync, table: string): number {
  return Number((database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count);
}

describe('Pokémon D1 snapshot generator', () => {
  test('builds one all-language snapshot and activates only in the final metadata batch', async () => {
    const { manifest, packages } = buildPackages();
    const batches = await collect(manifest, packages, 'incremental');
    const database = applyBatches(batches);
    try {
      expect(database.prepare('SELECT value FROM pokemon_search_meta WHERE key = ?').get('data_version'))
        .toEqual({ value: 'v1' });
      expect(database.prepare('SELECT value FROM pokemon_search_meta WHERE key = ?').get('release_hash'))
        .toEqual({ value: 'r'.repeat(64) });
      expect(database.prepare('SELECT value FROM pokemon_search_meta WHERE key = ?').get('schema_version'))
        .toEqual({ value: String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon) });
      expect(database.prepare('SELECT value FROM pokemon_search_meta WHERE key = ?').get('ready'))
        .toEqual({ value: '1' });

      expect(count(database, 'pokemon_search_cards')).toBe(2);
      expect(count(database, 'pokemon_search_card_values')).toBe(4);
      expect(count(database, 'pokemon_search_card_attacks')).toBe(1);
      expect(count(database, 'pokemon_search_card_modifiers')).toBe(2);
      expect(count(database, 'pokemon_search_cost_specials')).toBe(1);
      expect(count(database, 'pokemon_search_card_localizations')).toBe(3);
      expect(count(database, 'pokemon_search_card_localization_moves')).toBe(3);
      expect(count(database, 'pokemon_search_card_localization_texts')).toBe(3);
      expect(count(database, 'pokemon_search_card_candidates')).toBe(2);
      expect(count(database, 'pokemon_search_text_rows')).toBe(3);

      const textIds = database.prepare('SELECT text_id FROM pokemon_search_text_rows ORDER BY text_id').all()
        .map(row => Number((row as { text_id: number }).text_id));
      expect(textIds).toEqual([1, 2, 3]);
      const ftsMatch = database.prepare(
        'SELECT COUNT(*) AS count FROM pokemon_search_text_fts WHERE pokemon_search_text_fts MATCH ?',
      ).get('alpha') as { count: number };
      expect(Number(ftsMatch.count)).toBeGreaterThan(0);

      const metadataBatch = batches.at(-1);
      expect(metadataBatch?.role).toBe('meta');
      expect(metadataBatch?.statements.some(statement => statement.includes('\'ready\''))).toBe(true);
      expect(batches.slice(0, -1).flatMap(batch => batch.statements)
        .some(statement => statement.includes('\'ready\''))).toBe(false);
    } finally {
      database.close();
    }
  });

  test('emits scoped deletes per locale segment and incremental FTS statements', async () => {
    const { manifest, packages } = buildPackages();
    const batches = await collect(manifest, packages, 'incremental');
    const localizations = batches.filter(batch => batch.table === 'pokemon_search_card_localizations');
    expect(localizations.map(batch => batch.deleteStatements)).toEqual([
      [`DELETE FROM pokemon_search_card_localizations WHERE locale = 'en';`],
      [`DELETE FROM pokemon_search_card_localizations WHERE locale = 'ja';`],
      ...pokemonLocale.options.slice(2).map(locale => [
        `DELETE FROM pokemon_search_card_localizations WHERE locale = '${locale}';`,
      ]),
    ]);
    const candidates = batches.filter(batch => batch.table === 'pokemon_search_card_candidates');
    expect(candidates[0]?.deleteStatements).toEqual([
      'DELETE FROM pokemon_search_card_candidates WHERE request_locale = \'en\';',
    ]);
    const textRows = batches.filter(batch => batch.table === 'pokemon_search_text_rows');
    expect(textRows.some(batch => batch.statements.some(statement =>
      statement.includes('pokemon_search_text_fts') && statement.includes('rowid')))).toBe(true);
  });

  test('rebuild mode writes a single closing FTS rebuild statement', async () => {
    const { manifest, packages } = buildPackages();
    const batches = await collect(manifest, packages, 'rebuild');
    const database = applyBatches(batches);
    try {
      expect(batches.find(batch => batch.role === 'fts')?.statements).toEqual([
        'INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\');',
      ]);
      expect(count(database, 'pokemon_search_text_rows')).toBe(3);
    } finally {
      database.close();
    }
  });

  test('rejects a locale package whose metadata does not match the manifest', async () => {
    const { manifest, packages } = buildPackages();
    packages.locales.en = reader(localeTables.en ?? {}, { ...localeMeta('en'), data_version: 'v2' });
    await expect(collect(manifest, packages, 'incremental')).rejects.toThrow(
      'A local Pokémon package does not match the selected release.',
    );
  });
});
