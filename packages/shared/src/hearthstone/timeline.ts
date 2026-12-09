import type { Patch } from '@tcg-cards/model/hearthstone/schema/patch';
import type { Set } from '@tcg-cards/model/hearthstone/schema/set';
import { timeline } from '@tcg-cards/model/hearthstone/schema/timeline';
import type { Year } from '@tcg-cards/model/hearthstone/schema/year';

const publicVersion = /^(\d{1,3}(?:\.\d{1,2}){1,2}[a-z]?)(?:\.\d{4,})?$/i;

/** Builds a validated public snapshot solely from the three reference tables. */
export function buildHearthstoneTimeline(
  patches: readonly Pick<Patch, 'buildNumber' | 'releaseDate' | 'name' | 'shortName'>[],
  sets: readonly Pick<Set, 'setId' | 'releaseDate' | 'type' | 'localization' | 'year'>[],
  years: readonly Year[],
) {
  const setIdsByYear = new Map(years.map(year => [year.id, [] as string[]]));
  const series = sets.flatMap(set => {
    if (set.type !== 'expansion' && set.type !== 'adventure') {
      return [];
    }
    if (!set.releaseDate) {
      throw new Error(`Set ${set.setId} has no release date.`);
    }

    const names = Object.fromEntries(Object.entries(set.localization).flatMap(([locale, text]) => {
      const name = text.full.trim();
      return name ? [[locale, name]] : [];
    }));
    if (!names.en || !names.zhs) {
      throw new Error(`Set ${set.setId} is missing localized names for English or Simplified Chinese.`);
    }
    if (!set.year || !setIdsByYear.has(set.year)) {
      throw new Error(`Set ${set.setId} has no supported Hearthstone year.`);
    }
    return [{ setId: set.setId, date: set.releaseDate, type: set.type, names, year: set.year }];
  }).sort((a, b) => a.date.localeCompare(b.date)).map(({ year, ...set }) => {
    setIdsByYear.get(year)!.push(set.setId);
    return set;
  });

  const patchesByDate = new Map<string, typeof patches[number]>();
  let latestPatch: typeof patches[number] | undefined;
  for (const patch of patches) {
    if (patch.buildNumber > (latestPatch?.buildNumber ?? 0)) {
      latestPatch = patch;
    }
    if (patch.releaseDate && patch.buildNumber > (patchesByDate.get(patch.releaseDate)?.buildNumber ?? 0)) {
      patchesByDate.set(patch.releaseDate, patch);
    }
  }
  if (latestPatch && !latestPatch.releaseDate) {
    throw new Error(`The latest patch build ${latestPatch.buildNumber} has no release date.`);
  }

  return timeline.parse({
    schemaVersion: 1,
    patches:       [...patchesByDate].map(([date, patch]) => ({
      date,
      version: patch.shortName.match(publicVersion)?.[1] ?? patch.name.match(publicVersion)?.[1] ?? null,
    })).sort((a, b) => a.date.localeCompare(b.date)),
    series,
    years: years.map(({ colors, ...year }) => ({ ...year, ...colors, setIds: setIdsByYear.get(year.id) }))
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
  });
}
