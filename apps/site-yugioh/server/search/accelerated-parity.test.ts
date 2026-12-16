import { afterAll, beforeAll, describe, expect, test } from 'bun:test';

import { search } from './index';
import {
  getYugiohSearchDataset,
  refreshYugiohSearchDataset,
  setYugiohSearchDataset,
  type YugiohSearchDataset,
} from './accelerated-adapter';
import type { SearchOption } from './action';

const connectionString = process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;
const describePostgres = connectionString == null ? describe.skip : describe;

let activeDataset: YugiohSearchDataset | null = null;
let datasetReady = false;

beforeAll(async () => {
  if (connectionString == null) {
    return;
  }
  await refreshYugiohSearchDataset();
  activeDataset = getYugiohSearchDataset();
  datasetReady = activeDataset != null;
});

afterAll(() => {
  setYugiohSearchDataset(null);
});

/** Runs one action with either the accelerated dataset or the original path. */
async function run(
  action: 'essential' | 'search',
  q: string,
  options: Partial<SearchOption>,
  dataset: YugiohSearchDataset | null,
) {
  setYugiohSearchDataset(dataset);
  const result = await search.search(action, q, {
    page:     1,
    pageSize: 20,
    lang:     'zhs',
    dsl:      q,
    ...options,
  });
  if (result.result) {
    delete (result.result as { elapsed?: number }).elapsed;
  }
  return result;
}

describePostgres('Yu-Gi-Oh accelerated search parity', () => {
  test('matches original results, ordering, totals, and ambit landing for covered requests', async () => {
    if (!datasetReady) {
      return;
    }

    const cases: Array<{ q: string; options?: Partial<SearchOption> }> = [
      { q: '青眼' },
      { q: 'name:青眼' },
      { q: 'Blue-Eyes White Dragon', options: { lang: 'ae' } },
      { q: 'name:黑魔导士 text:最高级别 lang:zhs', options: { lang: 'zhs' } },
      { q: 'name:黑魔导 text:最高级别 lang:zhs', options: { lang: 'zhs' } },
      { q: 'name:黑魔导士 lang:zhs', options: { lang: 'zhs', sourceOrder: { zhs: ['cnocg', 'nwbbs', 'ygopro', '', 'md'] } } },
      { q: 'text:破坏' },
      { q: 'px:给与对方1000伤害' },
      { q: 'type:monster & attribute:light' },
      { q: 'race:dragon & level>=8' },
      { q: 'rank:4' },
      { q: 'link:4' },
      { q: 'scale>=4' },
      { q: 'arrow:24' },
      { q: 'name=访问码语者 arrow=2468' },
      { q: 'attack:?' },
      { q: 'name=强欲之壶 !attack>=2500' },
      { q: 'name=访问码语者 defense>=0' },
      { q: 'code:89631139' },
      { q: 'password:89631139' },
      { q: 'cid:4007' },
      { q: 'name=青眼白龙 f:ocg' },
      { q: 'name=青眼白龙 f:ocg-genesys>1' },
      { q: 'name=青眼白龙 !f:ocg-genesys>100' },
      { q: 'type:monster order:attack-', options: { pageSize: 20 } },
      { q: 'type:monster order:level-,name+', options: { pageSize: 10, page: 2 } },
      { q: 'name:青眼 order:name+', options: { lang: 'zhs' } },
      { q: 'name:青眼 order:name-', options: { lang: 'zhs' } },
      { q: 'name:青眼 ambit:additional' },
      { q: 'name:青眼 ambit:full' },
      { q: '(n:青眼 | text:破坏) & !type:spell' },
      { q: 'name:/青./' },
      { q: 'text:/破坏/' },
      { q: 'name:青眼 & type:monster & attribute:light' },
    ];

    for (const { q, options } of cases) {
      const original = await run('essential', q, options ?? {}, null);
      const accelerated = await run('essential', q, options ?? {}, activeDataset);
      expect(accelerated, q).toEqual(original);
    }
  });

  test('keeps complete basic results identical for localized cards', async () => {
    if (!datasetReady) {
      return;
    }

    for (const q of ['name=黑魔导 lang:zhs', 'name=异色眼灵摆龙', 'name=访问码语者']) {
      const options = {
        lang:        'zhs' as const,
        sourceOrder: { zhs: ['cnocg', 'nwbbs', 'ygopro', '', 'md'] },
      };
      const original = await run('search', q, options, null);
      const accelerated = await run('search', q, options, activeDataset);
      expect(accelerated, q).toEqual(original);
    }
  });
});
