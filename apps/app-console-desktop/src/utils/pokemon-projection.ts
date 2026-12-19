import type {
  PokemonProjectionDriftType,
  PokemonProjectionHistoryTask,
} from '@tcg-cards/model/pokemon/projection';

/** Maps one standard-rule conflict field to maintainer-facing copy. */
export function pokemonProjectionConflictLabel(field: string): string {
  if (field === 'subtype') return '子类型';
  if (field === 'markers') return '特殊标记';
  if (field === 'stage') return '进化阶段';
  if (field === 'level') return '等级';
  if (field === 'hp') return 'HP';
  if (field === 'types') return '属性';
  if (field === 'abilities') return '特性';
  if (field === 'attacks') return '招式';
  if (field === 'weakness') return '弱点';
  if (field === 'resistance') return '抵抗力';
  if (field === 'retreat') return '撤退费用';
  return '其他规则';
}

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

/** Maps one identity drift type to maintainer-facing copy. */
export function pokemonProjectionDriftLabel(type: PokemonProjectionDriftType): string {
  switch (type) {
  case 'identity_input_changed': return '卡牌规则资料变化';
  case 'slug_changed': return '卡牌名称标识变化';
  case 'kind_changed': return '卡牌类型变化';
  case 'member_added': return '来源成员新增';
  case 'member_removed': return '来源成员移除';
  case 'members_merged': return '已有卡牌合并';
  case 'members_split': return '已有卡牌拆分';
  case 'manual_decision_invalid': return '人工身份决定无法应用';
  case 'allocation_order_changed': return '首次分配顺序变化';
  case 'short_code_collision_changed': return '标识碰撞顺序变化';
  case 'missing_required_data': return '必要资料缺失';
  }
}

/** Formats one row-change summary without exposing internal field names. */
export function pokemonProjectionChangeSummary(counts: { inserted: number, updated: number, deleted: number, unchanged: number }): string {
  return `新增 ${counts.inserted} · 更新 ${counts.updated} · 移除 ${counts.deleted} · 未变化 ${counts.unchanged}`;
}
