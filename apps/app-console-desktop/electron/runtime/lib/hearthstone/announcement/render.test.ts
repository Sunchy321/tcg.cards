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

test('renders related cards and their paired versions as base images at the item version', () => {
  const relatedVariants = new Map([
    ['CORE_A', ['CORE_A', 'A']],
    ['B', ['B', 'CORE_B', 'WON_B']],
  ]);
  const inputs = buildRenderSideInputs([
    {
      itemKey:      'item', type:         'card_update', cardId:       'CORE_A', format:       'constructed',
      version:      200, lastVersion:  100, delta:        null, glow:         null,
      relatedCards: ['B'],
    },
  ], announcement, ['en'], relatedVariants);

  expect(inputs.map(input => [input.itemKey, input.side, input.cardId, input.buildNumber])).toEqual([
    ['item', 'prev', 'CORE_A', 100],
    ['item', 'curr', 'CORE_A', 200],
    ['item#paired:A', 'prev', 'A', 100],
    ['item#paired:A', 'curr', 'A', 200],
    ['item#related:B', 'base', 'B', 200],
    ['item#related:CORE_B', 'base', 'CORE_B', 200],
    ['item#related:WON_B', 'base', 'WON_B', 200],
  ]);
  expect(inputs.filter(input => input.itemKey !== 'item').every(input => input.optional === true)).toBe(true);
  expect(inputs.filter(input => input.itemKey === 'item').every(input => input.optional == null)).toBe(true);
});
