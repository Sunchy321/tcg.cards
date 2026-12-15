import type { Ambit } from '@tcg-cards/model/ambit';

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

/** Chinese display names for Yu-Gi-Oh! card main categories. */
export const cardTypeMainLabels: Record<CardTypeMain, string> = {
  monster: '怪兽',
  spell:   '魔法',
  trap:    '陷阱',
};

/** Chinese display names for Yu-Gi-Oh! card subcategories and abilities. */
export const cardTypeSubLabels: Record<CardTypeSub, string> = {
  'special-summon': '特殊召唤',
  'normal':         '通常',
  'effect':         '效果',
  'ritual':         '仪式',
  'fusion':         '融合',
  'synchro':        '同调',
  'xyz':            '超量',
  'pendulum':       '灵摆',
  'link':           '连接',
  'tuner':          '调整',
  'flip':           '反转',
  'spirit':         '灵魂',
  'union':          '联合',
  'gemini':         '二重',
  'token':          '衍生物',
  'continuous':     '永续',
  'equip':          '装备',
  'field':          '场地',
  'quick-play':     '速攻',
  'counter':        '反击',
};

/** One selector option whose value is the stored category token. */
export type CardTypeOption = { value: string, label: string };

/** Selector options that keep stable token values while showing Chinese labels. */
export const cardTypeMainOptions: CardTypeOption[] = cardTypeMainTokens.map(value => ({
  value,
  label: cardTypeMainLabels[value],
}));

/** Selector options that keep stable token values while showing Chinese labels. */
export const cardTypeSubOptions: CardTypeOption[] = cardTypeSubTokens.map(value => ({
  value,
  label: cardTypeSubLabels[value],
}));

// YGOPRO card type bits from ygopro-core's card type constants.
const mainTypeBits: Record<CardTypeMain, number> = {
  monster: 0x1,
  spell:   0x2,
  trap:    0x4,
};

const subTypeBits: Partial<Record<CardTypeSub, number>> = {
  'normal':         0x10,
  'effect':         0x20,
  'fusion':         0x40,
  'ritual':         0x80,
  'spirit':         0x200,
  'union':          0x400,
  'gemini':         0x800,
  'tuner':          0x1000,
  'synchro':        0x2000,
  'token':          0x4000,
  'quick-play':     0x10000,
  'continuous':     0x20000,
  'equip':          0x40000,
  'field':          0x80000,
  'counter':        0x100000,
  'flip':           0x200000,
  'xyz':            0x800000,
  'pendulum':       0x1000000,
  'special-summon': 0x2000000,
  'link':           0x4000000,
};

const spellTrapSubtypeMask = subTypeBits.ritual!
  | subTypeBits.continuous!
  | subTypeBits.equip!
  | subTypeBits.field!
  | subTypeBits['quick-play']!
  | subTypeBits.counter!;

/** Derives stable main and subcategory tokens from one YGOPRO card type bitmask. */
export function deriveYugiohCardTypes(type: number | null | undefined): {
  typeMain: CardTypeMain[];
  typeSub:  CardTypeSub[];
} {
  if (type == null || !Number.isFinite(type)) {
    return { typeMain: [], typeSub: [] };
  }

  const typeMain = cardTypeMainTokens.filter(token => (type & mainTypeBits[token]) !== 0);
  const normalSpellOrTrap = (typeMain.includes('spell') || typeMain.includes('trap'))
    && (type & spellTrapSubtypeMask) === 0;
  const typeSub = cardTypeSubTokens.filter(token => {
    if (token === 'normal') {
      return (type & subTypeBits.normal!) !== 0 || normalSpellOrTrap;
    }
    return (type & subTypeBits[token]!) !== 0;
  });

  return { typeMain, typeSub };
}

// YGOPRO / BabelCDB mark Skill Card records with this availability flag.
const skillCardBit = 0x40;

/** Identifies a card row that comes from the skill card table. */
export function isYugiohSkillCard(ot: number | null | undefined): boolean {
  return typeof ot === 'number' && Number.isFinite(ot) && (ot & skillCardBit) !== 0;
}

/** Derives the search ambit of a Yu-Gi-Oh! card from its categories and availability flags. */
export function deriveYugiohAmbit(card: {
  ot?:       number | null;
  typeMain?: readonly CardTypeMain[] | null;
  typeSub?:  readonly CardTypeSub[] | null;
}): Ambit {
  const typeMain = card.typeMain ?? [];
  const typeSub = card.typeSub ?? [];

  if (typeSub.includes('token') || isYugiohSkillCard(card.ot)) {
    return 'additional';
  }

  return typeMain.length > 0 ? 'primary' : 'full';
}

/** Resolves a stored category token to its product label for rule summaries. */
export function cardTypeLabel(field: string, value: string): string {
  if (field === 'card.typeMain') {
    return cardTypeMainLabels[value as CardTypeMain] ?? value;
  }
  if (field === 'card.typeSub') {
    return cardTypeSubLabels[value as CardTypeSub] ?? value;
  }
  return value;
}
