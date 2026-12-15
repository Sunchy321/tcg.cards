import { deriveYugiohCardTypes, type CardTypeSub } from './card-type';

/** Locales supported by Yu-Gi-Oh! card localizations. */
export type YugiohTypelineLocale = 'zhs' | 'ja' | 'en';

type LocaleLabels = Record<YugiohTypelineLocale, string>;

const mainTypeLabels: Record<'monster' | 'spell' | 'trap', LocaleLabels> = {
  monster: { zhs: '怪兽', ja: 'モンスター', en: 'Monster' },
  spell:   { zhs: '魔法卡', ja: '魔法カード', en: 'Spell Card' },
  trap:    { zhs: '陷阱卡', ja: '罠カード', en: 'Trap Card' },
};

const raceLabels: ReadonlyArray<readonly [number, LocaleLabels]> = [
  [1, { zhs: '战士族', ja: '戦士族', en: 'Warrior' }],
  [2, { zhs: '魔法师族', ja: '魔法使い族', en: 'Spellcaster' }],
  [4, { zhs: '天使族', ja: '天使族', en: 'Fairy' }],
  [8, { zhs: '恶魔族', ja: '悪魔族', en: 'Fiend' }],
  [16, { zhs: '不死族', ja: 'アンデット族', en: 'Zombie' }],
  [32, { zhs: '机械族', ja: '機械族', en: 'Machine' }],
  [64, { zhs: '水族', ja: '水族', en: 'Aqua' }],
  [128, { zhs: '炎族', ja: '炎族', en: 'Pyro' }],
  [256, { zhs: '岩石族', ja: '岩石族', en: 'Rock' }],
  [512, { zhs: '鸟兽族', ja: '鳥獣族', en: 'Winged Beast' }],
  [1024, { zhs: '植物族', ja: '植物族', en: 'Plant' }],
  [2048, { zhs: '昆虫族', ja: '昆虫族', en: 'Insect' }],
  [4096, { zhs: '雷族', ja: '雷族', en: 'Thunder' }],
  [8192, { zhs: '龙族', ja: 'ドラゴン族', en: 'Dragon' }],
  [16384, { zhs: '兽族', ja: '獣族', en: 'Beast' }],
  [32768, { zhs: '兽战士族', ja: '獣戦士族', en: 'Beast-Warrior' }],
  [65536, { zhs: '恐龙族', ja: '恐竜族', en: 'Dinosaur' }],
  [131072, { zhs: '鱼族', ja: '魚族', en: 'Fish' }],
  [262144, { zhs: '海龙族', ja: '海竜族', en: 'Sea Serpent' }],
  [524288, { zhs: '爬虫类族', ja: '爬虫類族', en: 'Reptile' }],
  [1048576, { zhs: '念动力族', ja: 'サイキック族', en: 'Psychic' }],
  [2097152, { zhs: '幻神兽族', ja: '幻神獣族', en: 'Divine-Beast' }],
  [4194304, { zhs: '创造神族', ja: '創造神族', en: 'Creator God' }],
  [8388608, { zhs: '幻龙族', ja: '幻竜族', en: 'Wyrm' }],
  [16777216, { zhs: '电子界族', ja: 'サイバース族', en: 'Cyberse' }],
  [33554432, { zhs: '幻想魔族', ja: '幻想魔族', en: 'Illusion' }],
];

const subTypeLabels: Record<CardTypeSub, LocaleLabels> = {
  'special-summon': { zhs: '特殊召唤', ja: '特殊召喚', en: 'Special Summon' },
  'normal':         { zhs: '通常', ja: '通常', en: 'Normal' },
  'effect':         { zhs: '效果', ja: '効果', en: 'Effect' },
  'ritual':         { zhs: '仪式', ja: '儀式', en: 'Ritual' },
  'fusion':         { zhs: '融合', ja: '融合', en: 'Fusion' },
  'synchro':        { zhs: '同步', ja: 'シンクロ', en: 'Synchro' },
  'xyz':            { zhs: '超量', ja: 'エクシーズ', en: 'Xyz' },
  'pendulum':       { zhs: '灵摆', ja: 'ペンデュラム', en: 'Pendulum' },
  'link':           { zhs: '连接', ja: 'リンク', en: 'Link' },
  'tuner':          { zhs: '协调', ja: 'チューナー', en: 'Tuner' },
  'flip':           { zhs: '反转', ja: 'リバース', en: 'Flip' },
  'spirit':         { zhs: '灵魂', ja: 'スピリット', en: 'Spirit' },
  'union':          { zhs: '联合', ja: 'ユニオン', en: 'Union' },
  'gemini':         { zhs: '二重', ja: 'デュアル', en: 'Gemini' },
  'token':          { zhs: '衍生物', ja: 'トークン', en: 'Token' },
  'continuous':     { zhs: '永续', ja: '永続', en: 'Continuous' },
  'equip':          { zhs: '装备', ja: '装備', en: 'Equip' },
  'field':          { zhs: '场地', ja: 'フィールド', en: 'Field' },
  'quick-play':     { zhs: '速攻', ja: '速攻', en: 'Quick-Play' },
  'counter':        { zhs: '反击', ja: 'カウンター', en: 'Counter' },
};

const typelineSubOrder: readonly CardTypeSub[] = [
  'special-summon',
  'ritual',
  'fusion',
  'synchro',
  'xyz',
  'link',
  'pendulum',
  'flip',
  'spirit',
  'union',
  'gemini',
  'tuner',
  'token',
  'effect',
  'normal',
];

/** Builds one card's localized type line from its YGOPRO type and race bitmasks. */
export function formatYugiohTypeline(
  card: { type: number | null | undefined, race: number | null | undefined },
  locale: YugiohTypelineLocale,
): string | null {
  const { typeMain, typeSub } = deriveYugiohCardTypes(card.type);
  if (typeMain.length === 0) {
    return null;
  }

  if (typeMain.includes('monster')) {
    const parts = [
      ...raceLabels
        .filter(([mask]) => ((card.race ?? 0) & mask) !== 0)
        .map(([, labels]) => labels[locale]),
      ...typelineSubOrder
        .filter(token => typeSub.includes(token))
        .map(token => subTypeLabels[token][locale]),
    ];
    if (parts.length === 0) {
      parts.push(mainTypeLabels.monster[locale]);
    }
    return parts.join('／');
  }

  const labels = typeMain
    .filter((token): token is 'spell' | 'trap' => token === 'spell' || token === 'trap')
    .map(token => mainTypeLabels[token][locale]);
  return labels.length > 0 ? labels.join('／') : null;
}
