import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { year, type Year } from '@tcg-cards/model/hearthstone/schema/year';
import { hearthstoneClientLocales, parseHearthstoneStrings } from '@tcg-cards/shared/hearthstone/localization';

/** Identifies either a historical string table entry or the early shop grouping. */
export type HearthstoneYearNameSource = { revision: string, key: string } | {
  build:    number;
  asset:    'SHOP_TIER';
  recordId: number;
  locId:    number;
};

/** Carries DBF fields needed to verify the Bygone shop heading. */
interface ShopTierArchive {
  Records: { m_ID: number, m_tags: string, m_header: { m_locId: number, m_locValues: string[] } }[];
}

const commandOptions = { encoding: 'utf8' as const, maxBuffer: 8 * 1024 * 1024 };
const execFileAsync = promisify(execFile);

/** Reads one versioned string table without modifying the hsdata checkout. */
export async function readHsdataStrings(repo: string, revision: string, directory: string, file: 'GLUE' | 'GLOBAL') {
  const { stdout } = await execFileAsync('git', [
    '-C', repo, 'show', `${revision}:Strings/${directory}/${file}.txt`,
  ], commandOptions);
  return parseHearthstoneStrings(stdout);
}

/** Extracts and validates every client-language title for one year. */
export async function readHearthstoneYear(
  entry: Omit<Year, 'names'> & { source: HearthstoneYearNameSource },
  repo: string,
  unpack: string,
): Promise<Year> {
  const { source, ...metadata } = entry;
  let names: Record<string, string>;
  if ('revision' in source) {
    names = Object.fromEntries(await Promise.all(Object.entries(hearthstoneClientLocales).map(async ([directory, locale]) => {
      const name = (await readHsdataStrings(repo, source.revision, directory, 'GLUE')).get(source.key);
      if (!name) {
        throw new Error(`Missing ${metadata.id} name for ${locale} in ${source.revision}.`);
      }
      return [locale, name];
    })));
  } else {
    const { stdout } = await execFileAsync('unzip', [
      '-p', join(unpack, `${source.build}.zip`), `${source.asset}.json`,
    ], commandOptions);
    const archive: ShopTierArchive = JSON.parse(stdout);
    const tier = archive.Records.find(row => row.m_ID === source.recordId);
    const slots = tier?.m_header?.m_locValues;
    const languages = Object.values(hearthstoneClientLocales);
    if (!tier?.m_tags.split(',').includes('bygone') || tier.m_header.m_locId !== source.locId
      || slots?.length !== languages.length || slots.some(name => !name?.trim())) {
      throw new Error('The Bygone shop tier does not match the expected localized header.');
    }
    names = Object.fromEntries(languages.map((locale, index) => [locale, slots[index]!.trim().replace(/\s+/g, ' ')]));
  }
  return year.parse({ ...metadata, names });
}

/** Finds the most recent year already in effect on a series release date. */
export function resolveSeriesYear(years: readonly Pick<Year, 'id' | 'start'>[], date: string) {
  let active: Pick<Year, 'id' | 'start'> | undefined;
  for (const candidate of years) {
    const start = candidate.start ?? '';
    if (start <= date && start >= (active?.start ?? '')) {
      active = candidate;
    }
  }
  return active;
}
