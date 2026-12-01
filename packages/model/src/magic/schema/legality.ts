import { z } from 'zod';

export const legality = z.enum([
  'banned_as_commander',
  'banned_as_companion',
  'banned_in_bo1',
  'banned',
  'game_changer',
  'legal',
  'restricted',
  'suspended',
  'unavailable',
  'score',
]).describe('legality');

export type Legality = z.infer<typeof legality>;

/** Extracts the status category from a stored Magic legality value. */
export function legalityStatus(value: string): string {
  return /^score-\d+$/.test(value) ? 'score' : value;
}
