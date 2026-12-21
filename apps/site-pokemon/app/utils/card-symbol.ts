/** Official Pokémon TCG energy types recognized by Sigilora Pokémon ligatures. */
export const energyNames = [
  'Grass',
  'Fire',
  'Water',
  'Lightning',
  'Psychic',
  'Fighting',
  'Darkness',
  'Metal',
  'Fairy',
  'Dragon',
  'Colorless',
] as const;

/** One recognized Pokémon energy type. */
export type EnergyName = typeof energyNames[number];

/** Resolved Sigilora ligature information for one energy symbol. */
export interface EnergySymbolInfo {
  name:   EnergyName;
  letter: string;
  token:  string;
}

/** One segment of card text split around recognized inline energy symbols. */
export type CardTextSegment
  = | {
    type: 'text';
    text: string;
  }
  | {
    type:   'symbol';
    energy: EnergyName;
    token:  string;
  };

/** Sigilora single-letter ligature codes by energy name. */
const energyLetters: Record<EnergyName, string> = {
  Grass:     'G',
  Fire:      'R',
  Water:     'W',
  Lightning: 'L',
  Psychic:   'P',
  Fighting:  'F',
  Darkness:  'D',
  Metal:     'M',
  Fairy:     'Y',
  Dragon:    'N',
  Colorless: 'C',
};

/** Reverse lookup from ligature letter to canonical energy name. */
const energyByLetter = new Map<string, EnergyName>(
  energyNames.map(name => [energyLetters[name], name]),
);

/** Resolves an energy name or Sigilora single-letter code to its symbol metadata. */
export function findEnergySymbol(value: string): EnergySymbolInfo | null {
  const name = (energyNames as readonly string[]).includes(value)
    ? value as EnergyName
    : energyByLetter.get(value);
  if (name == null) return null;
  const letter = energyLetters[name];
  return { name, letter, token: `{${letter}}` };
}

/** Resolved rendering for one attack cost token. */
export type CostSymbol
  = | {
    type:   'energy';
    energy: EnergyName;
    token:  string;
  }
  | {
    type: 'plus';
    text: '+';
  }
  | {
    type: 'text';
    text: string;
  };

/** Whether a cost token marks an attack with no printed energy cost. */
export function isNoCostToken(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === '[free]' || normalized === 'free' || normalized === '0';
}

/** Resolves one attack cost token into an energy symbol, a plus marker or plain text. */
export function resolveCostSymbol(value: string): CostSymbol | null {
  if (isNoCostToken(value)) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.toLowerCase() === '[plus]' || trimmed.toLowerCase() === 'plus' || trimmed === '+') {
    return { type: 'plus', text: '+' };
  }
  const energy = findEnergySymbol(trimmed);
  if (energy) return { type: 'energy', energy: energy.name, token: energy.token };
  return { type: 'text', text: value };
}

/** Splits card text into plain text and recognized energy symbol segments. */
export function splitCardText(text: string): CardTextSegment[] {
  const segments: CardTextSegment[] = [];
  let cursor = 0;
  const pattern = /\{([^{}]+)\}|\[([^[\]]+)\]/g;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    const content = match[1] ?? match[2] ?? '';
    const info = findEnergySymbol(content);
    if (info == null) continue;
    if (start > cursor) {
      segments.push({ type: 'text', text: text.slice(cursor, start) });
    }
    segments.push({ type: 'symbol', energy: info.name, token: info.token });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) {
    segments.push({ type: 'text', text: text.slice(cursor) });
  }
  return segments;
}
