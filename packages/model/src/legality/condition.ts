import { z } from 'zod';

import { regions, releaseField, releaseRegions } from '../yugioh/schema/release';
import type { Game } from './config';

/** The patch-derived trinket list available to Hearthstone rule authors. */
export const battlegroundsTrinketPool = {
  id:   '8f5181e4-2ea5-4347-a071-b87e80c5e2c8',
  name: '当前饰品池',
} as const;

/** A field exposed to rule authors with its value shape and fact scope. */
export type Field = {
  id:    string;
  label: string;
  scope: 'card' | 'print';
  type:  'text' | 'date' | 'list' | 'number' | 'boolean';
};

/** Display names for groups used in Magic's banlist. */
export const magicBanGroupLabels: Record<string, string> = {
  ante: '赌注牌', conspiracy: '诡局牌', offensive: '冒犯性牌', unfinity: '贴纸与游乐设施相关牌', legendary: '传奇牌',
};

/** Game-specific fact fields accepted by the shared condition language. */
export const fields: Record<Game, Field[]> = {
  magic: [
    { id: 'card.id', label: '卡牌', scope: 'card', type: 'text' },
    { id: 'card.category', label: '卡牌类别', scope: 'card', type: 'text' },
    { id: 'card.banGroup', label: '当前赛制禁牌类别', scope: 'card', type: 'text' },
    { id: 'card.typeMain', label: '主要类型', scope: 'card', type: 'list' },
    { id: 'card.typeSub', label: '副类型', scope: 'card', type: 'list' },
    { id: 'card.frontTypeMain', label: '正面主要类型', scope: 'card', type: 'list' },
    { id: 'card.frontTypeSub', label: '正面副类型', scope: 'card', type: 'list' },
    { id: 'card.maxCharacteristicManaValue', label: '各牌面及替代特征的最高法术力值', scope: 'card', type: 'number' },
    { id: 'print.set', label: '印张系列', scope: 'print', type: 'text' },
    { id: 'print.games', label: '支持的平台', scope: 'print', type: 'list' },
    { id: 'print.rarity', label: '印张稀有度', scope: 'print', type: 'text' },
    { id: 'print.releaseDate', label: '发行日期', scope: 'print', type: 'date' },
    { id: 'print.borderColor', label: '边框颜色', scope: 'print', type: 'text' },
    { id: 'print.securityStamp', label: '防伪标记', scope: 'print', type: 'text' },
    { id: 'print.printTags', label: '印张标签', scope: 'print', type: 'list' },
  ],
  hearthstone: [
    { id: 'card.id', label: '卡牌', scope: 'card', type: 'text' },
    { id: 'card.type', label: '卡牌类型', scope: 'card', type: 'text' },
    { id: 'card.collectible', label: '可收集', scope: 'card', type: 'boolean' },
    { id: 'card.inBobsTavern', label: '随从在酒馆牌池中', scope: 'card', type: 'boolean' },
    { id: 'card.battlegroundsTavernSpell', label: '酒馆法术在牌池中', scope: 'card', type: 'boolean' },
    { id: 'card.battlegroundsHeroDraftable', label: '英雄可供选择', scope: 'card', type: 'boolean' },
    { id: 'card.battlegroundsTrinketInPool', label: '饰品在当前牌池中', scope: 'card', type: 'boolean' },
    { id: 'card.battlegroundsDarkGift', label: '战棋黑暗之赐', scope: 'card', type: 'boolean' },
    { id: 'card.mercenaryCollectible', label: '佣兵可收集', scope: 'card', type: 'boolean' },
    { id: 'card.mercenarySkin', label: '佣兵皮肤', scope: 'card', type: 'boolean' },
    { id: 'card.mercenarySkillOrEquipment', label: '佣兵技能或装备', scope: 'card', type: 'boolean' },
    { id: 'card.battlegroundsSkin', label: '战棋英雄皮肤', scope: 'card', type: 'boolean' },
    { id: 'card.coinSkin', label: '幸运币皮肤', scope: 'card', type: 'boolean' },
    { id: 'card.set', label: '当前系列', scope: 'card', type: 'text' },
    { id: 'print.set', label: '版本系列', scope: 'print', type: 'text' },
    { id: 'print.rarity', label: '版本稀有度', scope: 'print', type: 'text' },
    { id: 'print.releaseDate', label: '发行日期', scope: 'print', type: 'date' },
  ],
  yugioh: [
    { id: 'card.id', label: '卡牌', scope: 'card', type: 'text' },
    { id: 'card.typeMain', label: '主类别', scope: 'card', type: 'list' },
    { id: 'card.typeSub', label: '附属类别', scope: 'card', type: 'list' },
    ...regions.map((region): Field => ({
      id:    releaseField(region),
      label: releaseRegions[region].label + '首发日期',
      scope: 'card',
      type:  'date',
    })),
    { id: 'card.skill', label: '技能卡', scope: 'card', type: 'boolean' },
  ],
};

/** A recursively nested condition over one card and its printings. */
export type Condition
  = | { kind: 'and', children: Condition[] }
    | { kind: 'or', children: Condition[] }
    | { kind: 'not', child: Condition }
    | { kind: 'anyPrint', child: Condition }
    | { kind: 'allPrint', child: Condition }
    | { kind: 'formatStatus', format: string, status: string }
    | { kind: 'poolMember', poolId: string }
    | { kind: 'mechanicEnabled', mechanic: string }
    | { kind: 'derivable' }
    | { kind: 'pennyList' }
    | { kind: 'compare', field: string, operator: 'eq' | 'ne' | 'in' | 'notIn' | 'contains' | 'notContains' | 'lt' | 'lte' | 'gt' | 'gte' | 'lteToday' | 'gtToday' | 'inFormatSets' | 'notInFormatSets', value: string | string[] };

/** Parses the persisted condition tree without accepting unknown node shapes. */
export const condition: z.ZodType<Condition> = z.lazy(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('and'), children: z.array(condition).min(1) }),
  z.strictObject({ kind: z.literal('or'), children: z.array(condition).min(1) }),
  z.strictObject({ kind: z.literal('not'), child: condition }),
  z.strictObject({ kind: z.literal('anyPrint'), child: condition }),
  z.strictObject({ kind: z.literal('allPrint'), child: condition }),
  z.strictObject({ kind: z.literal('formatStatus'), format: z.string().min(1), status: z.string().min(1) }),
  z.strictObject({ kind: z.literal('poolMember'), poolId: z.uuid() }),
  z.strictObject({ kind: z.literal('mechanicEnabled'), mechanic: z.string().min(1) }),
  z.strictObject({ kind: z.literal('derivable') }),
  z.strictObject({ kind: z.literal('pennyList') }),
  z.strictObject({ kind: z.literal('compare'), field: z.string(), operator: z.enum(['eq', 'ne', 'in', 'notIn', 'contains', 'notContains', 'lt', 'lte', 'gt', 'gte', 'lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets']), value: z.union([z.string(), z.array(z.string()).min(1)]) }),
]));

/** A card's registered facts and the print facts evaluated with it. */
export type Facts = {
  card:                   Record<string, string | string[] | number | boolean | null>;
  prints:                 Array<Record<string, string | string[] | number | boolean | null>>;
  todayByField?:          Readonly<Record<string, string>>;
  today?:                 string;
  formatSets?:            Record<string, string[] | null>;
  formatBanlist?:         Record<string, Record<string, string>>;
  formatBanGroups?:       Record<string, Record<string, string>>;
  formatCardExists?:      Record<string, boolean>;
  /** Equivalent playable versions present in the calculation's patch, including the requested version if present. */
  cardVariants?:          Facts[];
  formatStatuses?:        Record<string, string>;
  /** Active classification-list IDs containing this card. */
  classificationPoolIds?: ReadonlySet<string>;
  /** Battlegrounds mechanics currently enabled by effective announcements. */
  enabledMechanics?:      ReadonlySet<string>;
  /** The card can be produced by a valid relation in the current format. */
  derivable?:             boolean;
  pennyCardIds?:          ReadonlySet<string>;
};
