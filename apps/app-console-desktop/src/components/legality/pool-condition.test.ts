/// <reference types="bun-types/test" />

import { expect, test } from 'bun:test';

import type { Condition } from '@tcg-cards/model/legality/condition';
import type { Config } from '@tcg-cards/model/legality/config';

import { classificationPoolRuleReferenceCount, hearthstoneTypeOptions, poolMemberConditionLabel } from './pool-condition';

const condition: Extract<Condition, { kind: 'poolMember' }> = {
  kind:   'poolMember',
  poolId: '00000000-0000-4000-8000-000000000010',
};

test('shows a classification-list name instead of its ID', () => {
  expect(poolMemberConditionLabel(condition, [{ id: condition.poolId, name: '战棋英雄' }])).toBe('战棋英雄');
});

test('uses a generic label when a referenced classification list is missing', () => {
  expect(poolMemberConditionLabel(condition, [])).toBe('名单不存在');
});

test('counts persisted and draft references once per distinct rule', () => {
  const poolRule = (id: string, slug: string): Config['rules'][number] => ({
    id,
    slug,
    formats: ['battlegrounds'],
    cardIds: [],
    status:  'legal',
    payload: { condition },
  });
  const saved: Config = {
    formats:      ['battlegrounds'],
    overallRules: [],
    rules:        [poolRule('rule-a', 'saved-rule')],
  };
  const draft: Config = {
    ...saved,
    rules: [
      poolRule('rule-a', 'draft-rule'),
      poolRule('rule-b', 'second-rule'),
    ],
  };

  expect(classificationPoolRuleReferenceCount(condition.poolId, saved, draft)).toBe(2);
});

test('shows localized labels for every Hearthstone entity type', () => {
  expect(hearthstoneTypeOptions.find(option => option.value === 'hero')?.label).toBe('英雄');
  expect(hearthstoneTypeOptions.find(option => option.value === 'tavern_spell')?.label).toBe('酒馆法术');
  expect(hearthstoneTypeOptions.every(option => option.label.length > 0 && option.label !== option.value)).toBe(true);
});
