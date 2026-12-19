import { describe, expect, test } from 'bun:test';

import {
  pokemonProjectionChangeSummary,
  pokemonProjectionConflictLabel,
  pokemonProjectionDriftLabel,
  pokemonProjectionModeLabel,
  pokemonProjectionStatusLabel,
  pokemonProjectionWarningLabel,
} from './pokemon-projection';

describe('Pokémon projection page copy', () => {
  test('maps statuses, modes and warnings to business labels', () => {
    expect(pokemonProjectionStatusLabel('completed')).toBe('已完成');
    expect(pokemonProjectionStatusLabel('failed')).toBe('失败');
    expect(pokemonProjectionModeLabel(true)).toBe('仅预览');
    expect(pokemonProjectionModeLabel(false)).toBe('正式执行');
    expect(pokemonProjectionWarningLabel('missing_source_card')).toBe('来源卡牌缺失');
    expect(pokemonProjectionWarningLabel('unread_play_member')).toBe('重印成员待核查');
    expect(pokemonProjectionWarningLabel('missing_painting_member')).toBe('插画同卡成员缺失');
    expect(pokemonProjectionWarningLabel('missing_counterpart_target')).toBe('对应卡牌缺失');
    expect(pokemonProjectionWarningLabel('missing_piece_card')).toBe('分体成员缺失');
    expect(pokemonProjectionWarningLabel('missing_moved_target')).toBe('地址变更目标缺失');
    expect(pokemonProjectionWarningLabel('mixed_card_kind')).toBe('卡牌类型不一致');
    expect(pokemonProjectionWarningLabel('missing_set_type')).toBe('系列类型缺失');
    expect(pokemonProjectionWarningLabel('missing_species_family')).toBe('物种家族资料缺失');
    expect(pokemonProjectionWarningLabel('missing_species_category')).toBe('物种分类资料缺失');
    expect(pokemonProjectionWarningLabel('missing_species_form')).toBe('物种形态资料缺失');
    expect(pokemonProjectionWarningLabel('duplicate_species_form')).toBe('物种形态重复');
    expect(pokemonProjectionWarningLabel('unknown_code')).toBe('其他提示');
    expect(pokemonProjectionConflictLabel('hp')).toBe('HP');
    expect(pokemonProjectionConflictLabel('attacks')).toBe('招式');
    expect(pokemonProjectionConflictLabel('retreat')).toBe('撤退费用');
    expect(pokemonProjectionConflictLabel('unknown_field')).toBe('其他规则');
    expect(pokemonProjectionChangeSummary({ inserted: 1, updated: 2, deleted: 3, unchanged: 4 }))
      .toBe('新增 1 · 更新 2 · 移除 3 · 未变化 4');
    expect(pokemonProjectionDriftLabel('identity_input_changed')).toBe('卡牌规则资料变化');
    expect(pokemonProjectionDriftLabel('member_added')).toBe('来源成员新增');
    expect(pokemonProjectionDriftLabel('short_code_collision_changed')).toBe('标识碰撞顺序变化');
  });
});
