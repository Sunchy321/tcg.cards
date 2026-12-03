import type { Condition } from '@tcg-cards/model/legality/condition';
import { types as hearthstoneTypes } from '@tcg-cards/model/hearthstone/schema/basic';
import type { Types as HearthstoneType } from '@tcg-cards/model/hearthstone/schema/basic';
import type { Config } from '@tcg-cards/model/legality/config';
import { classificationPoolRuleReferences } from '@tcg-cards/shared/legality/condition';

/** A named classification list available to a rule condition. */
export type ClassificationPoolOption = {
  id:   string;
  name: string;
};

const hearthstoneTypeLabels: Record<HearthstoneType, string> = {
  null:                     '未分类',
  game:                     '游戏',
  player:                   '玩家',
  hero:                     '英雄',
  minion:                   '随从',
  spell:                    '法术',
  enchantment:              '附魔',
  weapon:                   '武器',
  item:                     '物品',
  token:                    '衍生物',
  hero_power:               '英雄技能',
  blank:                    '空白',
  game_mode_button:         '模式入口',
  move_minion_hover_target: '随从移动目标',
  mercenary_ability:        '佣兵技能',
  buddy_meter:              '伙伴进度条',
  location:                 '地标',
  quest_reward:             '任务奖励',
  tavern_spell:             '酒馆法术',
  anomaly:                  '异变',
  trinket:                  '饰品',
  pet:                      '宠物',
};

/** Localized Hearthstone entity types shown in rule conditions. */
export const hearthstoneTypeOptions = hearthstoneTypes.options.map(value => ({
  value,
  label: hearthstoneTypeLabels[value],
}));

/** Resolves a stored list condition to a readable name without exposing its ID. */
export function poolMemberConditionLabel(
  condition: Extract<Condition, { kind: 'poolMember' }>,
  pools: readonly ClassificationPoolOption[],
): string {
  return pools.find(pool => pool.id === condition.poolId)?.name ?? '名单不存在';
}

/** Counts distinct saved or draft rules that refer to one list. */
export function classificationPoolRuleReferenceCount(poolId: string, ...configs: Config[]): number {
  const ruleIds = new Set<string>();
  for (const config of configs) {
    for (const ruleId of classificationPoolRuleReferences(config).get(poolId) ?? []) {
      ruleIds.add(ruleId);
    }
  }
  return ruleIds.size;
}
