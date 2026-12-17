import { z } from 'zod';

/** Source address kinds that may be retired and tracked in `moved.json`. */
export const movedAddressKind = z.enum([
  'catalog',
  'set',
  'card',
  'variant',
  'painting',
]);

/** One retired, moved or successor source address. */
export const movedAddress = z.looseObject({
  $kind: movedAddressKind,
  id:    z.string(),
  set:   z.string().optional(),
  card:  z.string().optional(),
}).refine(
  value => {
    if (value.$kind === 'variant') return typeof value.set === 'string' && typeof value.card === 'string';
    if (value.$kind === 'card') return typeof value.set === 'string';
    return true;
  },
  { message: '地址指针缺少所属系列或卡牌标识' },
);

const movedOutcomeFields = ['merged', 'moved', 'split', 'removed'] as const;

/** One retired address with exactly one merge, move, split or removal declaration. */
export const movedEntry = z.looseObject({
  from:    movedAddress,
  merged:  movedAddress.optional(),
  moved:   movedAddress.optional(),
  split:   z.array(movedAddress).min(2).optional(),
  removed: z.literal(true).optional(),
}).refine(
  value => movedOutcomeFields.filter(field => value[field] !== undefined).length === 1,
  { message: '退役地址必须且只能声明一种去向' },
);

/** Complete `moved.json` retired address listing. */
export const moved = z.looseObject({
  moved: z.array(movedEntry),
});

export type MovedAddressKind = z.infer<typeof movedAddressKind>;
export type MovedAddress = z.infer<typeof movedAddress>;
export type MovedEntry = z.infer<typeof movedEntry>;
export type Moved = z.infer<typeof moved>;
