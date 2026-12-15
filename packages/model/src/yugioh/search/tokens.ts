/** Stable tokens for Yu-Gi-Oh! card main categories. */
export const cardTypeMainTokens = ['monster', 'spell', 'trap'] as const;

/** Stable tokens for Yu-Gi-Oh! card subcategories and abilities. */
export const cardTypeSubTokens = [
  'special-summon',
  'normal',
  'effect',
  'ritual',
  'fusion',
  'synchro',
  'xyz',
  'pendulum',
  'link',
  'tuner',
  'flip',
  'spirit',
  'union',
  'gemini',
  'token',
  'continuous',
  'equip',
  'field',
  'quick-play',
  'counter',
] as const;

export type CardTypeMain = (typeof cardTypeMainTokens)[number];
export type CardTypeSub = (typeof cardTypeSubTokens)[number];

/** All card category tokens accepted by the type search command. */
export const cardTypeTokens = [...cardTypeMainTokens, ...cardTypeSubTokens] as const;

/** Checks whether one value is a card category token. */
export function isCardTypeToken(value: string): value is CardTypeMain | CardTypeSub {
  return (cardTypeTokens as readonly string[]).includes(value);
}

/** Attribute tokens and their YGOPro bit masks. */
export const yugiohAttributeMasks = {
  earth:  1,
  water:  2,
  fire:   4,
  wind:   8,
  light:  16,
  dark:   32,
  divine: 64,
} as const;

export type YugiohAttributeToken = keyof typeof yugiohAttributeMasks;

/** Race tokens and their YGOPro bit masks. */
export const yugiohRaceMasks = {
  'warrior':       1,
  'spellcaster':   2,
  'fairy':         4,
  'fiend':         8,
  'zombie':        16,
  'machine':       32,
  'aqua':          64,
  'pyro':          128,
  'rock':          256,
  'winged-beast':  512,
  'plant':         1024,
  'insect':        2048,
  'thunder':       4096,
  'dragon':        8192,
  'beast':         16384,
  'beast-warrior': 32768,
  'dinosaur':      65536,
  'fish':          131072,
  'sea-serpent':   262144,
  'reptile':       524288,
  'psychic':       1048576,
  'divine-beast':  2097152,
  'creator-god':   4194304,
  'wyrm':          8388608,
  'cyberse':       16777216,
  'illusion':      33554432,
} as const;

export type YugiohRaceToken = keyof typeof yugiohRaceMasks;

/** Konami keypad digits for Link Arrows and their YGOPro bit masks. */
export const yugiohLinkArrowMasks = {
  1: 0x001,
  2: 0x002,
  3: 0x004,
  4: 0x008,
  6: 0x020,
  7: 0x040,
  8: 0x080,
  9: 0x100,
} as const;

export type YugiohLinkArrowDigit = keyof typeof yugiohLinkArrowMasks;

/** Mask containing every YGOPro Link Arrow bit. */
export const yugiohLinkArrowMask = 0x1EF;

/** Parses one Konami keypad digit set into unique digits and its YGOPro mask. */
export function parseYugiohLinkArrowValue(value: string): {
  digits: YugiohLinkArrowDigit[];
  mask:   number;
} | null {
  if (value.length === 0 || !/^[1-9]+$/.test(value)) {
    return null;
  }

  const seen = new Set<string>();
  const digits: YugiohLinkArrowDigit[] = [];
  let mask = 0;

  for (const char of value) {
    const digit = Number(char) as YugiohLinkArrowDigit;
    if (!Object.hasOwn(yugiohLinkArrowMasks, digit) || seen.has(char)) {
      return null;
    }

    seen.add(char);
    digits.push(digit);
    mask |= yugiohLinkArrowMasks[digit];
  }

  return { digits, mask };
}
