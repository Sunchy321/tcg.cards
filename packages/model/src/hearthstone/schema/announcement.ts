import z from 'zod';

import type { ChangeStatusByTypeMap } from '../../game-change';
import { legality, glowEntry } from './legality';

export { legality, glowEntry, glowPart, glowType } from '@tcg-cards/model/hearthstone/schema/legality';
export type { Legality, Legalities, GlowEntry, GlowPart, GlowType } from '@tcg-cards/model/hearthstone/schema/legality';

export const gameChangeType = z.enum([
  'card_change',
  'card_update',
  'set_change',
  'rule_change',
  'format_birth',
  'format_death',
]);

export const changeStatus = z.enum([
  // placeholder: overridden by glow computation
  'unknown',
  // card_update
  'buff',
  'nerf',
  'tweak',
  'revert',
  'rework',
  'text_fix',
  'text_adjust',
  'bugged',
  'bugfix',
  // card_change / set_change / rule_change (legality)
  'banned_in_card_pool',
  'banned_in_deck',
  'banned',
  'legal',
  'minor',
  'unavailable',
  'score',
  // Only set changes can extend a card's availability.
  'extend',
]);

export type GameChangeType = z.infer<typeof gameChangeType>;
export type ChangeStatus = z.infer<typeof changeStatus>;

/** Statuses available when authoring an announcement about cards or sets. */
const announcementLegalities = legality.options.filter(status => status !== 'derived' && status !== 'cosmetic');

/** Display names for Battlegrounds mechanics supported by the rule editor. */
export const battlegroundsMechanics = [
  { value: 'trinket', label: '饰品' },
  { value: 'anomaly', label: '畸变' },
  { value: 'dark-gift', label: '黑暗之赐' },
  { value: 'buddy', label: '伙伴' },
  { value: 'timewarped', label: '时空扭曲' },
  { value: 'quest', label: '任务' },
  { value: 'darkmoon-prize', label: '暗月奖品' },
  { value: 'armor', label: '护甲' },
] as const;

/** Allowed statuses and the fallback status per change type (see game-change). */
export const changeStatusByType: ChangeStatusByTypeMap<GameChangeType, ChangeStatus> = {
  card_update: {
    statuses: ['unknown', 'buff', 'nerf', 'tweak', 'revert', 'rework', 'text_fix', 'text_adjust', 'bugged', 'bugfix'],
    default:  'buff',
  },
  card_change: {
    statuses: ['unknown', ...announcementLegalities],
    default:  'banned',
  },
  set_change: {
    statuses: [...announcementLegalities, 'extend'],
    default:  'legal',
  },
  rule_change:  { statuses: [], default: null },
  format_birth: { statuses: [], default: null },
  format_death: { statuses: [], default: null },
};

export const linkEntry = z.strictObject({
  url:   z.url(),
  label: z.string().optional(),
});

export const group = z.enum([
  'core_rotation',
  'bg_hero',
  'bg_minion',
  'bg_trinket',
  'bg_tavern_spell',
  'bg_anomaly',
  'bg_buddy',
  'bg_timewarped',
  'bg_dm_prize',
  'bg_hero_armor',
  'quest',
  'c_thun',
  'hero',
  'invoke',
  'odd_even',
]);

export const announcementItem = z.strictObject({
  id: z.uuid(),

  type:           gameChangeType,
  announcementId: z.uuid(),
  order:          z.number().int(),

  effectiveDate: z.string().nullable(),
  format:        z.string().nullable(),
  status:        changeStatus.nullable(),
  score:         z.int().min(1).nullish(),
  group:         group.nullable(),

  version:     z.number().int().nullable(),
  lastVersion: z.number().int().nullable(),

  delta: z.any().nullable(),
  glow:  glowEntry.array().nullable(),

  cardId:       z.string().nullable(),
  setId:        z.string().nullable(),
  ruleId:       z.string().nullable(),
  relatedCards: z.string().array(),

  projection: z.object({
    formats:     z.array(z.string()),
    cards:       z.array(z.string()),
    pairedCards: z.array(z.string()).optional(),
  }).catchall(z.unknown()),

  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const announcement = z.strictObject({
  id: z.uuid(),

  source: z.string(),
  date:   z.string(),
  name:   z.string(),

  version:     z.number().int(),
  lastVersion: z.number().int().nullable(),

  effectiveDate: z.string().nullable(),

  link: linkEntry.array(),

  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const announcementProfile = announcement.pick({
  source: true,
  date:   true,
  name:   true,
}).extend({
  id: z.uuid(),
});

export const announcementWithItems = announcement.extend({
  items: announcementItem.array(),
});

export type LinkEntry = z.infer<typeof linkEntry>;
export type Group = z.infer<typeof group>;
export type AnnouncementItem = z.infer<typeof announcementItem>;
export type Announcement = z.infer<typeof announcement>;
export type AnnouncementProfile = z.infer<typeof announcementProfile>;
export type AnnouncementWithItems = z.infer<typeof announcementWithItems>;
