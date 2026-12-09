import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TAG_ID } from '@tcg-cards/model/hearthstone/constant/tag';

import { announcementImageMechanics, buildUpdateCells, type UpdateSourceItem } from './update-entity';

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

test('uses the gold tag from the same related card image as the selected hash', () => {
  const item = {
    id:                'first',
    type:              'card_update',
    format:            'battlegrounds',
    status:            'buff',
    cardId:            'changed-card',
    cardName:          'Changed Card',
    relatedCards:      ['normal', 'golden'],
    relatedCardNames:  ['Normal Card', 'Golden Card'],
    relatedCardHashes: ['normal-hash', null],
    relatedCardGolden: [false, false],
    images:            [],
  } satisfies UpdateSourceItem;

  const cells = buildUpdateCells([
    item,
    {
      ...item,
      id:                'second',
      relatedCardHashes: ['other-normal-hash', 'golden-hash'],
      relatedCardGolden: [false, true],
    },
  ]);
  const normal = cells.find(cell => cell.entity?.id === 'normal')?.entity?.updates[0]?.images[0];
  const golden = cells.find(cell => cell.entity?.id === 'golden')?.entity?.updates[0]?.images[0];
  assert.equal(normal?.hash, 'normal-hash');
  assert.equal(announcementImageMechanics(normal), undefined);
  assert.equal(golden?.hash, 'golden-hash');
  assert.deepEqual(announcementImageMechanics(golden), { [TAG_ID.PREMIUM]: true });
});
