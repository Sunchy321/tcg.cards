import { z } from 'zod';

export const announcementId = z.uuid();
export const restriction = z.enum(['banned', 'limited', 'semi-limited', 'legal']);
export const restrictionLabels = {
  'banned':       '禁止',
  'limited':      '限制',
  'semi-limited': '准限制',
  'legal':        '解除限制',
};

export const communityFormat = z.enum(['trinity', 'domain', 'goat', 'edison', 'the-project']);

/** Each community publishes its own list, while official formats share a publisher. */
export function noticeSource(format?: string): z.infer<typeof communityFormat> | 'konami' {
  return communityFormat.safeParse(format).data ?? 'konami';
}

// Traditional is published alongside Advanced from the same authored list.
export const noticeFormat = z.enum([
  'ocg', 'ocg-sc', 'ocg-ae', 'ocg-kr', 'master-duel', 'tcg-advanced', 'ocg-genesys', 'tcg-genesys',
  ...communityFormat.options,
]);

/** Returns the independent lists affected by a single notice. */
export function affectedFormats(format: z.infer<typeof noticeFormat> = 'ocg') {
  return format === 'tcg-advanced' ? [format, 'tcg-traditional' as const] : [format];
}

/** Identifies the official formats using integer points. */
export function isGenesys(format?: string) {
  return format === 'ocg-genesys' || format === 'tcg-genesys';
}

/** Points formats display unrestricted cards at zero cost, including unbanned Trinity cards. */
function usesPoints(format?: string) {
  return isGenesys(format) || format === 'trinity';
}

/** Restores the editable and displayed point value without changing the saved status. */
export function zeroPointCard(format: string | undefined, status: unknown) {
  return status === 'legal' && usesPoints(format);
}

export const genesysScore = z.int32().nonnegative();
export const trinityStatus = z.enum(['banned', 'legal', 'score']);
export const restrictionScore = z.number().nonnegative().multipleOf(0.5).max(Number.MAX_SAFE_INTEGER / 2);

/** Checks the restriction or point scale for an authored card. */
export function validRestriction(format: string | undefined, status: unknown, score: unknown) {
  if (status === 'legal' && score == null) {
    return true;
  }
  if (isGenesys(format)) {
    return status === 'score' && genesysScore.safeParse(score).success;
  }
  if (format === 'trinity') {
    return status === 'score'
      ? restrictionScore.safeParse(score).success
      : trinityStatus.safeParse(status).success && score == null;
  }
  return restriction.safeParse(status).success && score == null;
}

export const announcementMode = z.enum(['changes', 'full']);

// Card errata and rule changes can add distinct payloads to this union.
export const announcementItem = z.discriminatedUnion('type', [
  z.object({
    type:          z.literal('card_change'),
    cardId:        z.string().trim().regex(/^(?:[1-9]\d*|0(?!0{7}$)\d{7})$/),
    status:        restriction.or(z.literal('score')),
    score:         restrictionScore.nullish(),
    effectiveDate: z.iso.date().nullable(),
    format:        noticeFormat.nullish(),
  }),
]);

export const announcement = z.object({
  format:        noticeFormat.optional(),
  source:        z.literal('konami').or(communityFormat).optional(),
  name:          z.string().trim().min(1),
  date:          z.iso.date(),
  effectiveDate: z.iso.date(),
  mode:          announcementMode,
  link:          z.array(z.object({ url: z.url({ protocol: /^https?$/ }), label: z.string().optional() })),
  items:         z.array(announcementItem),
}).refine(row => row.mode === 'full' || row.items.length > 0, '请添加卡牌变更').superRefine((row, ctx) => {
  row.items.forEach((item, index) => {
    if ((item.format != null && item.format !== (row.format ?? 'ocg'))
      || !validRestriction(row.format, item.status, item.score)) {
      ctx.addIssue({ code: 'custom', path: ['items', index], message: '请核对赛制与禁限或积分' });
    }
  });
}).transform(row => ({
  ...row,
  source: noticeSource(row.format),
  items:  row.items.map(item => item.score === 0 ? { ...item, status: 'legal' as const, score: null } : item),
}));

/** Authored notice before replay. */
export type Announcement = z.infer<typeof announcement>;

/** Actual change after resolving defaults and full-list omissions. */
export interface RestrictionChange {
  // Notices published before formats were introduced belong to standard OCG.
  formatId?:      string;
  cardId:         string;
  effectiveDate:  string;
  previous:       z.infer<typeof restriction> | 'score';
  status:         z.infer<typeof restriction> | 'score';
  score?:         number;
  previousScore?: number;
}
