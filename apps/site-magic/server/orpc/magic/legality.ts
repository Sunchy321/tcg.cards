import { legalityStatus } from '#model/magic/schema/legality';

/** Resolves one format from a card's overall or format-indexed state. */
export function cardLegalityForFormat(
  legalities: string | Record<string, string>,
  format: string,
): string | undefined {
  const value = typeof legalities === 'string' ? legalities : legalities[format];
  return value == null ? undefined : legalityStatus(value);
}
