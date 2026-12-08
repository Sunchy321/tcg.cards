import { expect, test } from 'bun:test';

import { getProjectionUpdates } from './projection';

const empty = { formats: [], cards: [] };

test('finds historical and resaved entries that need applying before publish', () => {
  const entries = [
    { id: 'old', type: 'card_update', format: 'constructed', cardId: 'A', setId: null, relatedCards: ['B', 'A'], projection: {} },
    { id: 'resaved', type: 'set_change', format: 'battlegrounds', cardId: null, setId: 'SET', relatedCards: [], projection: empty },
    { id: 'wrong-format', type: 'rule_change', format: 'arena', cardId: null, setId: null, relatedCards: [], projection: { formats: ['wild'], cards: [] } },
    { id: 'wrong-cards', type: 'card_update', format: 'wild', cardId: 'A', setId: null, relatedCards: [], projection: { formats: ['wild'], cards: ['OLD'] } },
    { id: 'current', type: 'card_update', format: 'constructed', cardId: 'A', setId: null, relatedCards: ['B'], projection: { formats: ['wild', 'standard'], cards: ['B', 'A'] } },
    { id: 'unscoped', type: 'rule_change', format: null, cardId: null, setId: null, relatedCards: [], projection: empty },
  ];
  const cardsBySet = new Map([['SET', ['C', 'D', 'C']]]);

  expect(getProjectionUpdates(entries, cardsBySet)).toEqual([
    { id: 'old', projection: { formats: ['standard', 'wild'], cards: ['A', 'B'] } },
    { id: 'resaved', projection: { formats: ['battlegrounds'], cards: ['C', 'D'] } },
    { id: 'wrong-format', projection: { formats: ['arena'], cards: [] } },
    { id: 'wrong-cards', projection: { formats: ['wild'], cards: ['A'] } },
  ]);
});

test('adds paired versions for card items and leaves set changes alone', () => {
  const variants = new Map([
    ['CORE_A', ['CORE_A', 'A', 'WON_A']],
    ['A', ['CORE_A', 'A', 'WON_A']],
  ]);
  const entries = [
    { id: 'card', type: 'card_update', format: 'constructed', cardId: 'CORE_A', setId: null, relatedCards: [], projection: {} },
    { id: 'change', type: 'card_change', format: 'constructed', cardId: 'CORE_A', setId: null, relatedCards: [], projection: {} },
    { id: 'set', type: 'set_change', format: 'constructed', cardId: null, setId: 'SET', relatedCards: [], projection: {} },
  ];
  const cardsBySet = new Map([['SET', ['CORE_A']]]);

  expect(getProjectionUpdates(entries, cardsBySet, variants)).toEqual([
    { id: 'card', projection: { formats: ['standard', 'wild'], cards: ['CORE_A'], pairedCards: ['A', 'WON_A'] } },
    { id: 'change', projection: { formats: ['standard', 'wild'], cards: ['CORE_A'], pairedCards: ['A', 'WON_A'] } },
    { id: 'set', projection: { formats: ['standard', 'wild'], cards: ['CORE_A'] } },
  ]);
});

test('treats paired versions as order-insensitive', () => {
  const variants = new Map([['CORE_A', ['CORE_A', 'A', 'WON_A']]]);
  const entries = [
    {
      id:           'current',
      type:         'card_update',
      format:       'constructed',
      cardId:       'CORE_A',
      setId:        null,
      relatedCards: [],
      projection:   { formats: ['standard', 'wild'], cards: ['CORE_A'], pairedCards: ['WON_A', 'A'] },
    },
  ];

  expect(getProjectionUpdates(entries, new Map(), variants)).toEqual([]);
});
