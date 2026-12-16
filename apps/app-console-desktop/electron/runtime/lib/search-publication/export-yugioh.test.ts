import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohFormatIds } from '@tcg-cards/model/yugioh/search/tokens';

import { inspectLocalSearchPackage, openLocalSearchSession } from '../local-search-sqlite';
import { prepareSearchPublication } from './prepare';
import { writeDatabase, yugiohLegalityRows } from './export-yugioh';
import type { SnapshotInput } from './export-yugioh';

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
CREATE VIRTUAL TABLE yugioh_search_text_fts USING fts5(
  body, content='yugioh_search_text_rows', content_rowid='text_id', tokenize='trigram'
);
`;

type FixtureCard = SnapshotInput['cards'][number];
type FixtureLocalization = SnapshotInput['localizations'][number];

/** Builds one complete projection card fixture. */
function card(overrides: Partial<FixtureCard>): FixtureCard {
  const now = new Date('2026-12-16T00:00:00.000Z');
  return {
    cardId:             '1001',
    cid:                1,
    password:           '00001001',
    ambit:              'primary',
    typeMain:           ['monster'],
    typeSub:            ['effect'],
    attribute:          16,
    race:               8192,
    level:              4,
    rank:               null,
    link:               null,
    scaleLeft:          null,
    scaleRight:         null,
    linkArrows:         0,
    attack:             1800,
    defense:            1200,
    legalities:         { ocg: 'legal' },
    primaryImageR2Key:  'yugioh/card/image/zhs/1001.webp',
    primaryImageSha256: 'a'.repeat(64),
    createdAt:          now,
    updatedAt:          now,
    deletedAt:          null,
    ...overrides,
  };
}

/** Builds one complete localization fixture. */
function localization(overrides: Partial<FixtureLocalization>): FixtureLocalization {
  const now = new Date('2026-12-16T00:00:00.000Z');
  return {
    cardId:       '1001',
    locale:       'zhs',
    source:       '',
    name:         '青眼白龙',
    rubyName:     null,
    typeline:     '龙族／通常',
    text:         '以高攻击力著称的传说之龙。',
    pendulumText: null,
    createdAt:    now,
    updatedAt:    now,
    deletedAt:    null,
    ...overrides,
  };
}

describe('Yu-Gi-Oh! legality normalization', () => {
  test('expands an overall status to every known format', () => {
    expect(yugiohLegalityRows('unavailable')).toEqual(
      yugiohFormatIds.map(format => ({ format, status: 'unavailable', score: null })),
    );
  });

  test('parses map statuses and positive point values', () => {
    expect(yugiohLegalityRows({
      'ocg':         'legal',
      'ocg-genesys': 'score:2.5',
      'ocg-sc':      'banned',
    })).toEqual([
      { format: 'ocg', status: 'legal', score: null },
      { format: 'ocg-genesys', status: 'score', score: 2.5 },
      { format: 'ocg-sc', status: 'banned', score: null },
    ]);
  });
});

describe('Yu-Gi-Oh! local search packages', () => {
  test('exports all locale packages, preserves metadata, and validates a manifest', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'yugioh-search-export-'));
    try {
      const cards = [
        card({}),
        card({
          cardId:     '2002',
          cid:        null,
          password:   null,
          typeMain:   ['spell'],
          typeSub:    ['normal'],
          attribute:  null,
          race:       null,
          level:      null,
          attack:     null,
          defense:    null,
          legalities: 'unavailable',
        }),
      ];
      const localizations = [
        localization({}),
        localization({
          cardId: '1001',
          source: 'nwbbs',
          name:   '青眼白龙（民间）',
        }),
        localization({
          cardId: '2002',
          locale: 'zhs',
          name:   '强欲之壶',
          text:   '从卡组抽2张卡。',
        }),
        localization({
          cardId: '1001',
          locale: 'en',
          name:   'Blue-Eyes White Dragon',
          text:   'This legendary dragon is a powerful engine of destruction.',
        }),
      ];
      const dataVersion = 'f'.repeat(64);

      await writeDatabase(join(directory, 'yugioh-base.sqlite'), DDL, {
        cards,
        localizations: [],
        dataVersion,
        packageRole:   'base',
      });
      for (const locale of yugiohLocale.options) {
        const rows = localizations.filter(row => row.locale === locale);
        await writeDatabase(join(directory, `yugioh-${locale}.sqlite`), DDL, {
          cards:         [],
          localizations: rows,
          dataVersion,
          locale,
          packageRole:   'locale',
        });
      }

      const base = inspectLocalSearchPackage({ game: 'yugioh', path: join(directory, 'yugioh-base.sqlite') });
      expect(base).toEqual({
        game:          'yugioh',
        packageRole:   'base',
        locale:        null,
        dataVersion,
        schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh,
        buildNumber:   null,
      });
      const zh = inspectLocalSearchPackage({ game: 'yugioh', path: join(directory, 'yugioh-zhs.sqlite') });
      expect(zh).toMatchObject({ game: 'yugioh', packageRole: 'locale', locale: 'zhs', schemaVersion: 1 });
      const empty = inspectLocalSearchPackage({ game: 'yugioh', path: join(directory, 'yugioh-fr.sqlite') });
      expect(empty).toMatchObject({ game: 'yugioh', packageRole: 'locale', locale: 'fr', dataVersion });

      const session = openLocalSearchSession({
        game:       'yugioh',
        locale:     'zhs',
        basePath:   join(directory, 'yugioh-base.sqlite'),
        localePath: join(directory, 'yugioh-zhs.sqlite'),
      });
      try {
        const baseDb = new DatabaseSync(join(directory, 'yugioh-base.sqlite'), { readOnly: true });
        try {
          const cardCount = baseDb.prepare('SELECT count(*) AS count FROM yugioh_search_cards').get() as { count: number };
          const legalityCount = baseDb.prepare('SELECT count(*) AS count FROM yugioh_search_card_legalities WHERE card_id = ?').get('2002') as { count: number };
          const zhLocCount = baseDb.prepare('SELECT count(*) AS count FROM yugioh_search_card_localizations').get() as { count: number };
          expect(Number(cardCount.count)).toBe(2);
          expect(Number(legalityCount.count)).toBe(yugiohFormatIds.length);
          expect(Number(zhLocCount.count)).toBe(0);
        } finally {
          baseDb.close();
        }

        const zhDb = new DatabaseSync(join(directory, 'yugioh-zhs.sqlite'), { readOnly: true });
        try {
          const rows = zhDb.prepare('SELECT card_id, source, name FROM yugioh_search_card_localizations ORDER BY card_id, source').all();
          expect(rows.map(row => ({ ...row }))).toEqual([
            { card_id: '1001', source: '', name: '青眼白龙' },
            { card_id: '1001', source: 'nwbbs', name: '青眼白龙（民间）' },
            { card_id: '2002', source: '', name: '强欲之壶' },
          ]);
          const matched = zhDb.prepare(
            'SELECT count(*) AS count FROM yugioh_search_text_fts WHERE yugioh_search_text_fts MATCH \'青眼白\'',
          ).get() as { count: number };
          expect(Number(matched.count)).toBeGreaterThan(0);
        } finally {
          zhDb.close();
        }
        const frDb = new DatabaseSync(join(directory, 'yugioh-fr.sqlite'), { readOnly: true });
        try {
          const rows = frDb.prepare('SELECT count(*) AS count FROM yugioh_search_card_localizations').get() as { count: number };
          expect(Number(rows.count)).toBe(0);
        } finally {
          frDb.close();
        }
      } finally {
        session.close();
      }

      const prepared = await prepareSearchPublication({
        game:          'yugioh',
        directory,
        pgFingerprint: 'e'.repeat(64),
        generatedAt:   new Date('2026-12-16T00:00:00.000Z'),
      });
      expect(prepared.manifest.game).toBe('yugioh');
      expect(prepared.manifest.schemaVersion).toBe(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh);
      expect(prepared.manifest.dataVersion).toBe(dataVersion);
      expect(prepared.manifest.packages).toHaveLength(yugiohLocale.options.length + 1);
      expect(prepared.manifest.packages.filter(pkg => pkg.role === 'locale').map(pkg => pkg.locale).sort())
        .toEqual([...yugiohLocale.options].sort());
      expect(prepared.files).toHaveLength(yugiohLocale.options.length + 1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('rejects base and locale packages with different data versions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'yugioh-search-version-'));
    try {
      await writeDatabase(join(directory, 'yugioh-base.sqlite'), DDL, {
        cards:         [card({})],
        localizations: [],
        dataVersion:   'a'.repeat(64),
        packageRole:   'base',
      });
      await writeDatabase(join(directory, 'yugioh-zhs.sqlite'), DDL, {
        cards:         [],
        localizations: [localization({})],
        dataVersion:   'b'.repeat(64),
        locale:        'zhs',
        packageRole:   'locale',
      });
      expect(() => openLocalSearchSession({
        game:       'yugioh',
        locale:     'zhs',
        basePath:   join(directory, 'yugioh-base.sqlite'),
        localePath: join(directory, 'yugioh-zhs.sqlite'),
      })).toThrow('different data versions');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('rejects a publication missing a supported locale file', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'yugioh-search-missing-'));
    try {
      await writeDatabase(join(directory, 'yugioh-base.sqlite'), DDL, {
        cards:         [card({})],
        localizations: [],
        dataVersion:   'a'.repeat(64),
        packageRole:   'base',
      });
      await expect(prepareSearchPublication({
        game:          'yugioh',
        directory,
        pgFingerprint: 'b'.repeat(64),
      })).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
