import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildUpdateCells, type UpdateSourceItem } from './update-entity';

test('shows each scoring announcement while still grouping other changes by card', () => {
  const card = {
    type:              'card_change',
    format:            'standard',
    cardId:            'test-card',
    cardName:          'Test Card',
    relatedCards:      [],
    relatedCardNames:  [],
    relatedCardHashes: [],
    images:            [],
  } satisfies Omit<UpdateSourceItem, 'id' | 'status'>;

  const cells = buildUpdateCells([
    { ...card, id: 'restriction', status: 'banned', score: null },
    { ...card, id: 'same-card', status: 'banned', score: null },
    { ...card, id: 'one', status: 'score', score: 3 },
    { ...card, id: 'two', status: 'score', score: 5 },
    { ...card, id: 'three', status: 'score', score: 3 },
    { ...card, id: 'missing', status: 'score', score: null },
  ]);

  assert.deepEqual(cells.flatMap(({ entity }) => entity ? [entity.status] : []), ['banned']);
  assert.deepEqual(cells.flatMap(({ item }) => item ? [[item.id, item.score]] : []), [
    ['one', 3],
    ['two', 5],
    ['three', 3],
    ['missing', null],
  ]);
});

test('keeps the original type and status of each related change', () => {
  const related = {
    type:              'card_update',
    format:            'standard',
    relatedCards:      ['main'],
    relatedCardNames:  ['Main Card'],
    relatedCardHashes: ['main-hash'],
    images:            [],
  };

  const cells = buildUpdateCells([
    { ...related, id: 'stronger', cardId: 'first', cardName: 'First Card', status: 'buff' },
    { ...related, id: 'weaker', cardId: 'second', cardName: 'Second Card', status: 'nerf' },
    { ...related, id: 'unknown', cardId: 'third', cardName: 'Third Card', status: null, type: 'card_change' },
  ]);

  const entity = cells[0]?.entity;
  assert.equal(entity?.status, 'tweak');
  assert.deepEqual(entity?.updates.filter(update => update.parentId != null).map(update => update.change), [
    { type: 'card_update', status: 'buff' },
    { type: 'card_update', status: 'nerf' },
    { type: 'card_change', status: null },
  ]);
});
