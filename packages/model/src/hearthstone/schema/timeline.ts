import { z } from 'zod';

import { year, yearColorPair } from './year';

export const timelineAssetKey = 'hearthstone/timeline.json';

const date = z.iso.date();
const localizedName = z.string().min(1);

const timelineYear = year.omit({ colors: true }).extend({
  year:   year.shape.year.optional(),
  light:  yearColorPair,
  dark:   yearColorPair,
  setIds: z.array(z.string().min(1)).optional(),
});

const timelineSeries = z.strictObject({
  date,
  setId: z.string().min(1),
  type:  z.enum(['expansion', 'adventure']),
  names: z.record(z.string(), localizedName).optional(),
});

const patch = z.strictObject({ date, version: z.string().min(1).nullable() });

/** Checks that release dates are strictly increasing and therefore unambiguous. */
function increasing(dates: readonly string[]) {
  return dates.every((value, index) => index === 0 || value > dates[index - 1]!);
}

export const timeline = z.strictObject({
  schemaVersion: z.literal(1),
  patches:       z.array(patch).min(1),
  series:        z.array(timelineSeries).min(1),
  years:         z.array(timelineYear).min(1),
}).refine(value => increasing(value.patches.map(item => item.date)), 'Patch dates must be strictly increasing.')
  .refine(value => increasing(value.series.map(item => item.date)), 'Series dates must be strictly increasing.')
  .refine(value => value.years[0]?.start === null && increasing(value.years.map(year => year.start ?? '')),
    'Years must start with one open-ended period and have strictly increasing dates.');

/** Represents one validated public release of all three date timelines. */
export type Timeline = z.infer<typeof timeline>;

/** Finds the last effective entry in an ordered timeline. */
function entryAt<T>(entries: readonly T[], target: string, dateOf: (entry: T) => string | null): T | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]!;
    const start = dateOf(entry);
    if (start === null || start <= target) {
      return entry;
    }
  }
}

/** Resolves the patch, set icon, and year, using Classic before the first series release. */
export function resolveTimeline(timeline: Timeline | null, date: string | null) {
  if (!timeline || !date) {
    return {};
  }

  const series = entryAt(timeline.series, date, series => series.date);
  return {
    patchLabel:  entryAt(timeline.patches, date, patch => patch.date)?.version,
    setId:       series?.setId ?? 'classic',
    seriesNames: series?.names,
    year:        entryAt(timeline.years, date, year => year.start),
  };
}
