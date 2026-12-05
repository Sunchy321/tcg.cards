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
