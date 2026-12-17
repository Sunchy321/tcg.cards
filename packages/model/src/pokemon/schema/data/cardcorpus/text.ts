import { z } from 'zod';

import { setPointer } from './basic';

const cardNumber = z.looseObject({
  printed: z.string().optional(),
  short:   z.string(),
});

const attack = z.looseObject({
  label:  z.string().nullable().optional(),
  cost:   z.array(z.string()).optional(),
  name:   z.string().optional(),
  damage: z.string().optional(),
  text:   z.string().optional(),
});

const ability = z.looseObject({
  label: z.string().nullable().optional(),
  name:  z.string().optional(),
  text:  z.string().optional(),
});

const rule = z.looseObject({
  label: z.string().nullable().optional(),
  text:  z.string().optional(),
});

const typeValue = z.looseObject({
  type:  z.string().optional(),
  value: z.string().optional(),
});

/** What one card prints, word for word; optional fields stay absent when the source omits them. */
export const printedText = z.looseObject({
  name:        z.string().optional(),
  level:       z.int().nullable().optional(),
  kind:        z.string().optional(),
  subtype:     z.string().nullable().optional(),
  stage:       z.string().nullable().optional(),
  evolvesFrom: z.string().nullable().optional(),
  hp:          z.int().nullable().optional(),
  types:       z.array(z.string()).optional(),
  markers:     z.array(z.string()).optional(),
  abilities:   z.array(ability).optional(),
  attacks:     z.array(attack).optional(),
  effect:      z.array(z.string()).optional(),
  rules:       z.array(rule).optional(),
  weakness:    z.array(typeValue).optional(),
  resistance:  z.array(typeValue).optional(),
  retreat:     z.int().nonnegative().nullable().optional(),
  flavor:      z.string().nullable().optional(),
});

/** One card entry in a set's printed text file. */
export const textCard = z.looseObject({
  $kind:     z.literal('card'),
  set:       z.string(),
  id:        z.string(),
  name:      z.string(),
  number:    cardNumber.optional(),
  text:      printedText,
  evolvesTo: z.array(z.string()).optional(),
  checked:   z.enum(['agreed', 'judged', 'picture', 'source']),
  unsure:    z.array(z.string()).optional(),
});

/** Printed text of one set, stored as `text/{set}.json`. */
export const textSet = z.looseObject({
  set:       setPointer,
  cardCount: z.int().nonnegative(),
  cards:     z.array(textCard),
});

export type PrintedText = z.infer<typeof printedText>;
export type TextCard = z.infer<typeof textCard>;
export type TextSet = z.infer<typeof textSet>;
