import { z } from 'zod';

export const announcementId = z.uuid();
export const restriction = z.enum(['banned', 'limited', 'semi_limited', 'legal']);
export const restrictionLabels = {
  banned:       '禁止',
  limited:      '限制',
  semi_limited: '准限制',
  legal:        '解除限制',
};

export const announcementMode = z.enum(['changes', 'full']);

// Card errata and rule changes can add distinct payloads to this union.
export const announcementItem = z.discriminatedUnion('type', [
  z.object({
    type:          z.literal('card_change'),
    cardId:        z.string().trim().regex(/^[1-9]\d*$/),
    status:        restriction,
    effectiveDate: z.iso.date().nullable(),
    format:        z.literal('ocg').nullish(),
  }),
]);

export const announcement = z.object({
  source:        z.literal('konami'),
  name:          z.string().trim().min(1),
  date:          z.iso.date(),
  effectiveDate: z.iso.date(),
  mode:          announcementMode,
  link:          z.array(z.object({ url: z.url({ protocol: /^https?$/ }), label: z.string().optional() })),
  items:         z.array(announcementItem),
}).refine(row => row.mode === 'full' || row.items.length > 0, '请添加禁限变更');

/** Authored OCG notice before replay. */
export type Announcement = z.infer<typeof announcement>;

/** Actual change after resolving defaults and full-list omissions. */
export interface RestrictionChange {
  // Notices published before formats were introduced belong to standard OCG.
  formatId?:     string;
  cardId:        string;
  effectiveDate: string;
  previous:      z.infer<typeof restriction>;
  status:        z.infer<typeof restriction>;
}
