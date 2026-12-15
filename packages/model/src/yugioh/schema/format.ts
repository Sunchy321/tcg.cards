import { z } from 'zod';
import { communityFormat, restriction, restrictionScore, type Announcement } from './announcement';

export const formatDate = z.iso.date();

/** One card's current restriction or point cost in a format. */
export const formatBanlistEntry = z.strictObject({
  cardId: z.string(),
  status: restriction.or(z.literal('score')),
  score:  restrictionScore.nullish(),
  date:   formatDate,
});

export const format = z.strictObject({
  formatId:     z.string(),
  localization: z.strictObject({
    lang: z.string(),
    name: z.string(),
  }).array(),
  sets:      z.string().array().nullable(),
  banlist:   formatBanlistEntry.array(),
  birthday:  formatDate.nullable(),
  deathdate: formatDate.nullable(),
  tags:      z.string().array().default([]),
});

/** Static format metadata and the latest applied card list. */
export type Format = z.infer<typeof format>;

/** One materialized entry in a format's current banlist. */
export type FormatBanlistEntry = z.infer<typeof formatBanlistEntry>;

// Keep the selector order independent of database insertion order.
export const formatGroups = [
  ['ocg', 'ocg-sc', 'ocg-ae', 'ocg-kr', 'ocg-genesys', 'master-duel'],
  ['tcg-advanced', 'tcg-traditional', 'tcg-genesys'],
  communityFormat.options,
] as const;

const names = {
  'ocg':             { zhs: '标准 OCG', en: 'Standard OCG' },
  'ocg-sc':          { zhs: '简中 OCG', en: 'Simplified Chinese OCG' },
  'ocg-ae':          { zhs: '亚洲英文 OCG', en: 'Asian English OCG' },
  'ocg-kr':          { zhs: '韩国 OCG', en: 'Korean OCG' },
  'ocg-genesys':     { zhs: 'OCG Genesys', en: 'OCG Genesys' },
  'master-duel':     { zhs: 'Master Duel 常规对战', en: 'Master Duel Standard' },
  'tcg-advanced':    { zhs: 'TCG Advanced', en: 'TCG Advanced' },
  'tcg-traditional': { zhs: 'TCG Traditional', en: 'TCG Traditional' },
  'tcg-genesys':     { zhs: 'TCG Genesys', en: 'TCG Genesys' },
  'trinity':         { zhs: 'Trinity', en: 'Trinity' },
  'domain':          { zhs: 'Domain', en: 'Domain' },
  'goat':            { zhs: 'Goat', en: 'Goat' },
  'edison':          { zhs: 'Edison', en: 'Edison' },
  'the-project':     { zhs: 'The Project', en: 'The Project' },
};

export const initialFormats: Format[] = formatGroups.flat().map(formatId => ({
  formatId,
  localization: Object.entries(names[formatId]).map(([lang, name]) => ({ lang, name })),
  sets:         null,
  banlist:      [],
  birthday:     null,
  deathdate:    null,
  tags:         [],
}));

/** Resolves the default display name for announcement selectors. */
export function formatName(id: keyof typeof names) {
  return names[id].zhs;
}

/** Names the publisher in both the notice list and the individual notice. */
export function sourceLabel(source: Announcement['source']) {
  return source === 'konami' ? 'KONAMI' : formatName(source);
}

export const sourceOptions = (['konami', ...communityFormat.options] as const).map(value => ({
  value,
  label: sourceLabel(value),
}));
