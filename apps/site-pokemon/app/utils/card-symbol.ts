import {
  findEnergySymbol,
  inlineMarks,
  normalizeCardName,
  normalizeCardWording,
  type EnergyName,
} from '@tcg-cards/shared/pokemon/card-symbol';

export { energyNames, findEnergySymbol, type EnergyName, type EnergySymbolInfo } from '@tcg-cards/shared/pokemon/card-symbol';

/** One segment of card text split around recognized energy symbols and card marks. */
export type CardTextSegment
  = | { type: 'separator' }
    | {
      type: 'text';
      text: string;
    }
    | {
      type: 'unown';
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
export type MarkContext = 'name' | 'inline' | 'badge' | 'effect' | 'flavor';

/** Match localized suffixes without treating English words such as Calyrex as marked names. */
const nameSuffix = /(?<![a-zA-Z])(V-UNION|VMAX|VSTAR|V|EX|ex|GX|BREAK|LEGEND|LV\.X)$/u;

/** Split text for display without modifying stored names or printed wording. */
export function splitCardText(text: string, context?: MarkContext): CardTextSegment[] {
  if (context === 'badge') {
    return /^(ACE SPEC|TAG TEAM)$/.test(text) ? [{ type: 'mark', mark: text }] : [{ type: 'text', text }];
  }
  if (context === 'name') {
    const name = normalizeCardName(text);
    const match = nameSuffix.exec(name);
    const prefix = name.slice(0, match?.index);
    const hideHyphen = prefix.endsWith('-') && (match?.[0] === 'EX' || match?.[0] === 'GX');
    const segments = splitSymbols(hideHyphen ? prefix.slice(0, -1) : prefix, context);
    if (hideHyphen) {
      segments.push({ type: 'separator' });
    }
    if (match) {
      segments.push({ type: 'mark', mark: match[0] });
    }
    return segments;
  }

  return splitSymbols(context ? normalizeCardWording(text) : text, context);
}

/** Identify local references, including the repeated letter in names such as Unown P [P]. */
function isUnownLetter(source: string, start: number, letter: string): boolean {
  if (!/^[A-Z!?]$/u.test(letter)) {
    return false;
  }
  // Neo Destiny's Unown [G] references Unown [V]. Match that name locally so Pokémon [V]
  // stays a mechanism in the same sentence and Silver Tempest's bare Unown V stays a suffix.
  const prefix = /(?:\bUnown|アンノーン)(?:\s+([A-Z!?]))?\s*$/u.exec(source.slice(0, start));
  return prefix != null && (prefix[1] == null || prefix[1] === letter);
}

/** Split energy in both names and prose, interpreting bracketed mechanisms only in prose. */
function splitSymbols(source: string, context?: MarkContext): CardTextSegment[] {
  const segments: CardTextSegment[] = [];
  const inline = context != null && context !== 'name';
  let cursor = 0;
  const pattern = /\{([^{}]+)\}|\[([^{}[\]]+)\]|([☆◇])/gu;
  for (const match of source.matchAll(pattern)) {
    const start = match.index;
    const star = match[3];
    const content = match[1] ?? match[2] ?? star ?? '';
    const info = match[1] != null ? findEnergySymbol(content) : null;
    const unown = context != null && match[2] != null && isUnownLetter(source, start, content);
    // Giovanni's Scheme uses leading diamonds as bullets. Rule headings can start with a real ◇.
    const bullet = context === 'effect' && star === '◇' && /^\s*$/u.test(source.slice(0, start)) && /\s/u.test(source[start + 1] ?? '');
    const mark = star
      ? context != null && context !== 'flavor' && !bullet
      : inline && match[2] != null && inlineMarks.has(content);
    if (!info && !mark && !unown) {
      continue;
    }
    if (start > cursor) {
      segments.push({ type: 'text', text: source.slice(cursor, start) });
    }
    if (unown) {
      segments.push({ type: 'unown', text: match[0] });
    } else if (info) {
      segments.push({ type: 'symbol', energy: info.name, token: info.token });
    } else {
      segments.push({ type: 'mark', mark: content });
    }
    cursor = start + match[0].length;
  }
  if (cursor < source.length) {
    segments.push({ type: 'text', text: source.slice(cursor) });
  }
  return segments;
}
