import { describe, expect, test } from 'bun:test';

import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { LogicalQuery } from '#search/logical';
import type { CommonServerCommand } from '#search/server/command';
import { resolveQueryRequest } from '#search/server/logical';
import { translate } from '#search/server/translate';
import type { TranslatedQuery } from '#search/server/translate';
import { QueryError } from '#search/command/error';
import { detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';
import { searchWithAmbitCeiling } from '#search/server/ambit';
import type { AmbitSearchRun } from '#search/server/ambit';
import { searchInput } from '#search/schema';
import { searchProcedureInput } from './input';

import { yugiohLocale } from '#model/user-config';
import {
  cardSearchItem,
  essentialCardSearchItem,
  essentialNormalResult,
  normalResult,
} from '#model/yugioh/schema/search';

import * as commandList from './command-list';
import { CardSearchView } from './schema';

/** Reports whether a namespace export is a finalized server command. */
function hasCommandInput(value: unknown): boolean {
  return value != null
    && typeof value === 'object'
    && 'options' in value
    && (value as { options?: { input?: unknown } }).options?.input != null;
}

// Only finalized commands carry a command input; the namespace also exports the builder itself.
const commands = Object.values(commandList).filter(hasCommandInput) as unknown as CommonServerCommand[];

const dialect = new PgDialect();

/** Runs a query through the site command pipeline and returns the built SQL. */
const build = (q: string): TranslatedQuery => {
  const expr = simplify(new Parser(q).parse());
  return translate(expr, commands, CardSearchView);
};

/** Compiles one query into its parameterized PostgreSQL form. */
const compile = (q: string) => dialect.sqlToQuery(build(q).query!);

/** Returns the QueryError type thrown by invalid query text. */
function errorType(q: string): string {
  try {
    build(q);
  } catch (error) {
    if (error instanceof QueryError) {
      return error.type;
    }
    throw error;
  }

  throw new Error(`expected a query error for ${q}`);
}

/** Resolved leaves from one query for witness and command assertions. */
function resolvedLeaves(q: string) {
  const request = resolveQueryRequest(simplify(new Parser(q).parse()), commands);
  const leaves: Array<{ commandId: string; witness: string[] }> = [];
  const walk = (node: LogicalQuery | null | undefined) => {
    if (node == null) {
      return;
    }
    if (node.kind === 'leaf') {
      leaves.push({
        commandId: node.command.commandId,
        witness:   node.command.descriptor.witness,
      });
      return;
    }
    if (node.kind === 'not') {
      walk(node.expr);
      return;
    }
    if (node.kind === 'and' || node.kind === 'or') {
      node.exprs.forEach(expr => walk(expr));
    }
  };
  walk(request.filter);
  return leaves;
}

describe('yu-gi-oh search command vocabulary', () => {
  test('short aliases resolve to the same command SQL', () => {
    for (const [short, full] of [
      ['n:青眼', 'name:青眼'],
      ['x:破坏', 'text:破坏'],
      ['px:灵摆', 'pendulum-text:灵摆'],
      ['l:zhs', 'lang:zhs'],
    ] as const) {
      expect(compile(short)).toEqual(compile(full));
    }
  });

  test('bare raw terms search only the card name', () => {
    const query = compile('青眼');
    expect(query.sql).toContain('"card_search_view"."name"');
    expect(query.sql).not.toContain('"card_search_view"."text"');
    expect(query.params).toEqual(['%青眼%']);
  });

  test('name searches only the localized card name', () => {
    const query = compile('name:青眼');
    expect(query.sql).toContain('"card_search_view"."name"');
    expect(query.sql).not.toContain('"card_search_view"."text"');
    expect(query.sql).not.toContain('"card_search_view"."pendulum_text"');
  });

  test('text searches effect text and pendulum text on the same record', () => {
    const query = compile('text:破坏');
    expect(query.sql).toContain('"card_search_view"."text"');
    expect(query.sql).toContain('"card_search_view"."pendulum_text"');
    expect(query.sql.toLowerCase().match(/ilike/g)).toHaveLength(2);
    expect(query.params).toEqual(['%破坏%', '%破坏%']);
  });

  test('pendulum-text searches only pendulum text', () => {
    const query = compile('px:破坏');
    expect(query.sql).toContain('"card_search_view"."pendulum_text"');
    expect(query.sql).not.toContain('"card_search_view"."text"');
  });

  test('lang accepts every supported Yu-Gi-Oh! locale and rejects unknown codes', () => {
    for (const locale of yugiohLocale.options) {
      expect(() => build(`lang:${locale}`)).not.toThrow();
      expect(compile(`lang:${locale}`).params).toEqual([locale]);
    }

    expect(errorType('lang:xx')).toBe('invalid-query');
    expect(errorType('lang:ZH')).toBe('invalid-query');
  });

  test('lang supports comma lists and negation', () => {
    const query = compile('lang:zhs,ja');
    expect(query.params).toEqual(['zhs', 'ja']);

    const negative = compile('!lang:zhs');
    expect(negative.sql.toLowerCase()).toContain('not');
    expect(negative.params).toEqual(['zhs']);
  });

  test('query aliases keep the same-record witness on every leaf', () => {
    const leaves = resolvedLeaves('name:青眼 text:破坏 px:灵摆 lang:zhs');

    expect(leaves.map(leaf => leaf.commandId)).toEqual(['name', 'text', 'pendulum-text', 'lang']);
    for (const leaf of leaves) {
      expect(leaf.witness).toContain('same-record');
    }
  });

  test('text negation negates the combined record text match', () => {
    const query = compile('!text:破坏');
    expect(query.sql.toLowerCase()).toContain('not');
    expect(query.sql).toContain('"card_search_view"."text"');
    expect(query.sql).toContain('"card_search_view"."pendulum_text"');
  });

  test('localization search never reads ruby names, typelines, or name variants', () => {
    for (const q of ['青眼', 'name:青眼', 'text:青眼', 'px:青眼']) {
      const { sql } = compile(q);
      expect(sql).not.toContain('ruby_name');
      expect(sql).not.toContain('typeline');
      expect(sql).not.toContain('card_name_variants');
    }
  });

  test('regex values compile on name and text commands', () => {
    expect(compile('name:/青./').sql.toLowerCase()).toContain('regexp_like');
    const query = compile('text:/破坏/');
    expect(query.sql.toLowerCase().match(/regexp_like/g)).toHaveLength(2);
    expect(query.params).toEqual(['破坏', 'mi', '破坏', 'mi']);
  });
});

describe('yu-gi-oh ambit grammar and widening', () => {
  test('all ladder values and operators compile', () => {
    for (const q of [
      'ambit:primary',
      'ambit:additional',
      'ambit:full',
      'ambit=primary',
      'ambit<additional',
      'ambit<=additional',
      'ambit>primary',
      'ambit>=primary',
      '[[additional]]',
      '-ambit:full',
    ]) {
      expect(() => build(q)).not.toThrow();
    }
  });

  test('unknown ambit values are query errors', () => {
    expect(errorType('ambit:visible')).toBe('invalid-query');
    expect(errorType('[[token]]')).toBe('invalid-query');
  });

  test('detects explicit and pinned ambit commands', () => {
    expect(detectAmbit('name:青眼')).toEqual({ explicit: false, pinned: null });
    expect(detectAmbit('name:青眼 ambit:additional')).toEqual({ explicit: true, pinned: 'additional' });
    expect(detectAmbit('-ambit:full')).toEqual({ explicit: true, pinned: null });
  });

  test('widens from primary to full only when the previous ceiling is empty', async () => {
    const calls: Array<Ambit | null> = [];
    const run: AmbitSearchRun<{ total: number }> = async ceiling => {
      calls.push(ceiling);
      return { total: ceiling === 'full' ? 3 : 0 };
    };

    const { landing, result } = await searchWithAmbitCeiling({ pinned: null, explicit: false, run });

    expect(landing).toBe('full');
    expect(result.total).toBe(3);
    expect(calls).toEqual(['primary', 'additional', 'full']);
  });

  test('an explicit ambit command suppresses widening', async () => {
    const calls: Array<Ambit | null> = [];
    const run: AmbitSearchRun<{ total: number }> = async ceiling => {
      calls.push(ceiling);
      return { total: 0 };
    };

    const { landing } = await searchWithAmbitCeiling({
      pinned: 'additional',
      explicit: true,
      start:      'full',
      run,
    });

    expect(landing).toBe('additional');
    expect(calls).toEqual([null]);
  });
});

describe('yu-gi-oh search contracts', () => {
  test('shared search input accepts language, source order, and ambit extensions', () => {
    expect(searchInput.safeParse({ q: '青眼' }).success).toBe(true);
    expect(searchInput.safeParse({ q: '青眼', ambit: 'additional' }).success).toBe(true);
    expect(searchInput.safeParse({ q: '青眼', ambit: 'visible' }).success).toBe(false);
  });

  test('procedure input carries defaults and accepts all supported languages', () => {
    const defaults = searchProcedureInput.parse({ q: '青眼' });
    expect(defaults).toMatchObject({ page: 1, pageSize: 100, lang: 'ja' });

    for (const lang of yugiohLocale.options) {
      expect(searchProcedureInput.safeParse({ q: '青眼', lang }).success).toBe(true);
    }

    expect(searchProcedureInput.safeParse({ q: '青眼', lang: 'xx' }).success).toBe(false);
    expect(searchProcedureInput.safeParse({ q: '' }).success).toBe(false);
    expect(searchProcedureInput.parse({
      q: '青眼',
      lang: 'zhs',
      sourceOrder: { zhs: ['ygopro'] },
    }).sourceOrder).toEqual({ zhs: ['ygopro'] });
  });

  test('essential result item carries identity, image, localization, and stats', () => {
    const item = {
      cardId:       '89631139',
      imageKey:     'yugioh/card/image/zhs/89631139.webp',
      imageSha256:  'a'.repeat(64),
      locale:       'zhs',
      source:       'ygopro',
      name:         '青眼白龙',
      typeline:     '龙族／通常',
      text:         '传说之龙',
      pendulumText: null,
      typeMain:     ['monster'],
      typeSub:      ['normal'],
      attribute:    16,
      race:         8192,
      stats:        { attack: 3000, defense: 2500, level: 8 },
    };

    expect(essentialCardSearchItem.safeParse(item).success).toBe(true);
    const basic = cardSearchItem.safeParse({
      ...item,
      cid:        4007,
      password:   '89631139',
      rubyName:   null,
      legalities: { ocg: 'legal' },
    });
    expect(basic.success).toBe(true);

    const wrapped = {
      text: 'name:青眼',
      result: {
        result: [basic.data!],
        total: 1,
        totalPage: 1,
        page:  1,
        elapsed: 1,
        ambit: 'primary',
      },
    };
    expect(searchInput.safeParse({ q: 'name:青眼' }).success).toBe(true);
    expect(essentialCardSearchItem.safeParse({ ...item, cid: 4007 }).success).toBe(false);
    expect(normalResult.safeParse(wrapped.result).success).toBe(true);
    expect(essentialNormalResult.safeParse({ ...wrapped.result, result: [item] }).success).toBe(true);
  });

  test('search normal results expose the landing ambit', () => {
    expect('ambit' in normalResult.shape).toBe(true);
    expect('ambit' in essentialNormalResult.shape).toBe(true);
    expect('timing' in essentialNormalResult.shape).toBe(false);
  });
});

describe('yu-gi-oh card field commands', () => {
  test('field command aliases resolve to the same command SQL', () => {
    for (const [short, full] of [
      ['t:monster', 'type:monster'],
      ['attr:dark', 'attribute:dark'],
      ['lv:4', 'level:4'],
      ['rk:4', 'rank:4'],
      ['lk:2', 'link:2'],
      ['pendulum-scale:4', 'scale:4'],
      ['arrow:78', 'link-arrow:78'],
      ['la:78', 'link-arrow:78'],
      ['atk:3000', 'attack:3000'],
      ['a:3000', 'attack:3000'],
      ['def:2500', 'defense:2500'],
      ['d:2500', 'defense:2500'],
    ] as const) {
      expect(compile(short)).toEqual(compile(full));
    }

    expect(errorType('r:dragon')).toBe('unknown-command');
  });

  test('type matches both main and sub category arrays and rejects unknown tokens', () => {
    const query = compile('type:monster,effect');
    expect(query.sql).toContain('"card_search_view"."type_main" @>');
    expect(query.sql).toContain('"card_search_view"."type_sub" @>');
    expect(query.params).toEqual(['{"monster"}', '{"monster"}', '{"effect"}', '{"effect"}']);

    const exact = compile('type=monster,effect');
    expect(exact.sql).toContain('not');
    expect(exact.params).toEqual(['{"monster"}', '{"monster"}', '{"effect"}', '{"effect"}', ...exact.params.slice(4)]);

    expect(compile('type:quick-play').params).toContain('{"quick-play"}');
    expect(compile('type:special-summon').params).toContain('{"special-summon"}');
    expect(compile('type:token').params).toContain('{"token"}');
    expect(errorType('type:unknown')).toBe('invalid-query');
    expect(errorType('type:monster,')).toBe('invalid-query');
  });

  test('attribute and race validate tokens and compare against bit masks', () => {
    for (const [token, mask] of [
      ['earth', 1],
      ['water', 2],
      ['fire', 4],
      ['wind', 8],
      ['light', 16],
      ['dark', 32],
      ['divine', 64],
    ] as const) {
      expect(compile(`attribute:${token}`).params).toEqual([mask]);
    }

    expect(compile('race:dragon').params).toEqual([8192]);
    expect(compile('race:cyberse').params).toEqual([16777216]);
    expect(compile('race:illusion').params).toEqual([33554432]);
    expect(errorType('attribute:shadow')).toBe('invalid-query');
    expect(errorType('race:god')).toBe('invalid-query');
  });

  test('level, rank, and link restrict matching by monster subtype', () => {
    const level = compile('level>=4');
    expect(level.sql).toContain('"card_search_view"."type_main" @>');
    expect(level.sql).toContain('not "card_search_view"."type_sub" @>');
    expect(level.sql).toContain('"card_search_view"."level" & 255');
    expect(level.params).toEqual(['{"monster"}', '{"xyz"}', '{"link"}', 4]);

    const rank = compile('rank:4');
    expect(rank.params).toEqual(['{"monster"}', '{"xyz"}', 4]);

    const link = compile('link:2');
    expect(link.params).toEqual(['{"monster"}', '{"link"}', 2]);

    expect(errorType('level:abc')).toBe('invalid-query');
    expect(errorType('rank:-1')).toBe('invalid-query');
  });

  test('scale matches either pendulum scale value', () => {
    const query = compile('scale>=4');
    expect(query.sql).toContain('>> 24');
    expect(query.sql).toContain('>> 16');
    expect(query.sql).toContain('"card_search_view"."type_sub" @>');
    expect(query.params).toEqual(['{"monster"}', '{"pendulum"}', 4, 4]);
  });

  test('attack and defense handle unknown values and logical negation', () => {
    const unknownAttack = compile('attack:?');
    expect(unknownAttack.sql).toContain('"card_search_view"."attack" < 0');
    expect(unknownAttack.params).toEqual(['{"monster"}']);

    const attack = compile('attack>=2500');
    expect(attack.sql).toContain('"card_search_view"."attack" >= 0');
    expect(attack.params).toEqual(['{"monster"}', 2500]);

    const unknownDefense = compile('def:?');
    expect(unknownDefense.sql).toContain('"card_search_view"."defense" < 0');
    expect(unknownDefense.params).toEqual(['{"monster"}', '{"link"}']);

    const defense = compile('defense<=2000');
    expect(defense.sql).toContain('"card_search_view"."defense" >= 0');
    expect(defense.params).toEqual(['{"monster"}', '{"link"}', 2000]);

    const negated = compile('!attack>=2500');
    expect(negated.sql).toContain('not (coalesce(');
    expect(negated.params).toEqual(['{"monster"}', 2500]);

    expect(errorType('attack>=?')).toBe('invalid-query');
    expect(errorType('defense:abc')).toBe('invalid-query');
  });

  test('code, password, and cid use exact matching and validation', () => {
    expect(compile('code:89631139')).toMatchObject({
      sql: '"card_search_view"."id" = $1',
      params: ['89631139'],
    });
    expect(compile('password:89631139')).toMatchObject({
      sql: '"card_search_view"."password" = $1',
      params: ['89631139'],
    });
    expect(compile('cid:4007')).toMatchObject({
      sql: '"card_search_view"."cid" = $1::bigint',
      params: [4007],
    });

    expect(errorType('code:abc')).toBe('invalid-query');
    expect(errorType('password:1234567')).toBe('invalid-query');
    expect(errorType('password:123456789')).toBe('invalid-query');
    expect(errorType('cid:0')).toBe('invalid-query');
    expect(errorType('cid:-1')).toBe('invalid-query');
  });

  test('link-arrow parses Konami keypad digits and supports set comparison operators', () => {
    const contains = compile('link-arrow:78');
    expect(contains.sql).toContain('"card_search_view"."type_sub" @>');
    expect(contains.params).toEqual(['{"link"}', 495, 192, 192]);

    expect(compile('link-arrow>=78')).toEqual(contains);
    expect(compile('link-arrow=78').params).toEqual(['{"link"}', 495, 192]);
    expect(compile('link-arrow>78').sql).toContain('<>');
    expect(compile('link-arrow<=78').sql).toContain('|');
    expect(compile('link-arrow<78').sql).toContain('<>');
    expect(compile('link-arrow!=78').sql).toContain('not (coalesce(');
    expect(compile('!link-arrow:78').sql).toContain('not (coalesce(');

    expect(compile('link-arrow:8642').params).toEqual(compile('link-arrow:2468').params);
    for (const invalid of ['0', '5', '55', '77', '75', '7a']) {
      expect(errorType(`link-arrow:${invalid}`)).toBe('invalid-query');
    }
    expect(errorType('link-arrow:""')).toBe('invalid-query');
  });

  test('new card field commands keep the same-record witness', () => {
    const leaves = resolvedLeaves('type:monster attribute:dark race:dragon level:4 link-arrow:78 attack>=1 code:89631139');
    expect(leaves.map(leaf => leaf.commandId)).toEqual([
      'type',
      'attribute',
      'race',
      'level',
      'link-arrow',
      'attack',
      'code',
    ]);
    for (const leaf of leaves) {
      expect(leaf.witness).toContain('same-record');
    }
  });

  test('new card field commands negate as logical complements', () => {
    for (const query of [
      '!type:monster',
      '!attribute:dark',
      '!race:dragon',
      '!level>=4',
      '!rank:4',
      '!link:2',
      '!scale:4',
      '!attack>=2500',
      '!defense<=2000',
      '!code:89631139',
      '!password:89631139',
      '!cid:4007',
    ]) {
      expect(compile(query).sql).toContain('not (coalesce(');
    }
  });

  test('new card field commands combine with regex text queries', () => {
    const query = build('text:/破坏/ & type:monster & attribute:dark');
    const sql = dialect.sqlToQuery(query.query!);

    expect(sql.sql.toLowerCase()).toContain('regexp_like');
    expect(sql.sql).toContain('"card_search_view"."attribute" &');
    expect(sql.params).toContain('破坏');
    expect(sql.params).toContain(32);
  });
});

describe('yu-gi-oh format and order commands', () => {
  test('format alias resolves and bare format matches playable statuses', () => {
    expect(compile('f:ocg')).toEqual(compile('format:ocg'));

    const query = compile('f:ocg');
    expect(query.sql).toContain('jsonb_typeof');
    expect(query.sql).toContain("'legal', 'limited', 'semi-limited', 'score'");
    expect(query.params).toEqual(['ocg']);
  });

  test('format exact statuses match stored statuses including score', () => {
    for (const status of ['legal', 'limited', 'semi-limited', 'banned', 'unavailable'] as const) {
      expect(compile(`f:ocg=${status}`).params).toEqual(['ocg', status]);
    }

    const score = compile('f:ocg-genesys=score');
    expect(score.sql).toContain("= 'score'");
    expect(score.sql).toContain('> 0');
    expect(score.params).toContain('ocg-genesys');
  });

  test('format points comparisons accept supported operators and decimals', () => {
    for (const [query, operator] of [
      ['f:ocg-genesys>100', '>'],
      ['f:ocg-genesys>=100', '>='],
      ['f:ocg-genesys<100', '<'],
      ['f:ocg-genesys<=100', '<='],
      ['f:ocg-genesys=100', '='],
    ] as const) {
      const compiled = compile(query);
      expect(compiled.sql).toContain(`${operator} $`);
      expect(compiled.params).toContain(100);
      expect(compiled.params).toContain('ocg-genesys');
    }

    expect(compile('f:ocg-genesys>1.5').params).toContain(1.5);
    expect(compile('f:trinity<=0.5').params).toContain(0.5);
  });

  test('format negation is a logical complement including non-comparable states', () => {
    for (const query of [
      '!f:ocg',
      '!f:ocg=banned',
      '!f:ocg-genesys>100',
      '!f:ocg-genesys=score',
    ]) {
      expect(compile(query).sql).toContain('not (coalesce(');
    }
  });

  test('format rejects unknown formats, statuses, and malformed point comparisons', () => {
    for (const query of [
      'f:unknown',
      'f:ocg=maybe',
      'f:ocg=score:2',
      'f:ocg>abc',
      'f:ocg>=',
      'f:ocg-genesys=1.2.3',
      'f:ocg-genesys!=100',
    ]) {
      expect(errorType(query)).toBe('invalid-query');
    }
  });

  test('format supports every model format identifier', () => {
    for (const format of [
      'ocg', 'ocg-sc', 'ocg-ae', 'ocg-kr', 'ocg-genesys', 'master-duel',
      'tcg-advanced', 'tcg-traditional', 'tcg-genesys', 'trinity', 'domain',
      'goat', 'edison', 'the-project',
    ]) {
      expect(compile(`f:${format}`).params).toEqual([format]);
    }
  });

  test('order supports fields, directions, multi-key sorting, and stable tail keys', () => {
    const sorterSql = (value: string) => (
      commandList.order.call({ value, operator: ':', qualifier: [] }, {
        meta:  {},
        table: CardSearchView,
      }) as unknown as unknown[]
    ).map(fragment => dialect.sqlToQuery(fragment as SQL).sql);

    const nameAsc = sorterSql('name+');
    expect(nameAsc[0]).toContain('"card_search_view"."name"');
    expect(nameAsc[0]).toContain('asc nulls last');
    expect(nameAsc.at(-1)).toContain('"card_search_view"."id"');

    const multi = sorterSql('level-,name+');
    expect(multi).toHaveLength(3);
    expect(multi[0]).toContain('desc nulls last');
    expect(multi[0]).toContain('"card_search_view"."level"');
    expect(multi[1]).toContain('"card_search_view"."name"');
    expect(multi[1]).toContain('asc nulls last');
    expect(multi[2]).toContain('"card_search_view"."id"');

    const explicitId = sorterSql('id-');
    expect(explicitId).toHaveLength(1);
    expect(explicitId[0]).toContain('"card_search_view"."id"');
    expect(explicitId[0]).toContain('desc');

    const defaultDirection = sorterSql('attack');
    expect(defaultDirection[0]).toContain('asc nulls last');
    expect(defaultDirection[0]).toContain('"card_search_view"."attack"');
  });

  test('order supports every supported field and rejects invalid keys', () => {
    for (const field of ['name', 'id', 'level', 'rank', 'link', 'attack', 'defense']) {
      expect(() => (
        commandList.order.call({ value: field, operator: ':', qualifier: [] }, {
          meta:  {},
          table: CardSearchView,
        })
      )).not.toThrow();
    }

    for (const query of ['order:unknown', 'order:name,', 'order:name--', 'order:name+,bad']) {
      expect(() => build(query)).toThrow(QueryError);
    }
  });

  test('order-only queries resolve to sort actions without filters', () => {
    const request = resolveQueryRequest(
      simplify(new Parser('order:level-,name+').parse()),
      commands,
    );

    expect(request.filter).toBeNull();
    expect(request.result.sort).toHaveLength(1);
    expect(request.result.sort[0]).toMatchObject({ kind: 'dsl' });
  });

  test('order command has no record witness while format stays on one record', () => {
    expect(resolvedLeaves('f:ocg')).toEqual([
      expect.objectContaining({ commandId: 'format', witness: expect.arrayContaining(['same-record']) }),
    ]);
    const request = resolveQueryRequest(simplify(new Parser('order:name+').parse()), commands);
    expect(request.result.sort).toHaveLength(1);
  });
});
