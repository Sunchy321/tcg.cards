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
    { banned: 0, limited: 1, semi_limited: 0, score: 0 },
    { banned: 1, limited: 0, semi_limited: 0, score: 0 },
  ]);
  expect(days[1]?.changes).toEqual(changes.slice(1));
});

test('Genesys point changes keep one active card until its points return to zero', () => {
  const start = { cardId: '1', effectiveDate: '2026-06-01', previous: 'score', status: 'score', previousScore: 0, score: 33 } as const;
  const rows = [
    start,
    { ...start, effectiveDate: '2026-07-01', previousScore: 33, score: 26 },
    { ...start, effectiveDate: '2026-08-01', previousScore: 26, score: 0 },
  ];
  expect(banlistAt(rows, '2026-07-01')).toEqual([rows[1]!]);
  expect(banlistAt(rows, '2026-08-01')).toEqual([]);
  expect(timeline(rows).map(day => day.counts.score)).toEqual([1, 1, 0]);
});
