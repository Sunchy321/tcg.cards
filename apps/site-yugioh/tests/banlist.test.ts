import { expect, test } from 'bun:test';
import { banlistAt, timeline } from '../app/utils/banlist';

const changes = [
  { cardId: '1', effectiveDate: '2026-07-01', previous: 'legal', status: 'limited', announcementId: 'a' },
  { cardId: '2', effectiveDate: '2026-07-15', previous: 'legal', status: 'banned', announcementId: 'a' },
  { cardId: '1', effectiveDate: '2026-07-15', previous: 'limited', status: 'legal', announcementId: 'a' },
] as const;

test('a published notice affects the list only as each batch takes effect', () => {
  expect(banlistAt(changes, '2026-06-30')).toEqual([]);
  expect(banlistAt(changes, '2026-07-14')).toEqual([changes[0]]);
  expect(banlistAt(changes, '2026-07-15')).toEqual([changes[1]]);
});

test('timeline counts reflect the final state of each batch including releases', () => {
  const days = timeline(changes);
  expect(days.map(day => day.counts)).toEqual([
    { banned: 0, limited: 1, semi_limited: 0 },
    { banned: 1, limited: 0, semi_limited: 0 },
  ]);
  expect(days[1]?.changes).toEqual(changes.slice(1));
});
