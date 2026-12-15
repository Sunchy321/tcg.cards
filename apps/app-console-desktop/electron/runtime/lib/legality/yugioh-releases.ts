import type { Config } from '@tcg-cards/model/legality/config';
import { regions, releaseField, releaseRegions } from '@tcg-cards/model/yugioh/schema/release';
import { usesReleaseDates } from '@tcg-cards/shared/yugioh/releases';
import { resolvePath } from '../game-paths';
import { loadBirthdays, type Birthdays } from '../yugioh/konami/birthdays';

/** Per-card dates and the regional clock shared across a batch. */
export type ReleaseFacts = { card: Record<string, string>, todayByField: Record<string, string> };

/** Pins the same local day and immutable source for every page of a calculation. */
export function releaseIndex(dates: Birthdays, now = new Date()) {
  const todayByField = Object.fromEntries(regions.map(region => [
    releaseField(region),
    new Intl.DateTimeFormat('sv-SE', { timeZone: releaseRegions[region].zone }).format(now),
  ]));
  return (cid: number | null): ReleaseFacts => {
    const card: Record<string, string> = {};
    for (const region of regions) {
      const date = cid == null ? undefined : dates[region][cid];
      if (date) card[releaseRegions[region].field] = date;
    }
    return { card, todayByField };
  };
}

/** Loads the regional calendar only for configurations that depend on it. */
export async function loadReleaseIndex(config: Config) {
  if (!usesReleaseDates(config)) return undefined;
  const directory = resolvePath('yugioh.data');
  if (!directory) throw new Error('请先在游戏王设置中选择数据目录。');
  return releaseIndex(await loadBirthdays(directory));
}
