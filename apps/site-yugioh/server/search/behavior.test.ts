import { afterAll, describe, expect, test } from 'bun:test';

import postgres from 'postgres';

import type { SearchOption } from './action';
import { search } from './index';

const connectionString = process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;
const client = connectionString ? postgres(connectionString) : null;
const describePostgres = client == null ? describe.skip : describe;

afterAll(async () => {
  if (client != null) {
    await client.end();
  }
});

/** Runs one essential search and unwraps the successful page. */
async function find(q: string, options: Partial<SearchOption> = {}) {
  const result = await search.search('essential', q, {
    page:     1,
    pageSize: 100,
    lang:     'ja',
    dsl:      q,
    ...options,
  });

  if (result.errors?.length) {
    throw new Error(`Search failed for ${q}: ${JSON.stringify(result.errors)}`);
  }

  if (result.result == null) {
    throw new Error(`Search returned no result for ${q}`);
  }

  return result.result;
}

describePostgres('yu-gi-oh search behavior', () => {
  test('localization conditions must match the same source record', async () => {
    const crossRecord = await find('name:黑魔导士 text:最高级别 lang:zhs');
    expect(crossRecord.result.some(card => card.cardId === '46986414')).toBe(false);

    const sameRecord = await find('name:黑魔导 text:最高级别 lang:zhs');
    expect(sameRecord.result.some(card => card.cardId === '46986414')).toBe(true);
  });

  test('pendulum-text only matches pendulum text while text matches both boxes', async () => {
    const pendulumOnly = await find('px:给与对方1000伤害');
    expect(pendulumOnly.result.some(card => card.cardId === '64207696')).toBe(true);

    const effectOnlyPhrase = await find('px:上升200');
    expect(effectOnlyPhrase.result.some(card => card.cardId === '64207696')).toBe(false);

    const bothBoxes = await find('text:上升200');
    expect(bothBoxes.result.some(card => card.cardId === '64207696')).toBe(true);
  });

  test('display language falls back preferred to Japanese to English', async () => {
    const result = await find('Blue-Eyes White Dragon', { lang: 'ae' });
    const card = result.result.find(item => item.cardId === '89631139');

    expect(card?.locale).toBe('ja');
    expect(card?.name).toBe('青眼の白龍');
  });

  test('source order changes the displayed localization without changing matching', async () => {
    const defaultOrder = await find('name:黑魔导士 lang:zhs', { lang: 'zhs' });
    const defaultCard = defaultOrder.result.find(card => card.cardId === '46986414');
    expect(defaultCard?.source).toBe('ygopro');
    expect(defaultCard?.name).toBe('黑魔术师');

    const customOrder = await find('name:黑魔导士 lang:zhs', {
      lang:        'zhs',
      sourceOrder: { zhs: ['cnocg', 'nwbbs', 'ygopro', '', 'md'] },
    });
    const customCard = customOrder.result.find(card => card.cardId === '46986414');
    expect(customCard?.source).toBe('cnocg');
    expect(customCard?.name).toBe('黑魔导士');
  });

  test('lang narrows matching without changing the requested display language', async () => {
    const result = await find('lang:ja name:青眼の白龍', { lang: 'zhs' });
    const card = result.result.find(item => item.cardId === '89631139');

    expect(card?.locale).toBe('zhs');
    expect(card?.name).toBe('青眼白龙');
  });

  test('results default to ascending card id order', async () => {
    const result = await find('name:青眼');
    const ids = result.result.map(card => card.cardId);

    expect(ids.length).toBeGreaterThan(1);
    expect(ids).toEqual([...ids].sort());
  });

  test('explicit ambit commands report their pinned landing level', async () => {
    expect((await find('ambit:primary')).ambit).toBe('primary');
    expect((await find('ambit:full')).ambit).toBe('full');
  });
});

describePostgres('yu-gi-oh card field search behavior', () => {
  test('type searches both main and sub categories across result pages', async () => {
    const monsters = await find('type:monster');
    expect(monsters.result.length).toBeGreaterThan(0);
    for (const card of monsters.result) {
      expect(card.typeMain).toContain('monster');
    }

    const spells = await find('type:spell');
    expect(spells.result.length).toBeGreaterThan(0);
    for (const card of spells.result) {
      expect(card.typeMain).toContain('spell');
    }

    const pendulum = await find('type:pendulum');
    expect(pendulum.result.length).toBeGreaterThan(0);
    for (const card of pendulum.result) {
      expect(card.typeSub).toContain('pendulum');
    }

    expect((await find('name=青眼白龙 type:monster')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=强欲之壶 type:spell')).result.some(card => card.cardId === '55144522')).toBe(true);
    expect((await find('name=青眼白龙 type:xyz')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 type:effect')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 type:normal,effect')).result).toHaveLength(0);
  });

  test('attribute and race filter monsters by bit masks', async () => {
    const light = await find('attribute:light');
    expect(light.result.length).toBeGreaterThan(0);
    for (const card of light.result) {
      expect((card.attribute ?? 0) & 16).not.toBe(0);
    }

    const dragons = await find('race:dragon');
    expect(dragons.result.length).toBeGreaterThan(0);
    for (const card of dragons.result) {
      expect((card.race ?? 0) & 8192).not.toBe(0);
    }

    expect((await find('name=青眼白龙 attribute:light')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 attribute:dark')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 race:dragon')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 race:spellcaster')).result).toHaveLength(0);
  });

  test('level, rank, link rating, and scale match the packed stat fields', async () => {
    const levels = await find('level:8');
    expect(levels.result.length).toBeGreaterThan(0);
    for (const card of levels.result) {
      expect(card.stats.level).toBe(8);
    }

    const ranks = await find('rank:4');
    expect(ranks.result.length).toBeGreaterThan(0);
    for (const card of ranks.result) {
      expect(card.stats.rank).toBe(4);
    }
    expect((await find('rank:4 level:4')).result).toHaveLength(0);

    const links = await find('link:4');
    expect(links.result.length).toBeGreaterThan(0);
    for (const card of links.result) {
      expect(card.stats.link).toBe(4);
    }

    expect((await find('name=青眼白龙 level:8')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 level:7')).result).toHaveLength(0);
    expect((await find('name=异色眼灵摆龙 scale:4')).result.some(card => card.cardId === '16178681')).toBe(true);
    expect((await find('name=异色眼灵摆龙 scale:5')).result).toHaveLength(0);
    expect((await find('name=异色眼灵摆龙 scale>=4')).result.some(card => card.cardId === '16178681')).toBe(true);
  });

  test('attack and defense compare monsters and keep unknown or inapplicable cards out of positives', async () => {
    expect((await find('name=青眼白龙 attack>=3000')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 attack>=3001')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 attack:?')).result).toHaveLength(0);

    const unknownAttack = await find('attack:?');
    expect(unknownAttack.result.length).toBeGreaterThan(0);
    for (const card of unknownAttack.result) {
      expect(card.stats.attack).toBe('?');
    }

    expect((await find('name=强欲之壶 !attack>=2500')).result.some(card => card.cardId === '55144522')).toBe(true);
    expect((await find('name=访问码语者 defense>=0')).result).toHaveLength(0);
    expect((await find('name=访问码语者 defense:?')).result).toHaveLength(0);
  });

  test('code, password, and cid match exactly', async () => {
    expect((await find('code:89631139')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('code:9631139')).result).toHaveLength(0);
    expect((await find('password:89631139')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('cid:4007')).result.some(card => card.cardId === '89631139')).toBe(true);
  });

  test('link arrows compare arrow sets', async () => {
    const exact = await find('name=访问码语者 arrow=2468');
    expect(exact.result.some(card => card.cardId === '86066372')).toBe(true);
    expect((await find('name=访问码语者 arrow=8642')).result.some(card => card.cardId === '86066372')).toBe(true);

    expect((await find('name=访问码语者 arrow:24')).result.some(card => card.cardId === '86066372')).toBe(true);
    expect((await find('name=访问码语者 arrow>24')).result.some(card => card.cardId === '86066372')).toBe(true);
    expect((await find('name=访问码语者 arrow>=2468')).result.some(card => card.cardId === '86066372')).toBe(true);
    expect((await find('name=访问码语者 arrow<=2468')).result.some(card => card.cardId === '86066372')).toBe(true);
    expect((await find('name=访问码语者 arrow<2468')).result).toHaveLength(0);
    expect((await find('name=访问码语者 arrow:29')).result).toHaveLength(0);
    expect((await find('name=访问码语者 arrow!=2468')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 !arrow:24')).result.some(card => card.cardId === '89631139')).toBe(true);
  });
});

describePostgres('yu-gi-oh format and order search behavior', () => {
  test('format availability and exact statuses filter cards', async () => {
    expect((await find('name=青眼白龙 f:ocg')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg=legal')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg=banned')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 !f:ocg=banned')).result.some(card => card.cardId === '89631139')).toBe(true);

    expect((await find('name=青眼白龙 f:ocg-genesys=score')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg-genesys=legal')).result).toHaveLength(0);
  });

  test('format points compare legal as zero and include non-comparable statuses under negation', async () => {
    expect((await find('name=青眼白龙 f:ocg-genesys>1')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg-genesys>2')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 f:ocg-genesys>=2')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg-genesys<=2')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 f:ocg-genesys<2')).result).toHaveLength(0);
    expect((await find('name=青眼白龙 f:ocg-genesys=2')).result.some(card => card.cardId === '89631139')).toBe(true);
    expect((await find('name=青眼白龙 !f:ocg-genesys>100')).result.some(card => card.cardId === '89631139')).toBe(true);
  });

  test('order sorts card fields and keeps pagination stable', async () => {
    const byAttack = await find('type:monster order:attack-', { pageSize: 20 });
    const attacks = byAttack.result.flatMap(card =>
      typeof card.stats.attack === 'number' ? [card.stats.attack] : []);
    expect(attacks.length).toBeGreaterThan(0);
    expect(attacks).toEqual([...attacks].sort((left, right) => right - left));

    const page1 = await find('type:monster order:level-,name+', { page: 1, pageSize: 10 });
    const page2 = await find('type:monster order:level-,name+', { page: 2, pageSize: 10 });
    const first20 = await find('type:monster order:level-,name+', { page: 1, pageSize: 20 });
    const ids1 = page1.result.map(card => card.cardId);
    const ids2 = page2.result.map(card => card.cardId);

    expect(new Set([...ids1, ...ids2]).size).toBe(ids1.length + ids2.length);
    expect([...ids1, ...ids2]).toEqual(first20.result.map(card => card.cardId));
  });

  test('order name sorts consistently in both directions', async () => {
    const ascending = await find('name:青眼 order:name+', { lang: 'zhs', pageSize: 100 });
    const descending = await find('name:青眼 order:name-', { lang: 'zhs', pageSize: 100 });
    const ascendingNames = ascending.result.map(card => card.name ?? card.cardId);
    const descendingNames = descending.result.map(card => card.name ?? card.cardId);

    expect(ascendingNames.length).toBeGreaterThan(1);
    expect(descendingNames).toEqual([...ascendingNames].reverse());
  });
});
