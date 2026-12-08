import { expect, test } from 'bun:test';

import { buildRenderSideInputs } from './render';

const announcement = { version: 200, lastVersion: 100 };
const variants = new Map([['CORE_A', ['CORE_A', 'A']]]);

test('renders paired versions for card updates with their own sides', () => {
  const inputs = buildRenderSideInputs([
    {
      itemKey:     'item', type:        'card_update', cardId:      'CORE_A', format:      'constructed',
      version:     200, lastVersion: 100, delta:       null, glow:        [{ part: 'attack', type: 'buff' }],
    },
  ], announcement, ['en'], variants);

  expect(inputs.map(input => [input.itemKey, input.side, input.cardId, input.buildNumber])).toEqual([
    ['item', 'prev', 'CORE_A', 100],
    ['item', 'curr', 'CORE_A', 200],
    ['item#paired:A', 'prev', 'A', 100],
    ['item#paired:A', 'curr', 'A', 200],
  ]);
});

test('renders the paired base image for card changes', () => {
  const inputs = buildRenderSideInputs([
    {
      itemKey:     'item', type:        'card_change', cardId:      'CORE_A', format:      'constructed',
      version:     200, lastVersion: 100, delta:       null, glow:        null,
    },
  ], announcement, ['en'], variants);

  expect(inputs.map(input => [input.itemKey, input.side, input.cardId, input.buildNumber])).toEqual([
    ['item', 'base', 'CORE_A', 200],
    ['item#paired:A', 'base', 'A', 200],
  ]);
});

test('does not pair non-card item types', () => {
  const inputs = buildRenderSideInputs([
    {
      itemKey:     'item', type:        'set_change', cardId:      'CORE_A', format:      'constructed',
      version:     200, lastVersion: 100, delta:       null, glow:        null,
    },
  ], announcement, ['en'], variants);

  expect(inputs).toEqual([]);
});
