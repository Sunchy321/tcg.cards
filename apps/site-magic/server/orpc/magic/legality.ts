/** Resolves one format from a card's overall or format-indexed state. */
export function cardLegalityForFormat(
  legalities: string | Record<string, string>,
  format: string,
): string | undefined {
  return typeof legalities === 'string' ? legalities : legalities[format];
}
