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

/** One segment of card text split around recognized energy symbols and card marks. */
export type CardTextSegment
  = | {
    type: 'text';
    text: string;
  }
  | {
    type: 'mark';
    mark: string;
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

/** Rendering contexts distinguish name suffixes from inline and standalone marks. */
export type MarkContext = 'name' | 'inline' | 'badge';

const inlineMarks = new Set(['EX', 'ex', 'GX', 'TAG TEAM', 'V', 'VMAX', 'VSTAR', 'V-UNION']);

/** Match localized suffixes without treating English words such as Calyrex as marked names. */
const nameSuffix = /(?<![a-zA-Z])(V-UNION|VMAX|VSTAR|V|EX|ex|GX|BREAK|LEGEND|LV\.X)$/u;

/** Recognize existing unprojected wording only where the surrounding text identifies a mechanic. */
function previewInlineMarks(text: string): string {
  return text
    .replace(/【(EX|ex|GX|TAG TEAM|V|VMAX|VSTAR|V-UNION)】/g, '{$1}')
    .replace(/(?<![a-zA-Z{])(V-UNION|VMAX|VSTAR|TAG TEAM)(?![a-zA-Z}])/gu, '{$1}')
    .replace(/(?<=Pokémon[ -]|宝可梦|寶可夢|ポケモン|GX・|[a-zA-Z]-)(EX|GX)(?![a-zA-Z])/gu, '{$1}')
    .replace(/(?<=Pokémon[ -]|宝可梦|寶可夢|ポケモン)(V|ex)(?![a-zA-Z-])/gu, '{$1}')
    .replace(/^(V-UNION|VMAX|VSTAR|V|EX|ex|GX)(?= rule|规则|規則)/u, '{$1}');
}

/** Split text for display without modifying stored names or printed wording. */
export function splitCardText(text: string, context?: MarkContext): CardTextSegment[] {
  const segments: CardTextSegment[] = [];
  if (context === 'name' || context === 'badge') {
    const match = context === 'name' ? nameSuffix.exec(text) : /^(ACE SPEC|TAG TEAM)$/.exec(text);
    if (!match) {
      return [{ type: 'text', text }];
    }
    if (match.index > 0) {
      segments.push({ type: 'text', text: text.slice(0, match.index) });
    }
    segments.push({ type: 'mark', mark: match[0] });
    return segments;
  }

  const source = context === 'inline' ? previewInlineMarks(text) : text;
  let cursor = 0;
  const pattern = /\{([^{}]+)\}|\[([^[\]]+)\]/g;
  for (const match of source.matchAll(pattern)) {
    const start = match.index;
    const content = match[1] ?? match[2] ?? '';
    const info = findEnergySymbol(content);
    const mark = context === 'inline' && match[1] != null && inlineMarks.has(content);
    if (!info && !mark) {
      continue;
    }
    if (start > cursor) {
      segments.push({ type: 'text', text: source.slice(cursor, start) });
    }
    segments.push(info
      ? { type: 'symbol', energy: info.name, token: info.token }
      : { type: 'mark', mark: content });
    cursor = start + match[0].length;
  }
  if (cursor < source.length) {
    segments.push({ type: 'text', text: source.slice(cursor) });
  }
  return segments;
}
