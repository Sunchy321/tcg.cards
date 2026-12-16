import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { nodeSqliteD1Binding } from '#search/server/node-sqlite-d1';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';
import type { QueryRequest } from '#search/logical';
import type { EssentialNormalResult } from '#model/yugioh/schema/search';

import type { SearchOption } from '../action';
import { setYugiohSearchDataset } from '../accelerated-adapter';
import * as commands from '../command-list';
import { YugiohD1EssentialSearchAdapter } from './adapter';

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

const RELEASE_HASH = 'r'.repeat(64);
const DATA_VERSION = 'v1';

type FixtureDatabase = {
  database: DatabaseSync;
  binding: ReturnType<typeof nodeSqliteD1Binding>;
};

/** Builds a populated D1 snapshot fixture across several locales. */
function createFixture(): FixtureDatabase {
  const database = new DatabaseSync(':memory:');
  database.exec(DDL);
  const insertCard = database.prepare(`
    INSERT INTO yugioh_search_cards (
      card_id, cid, password, ambit, attribute, race, level, rank, link,
      scale_left, scale_right, link_arrows, attack, defense, image_key, image_sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const cards = [
    ['1001', 1, '00001001', 'primary', 16, 8192, 8, null, null, null, null, 0, 3000, 2500, 'yugioh/card/image/zhs/1001.webp', 'a'.repeat(64)],
    ['2002', 2, '00002002', 'additional', 32, 2, 4, null, null, null, null, 0, 1800, 1200, null, null],
    ['3003', null, null, 'full', null, null, null, null, null, null, null, 0, null, null, null, null],
    ['4004', 4, '00004004', 'primary', 32, 16777216, null, null, 3, null, null, 0x85, 2300, null, null, null],
    ['5005', 5, '00005005', 'primary', 8, 512, 3, null, null, null, null, 0, -1, -1, null, null],
    ['6006', 6, '00006006', 'primary', 1, 1, 4, null, null, null, null, 0, 1000, 1000, null, null],
  ] as const;
  for (const card of cards) insertCard.run(...card);

  const insertValue = database.prepare(
    'INSERT INTO yugioh_search_card_values (card_id, field, position, value) VALUES (?, ?, ?, ?)',
  );
  for (const [cardId, field, position, value] of [
    ['1001', 'typeMain', 0, 'monster'], ['1001', 'typeSub', 0, 'normal'],
    ['2002', 'typeMain', 0, 'monster'], ['2002', 'typeSub', 0, 'effect'],
    ['3003', 'typeMain', 0, 'spell'], ['3003', 'typeSub', 0, 'normal'],
    ['4004', 'typeMain', 0, 'monster'], ['4004', 'typeSub', 0, 'link'],
    ['5005', 'typeMain', 0, 'monster'], ['5005', 'typeSub', 0, 'normal'],
    ['6006', 'typeMain', 0, 'monster'], ['6006', 'typeSub', 0, 'normal'],
  ] as const) {
    insertValue.run(cardId, field, position, value);
  }

  const insertLegality = database.prepare(
    'INSERT INTO yugioh_search_card_legalities (card_id, format, status, score) VALUES (?, ?, ?, ?)',
  );
  for (const [cardId, format, status, score] of [
    ['1001', 'ocg', 'legal', null], ['1001', 'ocg-genesys', 'score', 2.5],
    ['2002', 'ocg', 'limited', null], ['3003', 'ocg', 'banned', null],
    ['4004', 'ocg', 'legal', null], ['5005', 'ocg', 'legal', null], ['6006', 'ocg', 'legal', null],
  ] as const) {
    insertLegality.run(cardId, format, status, score);
  }

  const insertLocalization = database.prepare(`
    INSERT INTO yugioh_search_card_localizations (
      card_id, locale, source, name, ruby_name, typeline, text, pendulum_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const localizations = [
    ['1001', 'zhs', '', '青眼白龙', null, '龙族／通常', '以高攻击力著称的传说之龙。', null],
    ['1001', 'zhs', 'nwbbs', '别的名字', null, '龙族／通常', '其他文本', null],
    ['1001', 'en', '', 'Blue-Eyes White Dragon', null, 'Dragon / Normal', 'This legendary dragon is a powerful engine of destruction.', null],
    ['1001', 'ja', '', '青眼の白龍', null, 'ドラゴン族／通常', '高い攻撃力を誇る伝説のドラゴン。', null],
    ['2002', 'zhs', '', '黑魔术师', null, '魔法师族／效果', '作为魔法师，攻击力·守备力都是最高级别。', null],
    ['2002', 'zhs', 'cnocg', '黑魔导士', null, '魔法师族／效果', '其他文本', null],
    ['2002', 'en', '', 'Dark Magician', null, 'Spellcaster / Effect', 'The ultimate wizard in terms of attack and defense.', null],
    ['3003', 'zhs', '', '强欲之壶', null, '魔法卡／通常', '从卡组抽2张卡。', null],
    ['3003', 'en', '', 'Pot of Greed', null, 'Spell / Normal', 'Draw 2 cards.', null],
    ['4004', 'zhs', '', '解码语者', null, '电子界族／连接／效果', '衍生物以外的怪兽2只以上。', null],
    ['5005', 'zhs', '', '未知怪兽', null, '鸟兽族／通常', '攻击力与守备力未知。', null],
    ['6006', 'en', '', 'Fallback Card', null, 'Warrior / Normal', 'Fallback text.', null],
    ['6006', 'ja', '', 'フォールバック', null, '戦士族／通常', 'フォールバックのテキスト。', null],
  ] as const;
  for (const row of localizations) insertLocalization.run(...row);

  const insertMeta = database.prepare('INSERT INTO yugioh_search_meta (key, value) VALUES (?, ?)');
  insertMeta.run('data_version', DATA_VERSION);
  insertMeta.run('release_hash', RELEASE_HASH);
  insertMeta.run('schema_version', '1');
  insertMeta.run('ready', '1');

  const binding = nodeSqliteD1Binding(database);
  return { database, binding };
}

/** Resolves one DSL query with the shared parser and server command table. */
function requestFor(dsl: string, pageSize = 20): QueryRequest {
  return resolveQueryRequest(
    simplify(new Parser(dsl).parse()),
    Object.values(commands) as CommonServerCommand[],
    {
      sort:     [{ kind: 'request', field: 'order', value: 'id+' }],
      lang:     'zhs',
      page:     1,
      pageSize,
      total:    true,
      group:    null,
      ambit:    null,
    },
  );
}

/** Tracks fallback calls without requiring PostgreSQL in the test process. */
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

/** Runs one query against a fresh fixture and adapter. */
function search(
  fixture: FixtureDatabase,
  adapter: YugiohD1EssentialSearchAdapter,
  dsl: string,
  overrides: Partial<SearchOption> = {},
): Promise<EssentialNormalResult> {
  const options: SearchOption = {
    page:     1,
    pageSize: 20,
    lang:     'zhs',
    dsl,
    d1:       fixture.binding,
    ...overrides,
  };
  return adapter.execute(requestFor(dsl, options.pageSize), options);
}

describe('Yu-Gi-Oh D1 essential search adapter', () => {
  let fixture: FixtureDatabase;
  let tracker: ReturnType<typeof fallbackTracker>;
  let adapter: YugiohD1EssentialSearchAdapter;

  beforeEach(() => {
    fixture = createFixture();
    tracker = fallbackTracker();
    adapter = new YugiohD1EssentialSearchAdapter(tracker.original);
    setYugiohSearchDataset({
      dataVersion:   DATA_VERSION,
      pgFingerprint: null,
      releaseHash:   RELEASE_HASH,
      ready:         true,
    });
  });

  afterEach(() => {
    fixture.database.close();
    setYugiohSearchDataset(null);
  });

  test('plans exact cross-language queries and candidate regex verification', () => {
    expect(adapter.plan(requestFor('name:青眼')).type).toBe('exact');
    expect(adapter.plan(requestFor('name:青眼 lang:zhs')).type).toBe('exact');
    expect(adapter.plan(requestFor('type:monster & attribute:light')).type).toBe('exact');
    expect(adapter.plan(requestFor('name:/Blue./')).type).toBe('candidate');
    expect(adapter.plan(requestFor('name:/Blue(?=.)/')).type).toBe('original');
  });

  test('searches across languages by default and narrows with lang', async () => {
    const crossLanguage = await search(fixture, adapter, 'name:青眼');
    expect(crossLanguage.result.map(item => item.cardId)).toEqual(['1001']);
    expect(crossLanguage.result[0]).toMatchObject({
      locale: 'zhs',
      name:   '青眼白龙',
    });

    const englishMatch = await search(fixture, adapter, 'name:Blue-Eyes');
    expect(englishMatch.result.map(item => item.cardId)).toEqual(['1001']);
    expect(englishMatch.result[0]).toMatchObject({ locale: 'zhs', name: '青眼白龙' });

    const englishOnly = await search(fixture, adapter, 'name=青眼白龙 lang:en');
    expect(englishOnly.total).toBe(0);

    const jaMatch = await search(fixture, adapter, 'name:青眼 lang:ja');
    expect(jaMatch.result.map(item => item.cardId)).toEqual(['1001']);
    expect(jaMatch.result[0]).toMatchObject({ locale: 'zhs', name: '青眼白龙' });
  });

  test('keeps same-record witness across joined localization rows', async () => {
    const crossRecord = await search(fixture, adapter, 'name=青眼白龙 text=其他文本 lang:zhs');
    expect(crossRecord.total).toBe(0);
    const sameRecord = await search(fixture, adapter, 'name=别的名字 text=其他文本 lang:zhs');
    expect(sameRecord.result.map(item => item.cardId)).toEqual(['1001']);
    const crossLanguageRows = await search(fixture, adapter, 'name=青眼白龙 text=Blue-Eyes');
    expect(crossLanguageRows.total).toBe(0);
  });

  test('supports fields, formats, arrows, ordering, pagination, and ambit widening', async () => {
    const cases: Array<[string, string[]]> = [
      ['type:monster & attribute:light & level>=8', ['1001']],
      ['format:ocg ambit:full', ['1001', '2002', '4004', '5005', '6006']],
      ['format:ocg=banned ambit:full', ['3003']],
      ['format:ocg-genesys>2', ['1001']],
      ['link-arrow:13', ['4004']],
      ['attack:?', ['5005']],
      ['!attack>=2500 ambit:full', ['2002', '3003', '4004', '5005', '6006']],
    ];
    for (const [dsl, expected] of cases) {
      const result = await search(fixture, adapter, dsl);
      expect(result.result.map(item => item.cardId), dsl).toEqual(expected);
    }

    const sorted = await search(fixture, adapter, 'type:monster order:attack- lang:zhs');
    expect(sorted.result.map(item => item.cardId)).toEqual(['1001', '4004', '5005']);
    expect(sorted.total).toBe(3);
    expect(sorted.ambit).toBe('primary');

    const paged = await search(fixture, adapter, 'type:monster order:attack- lang:zhs', {
      page: 2,
      pageSize: 2,
    });
    expect(paged.result.map(item => item.cardId)).toEqual(['5005']);
    expect(paged.totalPage).toBe(2);

    const widened = await search(fixture, adapter, 'code:2002');
    expect(widened.ambit).toBe('additional');
    expect(widened.result.map(item => item.cardId)).toEqual(['2002']);

    const byName = await search(fixture, adapter, 'type:monster order:name+ ambit:full lang:en', { lang: 'en' });
    expect(byName.result.map(item => item.cardId)).toEqual(['1001', '2002', '6006']);
  });

  test('falls back for display language only when localization exists', async () => {
    const result = await search(fixture, adapter, 'code:6006');
    expect(result.result[0]).toMatchObject({
      cardId:  '6006',
      locale:  'ja',
      name:    'フォールバック',
      stats:   { attack: 1000, defense: 1000, level: 4 },
    });
  });

  test('falls back on stale metadata, missing binding, or missing dataset', async () => {
    fixture.database.prepare('UPDATE yugioh_search_meta SET value = ? WHERE key = ?').run('v0', 'data_version');
    const stale = await search(fixture, adapter, 'type:monster');
    expect(stale.total).toBe(0);
    expect(tracker.calls).toHaveLength(1);

    fixture.database.prepare('UPDATE yugioh_search_meta SET value = ? WHERE key = ?').run(DATA_VERSION, 'data_version');
    const missingBinding = await search(fixture, adapter, 'type:monster', { d1: undefined });
    expect(missingBinding.total).toBe(0);
    expect(tracker.calls).toHaveLength(2);

    setYugiohSearchDataset(null);
    expect(adapter.plan(requestFor('type:monster')).type).toBe('original');
  });

  test('verifies regex candidates through the verifier callback', async () => {
    const seen: string[][] = [];
    const verifier = new YugiohD1EssentialSearchAdapter(tracker.original, async (_request, options, ids) => {
      seen.push(ids);
      return {
        result:    [],
        total:     ids.length,
        page:      options.page,
        totalPage: 1,
        elapsed:   0,
        ambit:     'primary',
      };
    });

    const result = await search(fixture, verifier, 'name:/Blue./');
    expect(result.total).toBeGreaterThan(0);
    expect(seen).toEqual([['1001']]);

    const unsupported = await search(fixture, verifier, 'name:/Blue(?=.)/');
    expect(unsupported.total).toBe(0);
    expect(tracker.calls).toHaveLength(1);
  });
});
