import { z } from 'zod';

import { paintingPointer } from './card';

/** Picture identifier assigned by CardCorpus. */
const pictureId = z.string().regex(/^[0-9a-f]{32}$/);

const cardNumber = z.looseObject({
  printed: z.string().optional(),
  short:   z.string(),
});

const playPicture = z.looseObject({
  front: z.looseObject({
    image: pictureId,
  }),
});

/** Official erratum played by the cards in one play group. */
export const playErratum = z.looseObject({
  id:     z.string(),
  scope:  z.enum(['name', 'printing', 'rule']),
  name:   z.string(),
  text:   z.union([z.string(), z.array(z.string())]).optional(),
  parts:  z.record(z.string(), z.unknown()).optional(),
  change: z.string(),
  listed: z.string(),
});

/** One card entry inside a play group, retaining the ordering and reprint basis. */
export const playCard = z.looseObject({
  $kind:           z.literal('card'),
  set:             z.string(),
  id:              z.string(),
  name:            z.string(),
  englishName:     z.string().optional(),
  subtitle:        z.string().optional(),
  englishSubtitle: z.string().optional(),
  number:          cardNumber.optional(),
  picture:         playPicture.optional(),
  painting:        paintingPointer.optional(),
  basis:           z.enum(['identical', 'wording', 'errata', 'unread']).optional(),
});

/** Complete play file stored as `plays/{id}.json`. */
export const play = z.looseObject({
  id:        z.string(),
  name:      z.string(),
  cardCount: z.int().min(2),
  errata:    z.array(playErratum).optional(),
  cards:     z.array(playCard).min(2),
});

export type PlayErratum = z.infer<typeof playErratum>;
export type PlayCard = z.infer<typeof playCard>;
export type Play = z.infer<typeof play>;
