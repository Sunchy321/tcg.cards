import { afterEach, describe, expect, test } from 'bun:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { createDb } from '@tcg-cards/db';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { QueryRequest } from '#search/logical';
import { resolveQueryRequest } from '#search/server/logical';
import type { CommonServerCommand } from '#search/server/command';
import { AcceleratedSearchFallbackError } from '#search/server/adapter';

import type { SearchOption } from './action';
import * as commandList from './command-list';
import {
  getYugiohSearchDataset,
  refreshYugiohSearchDataset,
  setYugiohSearchDataset,
  YugiohPgEssentialSearchAdapter,
  YugiohPgSearchAdapter,
} from './accelerated-adapter';

const dialect = new PgDialect();
const adapter = new YugiohPgSearchAdapter();
const pgCommands = Object.values(commandList) as CommonServerCommand[];

/** Resolves a public DSL query into the request supplied to adapters. */
function request(dsl: string): QueryRequest {
  return resolveQueryRequest(simplify(new Parser(dsl).parse()), pgCommands, {
    sort:     [{ kind: 'action-default' }],
    group:    null,
    page:     1,
    pageSize: 20,
    total:    true,
    ambit:    null,
    lang:     'zhs',
  });
}

/** Builds search options matching the procedure defaults. */
function options(dsl: string, overrides: Partial<SearchOption> = {}): SearchOption {
  return {
    page:     1,
    pageSize: 20,
    lang:     'zhs',
    dsl,
    ...overrides,
  };
}

/** Activates a matching metadata identity without requiring the publication row. */
function ready(): void {
  setYugiohSearchDataset({
    dataVersion:   'test-version',
    pgFingerprint: null,
    releaseHash:   null,
    ready:         true,
  });
}

/** Provides one projected card item used by response-shaping assertions. */
function projectedItem(overrides: Record<string, unknown> = {}) {
  return {
    cardId:      '89631139',
    cid:         4007,
    password:    '89631139',
    typeMain:    ['monster'],
    typeSub:     ['normal'],
    attribute:   16,
    race:        8192,
    level:       8,
    rank:        null,
    link:        null,
    scaleLeft:   null,
    scaleRight:  null,
    linkArrows:  0,
    attack:      3000,
    defense:     2500,
    legalities:  { ocg: 'legal' },
    imageKey:    'yugioh/card/image/zhs/89631139.webp',
    imageSha256: 'a'.repeat(64),
    localizations: [
      {
        locale:       'zhs',
        source:       'ygopro',
        name:         '青眼白龙',
        rubyName:     null,
        typeline:     '龙族／通常',
        text:         '传说之龙<br>破坏力不可估量。',
        pendulumText: null,
      },
      {
        locale:       'zhs',
        source:       'cnocg',
        name:         '青眼的白龙',
        rubyName:     'ルビー',
        typeline:     '龙族／通常',
        text:         'CNOCG 文本',
        pendulumText: null,
      },
    ],
    ...overrides,
  };
}

/** Builds a fake database that records the executed SQL and returns one row. */
function fakeSearchDatabase(response: {
  row?: unknown;
  rows?: unknown[];
  error?: unknown;
  onExecute?: (query: SQL) => void;
} = {}) {
  return {
    execute: async (query: SQL) => {
      response.onExecute?.(query);
      if (response.error != null) {
        throw response.error;
      }
      return response.rows ?? [response.row ?? { publicationReady: true, total: 0, items: [] }];
    },
  } as unknown as ReturnType<typeof createDb>;
}

/** Builds a minimal database mock for metadata refresh tests. */
function fakeMetadataDatabase(rows: unknown[] | (() => Promise<unknown[]>)) {
  const select = () => ({
    from: () => ({
      where: () => (typeof rows === 'function' ? rows() : Promise.resolve(rows)),
    }),
  });
  return { select } as unknown as ReturnType<typeof createDb>;
}

afterEach(() => setYugiohSearchDataset(null));

describe('Yu-Gi-Oh PG accelerated search coverage', () => {
  test('covers every first-version command, alias, nesting, regex, and ordering', () => {
    for (const dsl of [
      '青眼',
      'name:青眼',
      'x:破坏',
      'px:灵摆',
      'lang:zhs',
      'ambit:full',
      't:monster',
      'attr:dark',
      'race:dragon',
      'level>=4',
      'rank:4',
      'link:2',
      'scale>=4',
      'arrow:78',
      'attack>=2500',
      'defense<=2000',
      'code:89631139',
      'password:89631139',
      'cid:4007',
      'f:ocg',
      'f:ocg-genesys>100',
      '(n:青眼 | text:破坏) & !type:spell',
      'name:/青./',
      'type:monster order:level-,name+',
      'order:attack-',
    ]) {
      ready();
      const resolved = request(dsl);
      expect(adapter.plan(resolved)).toEqual({ type: 'exact' });
      if (resolved.filter != null) {
        expect(() => adapter.compileFilter(resolved)).not.toThrow();
      }
    }
  });

  test('routes requests to original SQL when the dataset or sort is unavailable', () => {
    expect(adapter.plan(request('name:青眼')).type).toBe('original');

    setYugiohSearchDataset({
      dataVersion:   'test-version',
      pgFingerprint: null,
      releaseHash:   null,
      ready:         false,
    });
    expect(adapter.plan(request('name:青眼')).type).toBe('original');

    setYugiohSearchDataset({
      dataVersion:   '',
      pgFingerprint: null,
      releaseHash:   null,
      ready:         true,
    });
    expect(adapter.plan(request('name:青眼')).type).toBe('original');

    ready();
    expect(adapter.plan(request('order:unknown')).type).toBe('original');
  });

  test('compiles against normalized projection columns instead of packed source bytes', () => {
    ready();
    const level = dialect.sqlToQuery(adapter.compileFilter(request('level>=4 rank:4 link:2 scale>=4 arrow:78')));
    expect(level.sql).toContain('search_cards');
    expect(level.sql).not.toContain('card_search_view');
    expect(level.sql).not.toContain('& 255');
    expect(level.sql).toContain('"search_cards"."level"');
    expect(level.sql).toContain('"search_cards"."rank"');
    expect(level.sql).toContain('"search_cards"."link"');
    expect(level.sql).toContain('"search_cards"."scale_left"');
    expect(level.sql).toContain('"search_cards"."scale_right"');
    expect(level.sql).toContain('"search_cards"."link_arrows"');
    expect(level.params).toContain(192);

    const text = dialect.sqlToQuery(adapter.compileFilter(request('name:青眼 & text:破坏 & lang:zhs')));
    expect(text.sql).toContain('"search_card_localizations"."name"');
    expect(text.sql).toContain('"search_card_localizations"."text"');
    expect(text.sql).toContain('"search_card_localizations"."pendulum_text"');
    expect(text.params).toContain('zhs');
  });

  test('compiles ordering, display-name subqueries, paging, and totals in one statement', async () => {
    ready();
    let captured: { sql: string; params: unknown[] } | null = null;
    const adapterWithFake = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: true, total: 3, items: [] },
      onExecute: query => {
        captured = dialect.sqlToQuery(query);
      },
    }));

    const dsl = 'name:青眼 order:name-,attack+';
    const result = await adapterWithFake.execute(request(dsl), options(dsl, { page: 2, pageSize: 10 }));

    expect(result.total).toBe(3);
    expect(result.page).toBe(2);
    expect(result.totalPage).toBe(1);
    expect(captured!.sql).toContain('row_number()');
    expect(captured!.sql).toContain('count(*)::int');
    expect(captured!.sql).toContain('jsonb_agg');
    expect(captured!.sql).toContain('LEFT JOIN');
    expect(captured!.sql).toContain('desc nulls last');
    expect(captured!.sql).toContain('asc nulls last');
    expect(captured!.sql).toContain('search_card_localizations');
    expect(captured!.params).toContain(10);
    expect(captured!.params).toContain(10);
  });
});

describe('Yu-Gi-Oh PG accelerated execution', () => {
  test('shapes projected cards with display source order, text normalization, and stats', async () => {
    ready();
    const adapterWithFake = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: true, total: 1, items: [projectedItem()] },
    }));

    const dsl = 'name:青眼';
    const result = await adapterWithFake.execute(request(dsl), options(dsl, {
      sourceOrder: { zhs: ['cnocg', 'ygopro'] },
    }));

    expect(result.ambit).toBe('primary');
    expect(result.result).toHaveLength(1);
    expect(result.result[0]).toMatchObject({
      cardId:       '89631139',
      cid:          4007,
      password:     '89631139',
      locale:       'zhs',
      source:       'cnocg',
      name:         '青眼的白龙',
      rubyName:     'ルビー',
      text:         'CNOCG 文本',
      attribute:    16,
      race:         8192,
      legalities:   { ocg: 'legal' },
      stats:        { attack: 3000, defense: 2500, level: 8 },
    });

    const essential = await adapterWithFake.executeEssential(request(dsl), options(dsl));
    expect(essential.result[0]).not.toHaveProperty('cid');
    expect(essential.result[0]).not.toHaveProperty('password');
    expect(essential.result[0]).not.toHaveProperty('rubyName');
    expect(essential.result[0]).not.toHaveProperty('legalities');
  });

  test('shapes Link and Pendulum projections into the shared result statistics', async () => {
    ready();
    const link = projectedItem({
      cardId:        '86066372',
      typeSub:       ['effect', 'link'],
      level:         null,
      rank:          null,
      link:          4,
      scaleLeft:     null,
      scaleRight:    null,
      linkArrows:    170,
      defense:       null,
      attack:        2300,
      localizations: [{
        locale: 'zhs', source: 'ygopro', name: '访问码语者', rubyName: null,
        typeline: '电子界族／连接／效果', text: '效果文本', pendulumText: null,
      }],
    });
    const pendulum = projectedItem({
      cardId:     '16178681',
      typeSub:    ['effect', 'pendulum'],
      level:      7,
      scaleLeft:  4,
      scaleRight: 4,
      attack:     2500,
      localizations: [{
        locale: 'zhs', source: 'ygopro', name: '异色眼灵摆龙', rubyName: null,
        typeline: '龙族／灵摆／效果', text: '效果文本', pendulumText: '灵摆文本',
      }],
    });
    const adapterWithFake = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: true, total: 2, items: [link, pendulum] },
    }));

    const result = await adapterWithFake.execute(request('type:monster'), options('type:monster'));

    expect(result.result[0]?.stats).toEqual({
      attack:      2300,
      link:        4,
      linkArrows:  ['top', 'left', 'right', 'bottom'],
    });
    expect(result.result[1]?.stats).toEqual({
      attack:  2500,
      defense: 2500,
      level:   7,
      scales:  [4, 4],
    });
    expect(result.result[1]?.pendulumText).toBe('灵摆文本');
  });

  test('widens the ambit ladder when earlier ceilings return no results', async () => {
    ready();
    const ceilings: number[] = [];
    const adapterWithFake = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      rows: [
        { publicationReady: true, total: 0, items: [] },
        { publicationReady: true, total: 0, items: [] },
        { publicationReady: true, total: 0, items: [] },
      ],
      onExecute: query => {
        const params = dialect.sqlToQuery(query).params;
        ceilings.push(params.length);
      },
    }));
    const emptyTotal = await adapterWithFake.execute(request('name:青眼'), options('name:青眼'));
    expect(emptyTotal.total).toBe(0);
    expect(emptyTotal.ambit).toBe('full');

    let calls = 0;
    const wideningFake = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      rows: [{ publicationReady: true, total: 1, items: [] }],
      onExecute: () => {
        calls += 1;
      },
    }));
    const explicit = await wideningFake.execute(request('name:青眼 ambit:additional'), options('name:青眼 ambit:additional'));
    expect(explicit.ambit).toBe('additional');
    expect(calls).toBe(1);
    expect(ceilings.length).toBe(3);
  });

  test('falls back when publication metadata is stale or projection tables disappear', async () => {
    setYugiohSearchDataset({
      dataVersion:   'test-version',
      pgFingerprint: 'a'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });
    const stale = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: false, total: 0, items: [] },
    }));
    await expect(stale.execute(request('name:青眼'), options('name:青眼'))).rejects.toBeInstanceOf(AcceleratedSearchFallbackError);
    expect(getYugiohSearchDataset()).toBeNull();
    expect(stale.plan(request('name:青眼')).type).toBe('original');

    ready();
    const missing = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      error: new Error('missing relation', { cause: { code: '42P01' } }),
    }));
    await expect(missing.execute(request('name:青眼'), options('name:青眼'))).rejects.toBeInstanceOf(AcceleratedSearchFallbackError);
    expect(getYugiohSearchDataset()).toBeNull();

    ready();
    const zero = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: true, total: 0, items: [] },
    }));
    const result = await zero.execute(request('name:不存在'), options('name:不存在'));
    expect(result.total).toBe(0);
    expect(getYugiohSearchDataset()).not.toBeNull();
  });

  test('essential adapter derives from the same plan and execution contract', async () => {
    ready();
    const raw = projectedItem();
    const full = new YugiohPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: true, total: 1, items: [raw] },
    }));
    const essentialAdapter = new YugiohPgEssentialSearchAdapter(full);
    expect(essentialAdapter.descriptor()).toEqual(full.descriptor());
    expect(essentialAdapter.plan(request('name:青眼'))).toEqual({ type: 'exact' });
    const result = await essentialAdapter.execute(request('name:青眼'), options('name:青眼'));
    expect(result.result[0]).toMatchObject({ cardId: '89631139', name: '青眼白龙' });
  });
});

describe('Yu-Gi-Oh search dataset metadata', () => {
  test('activates ready metadata and rejects incomplete or malformed rows', async () => {
    await refreshYugiohSearchDataset(fakeMetadataDatabase([{
      game:            'yugioh',
      dataVersion:     'version-1',
      pgFingerprint:   'a'.repeat(64),
      releaseHash:     null,
      schemaVersion:   1,
      ready:           true,
      plannerMetadata: {},
    }]));
    expect(getYugiohSearchDataset()).toEqual({
      dataVersion:   'version-1',
      pgFingerprint: 'a'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });

    for (const row of [
      null,
      { game: 'yugioh', dataVersion: '', pgFingerprint: 'a'.repeat(64), schemaVersion: 1, ready: true },
      { game: 'yugioh', dataVersion: 'v', pgFingerprint: '', schemaVersion: 1, ready: true },
      { game: 'yugioh', dataVersion: 'v', pgFingerprint: 'a'.repeat(64), schemaVersion: 2, ready: true },
      { game: 'yugioh', dataVersion: 'v', pgFingerprint: 'a'.repeat(64), schemaVersion: 1, ready: false },
    ]) {
      await refreshYugiohSearchDataset(fakeMetadataDatabase(row == null ? [] : [row]));
      expect(getYugiohSearchDataset()).toBeNull();
    }
  });

  test('clears the dataset when metadata storage is missing and rethrows other errors', async () => {
    ready();
    await refreshYugiohSearchDataset(fakeMetadataDatabase(() => Promise.reject(
      Object.assign(new Error('missing relation'), { code: '42P01' }),
    )));
    expect(getYugiohSearchDataset()).toBeNull();

    await expect(refreshYugiohSearchDataset(fakeMetadataDatabase(() => Promise.reject(
      new Error('connection failed'),
    )))).rejects.toThrow('connection failed');
  });
});
