/** Supported card sort keys accepted by the Pokémon search order command. */
export const pokemonOrderFields = [
  'name',
  'release-date',
  'set',
  'number',
  'hp',
  'level',
  'retreat',
] as const;

export type PokemonOrderField = (typeof pokemonOrderFields)[number];

export type PokemonOrderPart = {
  field:     PokemonOrderField;
  direction: 'asc' | 'desc';
};

/** Parses a comma-separated order value; returns null for any invalid part. */
export function parsePokemonOrderValue(value: string): PokemonOrderPart[] | null {
  const rawParts = value.split(',').map(part => part.trim());
  if (rawParts.length === 0 || rawParts.some(part => part === '')) {
    return null;
  }

  const parts: PokemonOrderPart[] = [];
  for (const rawPart of rawParts) {
    const direction = rawPart.endsWith('-')
      ? 'desc'
      : 'asc';
    const field = rawPart.replace(/[+-]$/, '') as PokemonOrderField;

    if (!(pokemonOrderFields as readonly string[]).includes(field)) {
      return null;
    }

    parts.push({
      field,
      direction,
    });
  }

  return parts;
}
