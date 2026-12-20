import { z } from 'zod';

import { ambit } from '../../ambit';
import { locale } from './basic';

export const kind = z.enum(['pokemon', 'trainer', 'energy', 'card']).describe('cardKind');

export const ability = z.strictObject({
  label: z.string().nullable(),
});

export const attack = z.strictObject({
  label:  z.string().nullable(),
  cost:   z.string().array(),
  // Preserve printed expressions such as 30× and 100+.
  damage: z.string().nullable(),
});

export const modifier = z.strictObject({
  type:  z.string(),
  value: z.string(),
});

// Trainers such as Old Amber have HP. Technical Machines can grant attacks.
// Applicability follows the card's rules even when the field is unusual for its kind.
export const card = z.strictObject({
  cardId:  z.string().min(1),
  ambit,
  kind,
  subtype: z.string().nullable(),
  markers: z.string().array(),

  stage: z.string().nullable(),
  level: z.int().nullable(),
  hp:    z.int().nonnegative().nullable(),
  types: z.string().array(),

  abilities:  ability.array(),
  attacks:    attack.array(),
  weakness:   modifier.array(),
  resistance: modifier.array(),
  // Zero is a free retreat. Null also covers cards without a retreat cost.
  retreat:    z.int().nonnegative().nullable(),
});

export const moveLocalization = z.strictObject({
  name: z.string(),
  text: z.string().nullable(),
});

export const ruleText = z.strictObject({
  label: z.string().nullable(),
  text:  z.string(),
});

export const cardLocalization = z.strictObject({
  cardId:      card.shape.cardId,
  locale,
  name:        z.string(),
  rubyName:    z.string().nullable(),
  evolvesFrom: z.string().nullable(),

  // Standard wording follows the order of the corresponding entries on Card.
  abilities: moveLocalization.array(),
  attacks:   moveLocalization.array(),
  effect:    z.string().array(),
  rules:     ruleText.array(),
});

/** Top-level card classification shared by all prints. */
export type CardKind = z.infer<typeof kind>;
/** Label of an ability in card order. */
export type Ability = z.infer<typeof ability>;
/** Cost and damage of one attack in card order. */
export type Attack = z.infer<typeof attack>;
/** A type-specific weakness or resistance. */
export type Modifier = z.infer<typeof modifier>;
/** Current rules shared by all languages and prints. */
export type Card = z.infer<typeof card>;
/** Name and wording of an attack or ability. */
export type MoveLocalization = z.infer<typeof moveLocalization>;
/** A rule box with its optional heading. */
export type RuleText = z.infer<typeof ruleText>;
/** Standard wording of a card in one language. */
export type CardLocalization = z.infer<typeof cardLocalization>;
