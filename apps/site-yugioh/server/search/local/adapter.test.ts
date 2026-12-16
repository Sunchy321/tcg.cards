import { afterAll, beforeEach, describe, expect, test } from 'bun:test';

import type { AnyD1Database } from 'drizzle-orm/d1';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';
import type { QueryRequest } from '#search/logical';
import type { EssentialNormalResult } from '#model/yugioh/schema/search';

import type { SearchOption } from '../action';
import { setYugiohSearchDataset } from '../accelerated-adapter';
import * as commands from '../command-list';
import { YugiohLocalEssentialSearchAdapter } from './adapter';

type Fixture = {
  meta: Record<string, string>;
  cards: Array<Record<string, unknown>>;
  values: Array<Record<string, unknown>>;
  legalities: Array<Record<string, unknown>>;
  localizations: Array<Record<string, unknown>>;
};

/** Builds fixture rows for a local search package with zhs as the attached locale. */
function fixture(): Fixture {
  return {
    meta: {
      data_version:   'v1',
      schema_version: '1',
      ready:          '1',
    },
    cards: [
      {
        card_id:       '1001',
        cid:           1,
        password:      '00001001',
        ambit:         'primary',
        attribute:     16,
        race:          8192,
        level:         8,
        rank:          null,
        link:          null,
        scale_left:    null,
        scale_right:   null,
        link_arrows:   0,
        attack:        3000,
        defense:       2500,
        image_key:     'yugioh/card/image/zhs/1001.webp',
        image_sha256:  'a'.repeat(64),
      },
      {
        card_id:       '2002',
        cid:           2,
        password:      '00002002',
        ambit:         'additional',
        attribute:     32,
        race:          2,
        level:         4,
        rank:          null,
        link:          null,
        scale_left:    null,
        scale_right:   null,
        link_arrows:   0,
        attack:        1800,
        defense:       1200,
        image_key:     null,
        image_sha256:  null,
      },
      {
        card_id:       '3003',
        cid:           null,
        password:      null,
        ambit:         'full',
        attribute:     null,
        race:          null,
        level:         null,
        rank:          null,
        link:          null,
        scale_left:    null,
        scale_right:   null,
        link_arrows:   0,
        attack:        null,
        defense:       null,
        image_key:     null,
        image_sha256:  null,
      },
      {
        card_id:       '4004',
        cid:           4,
        password:      '00004004',
        ambit:         'primary',
        attribute:     32,
        race:          16777216,
        level:         null,
        rank:          null,
        link:          3,
        scale_left:    null,
        scale_right:   null,
        link_arrows:   0x85,
        attack:        2300,
        defense:       null,
        image_key:     null,
        image_sha256:  null,
      },
      {
        card_id:       '5005',
        cid:           5,
        password:      '00005005',
        ambit:         'primary',
        attribute:     8,
        race:          512,
        level:         3,
        rank:          null,
        link:          null,
        scale_left:    null,
        scale_right:   null,
        link_arrows:   0,
        attack:        -1,
        defense:       -1,
        image_key:     null,
        image_sha256:  null,
      },
    ],
    values: [
      { card_id: '1001', field: 'typeMain', position: 0, value: 'monster' },
      { card_id: '1001', field: 'typeSub',  position: 0, value: 'normal' },
      { card_id: '2002', field: 'typeMain', position: 0, value: 'monster' },
      { card_id: '2002', field: 'typeSub',  position: 0, value: 'effect' },
      { card_id: '3003', field: 'typeMain', position: 0, value: 'spell' },
      { card_id: '3003', field: 'typeSub',  position: 0, value: 'normal' },
      { card_id: '4004', field: 'typeMain', position: 0, value: 'monster' },
      { card_id: '4004', field: 'typeSub',  position: 0, value: 'link' },
      { card_id: '5005', field: 'typeMain', position: 0, value: 'monster' },
      { card_id: '5005', field: 'typeSub',  position: 0, value: 'normal' },
    ],
    legalities: [
      { card_id: '1001', format: 'ocg', status: 'legal', score: null },
      { card_id: '1001', format: 'ocg-genesys', status: 'score', score: 2.5 },
      { card_id: '2002', format: 'ocg', status: 'limited', score: null },
      { card_id: '3003', format: 'ocg', status: 'banned', score: null },
      { card_id: '4004', format: 'ocg', status: 'legal', score: null },
      { card_id: '5005', format: 'ocg', status: 'legal', score: null },
    ],
    localizations: [
      {
        card_id: '1001', locale: 'zhs', source: '', name: '青眼白龙', ruby_name: null,
        typeline: '龙族／通常', text: '以高攻击力著称的传说之龙。击破一切。', pendulum_text: null,
      },
      {
        card_id: '1001', locale: 'zhs', source: 'nwbbs', name: '别的名字', ruby_name: null,
        typeline: '龙族／通常', text: '其他文本', pendulum_text: null,
      },
      {
        card_id: '2002', locale: 'zhs', source: '', name: '黑魔术师', ruby_name: null,
        typeline: '魔法师族／效果', text: '作为魔法师，攻击力·守备力都是最高级别。', pendulum_text: null,
      },
      {
        card_id: '3003', locale: 'zhs', source: '', name: '强欲之壶', ruby_name: null,
        typeline: '魔法卡／通常', text: '从卡组抽2张卡。', pendulum_text: null,
      },
      {
        card_id: '4004', locale: 'zhs', source: '', name: '解码语者', ruby_name: null,
        typeline: '电子界族／连接／效果', text: '衍生物以外的怪兽2只以上。', pendulum_text: null,
      },
      {
        card_id: '5005', locale: 'zhs', source: '', name: '未知怪兽', ruby_name: null,
        typeline: '鸟兽族／通常', text: '攻击力与守备力未知。', pendulum_text: null,
      },
    ],
  };
}

/** Builds a D1-like statement binding over one in-memory fixture. */
function fakeBinding(data: Fixture): AnyD1Database {
  return {
    prepare(query: string) {
      return {
        async all() {
          const upper = query.toUpperCase();
          let results: unknown[] = [];
          if (upper.includes('FROM YUGIOH_SEARCH_META')) {
            results = Object.entries(data.meta).map(([key, value]) => ({ key, value }));
          } else if (upper.includes('FROM YUGIOH_SEARCH_CARDS')) {
            results = data.cards;
          } else if (upper.includes('FROM YUGIOH_SEARCH_CARD_VALUES')) {
            results = data.values;
          } else if (upper.includes('FROM YUGIOH_SEARCH_CARD_LEGALITIES')) {
            results = data.legalities;
          } else if (upper.includes('FROM YUGIOH_SEARCH_CARD_LOCALIZATIONS')) {
            results = data.localizations;
          }
          return { results };
        },
      };
    },
  } as unknown as AnyD1Database;
}

/** Resolves one DSL query into a shared logical request for the local adapter. */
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

/** Marks whether the original PostgreSQL reader was called as a fallback. */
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

describe('Yu-Gi-Oh local mixed search adapter', () => {
  let data: Fixture;
  let binding: AnyD1Database;
  let tracker: ReturnType<typeof fallbackTracker>;
  let adapter: YugiohLocalEssentialSearchAdapter;

  beforeEach(() => {
    data = fixture();
    binding = fakeBinding(data);
    tracker = fallbackTracker();
    adapter = new YugiohLocalEssentialSearchAdapter('zhs', tracker.original);
    setYugiohSearchDataset({ dataVersion: 'v1', pgFingerprint: null, releaseHash: null, ready: true });
  });

  afterAll(() => {
    setYugiohSearchDataset(null);
  });

  test('plans exact only for attached-locale localization queries or card facts', () => {
    expect(adapter.plan(requestFor('name:青眼白龙 lang:zhs')).type).toBe('exact');
    expect(adapter.plan(requestFor('type:monster')).type).toBe('exact');
    expect(adapter.plan(requestFor('name:青眼白龙')).type).toBe('original');
    expect(adapter.plan(requestFor('name:Blue-Eyes lang:en')).type).toBe('original');
    expect(adapter.plan(requestFor('name:/青./ lang:zhs')).type).toBe('original');
    expect(adapter.plan(requestFor('!(lang:zhs & name:青眼白龙)')).type).toBe('original');
  });

  test('moves a language package outside the default primary ambit to widening', async () => {
    const request = requestFor('code:2002');
    const result = await adapter.execute(request, {
      page:     1,
      pageSize: 20,
      lang:     'zhs',
      dsl:      'code:2002',
      d1:       binding,
    });
    expect(result.ambit).toBe('additional');
    expect(result.total).toBe(1);
    expect(result.result.map(item => item.cardId)).toEqual(['2002']);
  });

  test('does not merge different localization source records', async () => {
    const cross = await adapter.execute(requestFor('name=青眼白龙 text=其他文本 lang:zhs'), {
      page:     1,
      pageSize: 20,
      lang:     'zhs',
      dsl:      'name=青眼白龙 text=其他文本 lang:zhs',
      d1:       binding,
    });
    expect(cross.total).toBe(0);

    const same = await adapter.execute(requestFor('name=别的名字 text=其他文本 lang:zhs'), {
      page:     1,
      pageSize: 20,
      lang:     'zhs',
      dsl:      'name=别的名字 text=其他文本 lang:zhs',
      d1:       binding,
    });
    expect(same.total).toBe(1);
    expect(same.result[0]?.cardId).toBe('1001');
  });

  test('supports card field, format, arrows, and unknown-stat filters locally', async () => {
    const queries: Array<[string, string[]]> = [
      ['type:monster & attribute:light & level>=8 & lang:zhs', ['1001']],
      ['format:ocg ambit:full lang:zhs', ['1001', '2002', '4004', '5005']],
      ['format:ocg=banned ambit:full lang:zhs', ['3003']],
      ['format:ocg-genesys>2 ambit:full lang:zhs', ['1001']],
      ['link-arrow:13 lang:zhs', ['4004']],
      ['link-arrow=138 lang:zhs', ['4004']],
      ['attack:? lang:zhs', ['5005']],
      ['!attack>=2500 ambit:full lang:zhs', ['2002', '3003', '4004', '5005']],
    ];
    for (const [dsl, expected] of queries) {
      const result = await adapter.execute(requestFor(dsl), {
        page:     1,
        pageSize: 20,
        lang:     'zhs',
        dsl,
        d1:       binding,
      });
      expect(result.result.map(item => item.cardId), dsl).toEqual(expected);
    }
  });

  test('orders and shapes results with the requested display language', async () => {
    const sorted = await adapter.execute(requestFor('type:monster order:attack- ambit:full lang:zhs'), {
      page:     1,
      pageSize: 20,
      lang:     'zhs',
      dsl:      'type:monster order:attack- ambit:full lang:zhs',
      d1:       binding,
    });
    expect(sorted.result.map(item => item.cardId)).toEqual(['1001', '4004', '2002', '5005']);
    expect(sorted.result[0]).toMatchObject({
      cardId:      '1001',
      imageKey:    'yugioh/card/image/zhs/1001.webp',
      imageSha256: 'a'.repeat(64),
      locale:      'zhs',
      source:      '',
      name:        '青眼白龙',
    });
    expect(sorted.result[0]?.stats).toEqual({ attack: 3000, defense: 2500, level: 8 });

    const paged = await adapter.execute(requestFor('type:monster order:attack- ambit:full lang:zhs', 2), {
      page:     2,
      pageSize: 2,
      lang:     'zhs',
      dsl:      'type:monster order:attack- ambit:full lang:zhs',
      d1:       binding,
    });
    expect(paged.result.map(item => item.cardId)).toEqual(['2002', '5005']);
    expect(paged.total).toBe(4);
    expect(paged.totalPage).toBe(2);
  });

  test('falls back to the original path for a different display language or stale metadata', async () => {
    const differentLanguage = await adapter.execute(requestFor('type:monster'), {
      page:     1,
      pageSize: 20,
      lang:     'en',
      dsl:      'type:monster',
      d1:       binding,
    });
    expect(differentLanguage.total).toBe(0);
    expect(tracker.calls).toHaveLength(1);

    data.meta.data_version = 'v0';
    const stale = await adapter.execute(requestFor('type:monster'), {
      page:     1,
      pageSize: 20,
      lang:     'zhs',
      dsl:      'type:monster',
      d1:       binding,
    });
    expect(stale.total).toBe(0);
    expect(tracker.calls).toHaveLength(2);

    setYugiohSearchDataset(null);
    expect(adapter.plan(requestFor('type:monster')).type).toBe('original');
  });
});
