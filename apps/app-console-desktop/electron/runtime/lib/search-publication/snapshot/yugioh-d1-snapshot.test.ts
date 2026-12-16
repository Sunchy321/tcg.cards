import { DatabaseSync } from 'node:sqlite';
import { describe, expect, test } from 'bun:test';

import type { SearchPublicationManifest } from '@tcg-cards/model/search/publication';
import { yugiohLocale } from '@tcg-cards/model/user-config';

import type { SearchSnapshotBatch } from './snapshot-batch';
import type { SearchSnapshotReader } from './snapshot-reader';
import { generateYugiohD1SnapshotBatches } from './yugioh-d1-snapshot';

const DDL = `
CREATE TABLE yugioh_search_cards (
  card_id TEXT PRIMARY KEY, cid INTEGER, password TEXT, ambit TEXT NOT NULL,
  attribute INTEGER, race INTEGER, level INTEGER, rank INTEGER, link INTEGER,
  scale_left INTEGER, scale_right INTEGER, link_arrows INTEGER NOT NULL DEFAULT 0,
  attack INTEGER, defense INTEGER, image_key TEXT, image_sha256 TEXT
);
CREATE TABLE yugioh_search_card_values (
  card_id TEXT NOT NULL, field TEXT NOT NULL, position INTEGER NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (card_id, field, position)
);
CREATE TABLE yugioh_search_card_legalities (
  card_id TEXT NOT NULL, format TEXT NOT NULL, status TEXT NOT NULL, score REAL,
  PRIMARY KEY (card_id, format)
);
CREATE TABLE yugioh_search_card_localizations (
  card_id TEXT NOT NULL, locale TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
  name TEXT, ruby_name TEXT, typeline TEXT, text TEXT, pendulum_text TEXT,
  PRIMARY KEY (card_id, locale, source)
);
CREATE TABLE yugioh_search_text_rows (
  text_id INTEGER PRIMARY KEY, card_id TEXT NOT NULL, locale TEXT NOT NULL,
  source TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL
);
CREATE TABLE yugioh_search_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

const COLUMNS: Record<string, string[]> = {
  yugioh_search_cards: [
    'card_id', 'cid', 'password', 'ambit', 'attribute', 'race', 'level', 'rank', 'link',
    'scale_left', 'scale_right', 'link_arrows', 'attack', 'defense', 'image_key', 'image_sha256',
  ],
  yugioh_search_card_values:        ['card_id', 'field', 'position', 'value'],
  yugioh_search_card_legalities:    ['card_id', 'format', 'status', 'score'],
  yugioh_search_card_localizations: [
    'card_id', 'locale', 'source', 'name', 'ruby_name', 'typeline', 'text', 'pendulum_text',
  ],
  yugioh_search_text_rows: ['text_id', 'card_id', 'locale', 'source', 'kind', 'body'],
};

/** Builds an in-memory snapshot reader over fixed rows. */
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
      const match = /^locale = '([^']*)'$/.exec(where);
      if (match == null) return rows;
      return rows.filter(row => row.locale === match[1]);
    },
    close() {},
  };
}

/** Collects all batches of one generation. */
async function collect(
  manifest: SearchPublicationManifest & { game: 'yugioh' },
  packages: { base: SearchSnapshotReader, locales: Record<string, SearchSnapshotReader> },
  ftsMode: 'rebuild' | 'incremental',
): Promise<SearchSnapshotBatch[]> {
  const batches: SearchSnapshotBatch[] = [];
  for await (const batch of generateYugiohD1SnapshotBatches({ manifest, packages, ftsMode })) {
    batches.push(batch);
  }
  return batches;
}

/** Applies a generated batch stream to an empty SQLite database. */
function applyBatches(batches: SearchSnapshotBatch[]): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  database.exec(DDL);
  for (const batch of batches) {
    for (const statement of batch.deleteStatements ?? []) database.exec(statement);
    for (const statement of batch.statements) database.exec(statement);
  }
  return database;
}

const baseMeta = {
  ready: '1', data_version: 'v1', schema_version: '1', package_role: 'base',
};
const localeMeta = (locale: string) => ({
  ready: '1', data_version: 'v1', schema_version: '1', package_role: 'locale', locale,
});

const baseTables = {
  yugioh_search_cards: [
    {
      card_id:      '1001', cid:          1, password:     '00001001', ambit:        'primary',
      attribute:    16, race:         8192, level:        8, rank:         null, link:         null,
      scale_left:   null, scale_right:  null, link_arrows:  0, attack:       3000, defense:      2500,
      image_key:    'yugioh/card/image/zhs/1001.webp', image_sha256: 'a'.repeat(64),
    },
    {
      card_id:      '2002', cid:          null, password:     null, ambit:        'additional',
      attribute:    32, race:         2, level:        4, rank:         null, link:         null,
      scale_left:   null, scale_right:  null, link_arrows:  0, attack:       1800, defense:      1200,
      image_key:    null, image_sha256: null,
    },
  ],
  yugioh_search_card_values: [
    { card_id: '1001', field: 'typeMain', position: 0, value: 'monster' },
    { card_id: '1001', field: 'typeSub', position: 0, value: 'normal' },
    { card_id: '2002', field: 'typeMain', position: 0, value: 'monster' },
    { card_id: '2002', field: 'typeSub', position: 0, value: 'effect' },
  ],
  yugioh_search_card_legalities: [
    { card_id: '1001', format: 'ocg', status: 'legal', score: null },
    { card_id: '2002', format: 'ocg', status: 'limited', score: null },
  ],
};

const localeTables = {
  zhs: {
    yugioh_search_card_localizations: [
      { card_id: '1001', locale: 'zhs', source: '', name: '青眼白龙', ruby_name: null, typeline: '龙族／通常', text: '传说之龙。', pendulum_text: null },
      { card_id: '2002', locale: 'zhs', source: '', name: '黑魔术师', ruby_name: null, typeline: '魔法师族／效果', text: '最高级别。', pendulum_text: null },
    ],
    yugioh_search_text_rows: [
      { text_id: 1, card_id: '1001', locale: 'zhs', source: '', kind: 'name', body: '青眼白龙' },
      { text_id: 2, card_id: '1001', locale: 'zhs', source: '', kind: 'text', body: '传说之龙。' },
      { text_id: 3, card_id: '2002', locale: 'zhs', source: '', kind: 'name', body: '黑魔术师' },
      { text_id: 4, card_id: '2002', locale: 'zhs', source: '', kind: 'text', body: '最高级别。' },
    ],
  },
  en: {
    yugioh_search_card_localizations: [
      { card_id: '1001', locale: 'en', source: '', name: 'Blue-Eyes White Dragon', ruby_name: null, typeline: 'Dragon / Normal', text: 'This legendary dragon.', pendulum_text: null },
    ],
    yugioh_search_text_rows: [
      { text_id: 1, card_id: '1001', locale: 'en', source: '', kind: 'name', body: 'Blue-Eyes White Dragon' },
      { text_id: 2, card_id: '1001', locale: 'en', source: '', kind: 'text', body: 'This legendary dragon.' },
    ],
  },
};

/** Builds the release manifest plus readers for all supported locales. */
function buildPackages() {
  const packages: Array<
    | { role: 'base', key: string, sha256: string, bytes: number }
    | { role: 'locale', locale: string, key: string, sha256: string, bytes: number }
  > = [{ role: 'base', key: `/search/yugioh/objects/${'a'.repeat(64)}.sqlite`, sha256: 'a'.repeat(64), bytes: 1 }];
  const locales: Record<string, SearchSnapshotReader> = {};
  for (const [index, locale] of yugiohLocale.options.entries()) {
    const digest = String(index + 1).padStart(64, 'b');
    packages.push({ role: 'locale', locale, key: `/search/yugioh/objects/${digest}.sqlite`, sha256: digest, bytes: 1 });
    const tables = localeTables[locale as keyof typeof localeTables];
    locales[locale] = reader(tables ?? {}, localeMeta(locale));
  }
  const manifest = {
    manifestVersion: 1,
    game:            'yugioh',
    dataVersion:     'v1',
    schemaVersion:   1,
    releaseHash:     'r'.repeat(64),
    pgFingerprint:   'f'.repeat(64),
    generatedAt:     '2026-12-16T00:00:00.000Z',
    packages,
  } as unknown as SearchPublicationManifest & { game: 'yugioh' };
  return {
    manifest,
    packages: { base: reader(baseTables, baseMeta), locales },
  };
}

describe('Yu-Gi-Oh D1 snapshot batches', () => {
  test('rebuild mode loads every table, all locales, FTS, and metadata', async () => {
    const { manifest, packages } = buildPackages();
    const batches = await collect(manifest, packages, 'rebuild');
    expect(batches[0]?.role).toBe('ddl');
    expect(batches.some(batch => batch.role === 'fts' && batch.statements.some(s => s.includes('rebuild')))).toBe(true);
    const database = applyBatches(batches);
    try {
      const count = (table: string) => Number((database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count);
      expect(count('yugioh_search_cards')).toBe(2);
      expect(count('yugioh_search_card_values')).toBe(4);
      expect(count('yugioh_search_card_legalities')).toBe(2);
      expect(count('yugioh_search_card_localizations')).toBe(3);
      expect(count('yugioh_search_text_rows')).toBe(6);
      const textIds = database.prepare('SELECT text_id FROM yugioh_search_text_rows ORDER BY text_id').all()
        .map(row => Number((row as { text_id: number }).text_id));
      expect(textIds).toEqual([1, 2, 3, 4, 5, 6]);
      const matched = database.prepare(
        'SELECT COUNT(*) AS count FROM yugioh_search_text_fts WHERE yugioh_search_text_fts MATCH \'Blue\'',
      ).get() as { count: number };
      expect(Number(matched.count)).toBeGreaterThan(0);
      const meta = Object.fromEntries(
        (database.prepare('SELECT key, value FROM yugioh_search_meta').all() as Array<{ key: string, value: string }>)
          .map(row => [row.key, row.value]),
      );
      expect(meta).toEqual({
        data_version:   'v1',
        release_hash:   'r'.repeat(64),
        schema_version: '1',
        ready:          '1',
      });
      const localizationBatches = batches.filter(batch => batch.role === 'insert' && batch.table === 'yugioh_search_card_localizations');
      expect(localizationBatches.some(batch =>
        batch.deleteStatements?.some(statement => statement.includes('locale = \'en\'')))).toBe(true);
    } finally {
      database.close();
    }
  });

  test('incremental mode emits FTS companion inserts with unique row ids', async () => {
    const { manifest, packages } = buildPackages();
    const batches = await collect(manifest, packages, 'incremental');
    const ftsStatements = batches.flatMap(batch => batch.statements)
      .filter(statement => statement.includes('INSERT INTO "yugioh_search_text_fts"(rowid, body)'));
    expect(ftsStatements).toHaveLength(6);
    expect(new Set(ftsStatements).size).toBe(6);
    const database = applyBatches(batches);
    try {
      const matched = database.prepare(
        'SELECT COUNT(*) AS count FROM yugioh_search_text_fts WHERE yugioh_search_text_fts MATCH \'legendary\'',
      ).get() as { count: number };
      expect(Number(matched.count)).toBeGreaterThan(0);
    } finally {
      database.close();
    }
  });

  test('rejects locale packages that do not match the release identity', async () => {
    const { manifest, packages } = buildPackages();
    packages.locales.zhs = reader(localeTables.zhs, localeMeta('zhs'));
    const mismatched = {
      ...packages.locales.zhs,
      readMeta: () => new Map(Object.entries({ ...localeMeta('zhs'), data_version: 'other' })),
    };
    await expect(collect(manifest, { ...packages, locales: { ...packages.locales, zhs: mismatched } }, 'rebuild'))
      .rejects.toThrow('does not match the selected release');
  });
});
