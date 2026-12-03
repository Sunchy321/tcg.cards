import { z } from 'zod';

export const legality = z.enum([
  'banned_in_card_pool',
  'banned_in_deck',
  'banned',
  'legal',
  'minor',
  'derived',
  'cosmetic',
  'unavailable',
  'score',
]).describe('legality');

export type Legality = z.infer<typeof legality>;
export type Legalities = Record<string, Legality>;

/** One maintained relation from a source card to a card it can produce. */
export const derivationRelation = z.strictObject({
  sourceCardId: z.string().trim().min(1),
  targetCardId: z.string().trim().min(1),
  formatId:     z.string().trim().min(1).nullable(),
});

/** A saved relation with an endpoint absent from the latest imported build. */
export const missingDerivationRelation = derivationRelation.extend({
  missingSource: z.boolean(),
  missingTarget: z.boolean(),
});

/** A current relation, optionally limited to one format. */
export type DerivationRelation = z.infer<typeof derivationRelation>;

/** A relation skipped because one or both current endpoints are absent. */
export type MissingDerivationRelation = z.infer<typeof missingDerivationRelation>;

export const glowType = z.enum(['buff', 'nerf', 'rework', 'neutral']);
export const glowPart = z.enum([
  'cost',
  'tech-level',
  'trinket-size',
  'rune',
  'art',
  'name',
  'rarity',
  'text',
  'race',
  'spell-school',
  'attack',
  'health',
  'durability',
  'armor',
]);

export const glowEntry = z.strictObject({
  part: glowPart,
  type: glowType,
});

export type GlowType = z.infer<typeof glowType>;
export type GlowPart = z.infer<typeof glowPart>;
export type GlowEntry = z.infer<typeof glowEntry>;
