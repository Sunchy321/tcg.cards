import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pairedHistoryCardId, withPairedHistoryView } from './card-history-view';

const projection = { pairedCards: ['DRG_079'] };

test('keeps the authored card when the page card is the item card', () => {
  const item = { cardId: 'CORE_DRG_079', type: 'card_update', version: 217964, lastVersion: 217489, delta: null, projection };

  assert.equal(pairedHistoryCardId(item, 'CORE_DRG_079'), null);
});

test('maps a paired item to the page card and uses its own before/after models', () => {
  const item = {
    cardId:      'CORE_DRG_079',
    type:        'card_update',
    version:     217964,
    lastVersion: 217489,
    delta:       { prev: { cardId: 'DRG_079' } },
    projection,
  };

  const view = withPairedHistoryView(item, 'DRG_079', new Set([217489, 217964]), 217964, 217489);

  assert.equal(view?.cardId, 'DRG_079');
  assert.deepEqual(view?.delta, { prev: { cardId: 'DRG_079' } });
});

test('falls back to the authored card when the page card has no current model', () => {
  const item = {
    cardId:      'CORE_DRG_079',
    type:        'card_update',
    version:     217964,
    lastVersion: 217489,
    delta:       null,
    projection,
  };

  assert.equal(withPairedHistoryView(item, 'DRG_079', new Set([217489]), 217964, 217489), null);
});

test('falls back to the authored card for the previous side when the page card has no previous model', () => {
  const item = {
    cardId:      'CORE_DRG_079',
    type:        'card_update',
    version:     217964,
    lastVersion: 217489,
    delta:       null,
    projection,
  };

  const view = withPairedHistoryView(item, 'DRG_079', new Set([217964]), 217964, 217489);

  assert.equal(view?.cardId, 'DRG_079');
  assert.deepEqual(view?.delta, { prev: { cardId: 'CORE_DRG_079' } });
});

test('ignores items that do not list the page card as a paired version', () => {
  const item = {
    cardId:      'CORE_DRG_079',
    type:        'card_update',
    version:     217964,
    lastVersion: 217489,
    delta:       null,
    projection:  { pairedCards: ['OTHER'] },
  };

  assert.equal(pairedHistoryCardId(item, 'DRG_079'), null);
  assert.equal(withPairedHistoryView(item, 'DRG_079', new Set([217964]), 217964, 217489), null);
});
