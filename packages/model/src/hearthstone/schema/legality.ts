import { z } from 'zod';

export const legality = z.enum([
  'banned_in_card_pool',
  'banned_in_deck',
  'banned',
  'legal',
  'minor',
  'unavailable',
  'score',
]).describe('legality');

export type Legality = z.infer<typeof legality>;
export type Legalities = Record<string, Legality>;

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
