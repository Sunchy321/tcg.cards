/** Card kinds accepted by the kind search command. */
export const pokemonKindValues = ['pokemon', 'trainer', 'energy'] as const;

export type PokemonKindValue = (typeof pokemonKindValues)[number];

/** Checks whether one value is a searchable Pokémon card kind. */
export function isPokemonKindValue(value: string): value is PokemonKindValue {
  return (pokemonKindValues as readonly string[]).includes(value);
}

/** Canonical English type names available on Pokémon cards. */
export const pokemonTypeNames = [
  'grass',
  'fire',
  'water',
  'lightning',
  'psychic',
  'fighting',
  'darkness',
  'metal',
  'fairy',
  'dragon',
  'colorless',
] as const;

/** Sigilora energy letters mapped to their canonical English type names. */
export const pokemonTypeLetters: Record<string, string> = {
  g: 'grass',
  r: 'fire',
  w: 'water',
  l: 'lightning',
  p: 'psychic',
  f: 'fighting',
  d: 'darkness',
  m: 'metal',
  y: 'fairy',
  n: 'dragon',
  c: 'colorless',
};

/** Normalizes one type name or Sigilora letter for case-insensitive matching. */
export function normalizePokemonTypeToken(value: string): string {
  const normalized = value.trim().toLowerCase();
  return pokemonTypeLetters[normalized] ?? normalized;
}

/** Normalizes one source identifier by ignoring case, accents, and separator style. */
export function normalizePokemonIdentifier(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-');
}
