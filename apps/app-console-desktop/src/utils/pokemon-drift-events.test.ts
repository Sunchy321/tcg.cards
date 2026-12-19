import { describe, expect, test } from 'bun:test';

import type {
  PokemonProjectionDriftEvent,
  PokemonProjectionIdentityHistoryEntry,
} from '@tcg-cards/model/pokemon/projection';

import {
  areAllConfirmableEventsSelected,
  boundedDriftEvents,
  confirmableDriftEvents,
  driftConfirmationSummary,
  driftEventDetailItems,
  identityHistoryActionLabel,
  identityHistorySummary,
  isDriftEventConfirmable,
  pokemonCardKindLabel,
  selectedConfirmableEventIds,
  toggleAllConfirmableEvents,
  toggleDriftEventSelection,
} from './pokemon-drift-events';

/** Builds one persisted drift event fixture with confirmable snapshots by default. */
function sampleEvent(overrides: Partial<PokemonProjectionDriftEvent> = {}): PokemonProjectionDriftEvent {
  return {
    id:          '11111111-1111-4111-8111-111111111111',
    taskRunId:   '22222222-2222-4222-8222-222222222222',
    cardId:      'squirtle--aaaa',
    type:        'identity_input_changed',
    status:      'pending',
    message:     '卡牌的规则资料发生变化，需要确认后才能更新身份。',
    beforeState: {
      cardId:          'squirtle--aaaa',
      slug:            'squirtle',
      kind:            'pokemon',
      hashInput:       '[60]',
      representative:  { setId: 'english/base-set', cardId: '007' },
      sourceKeys:      [{ setId: 'english/base-set', cardId: '007' }],
      allocationRetry: 0,
    },
    afterState: {
      cardId:          'squirtle--aaaa',
      slug:            'squirtle',
      kind:            'pokemon',
      hashInput:       '[70]',
      representative:  { setId: 'english/base-set', cardId: '007' },
      sourceKeys:      [{ setId: 'english/base-set', cardId: '007' }],
      allocationRetry: 0,
    },
    sourceKeys:  [{ setId: 'english/base-set', cardId: '007' }],
    confirmedAt: null,
    createdAt:   '2026-12-19T00:00:00.000Z',
    updatedAt:   '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

/** Builds one persisted identity history fixture. */
function sampleHistory(
  overrides: Partial<PokemonProjectionIdentityHistoryEntry> = {},
): PokemonProjectionIdentityHistoryEntry {
  return {
    id:             '33333333-3333-4333-8333-333333333333',
    cardId:         'squirtle--bbbb',
    action:         'card_id_changed',
    taskRunId:      '22222222-2222-4222-8222-222222222222',
    previousCardId: 'squirtle--aaaa',
    detail:         {},
    createdAt:      '2026-12-19T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pokémon drift confirmation page', () => {
  test('uses business labels and only marks confirmable events as selectable', () => {
    expect(pokemonCardKindLabel('pokemon')).toBe('宝可梦');
    expect(pokemonCardKindLabel('trainer')).toBe('训练家');
    expect(pokemonCardKindLabel('energy')).toBe('能量');
    expect(pokemonCardKindLabel('unknown')).toBe('卡牌');
    expect(identityHistoryActionLabel('initial_allocation')).toBe('首次分配');
    expect(identityHistoryActionLabel('baseline_confirmed')).toBe('已确认身份变化');
    expect(identityHistoryActionLabel('card_id_changed')).toBe('卡牌标识变更');
    expect(identityHistoryActionLabel('unknown')).toBe('身份记录');

    const confirmable = sampleEvent();
    const blocked = sampleEvent({
      id:          '44444444-4444-4444-8444-444444444444',
      type:        'manual_decision_invalid',
      cardId:      null,
      beforeState: null,
      afterState:  null,
      message:     '人工身份决定无法应用。',
    });
    expect(isDriftEventConfirmable(confirmable)).toBe(true);
    expect(isDriftEventConfirmable(blocked)).toBe(false);
    expect(confirmableDriftEvents([confirmable, blocked]).map(event => event.id)).toEqual([confirmable.id]);
    expect(selectedConfirmableEventIds([confirmable, blocked], [confirmable.id, blocked.id]))
      .toEqual([confirmable.id]);
  });

  test('toggles single and batch selection without confirming unselected items', () => {
    const first = sampleEvent();
    const second = sampleEvent({ id: '55555555-5555-4555-8555-555555555555', cardId: 'charmander--cccc' });
    const blocked = sampleEvent({
      id:          '44444444-4444-4444-8444-444444444444',
      type:        'manual_decision_invalid',
      cardId:      null,
      beforeState: null,
      afterState:  null,
    });
    const events = [first, second, blocked];

    expect(toggleDriftEventSelection([], blocked)).toEqual([]);
    expect(toggleDriftEventSelection([], first)).toEqual([first.id]);
    expect(toggleDriftEventSelection([first.id], first)).toEqual([]);

    expect(toggleAllConfirmableEvents(events, [])).toEqual([first.id, second.id]);
    expect(areAllConfirmableEventsSelected(events, [first.id, second.id])).toBe(true);
    expect(areAllConfirmableEventsSelected(events, [first.id])).toBe(false);
    expect(toggleAllConfirmableEvents(events, [first.id, second.id])).toEqual([]);
    expect(selectedConfirmableEventIds(events, [first.id])).toEqual([first.id]);
    expect(boundedDriftEvents(events, 1)).toEqual([first]);
  });

  test('describes drift changes with business copy and history summaries', () => {
    const event = sampleEvent({
      beforeState: {
        cardId:          'squirtle--aaaa',
        slug:            'squirtle',
        kind:            'pokemon',
        hashInput:       '[60]',
        representative:  { setId: 'english/base-set', cardId: '007' },
        sourceKeys:      [{ setId: 'english/base-set', cardId: '007' }],
        allocationRetry: 0,
      },
      afterState: {
        cardId:          'squirtle--aaaa',
        slug:            'wartortle',
        kind:            'pokemon',
        hashInput:       '[70]',
        representative:  { setId: 'english/base-set', cardId: '007' },
        sourceKeys:      [
          { setId: 'english/base-set', cardId: '007' },
          { setId: 'english/base-set', cardId: '008' },
        ],
        allocationRetry: 1,
      },
    });
    const items = driftEventDetailItems(event);
    expect(items).toEqual([
      { label: '英文名称标识', detail: 'squirtle → wartortle' },
      { label: '规则资料', detail: '规则资料发生变化，确认后将采用当前资料。' },
      { label: '来源成员', detail: '新增 english/base-set / 008' },
      { label: '同名卡标识顺位', detail: '0 → 1' },
    ]);
    expect(JSON.stringify(items)).not.toContain('[70]');

    const blocked = sampleEvent({ beforeState: null, afterState: null });
    expect(driftEventDetailItems(blocked)).toEqual([]);

    expect(driftConfirmationSummary({
      confirmedEvents:        1,
      updatedCards:           [{
        previousCardId: 'squirtle--aaaa',
        cardId:         'squirtle--bbbb',
        slug:           'squirtle',
        kind:           'pokemon',
        sourceKeys:     [{ setId: 'english/base-set', cardId: '007' }],
        cardIdChanged:  true,
      }],
    })).toBe('已确认 1 项身份变化，更新卡牌标识：squirtle--aaaa → squirtle--bbbb。');

    const history = sampleHistory({
      detail: {
        before: {
          cardId:     'squirtle--aaaa',
          slug:       'squirtle',
          kind:       'pokemon',
          hashInput:  '[60]',
          sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
        },
        after: {
          cardId:     'squirtle--bbbb',
          slug:       'squirtle',
          kind:       'pokemon',
          hashInput:  '[70]',
          sourceKeys: [{ setId: 'english/base-set', cardId: '007' }],
        },
      },
    });
    expect(identityHistorySummary(history)).toBe('卡牌标识 squirtle--aaaa → squirtle--bbbb；规则资料已更新');
    expect(identityHistorySummary(sampleHistory({
      action:         'initial_allocation',
      previousCardId: null,
      detail:         { slug: 'squirtle' },
    }))).toBe('英文名称标识 squirtle');
    expect(identityHistorySummary(sampleHistory({ action: 'card_removed', previousCardId: null })))
      .toBe('卡牌已从当前投影中移除。');
  });
});
