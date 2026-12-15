import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { regions, type ReleaseRegion as Region } from '@tcg-cards/model/yugioh/schema/release';
import { KONAMI_INDEX_TIMEOUT_MS, KONAMI_UA, sleep } from './common';
import { PAGE_ATTEMPTS, PAGE_RETRY_BACKOFF_MS, parseNeuronIndexCids } from './neuron-index';

const snapshot = z.record(z.enum(regions), z.record(z.string().regex(/^[1-9]\d*$/), z.iso.date())
  .refine(rows => Object.keys(rows).length > 0));

/** Regional debut dates indexed by Konami CID. */
export type Birthdays = z.infer<typeof snapshot>;

const fileName = 'neuron-birthdays.json';

// Neuron groups releases from every year by month and day.
export const calendarDays = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(5, 10));

/** Reject redirects, empty error pages and partial result lists before replacing cached data. */
export function parseBirthdays(html: string, region: Region, day: string): [number, string][] {
  const [month, date] = day.split('-').map(Number);
  const url = /property="og:url" content="([^"]+)"/.exec(html)?.[1];
  const error = new Error(`无法核对 Neuron 发售记录（${region} ${day}）。`);
  if (!url || new URL(url.replaceAll('&amp;', '&')).searchParams.get('request_locale') !== region
    || !html.includes(`selected class="m_${month}"`) || !html.includes(`selected class="d_${date}"`)) {
    throw error;
  }

  const ids = parseNeuronIndexCids(html);
  if (!ids.length && html.includes('class="no_data"')) {
    return [];
  }
  const count = /class="sort_set">\s*<div class="text">\s*(?:Total of|全|전)\s*([\d,]+)/.exec(html)?.[1];
  const rows = html.split('class="cid" value="').slice(1);
  if (!count || Number(count.replaceAll(',', '')) !== ids.length || rows.length !== ids.length) {
    throw error;
  }
  return rows.map((row, index) => {
    const cid = Number(row.split('"', 1)[0]);
    const release = /class="release_date">\s*([\d-]+)\s*</.exec(row)?.[1];
    if (cid !== ids[index] || !release?.endsWith('-' + day) || !z.iso.date().safeParse(release).success) {
      throw error;
    }
    return [cid, release];
  });
}

/** Reads only a complete, previously published regional snapshot. */
export async function loadBirthdays(directory: string): Promise<Birthdays> {
  try {
    return snapshot.parse(JSON.parse(await readFile(join(directory, fileName), 'utf8')));
  } catch (cause) {
    throw new Error('请先在 Neuron 官方库更新各地区首发日期。', { cause });
  }
}

/** Requests the complete day across all years, with the same retry policy as the index. */
async function fetchDay(region: Region, day: string, signal: AbortSignal) {
  const [month, date] = day.split('-').map(Number);
  const url = `https://www.db.yugioh-card.com/yugiohdb/card_calendar?dd=${date}&mm=${month}&mode=1&ope=1&page=1&request_locale=${region}&rp=99999&sess=1&sort=1`;
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': KONAMI_UA },
        signal:  AbortSignal.any([signal, AbortSignal.timeout(KONAMI_INDEX_TIMEOUT_MS)]),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return parseBirthdays(await response.text(), region, day);
    } catch (cause) {
      signal.throwIfAborted();
      if (attempt >= PAGE_ATTEMPTS) {
        throw new Error(`Neuron 首发日期读取失败（${region} ${day}）。`, { cause });
      }
      await sleep(PAGE_RETRY_BACKOFF_MS * attempt);
    }
  }
}

/** Replaces all calendars together so a calculation never mixes old and partial data. */
export async function refreshBirthdays(
  directory: string,
  options: {
    signal:    AbortSignal;
    progress?: (update: { done: number, total: number }) => Promise<void>;
  },
  readDay = fetchDay,
) {
  const dates = {} as Birthdays;
  const counts: Record<string, number> = {};
  let done = 0;
  for (const region of regions) {
    const regional: Record<string, string> = {};
    dates[region] = regional;
    for (const day of calendarDays) {
      options.signal.throwIfAborted();
      for (const [cid, date] of await readDay(region, day, options.signal)) {
        if (regional[cid] != null) {
          throw new Error(`Neuron 首发日期重复（${region} ${cid}）。`);
        }
        regional[cid] = date;
      }
      await options.progress?.({ done: ++done, total: calendarDays.length * regions.length });
    }
    counts[region] = Object.keys(regional).length;
    if (!counts[region]) {
      throw new Error(`未找到首发资料（${region}）。`);
    }
  }

  const data = JSON.stringify(snapshot.parse(dates));
  const temp = join(directory, `${fileName}.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, data, { flag: 'wx' });
    options.signal.throwIfAborted();
    await rename(temp, join(directory, fileName));
  } finally {
    await rm(temp, { force: true });
  }
  return counts;
}
