import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';

import { inspectLocalSearchPackage, openLocalSearchSession } from '../local-search-sqlite';
import { createSearchExportTask } from './export-task';
import { writeDatabase, type SnapshotInput } from './export-pokemon';
import { generatePokemonD1SnapshotBatches, openSearchSnapshotReaderNodeSqlite } from './snapshot';
import { prepareSearchPublication } from './prepare';
import { pokemonSearchFtsSql } from './snapshot/pokemon-fts-sql';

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
`;

type FixtureCard = SnapshotInput['cards'][number];
type FixtureAttack = SnapshotInput['attacks'][number];
type FixtureModifier = SnapshotInput['modifiers'][number];
type FixtureLocalization = SnapshotInput['localizations'][number];
type FixtureMove = SnapshotInput['moves'][number];
type FixtureText = SnapshotInput['texts'][number];
type FixtureCandidate = SnapshotInput['candidates'][number];
type FixtureCost = SnapshotInput['costs'][number];

const now = new Date('2026-12-23T00:00:00.000Z');

/** Builds one projection card fixture. */
function card(overrides: Partial<FixtureCard> = {}): FixtureCard {
  return {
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
    createdAt:   now,
    updatedAt:   now,
    deletedAt:   null,
    ...overrides,
  };
}

/** Builds one attack fixture. */
function attack(overrides: Partial<FixtureAttack> = {}): FixtureAttack {
  return {
    cardId:         'card-a',
    position:       0,
    cost:           '{L}',
    damage:         '20',
    damageValue:    20,
    damageModifier: null,
    ...overrides,
  };
}

/** Builds one modifier fixture. */
function modifier(overrides: Partial<FixtureModifier> = {}): FixtureModifier {
  return {
    cardId:      'card-a',
    kind:        'weakness',
    position:    0,
    type:        'F',
    valueKind:   '×',
    valueText:   '×2',
    valueAmount: 2,
    ...overrides,
  };
}

/** Builds one localization fixture. */
function localization(overrides: Partial<FixtureLocalization> = {}): FixtureLocalization {
  return {
    cardId:      'card-a',
    locale:      'en',
    name:        'Alpha Mouse',
    rubyName:    'Alpha',
    evolvesFrom: 'Pre',
    createdAt:   now,
    updatedAt:   now,
    deletedAt:   null,
    ...overrides,
  };
}

/** Builds one localization move fixture. */
function move(overrides: Partial<FixtureMove> = {}): FixtureMove {
  return {
    cardId:   'card-a',
    locale:   'en',
    kind:     'attack',
    position: 0,
    name:     'Quick Attack',
    text:     'attack body',
    ...overrides,
  };
}

/** Builds one localization text fixture. */
function text(overrides: Partial<FixtureText> = {}): FixtureText {
  return {
    cardId:   'card-a',
    locale:   'en',
    kind:     'effect',
    position: 0,
    label:    null,
    text:     'effect body',
    ...overrides,
  };
}

/** Builds one display candidate fixture. */
function candidate(overrides: Partial<FixtureCandidate> = {}): FixtureCandidate {
  return {
    cardId:         'card-a',
    requestLocale:  'en',
    set:            'english/test-set',
    setCode:        'TST',
    setName:        'Test Set',
    number:         '001/010',
    lang:           'en',
    rarity:         'Common',
    regulationMark: 'G',
    stamp:          null,
    edition:        null,
    releaseDate:    '2024-01-01',
    pieceFormat:    null,
    imageKey:       'aa/image.avif',
    imageWidth:     600,
    imageHeight:    840,
    createdAt:      now,
    updatedAt:      now,
    deletedAt:      null,
    ...overrides,
  };
}

/** Builds one cost dictionary fixture. */
function cost(overrides: Partial<FixtureCost> = {}): FixtureCost {
  return {
    cost:      '{L}',
    tokens:    ['L'],
    g:         0,
    r:         0,
    w:         0,
    l:         1,
    p:         0,
    f:         0,
    d:         0,
    m:         0,
    y:         0,
    n:         0,
    c:         0,
    specials:  [],
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

/** Builds one complete projection fixture shared by all exported packages. */
function fixture(): Omit<SnapshotInput, 'packageRole'> {
  return {
    cards: [
      card(),
      card({
        cardId:      'card-b', kind:        'trainer', subtype:     'Supporter', markers:     ['ACE Spec'],
        stage:       null, level:       null, hp:          null, types:       [], retreat:     0, retreatCost: null,
        printLangs:  ['en'],
      }),
    ],
    attacks:   [attack()],
    modifiers: [
      modifier(),
      modifier({ kind: 'resistance', type: 'P', valueKind: '-', valueText: '-30', valueAmount: 30 }),
    ],
    localizations: [
      localization(),
      localization({ cardId: 'card-b', name: 'Beta Card', rubyName: null, evolvesFrom: null }),
      localization({ cardId: 'card-a', locale: 'ja', name: 'アルファ', rubyName: null, evolvesFrom: null }),
    ],
    moves: [
      move(),
      move({ kind: 'ability', name: 'Overcharge', text: 'ability body' }),
      move({ cardId: 'card-a', locale: 'ja', name: 'でんげき', text: 'ja attack' }),
    ],
    texts: [
      text(),
      text({ kind: 'rule', label: 'Rule', text: 'rule body' }),
      text({ cardId: 'card-a', locale: 'ja', text: 'ja effect' }),
      text({ cardId: 'card-b', text: 'beta effect' }),
    ],
    candidates: [
      candidate(),
      candidate({
        requestLocale: 'ja', set:           'japanese/test-set', setCode:       'JP-TST',
        setName:       'Japanese Test Set', number:        '001/010', lang:          'ja', releaseDate:   '2023-06-01',
      }),
    ],
    costs: [
      cost(),
      cost({ cost: '{C}', tokens: ['C'], l: 0, c: 1 }),
      cost({ cost: '{0}', tokens: ['0'], l: 0, specials: ['0'] }),
    ],
    dataVersion: 'v1',
  };
}

/** Builds the complete SQLite DDL including the shared FTS definition. */
async function schemaDdl(): Promise<string> {
  return `${DDL}\n${await pokemonSearchFtsSql()}`;
}

describe('Pokémon local search packages', () => {
  test('writes base and all locale packages with language split, empty locales, and metadata', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pokemon-search-export-'));
    try {
      const ddl = await schemaDdl();
      const snapshot = fixture();
      const basePath = join(directory, 'pokemon-base.sqlite');
      await writeDatabase(basePath, ddl, { ...snapshot, packageRole: 'base' });
      for (const locale of pokemonLocale.options) {
        await writeDatabase(join(directory, `pokemon-${locale}.sqlite`), ddl, {
          ...snapshot,
          packageRole: 'locale',
          locale,
        });
      }
      await writeFile(join(directory, 'search-publication-input.json'), JSON.stringify({
        game:          'pokemon',
        pgFingerprint: 'a'.repeat(64),
      }));

      const baseInfo = inspectLocalSearchPackage({ game: 'pokemon', path: basePath });
      expect(baseInfo).toEqual({
        game:          'pokemon',
        packageRole:   'base',
        locale:        null,
        dataVersion:   'v1',
        schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
        buildNumber:   null,
      });

      const base = new DatabaseSync(basePath, { readOnly: true });
      try {
        const count = (table: string) => Number(
          (base.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number }).count,
        );
        expect(count('pokemon_search_cards')).toBe(2);
        expect(count('pokemon_search_card_values')).toBe(6);
        expect(count('pokemon_search_card_attacks')).toBe(1);
        expect(count('pokemon_search_card_modifiers')).toBe(2);
        expect(count('pokemon_search_costs')).toBe(3);
        expect(count('pokemon_search_cost_specials')).toBe(1);
        expect(base.prepare('SELECT symbol, count FROM pokemon_search_cost_specials').all())
          .toEqual([{ symbol: '0', count: 1 }]);
      } finally {
        base.close();
      }

      const en = new DatabaseSync(join(directory, 'pokemon-en.sqlite'), { readOnly: true });
      try {
        const count = (table: string) => Number(
          (en.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number }).count,
        );
        expect(count('pokemon_search_card_localizations')).toBe(2);
        expect(count('pokemon_search_card_localization_moves')).toBe(2);
        expect(count('pokemon_search_card_localization_texts')).toBe(3);
        expect(count('pokemon_search_card_candidates')).toBe(1);
        const kinds = (en.prepare('SELECT kind FROM pokemon_search_text_rows WHERE card_id = ? ORDER BY text_id').all('card-a') as Array<{ kind: string }>)
          .map(row => row.kind);
        expect(kinds).toEqual(['name', 'ruby', 'evolves-from', 'text', 'ability', 'attack', 'rule']);
        const textRow = en.prepare('SELECT body FROM pokemon_search_text_rows WHERE kind = ? AND card_id = ?')
          .get('text', 'card-a') as { body: string };
        expect(textRow.body).toBe('effect body\nability body\nattack body\nrule body');
        const betaRow = en.prepare('SELECT body FROM pokemon_search_text_rows WHERE kind = ? AND card_id = ?')
          .get('text', 'card-b') as { body: string };
        expect(betaRow.body).toBe('beta effect');
        const ftsHits = Number((en.prepare(
          'SELECT count(*) AS count FROM pokemon_search_text_fts WHERE pokemon_search_text_fts MATCH ?',
        ).get('attack body') as { count: number }).count);
        expect(ftsHits).toBeGreaterThan(0);
      } finally {
        en.close();
      }

      const ja = inspectLocalSearchPackage({ game: 'pokemon', path: join(directory, 'pokemon-ja.sqlite') });
      expect(ja).toMatchObject({ packageRole: 'locale', locale: 'ja' });
      const fr = new DatabaseSync(join(directory, 'pokemon-fr.sqlite'), { readOnly: true });
      try {
        const rows = Number((fr.prepare('SELECT count(*) AS count FROM pokemon_search_card_localizations').get() as { count: number }).count);
        expect(rows).toBe(0);
      } finally {
        fr.close();
      }

      const prepared = await prepareSearchPublication({
        game:          'pokemon',
        directory,
        pgFingerprint: 'a'.repeat(64),
        generatedAt:   new Date('2026-12-23T00:00:00.000Z'),
      });
      expect(prepared.manifest).toMatchObject({
        game:          'pokemon',
        dataVersion:   'v1',
        schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
        pgFingerprint: 'a'.repeat(64),
      });
      expect(prepared.manifest.packages).toHaveLength(pokemonLocale.options.length + 1);
      expect(prepared.files).toHaveLength(pokemonLocale.options.length + 1);

      const baseReader = await openSearchSnapshotReaderNodeSqlite(basePath, 'pokemon');
      const localeReaders: Record<string, Awaited<ReturnType<typeof openSearchSnapshotReaderNodeSqlite>>> = {};
      for (const locale of pokemonLocale.options) {
        localeReaders[locale] = await openSearchSnapshotReaderNodeSqlite(
          join(directory, `pokemon-${locale}.sqlite`),
          'pokemon',
        );
      }
      try {
        const batches = [];
        for await (const batch of generatePokemonD1SnapshotBatches({
          manifest: prepared.manifest as typeof prepared.manifest & { game: 'pokemon' },
          packages: { base: baseReader, locales: localeReaders },
          ftsMode:  'incremental',
        })) {
          batches.push(batch);
        }
        const meta = batches.at(-1);
        expect(meta?.role).toBe('meta');
        expect(meta?.statements.join('\n')).toContain(prepared.manifest.releaseHash);
      } finally {
        baseReader.close();
        for (const reader of Object.values(localeReaders)) reader.close();
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('attaches base and locale packages and routes tables and FTS reads to their files', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pokemon-search-attach-'));
    try {
      const ddl = await schemaDdl();
      const snapshot = fixture();
      const basePath = join(directory, 'pokemon-base.sqlite');
      const localePath = join(directory, 'pokemon-en.sqlite');
      await writeDatabase(basePath, ddl, { ...snapshot, packageRole: 'base' });
      await writeDatabase(localePath, ddl, { ...snapshot, packageRole: 'locale', locale: 'en' });

      const session = openLocalSearchSession({ game: 'pokemon', locale: 'en', basePath, localePath });
      try {
        expect(session.dataVersion).toBe('v1');
        expect(session.schemaVersion).toBe(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon);
        const count = (table: string) => Number(
          (session.database.prepare(`SELECT count(*) AS count FROM ${table}`).get() as { count: number }).count,
        );
        expect(count('pokemon_search_cards')).toBe(2);
        expect(count('pokemon_search_card_localizations')).toBe(2);
        expect(count('pokemon_search_text_rows')).toBe(9);
        expect(session.database.prepare('SELECT value FROM pokemon_search_meta WHERE key = ?').get('data_version'))
          .toEqual({ value: 'v1' });
        expect(session.database.prepare('SELECT locale FROM search_locale.pokemon_search_card_localizations WHERE card_id = ?')
          .all('card-a').length).toBe(1);
        const ftsHits = Number((session.database.prepare(
          'SELECT count(*) AS count FROM search_locale.pokemon_search_text_fts WHERE pokemon_search_text_fts MATCH ?',
        ).get('attack body') as { count: number }).count);
        expect(ftsHits).toBeGreaterThan(0);
      } finally {
        session.close();
      }

      const versionMismatch = join(directory, 'pokemon-en-v2.sqlite');
      await writeDatabase(versionMismatch, ddl, {
        ...snapshot,
        packageRole: 'locale',
        locale:      'en',
        dataVersion: 'v2',
      });
      expect(() => openLocalSearchSession({
        game:       'pokemon',
        locale:     'en',
        basePath,
        localePath: versionMismatch,
      })).toThrow('different data versions');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('exposes the Pokémon export, D1, and R2 publication stages', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pokemon-search-task-'));
    try {
      const task = createSearchExportTask('pokemon', true, async () => 'SELECT 1;');
      const stages = await task.stages({
        game:            'pokemon',
        directory,
        target:          'production',
        exportFromLocal: true,
        uploadToR2:      true,
      });
      expect(stages.map(stage => stage.key)).toEqual([
        'export_search_sqlite',
        'publish_search_d1',
        'publish_search_packages',
      ]);
      expect(stages[0]?.total).toBe(pokemonLocale.options.length + 1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
