import { z } from 'zod';

import { legality as hearthstoneLegality } from '@tcg-cards/model/hearthstone/schema/announcement';
import { legality as magicLegality } from '@tcg-cards/model/magic/schema/announcement';
import { condition } from './condition';
import { ruleSlug } from './slug';

/** Games supported by the first legality editor. */
export const game = z.enum(['magic', 'hearthstone', 'yugioh']);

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
  yugioh:      ['banned', 'limited', 'semi-limited', 'legal', 'score', 'unavailable'],
} as const;

/** Statuses that authored rules and overall rules may produce. */
export const ruleStatuses = {
  magic:       magicLegality.options,
  hearthstone: hearthstoneLegality.options,
  yugioh:      ['banned', 'limited', 'semi-limited', 'legal', 'unavailable'],
} as const;

/** One rule assigns an overall card state before format rules run. */
export const overallRule = z.strictObject({
  id:      z.uuid(),
  slug:    ruleSlug.optional(),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
}).transform(value => ({ ...value, slug: value.slug ?? `rule-${value.id.replaceAll('-', '').toLowerCase()}` }));

/** One rule matches a card and a format before assigning a format result. */
export const rule = z.strictObject({
  id:      z.uuid(),
  slug:    ruleSlug.optional(),
  formats: z.array(z.string().min(1)),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
}).transform(value => ({ ...value, slug: value.slug ?? `rule-${value.id.replaceAll('-', '').toLowerCase()}` }));

/** One print-level rule that marks matching Magic printings unavailable overall or in one format. */
export const printRule = z.discriminatedUnion('mode', [
  z.strictObject({
    id:   z.uuid(),
    slug: ruleSlug.optional(),
    mode: z.literal('overall'),
    payload,
  }),
  z.strictObject({
    id:     z.uuid(),
    slug:   ruleSlug.optional(),
    mode:   z.literal('format'),
    format: z.string().min(1),
    payload,
  }),
]).transform(value => ({ ...value, slug: value.slug ?? `rule-${value.id.replaceAll('-', '').toLowerCase()}` }));

/** An ordered set of print-level rules kept separate from card rules. */
export const printRuleList = z.array(printRule);

/** A fixed rule that reads a card's current announcement-derived format status. */
export const announcementRule = z.strictObject({
  id:   z.uuid(),
  slug: ruleSlug.optional(),
  kind: z.literal('announcement'),
}).transform(value => ({ ...value, slug: value.slug ?? 'announcement' }));

/** Stable identity for the single announcement rule in each game configuration. */
export const announcementRuleId = '00000000-0000-4000-8000-000000000003';

/** Stable identity retained for the migrated Penny membership rule. */
export const pennyDreadfulRuleId = '00000000-0000-4000-8000-000000000004';

/** Stable identity for the migrated Penny non-membership rule. */
export const pennyDreadfulNotListedRuleId = '0530378c-28e7-53c7-bebf-a4ec8b54ae4a';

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
