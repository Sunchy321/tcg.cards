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
