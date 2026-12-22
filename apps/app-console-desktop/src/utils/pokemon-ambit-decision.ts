import type {
  PokemonAmbitDecision,
  PokemonAmbitDecisionDraft,
  PokemonAmbitDecisionValue,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';

import { formatPokemonSourceKey } from './pokemon-identity-decision';

/** Target selection mode shown in the ambit decision editor. */
export type AmbitDecisionTargetMode = 'card' | 'source';

/** Editable form state for one card ambit decision. */
export interface AmbitDecisionForm {
  targetMode: AmbitDecisionTargetMode;
  cardId:     string;
  sourceKeys: Array<{ setId: string, cardId: string }>;
  value:      PokemonAmbitDecisionValue;
  note:       string;
}

/** Ordered ambit values a maintainer can set in the editor. */
export const ambitDecisionValues: PokemonAmbitDecisionValue[] = ['primary', 'full'];

/** Maps one card ambit value to maintainer-facing copy. */
export function ambitDecisionValueLabel(value: string): string {
  switch (value) {
  case 'primary': return '常规';
  case 'full': return '全部';
  default: return '其他范围';
  }
}

/** Maps one card ambit value to its badge color. */
export function ambitDecisionValueColor(value: PokemonAmbitDecisionValue): 'neutral' | 'primary' {
  return value === 'full' ? 'primary' : 'neutral';
}

/** Displays whether one decision currently takes effect during projection. */
export function ambitDecisionStatusLabel(enabled: boolean): string {
  return enabled ? '已启用' : '已停用';
}

/** Summarizes one decision target in maintainer-facing copy. */
export function ambitDecisionTargetSummary(decision: PokemonAmbitDecision): string {
  if (decision.cardId != null) {
    return `卡牌 ${decision.cardId}`;
  }
  const sourceKeys = decision.sourceKeys ?? [];
  return sourceKeys.map(key => `来源卡 ${formatPokemonSourceKey(key)}`).join('、');
}

/** Creates a blank form for adding one card ambit decision. */
export function emptyAmbitDecisionForm(): AmbitDecisionForm {
  return {
    targetMode: 'card',
    cardId:     '',
    sourceKeys: [{ setId: '', cardId: '' }],
    value:      'full',
    note:       '',
  };
}

/** Copies one persisted decision into ordinary editing controls. */
export function ambitDecisionFormFrom(decision: PokemonAmbitDecision): AmbitDecisionForm {
  const sourceKeys = decision.sourceKeys == null || decision.sourceKeys.length === 0
    ? [{ setId: '', cardId: '' }]
    : decision.sourceKeys.map(key => ({ setId: key.setId, cardId: key.cardId }));
  return {
    targetMode: decision.cardId != null ? 'card' : 'source',
    cardId:     decision.cardId ?? '',
    sourceKeys,
    value:      decision.value,
    note:       decision.note ?? '',
  };
}

/** Validates one decision form before submitting it to the desktop service. */
export function validateAmbitDecisionForm(form: AmbitDecisionForm): string | null {
  if (form.value !== 'primary' && form.value !== 'full') {
    return '收录范围只能选择常规或全部。';
  }

  if (form.targetMode === 'card') {
    if (!form.cardId.trim()) {
      return '请填写卡牌标识。';
    }
    return null;
  }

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
  return null;
}

/** Converts one validated form into the shared decision draft contract. */
export function ambitDecisionDraftFromForm(form: AmbitDecisionForm): PokemonAmbitDecisionDraft {
  const cardId = form.cardId.trim();
  const sourceKeys: PokemonSourceKey[] = form.sourceKeys.map(source => ({
    setId:  source.setId.trim(),
    cardId: source.cardId.trim(),
  }));
  const note = form.note.trim();
  return {
    cardId:     form.targetMode === 'card' ? cardId : null,
    sourceKeys: form.targetMode === 'source' ? sourceKeys : null,
    value:      form.value,
    enabled:    true,
    note:       note === '' ? null : note,
  };
}
