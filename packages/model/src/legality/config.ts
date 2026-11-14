import { z } from 'zod';

import { legality as hearthstoneLegality } from '../hearthstone/schema/announcement';
import { legality as magicLegality } from '../magic/schema/announcement';
import { condition, validateCondition, validatePrintCondition } from './condition';

/** Games supported by the first legality editor. */
export const game = z.enum(['magic', 'hearthstone']);

/** Shared legality states, available to every game. */
export const baseStatus = z.enum(['legal', 'banned', 'unavailable']);

/** A rule's optional condition stored in its JSONB payload. */
export const payload = z.looseObject({ condition: condition.optional() }).default({});

/** One configurable announcement keyword and the formats it expands to. */
export const formatKeyword = z.strictObject({
  keyword: z.string().min(2).regex(/^#[^\s#]+$/),
  formats: z.array(z.string().min(1)),
});

/** A complete set of announcement keyword definitions. */
export const formatKeywordList = z.array(formatKeyword);

/** Game-specific states augment the shared states. */
export const statuses = {
  magic:       magicLegality.options,
  hearthstone: hearthstoneLegality.options,
} as const;

/** One rule assigns an overall card state before format rules run. */
export const overallRule = z.strictObject({
  id:      z.uuid(),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
});

/** One rule matches a card and a format before assigning a format result. */
export const rule = z.strictObject({
  id:      z.uuid(),
  formats: z.array(z.string().min(1)),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
});

/** One print-level rule that marks matching Magic printings unavailable overall or in one format. */
export const printRule = z.discriminatedUnion('mode', [
  z.strictObject({
    id:   z.uuid(),
    mode: z.literal('overall'),
    payload,
  }),
  z.strictObject({
    id:     z.uuid(),
    mode:   z.literal('format'),
    format: z.string().min(1),
    payload,
  }),
]);

/** An ordered set of print-level rules kept separate from card rules. */
export const printRuleList = z.array(printRule);

/** A fixed rule that reads a card's current announcement-derived format status. */
export const announcementRule = z.strictObject({
  id:   z.uuid(),
  kind: z.literal('announcement'),
});

/** Stable identity for the single announcement rule in each Magic configuration. */
export const announcementRuleId = '00000000-0000-4000-8000-000000000003';

/** A format-level rule is either authored by a maintainer or reads replayed announcements. */
export const formatRule = z.union([rule, announcementRule]);

/** One game's selected formats and ordered rules. */
export const config = z.strictObject({
  formats:        z.array(z.string().min(1)),
  overallRules:   z.array(overallRule),
  rules:          z.array(formatRule),
  formatKeywords: formatKeywordList.optional(),
});

export type Game = z.infer<typeof game>;
export type OverallRule = z.infer<typeof overallRule>;
export type Rule = z.infer<typeof rule>;
/** One ordered rule for marking matching printings unavailable. */
export type PrintRule = z.infer<typeof printRule>;
export type AnnouncementRule = z.infer<typeof announcementRule>;
export type FormatRule = z.infer<typeof formatRule>;
export type FormatKeyword = z.infer<typeof formatKeyword>;
export type Config = z.infer<typeof config>;

/** Validates a complete configuration against available formats and game statuses. */
export function parseConfig(value: unknown, selectedGame: Game, availableFormats: string[]): Config {
  const parsed = config.parse(value);
  const announcementRules = parsed.rules.filter((item): item is AnnouncementRule => 'kind' in item && item.kind === 'announcement');
  const normalized = selectedGame === 'magic' && announcementRules.length === 0
    ? { ...parsed, rules: [...parsed.rules, { id: announcementRuleId, kind: 'announcement' as const }] }
    : parsed;
  const allowedFormats = new Set(availableFormats);
  const allowedStatuses: ReadonlySet<string> = new Set(statuses[selectedGame]);

  if (new Set(normalized.formats).size !== normalized.formats.length || normalized.formats.some(format => !allowedFormats.has(format))) {
    throw new Error('Selected formats contain an unknown or duplicate format');
  }

  if (announcementRules.length > 1
    || (announcementRules.length === 1 && announcementRules[0]!.id !== announcementRuleId)
    || (selectedGame !== 'magic' && announcementRules.length > 0)) {
    throw new Error('The announcement rule must be the single fixed rule for Magic');
  }

  const keywords = normalized.formatKeywords ?? [];
  if (selectedGame !== 'magic' && keywords.length > 0) {
    throw new Error('Special format keywords are available only for Magic');
  }
  const keywordNames = new Set<string>();
  for (const item of keywords) {
    if (keywordNames.has(item.keyword)) {
      throw new Error('Format keywords must be unique');
    }
    keywordNames.add(item.keyword);
    if (new Set(item.formats).size !== item.formats.length || item.formats.some(format => !allowedFormats.has(format))) {
      throw new Error(`Format keyword contains an unknown or duplicate format: ${item.keyword}`);
    }
  }

  const ruleIds = new Set<string>();
  for (const item of [...normalized.overallRules, ...normalized.rules]) {
    if (ruleIds.has(item.id)) {
      throw new Error('Rule IDs must be unique');
    }
    ruleIds.add(item.id);
    if ('kind' in item) {
      continue;
    }
    if (!allowedStatuses.has(item.status)) {
      throw new Error(`Status is not available for ${selectedGame}: ${item.status}`);
    }
    if (new Set(item.cardIds).size !== item.cardIds.length) {
      throw new Error('Rule card IDs must be unique');
    }
    if (item.payload.condition) {
      validateCondition(item.payload.condition, selectedGame, 'card', 'formats' in item);
    }
  }

  for (const item of normalized.rules) {
    if ('kind' in item) {
      continue;
    }
    if (new Set(item.formats).size !== item.formats.length || item.formats.some(format => !allowedFormats.has(format))) {
      throw new Error('Rule formats contain an unknown or duplicate format');
    }
  }

  return normalized;
}

/** Validates ordered Magic print rules against registered print facts and formats. */
export function parsePrintRules(value: unknown, selectedGame: Game, availableFormats?: string[]): PrintRule[] {
  if (selectedGame !== 'magic') {
    throw new Error('Print rules are only available for Magic');
  }

  const compatibleValue = Array.isArray(value)
    ? value.map(rule => rule && typeof rule === 'object' && !('mode' in rule) ? { ...rule, mode: 'overall' } : rule)
    : value;
  const parsed = printRuleList.parse(compatibleValue);
  const ids = new Set<string>();
  const formats = availableFormats ? new Set(availableFormats) : undefined;

  for (const item of parsed) {
    if (ids.has(item.id)) {
      throw new Error('Print rule IDs must be unique');
    }
    ids.add(item.id);
    if (item.mode === 'format' && formats && !formats.has(item.format)) {
      throw new Error(`Print rule contains an unknown format: ${item.format}`);
    }
    if (item.payload.condition) {
      validatePrintCondition(item.payload.condition, selectedGame);
    }
  }

  return parsed;
}
