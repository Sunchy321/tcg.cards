import type { PokemonProjectionHistoryTask } from '@tcg-cards/model/pokemon/projection';

/** Maps one projection warning type to maintainer-facing copy. */
export function pokemonProjectionWarningLabel(type: string): string {
  if (type === 'missing_source_card') return '来源卡牌缺失';
  if (type === 'missing_play') return '重印分组缺失';
  if (type === 'unread_play_member') return '重印成员待核查';
  if (type === 'missing_painting_member') return '插画同卡成员缺失';
  if (type === 'missing_counterpart_target') return '对应卡牌缺失';
  if (type === 'missing_piece_card') return '分体成员缺失';
  if (type === 'missing_moved_target') return '地址变更目标缺失';
  if (type === 'mixed_card_kind') return '卡牌类型不一致';
  if (type === 'unsupported_language') return '语言暂不支持';
  if (type === 'missing_set_type') return '系列类型缺失';
  if (type === 'missing_species_family') return '物种家族资料缺失';
  if (type === 'missing_species_category') return '物种分类资料缺失';
  if (type === 'missing_species_form') return '物种形态资料缺失';
  if (type === 'duplicate_species_form') return '物种形态重复';
  return '其他提示';
}

/** Maps one projection history status to maintainer-facing copy. */
export function pokemonProjectionStatusLabel(status: PokemonProjectionHistoryTask['status']): string {
  return status === 'completed' ? '已完成' : '失败';
}

/** Maps one projection history status to its badge color. */
export function pokemonProjectionStatusColor(status: PokemonProjectionHistoryTask['status']): 'success' | 'error' {
  return status === 'completed' ? 'success' : 'error';
}

/** Maps preview/formal mode to maintainer-facing copy. */
export function pokemonProjectionModeLabel(dryRun: boolean): string {
  return dryRun ? '仅预览' : '正式执行';
}

/** Maps preview/formal mode to its badge color. */
export function pokemonProjectionModeColor(dryRun: boolean): 'info' | 'primary' {
  return dryRun ? 'info' : 'primary';
}

/** Formats one row-change summary without exposing internal field names. */
export function pokemonProjectionChangeSummary(counts: { inserted: number, updated: number, deleted: number, unchanged: number }): string {
  return `新增 ${counts.inserted} · 更新 ${counts.updated} · 移除 ${counts.deleted} · 未变化 ${counts.unchanged}`;
}
