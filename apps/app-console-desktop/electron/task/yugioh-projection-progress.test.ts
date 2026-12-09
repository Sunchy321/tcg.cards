import { expect, test } from 'bun:test';

import { createYugiohProjectionProgress, type YugiohProjectionProgress } from '../../shared/yugioh-projection-progress';

test('keeps independent counts and completes only after the database commit', async () => {
  const snapshots: YugiohProjectionProgress[] = [];
  const progress = createYugiohProjectionProgress(snapshot => {
    snapshots.push(snapshot);
  });

  await progress('read', 4, 4);
  await progress('cards', 500, 1300);
  await progress('cards', 1300, 1300);
  await progress('match', 3, 3);
  await progress('localizations', 0, 0);
  await progress('commit', 0, 1);
  await progress('commit', 1, 1);

  expect(snapshots[1]).toEqual({
    done:     1,
    total:    5,
    segments: [
      { name: '准备资料', done: 4, total: 4 },
      { name: '写入卡牌', done: 500, total: 1300 },
    ],
  });
  expect(snapshots[5]?.done).toBe(4);
  expect(snapshots[6]?.done).toBe(5);
});
