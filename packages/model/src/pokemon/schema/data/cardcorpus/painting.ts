import { z } from 'zod';

import { cardSummary } from './card';

const cardPointer = z.looseObject({
  $kind: z.literal('card'),
  set:   z.string(),
  id:    z.string(),
});

const reprintPointer = z.looseObject({
  $kind:   z.literal('card'),
  set:     z.string(),
  id:      z.string(),
  differs: z.array(z.string()),
});

const counterpartPointer = z.looseObject({
  $kind:      z.literal('card'),
  set:        z.string(),
  id:         z.string(),
  printCount: z.int().min(1),
  via:        z.enum(['original', 'reprint']).optional(),
});

const printLinks = z.looseObject({
  counterparts: z.record(z.string(), counterpartPointer).optional(),
  reprintOf:    reprintPointer.optional(),
  reprints:     z.array(reprintPointer).optional(),
  parallels:    z.array(cardPointer).optional(),
});

/** One print in a painting file, including the card summary fields and its outgoing links. */
export const paintingPrint = z.looseObject({
  ...cardSummary.shape,
  links: printLinks.optional(),
});

/** Complete painting file stored as `paintings/{id}.json`. */
export const painting = z.looseObject({
  id:         z.string(),
  firstPrint: cardPointer,
  printCount: z.int().min(1),
  cardCount:  z.int().min(1),
  cards:      z.array(z.array(cardPointer).min(1)).min(1),
  prints:     z.record(z.string(), z.record(z.string(), paintingPrint)).refine(
    value => Object.keys(value).length > 0,
    { message: '印刷列表不能为空' },
  ),
});

/** One entry in the painting index listing paintings printed on more than one card. */
export const paintingSummary = z.looseObject({
  $kind:      z.literal('painting'),
  id:         z.string(),
  printCount: z.int().min(2),
});

/** Complete painting index stored as `paintings.json`. */
export const paintings = z.looseObject({
  paintingCount: z.int().nonnegative(),
  paintings:     z.array(paintingSummary),
});

export type PaintingPrint = z.infer<typeof paintingPrint>;
export type Painting = z.infer<typeof painting>;
export type PaintingSummary = z.infer<typeof paintingSummary>;
export type Paintings = z.infer<typeof paintings>;
