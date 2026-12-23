import {
  normalizePokemonTypeToken,
  pokemonTypeLetters,
  pokemonTypeNames,
} from './tokens';

/** Kind of type modifier searchable on a Pokémon card. */
export type PokemonModifierKind = 'weakness' | 'resistance';

/** Canonical arithmetic dimension of one weakness or resistance modifier. */
export type PokemonModifierDimension = '×' | '+' | '-';

/** Normalized magnitude and printed text of one weakness or resistance entry. */
export type PokemonModifierValue = {
  dimension: PokemonModifierDimension;
  amount:    number;
  text:      string;
};

/** One parsed weakness or resistance condition term. */
export type PokemonModifierTerm = {
  type:  string | null;
  value: PokemonModifierValue | null;
};

/** Parsed modifier query: an entry-count comparison or one or more item terms. */
export type PokemonModifierQuery
  = | { kind: 'count', count: number }
    | { kind: 'terms', terms: PokemonModifierTerm[], union: boolean };

/** Stable error codes reported when a modifier query cannot be parsed. */
export type PokemonModifierQueryError = 'invalid-query' | 'mixed-separator' | 'empty-term';

/** Parse result carrying either a modifier query or a stable error code. */
export type PokemonModifierQueryResult
  = | { ok: true, query: PokemonModifierQuery }
    | { ok: false, error: PokemonModifierQueryError };

const typeNameSet = new Set<string>(pokemonTypeNames);
const sortedTypeNames = [...pokemonTypeNames].sort((left, right) => right.length - left.length);

/** Normalizes one queried or stored modifier type name or Sigilora letter to its canonical English name. */
export function normalizePokemonModifierType(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }

  const token = normalizePokemonTypeToken(trimmed);
  return typeNameSet.has(token) ? token : null;
}

/** Returns the first non-empty line of a source modifier value, tolerating repeated lines. */
function firstModifierLine(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map(part => part.trim())
    .find(part => part !== '')
    ?? '';
}

/** Normalizes modifier symbols and spacing into a compact comparison string. */
function normalizeModifierText(raw: string): string {
  return raw
    .replace(/＋/g, '+')
    .replace(/[−–—－]/g, '-')
    .replace(/[xX]/g, '×')
    .replace(/\s+/g, '')
    .replace(/\.0+$/, '');
}

/** Parses a normalized modifier text that explicitly carries a dimension symbol. */
function parseSymbolModifierValue(text: string): PokemonModifierValue | null {
  const match = /^(×|\+|-)?([0-9]+)(×|\+|-)?$/.exec(text);
  if (match == null) {
    return null;
  }

  const prefix = match[1] ?? null;
  const suffix = match[3] ?? null;
  if ((prefix != null && suffix != null) || (prefix == null && suffix == null)) {
    return null;
  }

  const dimension = (prefix ?? suffix) as PokemonModifierDimension;
  const amount = Number(match[2]);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    return null;
  }

  return {
    dimension,
    amount,
    text: `${dimension}${amount}`,
  };
}

/** Normalizes a stored modifier value using the card kind to infer bare numeric signs and missing weakness multipliers. */
export function normalizePokemonModifierValue(
  raw: string | null | undefined,
  kind: PokemonModifierKind,
): PokemonModifierValue | null {
  if (raw == null) {
    return null;
  }

  const source = firstModifierLine(raw);
  if (source === '') {
    return kind === 'weakness'
      ? { dimension: '×', amount: 2, text: '×2' }
      : null;
  }

  const text = normalizeModifierText(source);
  const symbolValue = parseSymbolModifierValue(text);
  if (symbolValue != null) {
    return symbolValue;
  }

  if (!/^[0-9]+$/.test(text)) {
    return null;
  }

  const amount = Number(text);
  if (!Number.isSafeInteger(amount) || amount < 0) {
    return null;
  }

  const dimension: PokemonModifierDimension = kind === 'weakness' ? '+' : '-';
  return {
    dimension,
    amount,
    text: `${dimension}${amount}`,
  };
}

/** Parses one queried modifier value, which must specify a dimension symbol. */
function parseQueryModifierValue(raw: string): PokemonModifierValue | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }

  return parseSymbolModifierValue(normalizeModifierText(trimmed));
}

/** Parses one modifier term with an optional type and optional dimensioned value. */
function parseModifierTerm(raw: string, kind: PokemonModifierKind): PokemonModifierTerm | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }

  let type: string | null = null;
  let rest = trimmed;

  if (trimmed.startsWith('{')) {
    const end = trimmed.indexOf('}');
    if (end < 0) {
      return null;
    }

    type = normalizePokemonModifierType(trimmed.slice(1, end));
    if (type == null) {
      return null;
    }

    rest = trimmed.slice(end + 1);
  } else if (trimmed.startsWith('?')) {
    rest = trimmed.slice(1);
  } else {
    const normalized = trimmed.toLowerCase();
    const matchedName = sortedTypeNames.find(name => (
      normalized.startsWith(name)
      && (normalized.length === name.length || parseQueryModifierValue(trimmed.slice(name.length)) != null)
    ));

    if (matchedName != null) {
      type = matchedName;
      rest = trimmed.slice(matchedName.length);
    } else {
      const first = normalized.slice(0, 1);
      const mapped = pokemonTypeLetters[first];
      if (mapped != null) {
        const remaining = trimmed.slice(1);
        if (remaining === '' || parseQueryModifierValue(remaining) != null) {
          type = mapped;
          rest = remaining;
        }
      }
    }
  }

  const value = rest === '' ? null : parseQueryModifierValue(rest);
  if (rest !== '' && value == null) {
    return null;
  }

  if (type == null && value == null) {
    return null;
  }

  if (kind === 'resistance' && value != null && value.dimension !== '-') {
    return null;
  }

  return { type, value };
}

/** Parses a weakness or resistance command value into a count query or a list of modifier terms. */
export function parsePokemonModifierQuery(
  value: string,
  kind: PokemonModifierKind,
): PokemonModifierQueryResult {
  const trimmed = value.trim();
  if (trimmed === '') {
    return { ok: false, error: 'invalid-query' };
  }

  const hasPipe = trimmed.includes('|');
  const hasAnd = trimmed.includes(',') || trimmed.includes('&');
  if (hasPipe && hasAnd) {
    return { ok: false, error: 'mixed-separator' };
  }

  const rawTerms = hasPipe ? trimmed.split('|') : trimmed.split(/[,&]/);
  if (rawTerms.length === 0 || rawTerms.some(part => part.trim() === '')) {
    return { ok: false, error: 'empty-term' };
  }

  if (rawTerms.length === 1 && /^\d+$/.test(rawTerms[0]!.trim())) {
    const count = Number(rawTerms[0]!.trim());
    if (!Number.isSafeInteger(count)) {
      return { ok: false, error: 'invalid-query' };
    }

    return { ok: true, query: { kind: 'count', count } };
  }

  const terms: PokemonModifierTerm[] = [];
  for (const rawTerm of rawTerms) {
    const term = parseModifierTerm(rawTerm, kind);
    if (term == null) {
      return { ok: false, error: 'invalid-query' };
    }

    terms.push(term);
  }

  return {
    ok:    true,
    query: {
      kind:  'terms',
      terms,
      union: hasPipe,
    },
  };
}
