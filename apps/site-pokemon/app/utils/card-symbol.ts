import {
  findEnergySymbol,
  inlineMarks,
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
export type MarkContext = 'name' | 'inline' | 'badge';

/** Match localized suffixes without treating English words such as Calyrex as marked names. */
const nameSuffix = /(?<![a-zA-Z])(V-UNION|VMAX|VSTAR|V|EX|ex|GX|BREAK|LEGEND|LV\.X)$/u;

/** Split text for display without modifying stored names or printed wording. */
export function splitCardText(text: string, context?: MarkContext): CardTextSegment[] {
  const segments: CardTextSegment[] = [];
  if (context === 'name' || context === 'badge') {
    const match = context === 'name' ? nameSuffix.exec(text) : /^(ACE SPEC|TAG TEAM)$/.exec(text);
    if (!match) {
      return [{ type: 'text', text }];
    }
    const prefix = text.slice(0, match.index);
    const hideHyphen = prefix.endsWith('-') && (match[0] === 'EX' || match[0] === 'GX');
    const visible = hideHyphen ? prefix.slice(0, -1) : prefix;
    if (visible) {
      segments.push({ type: 'text', text: visible });
    }
    if (hideHyphen) {
      segments.push({ type: 'separator' });
    }
    segments.push({ type: 'mark', mark: match[0] });
    return segments;
  }

  const source = context === 'inline' ? normalizeCardWording(text) : text;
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
