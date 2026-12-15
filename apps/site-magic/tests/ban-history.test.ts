import { expect, test } from 'bun:test';
import { banHistory } from '../app/utils/ban-history';

test('simultaneous bans and releases show both directions at the requested cutoff', () => {
  const initial = { date: '2026-01-01', type: 'card_change', status: 'banned', cardId: 'a' };
  const rows = banHistory([
    initial,
    { ...initial, date: '2026-02-01', status: 'legal' },
    { ...initial, date: '2026-02-01', cardId: 'b' },
    { ...initial, date: '2026-03-01', cardId: 'c' },
  ], '2026-02-01');
  expect(rows.map(row => [row.counts.banned, row.tightened, row.eased])).toEqual([[1, 0, 0], [1, 1, 1]]);
});

test('incomparable restrictions count both ways while point and copy changes have a direction', () => {
  const rows = banHistory(['restricted', 'banned', 'banned-as-commander', 'banned-as-companion', 'score', 'score', 'unavailable'].map((status, i) => ({
    date:   '2026-01-0' + (i + 1),
    type:   'card_change',
    cardId: 'a',
    status,
    score:  i === 4 ? 5 : 2,
  })), '2026-12-01');
  expect(rows.map(row => [row.tightened, row.eased])).toEqual([[0, 0], [1, 0], [0, 1], [1, 1], [1, 1], [0, 1], [0, 1]]);
});
