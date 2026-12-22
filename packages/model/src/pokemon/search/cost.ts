import { pokemonTypeLetters } from './tokens';

/** Canonical Sigilora energy letter for each lowercase English energy name. */
const energyLetterByName: Record<string, string> = {
  grass:     'G',
  fire:      'R',
  water:     'W',
  lightning: 'L',
  psychic:   'P',
  fighting:  'F',
  darkness:  'D',
  metal:     'M',
  fairy:     'Y',
  dragon:    'N',
  colorless: 'C',
};

/** Source and query tokens that mean an attack has no energy cost. */
const noCostTokens = new Set(['free', '[free]', '0']);

/** Canonical printed damage modifier values stored for attacks. */
export type PokemonDamageModifier = '+' | '×' | '-';

/** Counts of each symbol in one parsed Pokémon cost expression. */
export type PokemonCostCounts = {
  symbolCounts: Map<string, number>;
};

/** Numeric value and optional printed modifier parsed from one damage expression. */
export type PokemonDamageTerm = {
  value:    number;
  modifier: PokemonDamageModifier | null;
};

/** Removes one surrounding brace pair from a cost token when present. */
function unwrapBraces(token: string): string {
  const match = /^\{([^{}]+)\}$/.exec(token.trim());
  return match?.[1] ?? token.trim();
}

/** Normalizes one energy name or Sigilora letter to its canonical uppercase letter. */
function energyLetter(token: string): string | null {
  const normalized = token.trim().toLowerCase();
  if (normalized === '') {
    return null;
  }

  const name = pokemonTypeLetters[normalized] ?? normalized;
  return energyLetterByName[name] ?? null;
}

/** Normalizes one stored attack cost token, dropping no-cost markers. */
function normalizeStoredCostToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }

  const inner = unwrapBraces(trimmed);
  if (noCostTokens.has(trimmed.toLowerCase()) || noCostTokens.has(inner.toLowerCase())) {
    return null;
  }

  return energyLetter(inner) ?? inner.toUpperCase();
}

/** Normalizes one query cost atom, keeping free-cost `0` and unknown symbols as dimensions. */
function normalizeQueryCostToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }

  const inner = unwrapBraces(trimmed);
  return energyLetter(inner) ?? inner.toUpperCase();
}

/**
 * Normalizes stored attack cost arrays into symbol tokens. Empty or free-only
 * costs collapse to the canonical free marker `0`, which matches `{0}` in queries.
 */
export function normalizePokemonCostTokens(cost: readonly string[]): string[] {
  const tokens: string[] = [];
  for (const raw of cost) {
    const token = normalizeStoredCostToken(raw);
    if (token != null) {
      tokens.push(token);
    }
  }

  return tokens.length === 0 ? ['0'] : tokens;
}

/**
 * Parses one cost query expression in `RC` or `{R}{C}` form into per-symbol
 * counts. Unbraced input is read symbol by symbol, matching single-letter
 * energy abbreviations; unknown symbols stay as virtual dimensions.
 */
export function parsePokemonCostExpression(value: string): PokemonCostCounts | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }

  const tokens: string[] = [];
  let index = 0;
  while (index < trimmed.length) {
    const char = trimmed[index]!;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === '{') {
      const end = trimmed.indexOf('}', index + 1);
      if (end < 0) {
        return null;
      }

      const token = normalizeQueryCostToken(trimmed.slice(index + 1, end));
      if (token == null) {
        return null;
      }

      tokens.push(token);
      index = end + 1;
      continue;
    }

    if (char === '}') {
      return null;
    }

    const token = normalizeQueryCostToken(char);
    if (token == null) {
      return null;
    }

    tokens.push(token);
    index += 1;
  }

  if (tokens.length === 0) {
    return null;
  }

  const symbolCounts = new Map<string, number>();
  for (const token of tokens) {
    symbolCounts.set(token, (symbolCounts.get(token) ?? 0) + 1);
  }

  return { symbolCounts };
}

/** Maps one printed damage suffix to its canonical comparison modifier. */
export function normalizePokemonDamageModifier(
  suffix: string | null | undefined,
): PokemonDamageModifier | null {
  if (suffix == null || suffix === '') {
    return null;
  }

  if (suffix === '+') {
    return '+';
  }

  if (['×', 'x', 'X'].includes(suffix)) {
    return '×';
  }

  if (['−', '-', '–', '—'].includes(suffix)) {
    return '-';
  }

  return null;
}

/** Parses one stored or queried damage expression into its numeric part and modifier. */
export function parsePokemonDamageExpression(value: string | null | undefined): PokemonDamageTerm | null {
  if (value == null) {
    return null;
  }

  const trimmed = value.trim();
  const match = /^(\d+)(?:\s*([+×xX−\-–—]))?$/.exec(trimmed);
  if (match == null) {
    return null;
  }

  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount)) {
    return null;
  }

  return {
    value:    amount,
    modifier: normalizePokemonDamageModifier(match[2]),
  };
}
