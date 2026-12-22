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

/** Marks with dedicated inline artwork. Keep display-only marks as ordinary prose. */
export const inlineMarks = new Set(['EX', 'ex', 'GX', 'TAG TEAM', 'V', 'VMAX', 'VSTAR', 'V-UNION']);

const displayOnlyMarks = new Set(['BREAK', 'LEGEND', 'LV.X', 'ACE SPEC']);

/** Preserve ambiguous letters in ordinary words and move names such as V-create. */
function markPlainWording(text: string): string {
  return text
    .replace(/(?<![a-zA-Z])(V-UNION|VMAX|VSTAR|TAG TEAM)(?![a-zA-Z])/gu, '{$1}')
    .replace(/(?<=Pokémon[ -]|宝可梦|寶可夢|ポケモン|포켓몬 |GX・|[a-zA-Z]-)(EX|GX)(?![a-zA-Z])/gu, '{$1}')
    .replace(/(?<=Pokémon[ -]|宝可梦|寶可夢|ポケモン|포켓몬 )(V|ex)(?![a-zA-Z-])/gu, '{$1}')
    .replace(/^(V|EX|ex|GX)(?= rule|规则|規則)/u, '{$1}')
    .replace(/(?<![a-zA-Z])GX(?= attack)/gu, '{GX}')
    .replace(/(?<=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])(GX|EX|ex|V)(?=$|[」』、。])/gu, '{$1}');
}

/** Normalize display text once while protecting existing tokens and unknown source markup. */
export function normalizeCardWording(text: string, unknown?: (token: string) => void): string {
  return text.replace(/\{([^{}]+)\}|\[([^[\]]+)\]|【([^【】]+)】|[^{}【[\]]+/gu,
    (raw, brace?: string, square?: string, corner?: string) => {
      const value = brace ?? square ?? corner;
      if (value == null) {
        return markPlainWording(raw);
      }

      const energy = findEnergySymbol(value);
      if (energy) {
        return energy.token;
      }
      if (inlineMarks.has(value)) {
        return `{${value}}`;
      }
      if (displayOnlyMarks.has(value)) {
        return value;
      }
      if (brace) {
        unknown?.(raw);
      }
      return raw;
    });
}
