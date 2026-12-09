import assert from 'node:assert/strict';
import { test } from 'node:test';

import { runWithDb } from '@tcg-cards/db/db';
import { TAG_ID } from '@tcg-cards/model/hearthstone/constant/tag';

import { resolveAnnouncementItemImages, type AnnouncementImageItem } from './announcement-image';

test('resolves the artwork finish from each side’s own card revision', async () => {
  const rows = [
    { cardId: 'normal', version: [1], renderModel: { cardId: 'normal' }, mechanics: {} },
    { cardId: 'golden', version: [1], renderModel: { cardId: 'golden', attack: 6 }, mechanics: { [TAG_ID.PREMIUM]: 1 } },
    { cardId: 'golden', version: [2], renderModel: { cardId: 'golden', attack: 8 }, mechanics: { [TAG_ID.PREMIUM]: true } },
  ];
  const database = {
    select: () => ({
      from: () => ({
        leftJoin: () => ({ where: async () => rows }),
        where:    async () => rows,
      }),
    }),
  } as unknown as Parameters<typeof runWithDb>[0];
  const item: AnnouncementImageItem = {
    id:                      'change',
    type:                    'card_update',
    cardId:                  'golden',
    format:                  'battlegrounds',
    version:                 null,
    lastVersion:             null,
    delta:                   null,
    glow:                    null,
    announcementVersion:     2,
    announcementLastVersion: 1,
  };
  const images = await runWithDb(database, () => resolveAnnouncementItemImages([
    item,
    { ...item, id: 'replacement', delta: { prev: { cardId: 'normal' } } },
    { ...item, id: 'base', type: 'card_change' },
  ], 'zhs'));

  assert.deepEqual(images.get('change')?.map(side => [side.side, side.template, side.premium]), [
    ['prev', 'battlegrounds', 'golden'],
    ['curr', 'battlegrounds', 'golden'],
  ]);
  assert.deepEqual(images.get('replacement')?.map(side => side.premium), ['normal', 'golden']);
  assert.equal(images.get('base')?.[0]?.premium, 'golden');
});
