import { describe, expect, test } from 'bun:test';

import type { PokemonIdentityDecision } from '@tcg-cards/model/pokemon/projection';

import {
  emptyIdentityDecisionForm,
  formatPokemonSourceKey,
  identityDecisionContentSummary,
  identityDecisionDraftFromForm,
  identityDecisionFormFrom,
  identityDecisionKindHelp,
  identityDecisionKindLabel,
  identityDecisionKinds,
  identityDecisionStatusLabel,
  validateIdentityDecisionForm,
  type IdentityDecisionForm,
} from './pokemon-identity-decision';

/** Minimal persisted decision fixture for summary and form tests. */
function sampleDecision(overrides: Partial<PokemonIdentityDecision> = {}): PokemonIdentityDecision {
  return {
    id:         '11111111-1111-4111-8111-111111111111',
    kind:       'manual_label',
    sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
    value:      'A',
    targetKey:  null,
    enabled:    true,
    note:       null,
    createdAt:  '2026-12-18T00:00:00.000Z',
    updatedAt:  '2026-12-18T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pokémon identity decision page', () => {
  test('uses maintainer-facing labels for kinds, help and statuses', () => {
    expect(identityDecisionKinds.map(identityDecisionKindLabel)).toEqual([
      '区分标识',
      '可信英文名',
      '归属',
      '强制合并',
      '禁止合并',
    ]);
    expect(identityDecisionKindLabel('unknown_kind')).toBe('其他决定');
    expect(identityDecisionKindHelp('manual_label')).toContain('同名卡牌');
    expect(identityDecisionKindHelp('trusted_english_name')).toContain('英文名');
    expect(identityDecisionKindHelp('assignment')).toContain('归入');
    expect(identityDecisionKindHelp('force_merge')).toContain('合并');
    expect(identityDecisionKindHelp('forbid_merge')).toContain('禁止');
    expect(identityDecisionStatusLabel(true)).toBe('已启用');
    expect(identityDecisionStatusLabel(false)).toBe('已停用');
    expect(formatPokemonSourceKey({ setId: 'english/base-set', cardId: '007' }))
      .toBe('english/base-set / 007');
  });

  test('summarizes content and targets without exposing internal structures', () => {
    expect(identityDecisionContentSummary(sampleDecision())).toBe('A');
    expect(identityDecisionContentSummary(sampleDecision({
      kind:  'trusted_english_name',
      value: 'Pikachu',
    }))).toBe('Pikachu');
    expect(identityDecisionContentSummary(sampleDecision({
      kind:      'assignment',
      value:     null,
      targetKey: { setId: 'english/base-set', cardId: '007' },
    }))).toBe('归入 english/base-set / 007');
    expect(identityDecisionContentSummary(sampleDecision({
      kind:      'force_merge',
      value:     null,
      targetKey: { setId: 'english/base-set', cardId: '007' },
    }))).toBe('保留 english/base-set / 007');
    expect(identityDecisionContentSummary(sampleDecision({
      kind:      'force_merge',
      value:     null,
      targetKey: null,
    }))).toBe('自动沿用已有身份');
    expect(identityDecisionContentSummary(sampleDecision({
      kind:  'forbid_merge',
      value: null,
    }))).toBe('阻止合并');
  });

  test('validates forms and converts them to decision drafts', () => {
    const empty = emptyIdentityDecisionForm();
    expect(empty.kind).toBe('manual_label');
    expect(validateIdentityDecisionForm(empty)).toBe('来源卡的系列和卡号都需要填写。');

    const labelForm = {
      ...empty,
      sourceKeys: [{ setId: ' english/base-set ', cardId: ' 007 ' }],
      value:      ' A ',
      note:       ' 说明 ',
    };
    expect(validateIdentityDecisionForm(labelForm)).toBeNull();
    expect(identityDecisionDraftFromForm(labelForm)).toEqual({
      kind:       'manual_label',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'A',
      targetKey:  null,
      note:       '说明',
    });

    expect(validateIdentityDecisionForm({
      ...empty,
      kind:       'manual_label',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '007' },
        { setId: 'english/base-set', cardId: '007' },
      ],
      value: 'A',
    })).toBe('来源卡不能重复填写。');
    expect(validateIdentityDecisionForm({ ...empty, value: 'A' })).toBe('来源卡的系列和卡号都需要填写。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind: 'trusted_english_name',
    })).toBe('来源卡的系列和卡号都需要填写。');

    const assignment: IdentityDecisionForm = {
      ...empty,
      kind:         'assignment',
      sourceKeys:   [{ setId: 'english/base-set', cardId: '007' }],
      targetSetId:  'english/base-set',
      targetCardId: '008',
    };
    expect(validateIdentityDecisionForm(assignment)).toBeNull();
    expect(identityDecisionDraftFromForm(assignment)).toEqual({
      kind:       'assignment',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      null,
      targetKey:  { setId: 'english/base-set', cardId: '008' },
      note:       null,
    });
    expect(validateIdentityDecisionForm({ ...empty, kind: 'assignment' }))
      .toBe('来源卡的系列和卡号都需要填写。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind:        'assignment',
      sourceKeys:  [{ setId: 'english/base-set', cardId: '007' }],
      targetSetId: 'english/base-set',
    })).toBe('目标来源卡的系列和卡号都需要填写。');

    expect(validateIdentityDecisionForm({
      ...empty,
      kind:       'force_merge',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
    })).toBe('强制合并至少需要两张不同的来源卡。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind:         'force_merge',
      sourceKeys:   [{ setId: 'english/base-set', cardId: '007' }],
      targetSetId:  'english/base-set',
      targetCardId: '007',
    })).toBe('强制合并至少需要两张不同的来源卡。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind:        'assignment',
      sourceKeys:  [{ setId: 'english/base-set', cardId: '007' }],
      targetSetId: 'english/base-set',
    })).toBe('目标来源卡的系列和卡号都需要填写。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind:         'forbid_merge',
      sourceKeys:   [{ setId: 'english/base-set', cardId: '007' }],
      targetSetId:  'english/base-set',
      targetCardId: '008',
    })).toBe('禁止合并不需要填写目标来源卡。');
    expect(validateIdentityDecisionForm({
      ...empty,
      kind:       'forbid_merge',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
    })).toBe('禁止合并至少需要两张不同的来源卡。');
  });

  test('copies persisted decisions into the form for editing', () => {
    const decision = sampleDecision({
      kind:      'assignment',
      value:     null,
      targetKey: { setId: 'english/base-set', cardId: '008' },
      note:      '复核',
    });
    expect(identityDecisionFormFrom(decision)).toEqual({
      kind:         'assignment',
      sourceKeys:   [{ setId: 'english/base-set', cardId: '007' }],
      value:        '',
      targetSetId:  'english/base-set',
      targetCardId: '008',
      note:         '复核',
    });
  });
});
