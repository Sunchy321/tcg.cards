import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import { expect, test } from 'bun:test';
import { banlistAt, displayRestriction, sortBanlist, timeline, valueLabel } from '../app/utils/banlist';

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
    { banned: 0, limited: 1, 'semi-limited': 0, score: 0 },
    { banned: 1, limited: 0, 'semi-limited': 0, score: 0 },
  ]);
  expect(days[1]?.changes).toEqual(changes.slice(1));
});

test('Genesys point changes keep one active card until its points return to zero', () => {
  const start = { cardId: '1', effectiveDate: '2026-06-01', previous: 'legal', status: 'score', score: 33 } as const;
  const rows = [
    start,
    { ...start, effectiveDate: '2026-07-01', previous: 'score', previousScore: 33, score: 26 },
    { ...start, effectiveDate: '2026-08-01', previous: 'score', previousScore: 26, status: 'legal', score: undefined },
  ];
  expect(banlistAt(rows, '2026-07-01')).toEqual([rows[1]!]);
  expect(banlistAt(rows, '2026-08-01')).toEqual([]);
  expect(timeline(rows).map(day => day.counts.score)).toEqual([1, 1, 0]);
});

test('Trinity counts bans alongside pointed cards and removes zero points', () => {
  const start = { cardId: '1', effectiveDate: '2026-06-01', previous: 'legal', status: 'score', score: 0.5 } as const;
  const rows = [
    start,
    { ...changes[1], effectiveDate: start.effectiveDate },
    { ...start, effectiveDate: '2026-07-01', previous: 'score', previousScore: 0.5, status: 'legal', score: undefined },
  ];
  expect(banlistAt(rows, start.effectiveDate).map(row => row.status)).toEqual(['score', 'banned']);
  expect(timeline(rows).map(day => [day.counts.banned, day.counts.score])).toEqual([[1, 1], [1, 0]]);
  expect(banlistAt(rows, '2026-07-01').map(row => row.cardId)).toEqual(['2']);
});

test('a Trinity card switching categories contributes to just one daily total', () => {
  const card = { cardId: '1', status: 'score', score: 0.5 } as const;
  const rows = [
    { ...card, effectiveDate: '2026-01-01', previous: 'legal' },
    { cardId: '1', effectiveDate: '2026-02-01', previous: 'score', previousScore: 0.5, status: 'banned' },
    { ...card, effectiveDate: '2026-03-01', previous: 'banned' },
  ] as const;
  expect(timeline(rows).map(day => [day.counts.banned, day.counts.score])).toEqual([[0, 1], [1, 0], [0, 1]]);
  expect(banlistAt(rows, '2026-02-01')).toEqual([rows[1]]);
});

test('default order groups restrictions and compares card IDs numerically', () => {
  const rows = [
    { ...changes[0], cardId: '10' },
    { ...changes[0], cardId: '3', status: 'semi-limited' },
    { ...changes[0], cardId: '2' },
    { ...changes[1], cardId: '20' },
  ] as const;
  expect(sortBanlist(rows, 'name').map(row => row.cardId)).toEqual(['20', '2', '10', '3']);
  expect(rows[0].cardId).toBe('10');
});

test('bans precede descending scores and equal scores use numeric IDs', () => {
  const point = { ...changes[0], status: 'score', score: 0.5 } as const;
  const rows = [
    { ...point, cardId: '11' },
    { ...point, cardId: '3' },
    { ...point, cardId: '4', score: 2 },
    changes[1],
  ];
  expect(sortBanlist(rows, 'name').map(row => row.cardId)).toEqual(['2', '4', '3', '11']);
});

test('date order uses the latest effective date of each active card, earliest first', () => {
  const updated = { ...changes[0], effectiveDate: '2026-08-01', previous: 'limited', status: 'banned' } as const;
  const rows = [changes[0], changes[1], updated];
  expect(sortBanlist(banlistAt(rows, '2026-08-01'), 'date')).toEqual([changes[1], updated]);
  expect(sortBanlist(banlistAt(rows, '2026-07-15'), 'date')).toEqual(rows.slice(0, 2));
});

test('tightening and easing are independent of the net change in list size', () => {
  const days = timeline([
    ...changes,
    { ...changes[1], effectiveDate: '2026-08-01', previous: 'banned', status: 'limited' },
    { ...changes[0], effectiveDate: '2026-08-01', previous: 'score', status: 'score', previousScore: 2, score: 3 },
  ]);
  expect(days.map(day => [day.tightened, day.eased])).toEqual([[0, 0], [1, 1], [1, 1]]);
});

test('point formats display a release as zero even when a Trinity ban ends', () => {
  for (const format of ['trinity', 'tcg-genesys', 'ocg-genesys']) {
    const release = displayRestriction(format, 'legal');
    expect(release).toMatchObject({ status: 'score', score: 0 });
    expect(valueLabel(release.status, release.score)).toBe('0 分');
  }
  expect(displayRestriction('ocg', 'legal').status).toBe('legal');
  expect(displayRestriction('trinity', 'banned').status).toBe('banned');
});

test('Genesys keeps high scores distinct without changing the Trinity palette', () => {
  for (const format of ['tcg-genesys', 'ocg-genesys']) {
    const { scale } = displayRestriction(format, 'score', 20);
    const colors = [1, 10, 20, 25, 50, 75, 100].map(score => statusColors('score', score, undefined, scale));
    expect(new Set(colors.map(color => color.ink)).size).toBe(7);
    expect(new Set(colors.map(color => color.tint)).size).toBe(7);
    expect(statusColors('score', 101, undefined, scale)).toEqual(colors[6]!);
  }
  expect(displayRestriction('trinity', 'score', 1).scale).toBeUndefined();
});

test('Trinity half points use the same gradient for icons and backgrounds', () => {
  const { scale } = displayRestriction('trinity', 'score', 0.5);
  expect(statusColors('score', 0.5, undefined, scale)).toEqual(statusColors('score', 1));
  const mixed = statusColors('score', 1.5, undefined, scale);
  expect(mixed.ink).toContain('12.5%');
  expect(mixed.tint).toContain('12.5%');
});
