import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { yugiohLocale } from '@tcg-cards/model/user-config';

import { writeDatabase } from './export-yugioh';
import { createSearchD1PublicationTask } from './d1-task';
import { createSearchExportTask } from './export-task';
import { setSearchServiceSessionOverride } from '../../runtime-config';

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

let directory = '';

/** Creates one validated base+locale package group plus its publication input. */
async function createFixture(): Promise<void> {
  const now = new Date('2026-12-16T00:00:00.000Z');
  const card = {
    cardId:             '1001',
    cid:                1,
    password:           '00001001',
    ambit:              'primary' as const,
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
    primaryImageR2Key:  null,
    primaryImageSha256: null,
    createdAt:          now,
    updatedAt:          now,
    deletedAt:          null,
  };
  const dataVersion = 'f'.repeat(64);
  await writeDatabase(join(directory, 'yugioh-base.sqlite'), DDL, {
    cards:         [card],
    localizations: [],
    dataVersion,
    packageRole:   'base',
  });
  for (const locale of yugiohLocale.options) {
    const localizations = locale === 'zhs'
      ? [{
        cardId:       '1001',
        locale:       'zhs' as const,
        source:       '',
        name:         '测试卡',
        rubyName:     null,
        typeline:     '龙族／效果',
        text:         '测试文本',
        pendulumText: null,
        createdAt:    now,
        updatedAt:    now,
        deletedAt:    null,
      }]
      : [];
    await writeDatabase(join(directory, `yugioh-${locale}.sqlite`), DDL, {
      cards:       [],
      localizations,
      dataVersion,
      locale,
      packageRole: 'locale',
    });
  }
  await writeFile(join(directory, 'search-publication-input.json'), JSON.stringify({
    game:          'yugioh',
    pgFingerprint: 'e'.repeat(64),
  }));
}

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'yugioh-d1-task-'));
  await createFixture();
  setSearchServiceSessionOverride({ baseUrl: 'https://console-api.tcg.cards/', cookieHeader: 'session=abc' });
});

afterEach(async () => {
  setSearchServiceSessionOverride(null);
  await rm(directory, { recursive: true, force: true });
});

describe('Yu-Gi-Oh D1 publication task', () => {
  test('plans one durable stage and counts generated snapshot batches', async () => {
    const task = createSearchD1PublicationTask('yugioh');
    const stages = await task.stages({ game: 'yugioh', directory });
    expect(stages).toHaveLength(1);
    const [stage] = stages;
    expect(stage?.key).toBe('publish_search_d1');
    expect(stage?.progressMode).toBe('bounded');
    expect(stage?.resumeMode).toBe('durable');
    const preparation = await stage?.prepare?.({ taskRunId: 'run-1', params: { game: 'yugioh', directory } });
    expect(preparation?.total).toBeGreaterThan(4);
  });

  test('rejects a task registered for another game', async () => {
    const task = createSearchD1PublicationTask('magic');
    await expect(task.stages({ game: 'yugioh', directory })).rejects.toThrow('所选游戏与当前任务不一致');
  });

  test('the export task exposes the Yu-Gi-Oh export and D1 stages', async () => {
    const task = createSearchExportTask('yugioh', true, async () => 'SELECT 1;');
    const stages = await task.stages({
      game:            'yugioh',
      directory,
      target:          'production',
      exportFromLocal: true,
    });
    expect(stages.map(stage => stage.key)).toEqual(['export_search_sqlite', 'publish_search_d1']);
  });
});
