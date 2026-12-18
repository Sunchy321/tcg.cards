import type {
  PokemonIdentityDecision,
  PokemonIdentityDecisionDraft,
  PokemonIdentityDecisionKind,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';

/** Ordered decision kinds shown in the desktop editor. */
export const identityDecisionKinds: PokemonIdentityDecisionKind[] = [
  'manual_label',
  'trusted_english_name',
  'assignment',
  'force_merge',
  'forbid_merge',
];

/** Editable form state for one manual identity decision. */
export interface IdentityDecisionForm {
  kind:         PokemonIdentityDecisionKind;
  sourceKeys:   Array<{ setId: string, cardId: string }>;
  value:        string;
  targetSetId:  string;
  targetCardId: string;
  note:         string;
}

/** Maps one manual identity decision kind to maintainer-facing copy. */
export function identityDecisionKindLabel(kind: string): string {
  switch (kind) {
  case 'manual_label': return '区分标识';
  case 'trusted_english_name': return '可信英文名';
  case 'assignment': return '归属';
  case 'force_merge': return '强制合并';
  case 'forbid_merge': return '禁止合并';
  default: return '其他决定';
  }
}

/** Describes one manual identity decision kind in maintainer-facing copy. */
export function identityDecisionKindHelp(kind: string): string {
  switch (kind) {
  case 'manual_label': return '为需要区分的同名卡牌填写简短标识，例如未知图腾的 A 或 G。';
  case 'trusted_english_name': return '卡牌缺少可信英文名称时，填写采用的英文名。';
  case 'assignment': return '把来源卡归入目标来源卡所在的卡牌。';
  case 'force_merge': return '将多张来源卡合并为同一张卡牌，可指定保留哪个已有身份。';
  case 'forbid_merge': return '禁止列出的来源卡被合并到同一张卡牌。';
  default: return '';
  }
}

/** Displays whether one decision currently takes effect during projection. */
export function identityDecisionStatusLabel(enabled: boolean): string {
  return enabled ? '已启用' : '已停用';
}

/** Formats one source card key for maintainer-facing summaries. */
export function formatPokemonSourceKey(key: PokemonSourceKey): string {
  return `${key.setId} / ${key.cardId}`;
}

/** Summarizes the value or target column of one decision row. */
export function identityDecisionContentSummary(decision: PokemonIdentityDecision): string {
  if (decision.kind === 'manual_label' || decision.kind === 'trusted_english_name') {
    return decision.value ?? '未填写';
  }
  if (decision.kind === 'forbid_merge') {
    return '阻止合并';
  }
  if (!decision.targetKey) {
    return decision.kind === 'force_merge' ? '自动沿用已有身份' : '未指定';
  }
  const target = formatPokemonSourceKey(decision.targetKey);
  return decision.kind === 'force_merge' ? `保留 ${target}` : `归入 ${target}`;
}

/** Creates a blank form for adding a manual identity decision. */
export function emptyIdentityDecisionForm(): IdentityDecisionForm {
  return {
    kind:         'manual_label',
    sourceKeys:   [{ setId: '', cardId: '' }],
    value:        '',
    targetSetId:  '',
    targetCardId: '',
    note:         '',
  };
}

/** Copies one persisted decision into ordinary editing controls. */
export function identityDecisionFormFrom(decision: PokemonIdentityDecision): IdentityDecisionForm {
  return {
    kind:         decision.kind,
    sourceKeys:   decision.sourceKeys.map(key => ({ setId: key.setId, cardId: key.cardId })),
    value:        decision.value ?? '',
    targetSetId:  decision.targetKey?.setId ?? '',
    targetCardId: decision.targetKey?.cardId ?? '',
    note:         decision.note ?? '',
  };
}

/** Validates one decision form before submitting it to the desktop service. */
export function validateIdentityDecisionForm(form: IdentityDecisionForm): string | null {
  if (form.sourceKeys.length === 0) {
    return '请至少填写一张来源卡。';
  }
  const seen = new Set<string>();
  for (const source of form.sourceKeys) {
    const setId = source.setId.trim();
    const cardId = source.cardId.trim();
    if (!setId || !cardId) {
      return '来源卡的系列和卡号都需要填写。';
    }
    const identifier = `${setId}\u0000${cardId}`;
    if (seen.has(identifier)) {
      return '来源卡不能重复填写。';
    }
    seen.add(identifier);
  }

  const targetSetId = form.targetSetId.trim();
  const targetCardId = form.targetCardId.trim();
  const hasAnyTarget = Boolean(targetSetId || targetCardId);
  const hasPartialTarget = Boolean(targetSetId) !== Boolean(targetCardId);
  const hasTarget = Boolean(targetSetId && targetCardId);

  if (form.kind === 'manual_label' || form.kind === 'trusted_english_name') {
    if (hasAnyTarget) {
      return '该决定类型不需要填写目标来源卡。';
    }
    if (!form.value.trim()) {
      return form.kind === 'manual_label' ? '请填写区分标识。' : '请填写可信英文名。';
    }
    return null;
  }

  if (form.kind === 'forbid_merge') {
    if (hasAnyTarget) {
      return '禁止合并不需要填写目标来源卡。';
    }
    if (form.sourceKeys.length < 2) {
      return '禁止合并至少需要两张不同的来源卡。';
    }
    return null;
  }

  if (hasPartialTarget) {
    return '目标来源卡的系列和卡号都需要填写。';
  }

  if (form.kind === 'assignment') {
    if (!hasTarget) {
      return '归属决定需要填写目标来源卡。';
    }
    return null;
  }

  const distinct = new Set(seen);
  if (hasTarget) {
    distinct.add(`${targetSetId}\u0000${targetCardId}`);
  }
  if (distinct.size < 2) {
    return '强制合并至少需要两张不同的来源卡。';
  }
  return null;
}

/** Converts one validated form into the shared decision draft contract. */
export function identityDecisionDraftFromForm(form: IdentityDecisionForm): PokemonIdentityDecisionDraft {
  const targetSetId = form.targetSetId.trim();
  const targetCardId = form.targetCardId.trim();
  const targetKey = targetSetId && targetCardId
    ? { setId: targetSetId, cardId: targetCardId }
    : null;
  const value = form.kind === 'manual_label' || form.kind === 'trusted_english_name'
    ? form.value.trim()
    : null;
  const note = form.note.trim();
  return {
    kind:       form.kind,
    sourceKeys: form.sourceKeys.map(source => ({ setId: source.setId.trim(), cardId: source.cardId.trim() })),
    value,
    targetKey,
    note:       note ? note : null,
  };
}
