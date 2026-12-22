import { describe, expect, test } from 'bun:test';

import type { PokemonAmbitDecision } from '@tcg-cards/model/pokemon/projection';

import {
  ambitDecisionDraftFromForm,
  ambitDecisionFormFrom,
  ambitDecisionStatusLabel,
  ambitDecisionTargetSummary,
  ambitDecisionValueColor,
  ambitDecisionValueLabel,
  ambitDecisionValues,
  emptyAmbitDecisionForm,
  validateAmbitDecisionForm,
  type AmbitDecisionForm,
} from './pokemon-ambit-decision';

/** Builds one persisted card ambit decision fixture for summary and form tests. */
function sampleDecision(overrides: Partial<PokemonAmbitDecision> = {}): PokemonAmbitDecision {
  return {
    id:         '11111111-1111-4111-8111-111111111111',
    cardId:     'squirtle--aaaa',
    sourceKeys: null,
    value:      'full',
    enabled:    true,
    note:       null,
    createdAt:  '2026-12-22T00:00:00.000Z',
    updatedAt:  '2026-12-22T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pokémon ambit decision page', () => {
  test('uses maintainer-facing labels for values, statuses and targets', () => {
    expect(ambitDecisionValues.map(ambitDecisionValueLabel)).toEqual(['常规', '全部']);
    expect(ambitDecisionValueLabel('additional')).toBe('其他范围');
    expect(ambitDecisionValueColor('primary')).toBe('neutral');
    expect(ambitDecisionValueColor('full')).toBe('primary');
    expect(ambitDecisionStatusLabel(true)).toBe('已启用');
    expect(ambitDecisionStatusLabel(false)).toBe('已停用');
    expect(ambitDecisionTargetSummary(sampleDecision())).toBe('卡牌 squirtle--aaaa');
    expect(ambitDecisionTargetSummary(sampleDecision({
      cardId:     null,
      sourceKeys: [
        { setId: 'english/base-set', cardId: '007' },
        { setId: 'english/base-set', cardId: '006' },
      ],
    }))).toBe('来源卡 english/base-set / 007、来源卡 english/base-set / 006');
  });

  test('validates card and source targets and converts forms to decision drafts', () => {
    const empty = emptyAmbitDecisionForm();
    expect(empty.targetMode).toBe('card');
    expect(empty.value).toBe('full');
    expect(validateAmbitDecisionForm(empty)).toBe('请填写卡牌标识。');

    const cardForm: AmbitDecisionForm = {
      ...empty,
      cardId: ' squirtle--aaaa ',
      value:  'full',
      note:   ' 奖品卡 ',
    };
    expect(validateAmbitDecisionForm(cardForm)).toBeNull();
    expect(ambitDecisionDraftFromForm(cardForm)).toEqual({
      cardId:     'squirtle--aaaa',
      sourceKeys: null,
      value:      'full',
      enabled:    true,
      note:       '奖品卡',
    });

    const sourceForm: AmbitDecisionForm = {
      ...empty,
      targetMode: 'source',
      sourceKeys: [{ setId: ' english/base-set ', cardId: ' 007 ' }],
      value:      'primary',
      note:       '',
    };
    expect(validateAmbitDecisionForm(sourceForm)).toBeNull();
    expect(ambitDecisionDraftFromForm(sourceForm)).toEqual({
      cardId:     null,
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'primary',
      enabled:    true,
      note:       null,
    });

    expect(validateAmbitDecisionForm({
      ...empty,
      targetMode: 'source',
      sourceKeys: [],
    })).toBe('请至少填写一张来源卡。');
    expect(validateAmbitDecisionForm({
      ...empty,
      targetMode: 'source',
      sourceKeys: [{ setId: 'english/base-set', cardId: '' }],
    })).toBe('来源卡的系列和卡号都需要填写。');
    expect(validateAmbitDecisionForm({
      ...empty,
      targetMode: 'source',
      sourceKeys: [
        { setId: 'english/base-set', cardId: '007' },
        { setId: 'english/base-set', cardId: '007' },
      ],
    })).toBe('来源卡不能重复填写。');
    expect(validateAmbitDecisionForm({
      ...empty,
      value: 'additional' as AmbitDecisionForm['value'],
    })).toBe('收录范围只能选择常规或全部。');
  });

  test('copies persisted card and source decisions into the form for editing', () => {
    expect(ambitDecisionFormFrom(sampleDecision({ note: '已复核' }))).toEqual({
      targetMode: 'card',
      cardId:     'squirtle--aaaa',
      sourceKeys: [{ setId: '', cardId: '' }],
      value:      'full',
      note:       '已复核',
    });
    expect(ambitDecisionFormFrom(sampleDecision({
      cardId:     null,
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'primary',
    }))).toEqual({
      targetMode: 'source',
      cardId:     '',
      sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
      value:      'primary',
      note:       '',
    });
  });
});
