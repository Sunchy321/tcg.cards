import { z } from 'zod';

/** One normalized ATK or DEF value shared by the official card sources. */
export const cardStat = z.union([z.int(), z.literal('?')]).nullable();

/** Inferred normalized ATK or DEF value. */
export type CardStat = z.infer<typeof cardStat>;

/** Converts source sentinels and numeric text into the shared stat value. */
export function normalizeCardStat(value: number | string | null | undefined): CardStat {
  if (value == null) {
    return null;
  }

  if (typeof value === 'number') {
    return value === -1 ? '?' : value;
  }

  const normalized = value.trim();

  if (normalized === '' || normalized === '-') {
    return null;
  }

  if (normalized === '?') {
    return '?';
  }

  if (!/^-?\d+$/.test(normalized)) {
    throw new Error(`Unsupported card stat value: ${value}`);
  }

  const numeric = Number(normalized);

  if (!Number.isSafeInteger(numeric)) {
    throw new Error(`Card stat value is outside the safe integer range: ${value}`);
  }

  return numeric === -1 ? '?' : numeric;
}
