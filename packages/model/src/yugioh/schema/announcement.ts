import { z } from 'zod';

export const announcementId = z.uuid();
export const restriction = z.enum(['banned', 'limited', 'semi_limited', 'legal']);
export const restrictionLabels = {
  banned:       '禁止',
  limited:      '限制',
  semi_limited: '准限制',
  legal:        '解除限制',
};

// Traditional is published alongside Advanced from the same authored list.
export const noticeFormat = z.enum([
  'ocg', 'ocg-sc', 'ocg-ae', 'ocg-kr', 'master-duel', 'tcg-advanced', 'ocg-genesys', 'tcg-genesys',
]);

/** Returns the independent lists affected by a single notice. */
export function affectedFormats(format: z.infer<typeof noticeFormat> = 'ocg') {
  return format === 'tcg-advanced' ? [format, 'tcg-traditional' as const] : [format];
}

/** Identifies the official formats using integer points. */
export function isGenesys(format?: string) {
  return format === 'ocg-genesys' || format === 'tcg-genesys';
}

export const genesysScore = z.int32().nonnegative();

export const announcementMode = z.enum(['changes', 'full']);

// Card errata and rule changes can add distinct payloads to this union.
export const announcementItem = z.discriminatedUnion('type', [
  z.object({
    type:          z.literal('card_change'),
    cardId:        z.string().trim().regex(/^[1-9]\d*$/),
    status:        restriction.or(z.literal('score')),
    score:         genesysScore.nullish(),
    effectiveDate: z.iso.date().nullable(),
    format:        noticeFormat.nullish(),
  }),
]);

export const announcement = z.object({
  format:        noticeFormat.optional(),
  source:        z.literal('konami'),
  name:          z.string().trim().min(1),
  date:          z.iso.date(),
  effectiveDate: z.iso.date(),
  mode:          announcementMode,
  link:          z.array(z.object({ url: z.url({ protocol: /^https?$/ }), label: z.string().optional() })),
  items:         z.array(announcementItem),
}).refine(row => row.mode === 'full' || row.items.length > 0, '请添加卡牌变更').superRefine((row, ctx) => {
  const points = isGenesys(row.format);
  row.items.forEach((item, index) => {
    if ((item.format != null && item.format !== (row.format ?? 'ocg'))
      || points !== (item.status === 'score') || points !== (item.score != null)) {
      ctx.addIssue({ code: 'custom', path: ['items', index], message: '请核对赛制与禁限或积分' });
    }
  });
});

/** Authored official notice before replay. */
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
