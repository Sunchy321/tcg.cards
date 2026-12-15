import type { Config, Rule } from '@tcg-cards/model/legality/config';
import type { Condition } from '@tcg-cards/model/legality/condition';
import { regions, releaseField, releaseRegions, type ReleaseRegion } from '@tcg-cards/model/yugioh/schema/release';

/** Editable presets use ordinary date comparisons, so moving or removing one changes priority. */
export function releaseRules(): Rule[] {
  const ids = {
    ja: '87433868-c83a-4ec5-a115-385dd50a179f',
    cn: '5202c9da-2ee6-4de1-befa-1844f5509ab8',
    ae: '9a21c028-9c75-45d7-9fe7-1e0a253ef725',
    ko: '61af285d-45e1-4622-89f6-a1dcff7ed658',
    en: 'b7cc0e1e-470a-4032-91c0-97ea17653924',
  };
  const pools: { region: ReleaseRegion, formats: string[], cutoff: string, id: string }[] = [
    ...regions.map(region => ({ id: ids[region], region, formats: [...releaseRegions[region].formats], cutoff: '' })),
    { id: '856bd76c-5e59-4d95-acbd-9686f6fec009', region: 'ja', formats: ['ocg-genesys'], cutoff: '2026-03-31' },
  ];
  return pools.map(({ region, formats, cutoff, id }) => ({
    id,
    slug:    'release-' + formats[0],
    formats,
    cardIds: [],
    status:  'unavailable',
    payload: {
      condition: {
        kind:  'not',
        child: {
          kind: 'compare', field: releaseField(region), operator: cutoff ? 'lte' : 'lteToday', value: cutoff,
        },
      },
    },
  }));
}

/** Only require a calendar snapshot when authored conditions use regional dates. */
export function usesReleaseDates(config: Config): boolean {
  /** Walks nested conditions including negations of missing dates. */
  function referencesDate(condition?: Condition): boolean {
    if (!condition) return false;
    if ('children' in condition) return condition.children.some(referencesDate);
    if ('child' in condition) return referencesDate(condition.child);
    return condition.kind === 'compare' && regions.some(region => condition.field === releaseField(region));
  }

  return config.overallRules.some(rule => referencesDate(rule.payload.condition))
    || config.rules.some(rule => !('kind' in rule)
      && (!rule.formats.length || rule.formats.some(format => config.formats.includes(format)))
      && referencesDate(rule.payload.condition));
}
