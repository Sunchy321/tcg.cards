import { announcement, validRestriction } from '@tcg-cards/model/yugioh/schema/announcement';
import { expect, test } from 'bun:test';
import { applyAnnouncements, replayAnnouncements } from './announcement';

const first = {
  id:            'a',
  source:        'konami' as const,
  name:          'OCG',
  date:          '2026-03-10',
  effectiveDate: '2026-04-01',
  mode:          'changes' as const,
  link:          [],
  items:         [
    { type: 'card_change' as const, cardId: '1', status: 'limited' as const, effectiveDate: null },
    { type: 'card_change' as const, cardId: '2', status: 'banned' as const, effectiveDate: '2026-05-01' },
  ],
};

test('OCG applies individual dates and releases omitted cards on the next full list', () => {
  const full = {
    ...first,
    id:            'b',
    mode:          'full' as const,
    effectiveDate: '2026-07-01',
    items:         [first.items[0]!],
  };
  const result = applyAnnouncements([full, first], new Set(['1', '2']));
  expect(result.get('a')?.map(change => change.effectiveDate)).toEqual(['2026-04-01', '2026-05-01']);
  expect(result.get('b')).toEqual([
    { formatId: 'ocg', cardId: '2', status: 'legal', previous: 'banned', effectiveDate: '2026-07-01' },
  ]);
});

test('OCG identifies the announcement and invalid card row', () => {
  expect(() => applyAnnouncements([first], new Set(['1']))).toThrow(/OCG.*第 2 条/);
});

test('Advanced and Traditional share notices but only record actual transitions', () => {
  const item = first.items[0]!;
  const start = { ...first, format: 'tcg-advanced' as const, items: [item] };
  const ban = { ...start, id: 'b', effectiveDate: '2026-06-01', items: [{ ...item, status: 'banned' as const }] };
  const restore = { ...start, id: 'c', effectiveDate: '2026-07-01' };
  const clear = { ...start, id: 'd', mode: 'full' as const, effectiveDate: '2026-08-01', items: [] };
  const changes = applyAnnouncements([clear, restore, ban, start], new Set(['1']));
  expect(changes.get('a')?.map(row => row.formatId)).toEqual(['tcg-advanced', 'tcg-traditional']);
  expect(changes.get('b')).toMatchObject([{ formatId: 'tcg-advanced', previous: 'limited', status: 'banned' }]);
  expect(changes.get('c')).toMatchObject([{ formatId: 'tcg-advanced', previous: 'banned', status: 'limited' }]);
  expect(changes.get('d')?.map(row => row.formatId)).toEqual(['tcg-advanced', 'tcg-traditional']);
});

test('Genesys full lists reset omitted points only in their own format', () => {
  const item = { ...first.items[0]!, status: 'score' as const, score: 26 };
  const ocg = { ...first, format: 'ocg-genesys' as const, items: [item] };
  const tcg = { ...first, id: 'b', format: 'tcg-genesys' as const, items: [{ ...item, score: 20 }] };
  const clear = { ...ocg, id: 'c', mode: 'full' as const, items: [], effectiveDate: '2026-06-01' };
  const result = applyAnnouncements([ocg, tcg, clear], new Set(['1']));
  expect(result.get('a')).toMatchObject([{ formatId: 'ocg-genesys', previous: 'legal', score: 26 }]);
  expect(result.get('b')).toMatchObject([{ formatId: 'tcg-genesys', previous: 'legal', score: 20 }]);
  expect(result.get('c')).toMatchObject([{ formatId: 'ocg-genesys', previousScore: 26, status: 'legal' }]);
});

test('Trinity accepts half points while keeping fractional scores out of Genesys', () => {
  expect(validRestriction('trinity', 'score', 0.5)).toBe(true);
  expect(validRestriction('trinity', 'score', 0)).toBe(true);
  expect(validRestriction('trinity', 'score', 0.25)).toBe(false);
  expect(validRestriction('tcg-genesys', 'score', 0.5)).toBe(false);
});

test('Trinity full lists remove omitted points and bans without repeating zeroes', () => {
  const point = { ...first.items[0]!, status: 'score' as const, score: 0.5 };
  const start = { ...first, format: 'trinity' as const, items: [point, first.items[1]!] };
  const clear = { ...start, id: 'b', effectiveDate: '2026-06-01', mode: 'full' as const, items: [] };
  const zero = { ...start, id: 'c', effectiveDate: '2026-07-01', items: [{ ...point, score: 0 }] };
  const result = applyAnnouncements([start, clear, zero], new Set(['1', '2']));
  expect(result.get('a')).toMatchObject([{ status: 'score', score: 0.5 }, { status: 'banned' }]);
  expect(result.get('b')).toMatchObject([{ previousScore: 0.5, status: 'legal' }, { previous: 'banned', status: 'legal' }]);
  expect(result.get('c')).toEqual([]);
});

test('zero points are saved as legal, including Trinity releases', () => {
  for (const format of ['ocg-genesys', 'tcg-genesys', 'trinity']) {
    const row = { ...first, format, items: [{ ...first.items[0], status: 'score', score: 0 }] };
    const parsed = announcement.parse(row);
    expect(parsed.items[0]).toMatchObject({ status: 'legal', score: null });
    expect(announcement.parse(parsed)).toEqual(parsed);
  }
  expect(announcement.safeParse({ ...first, items: [{ ...first.items[0], status: 'score', score: 0 }] }).success).toBe(false);
});

test('reopening a zero-point notice preserves eight-digit card codes with leading zeros', () => {
  const notice = { ...first, format: 'ocg-genesys', items: [{ ...first.items[0], cardId: '00039015', status: 'score', score: 0 }] };
  expect(announcement.parse(notice).items[0]).toMatchObject({ cardId: '00039015', status: 'legal' });
  expect(announcement.safeParse({ ...notice, items: [{ ...notice.items[0], cardId: '00000000' }] }).success).toBe(false);
});

test('materializes current banlists through today and refreshes them after future changes take effect', () => {
  const limit = { ...first, id: 'limit' };
  const ban = {
    ...first,
    id:            'ban',
    date:          '2026-05-10',
    effectiveDate: '2026-05-01',
    items:         [
      { type: 'card_change' as const, cardId: '1', status: 'banned' as const, effectiveDate: null },
      { type: 'card_change' as const, cardId: '2', status: 'limited' as const, effectiveDate: null },
    ],
  };
  const release = {
    ...first,
    id:            'release',
    date:          '2026-06-10',
    effectiveDate: '2026-06-01',
    items:         [{ type: 'card_change' as const, cardId: '1', status: 'legal' as const, effectiveDate: null }],
  };
  const future = {
    ...first,
    id:            'future',
    date:          '2026-07-10',
    effectiveDate: '2026-07-01',
    items:         [{ type: 'card_change' as const, cardId: '2', status: 'banned' as const, effectiveDate: null }],
  };
  const rows = [future, release, ban, limit];

  expect(replayAnnouncements(rows, new Set(['1', '2']), '2026-06-15').banlists.get('ocg')).toEqual([
    { cardId: '2', status: 'limited', date: '2026-05-01' },
  ]);
  expect(replayAnnouncements(rows, new Set(['1', '2']), '2026-07-01').banlists.get('ocg')).toEqual([
    { cardId: '2', status: 'banned', date: '2026-07-01' },
  ]);
});

test('materializes point costs and leaves formats without notices untouched', () => {
  const trinity = {
    ...first,
    id:            'trinity',
    format:        'trinity' as const,
    effectiveDate: '2026-01-01',
    items:         [
      { type: 'card_change' as const, cardId: '1', status: 'score' as const, score: 0.5, effectiveDate: null },
      { type: 'card_change' as const, cardId: '2', status: 'score' as const, score: 0, effectiveDate: null },
      { type: 'card_change' as const, cardId: '3', status: 'banned' as const, effectiveDate: null },
    ],
  };
  const genesys = {
    ...first,
    id:            'genesys',
    format:        'ocg-genesys' as const,
    effectiveDate: '2026-01-01',
    items:         [{ type: 'card_change' as const, cardId: '4', status: 'score' as const, score: 26, effectiveDate: null }],
  };

  const replay = replayAnnouncements([trinity, genesys], new Set(['1', '2', '3', '4']), '2026-02-01');

  expect([...replay.banlists.keys()].sort()).toEqual(['ocg-genesys', 'trinity']);
  expect(replay.banlists.has('goat')).toBe(false);
  expect(replay.banlists.has('edison')).toBe(false);
  expect(replay.banlists.get('trinity')).toEqual([
    { cardId: '1', status: 'score', score: 0.5, date: '2026-01-01' },
    { cardId: '3', status: 'banned', date: '2026-01-01' },
  ]);
  expect(replay.banlists.get('ocg-genesys')).toEqual([
    { cardId: '4', status: 'score', score: 26, date: '2026-01-01' },
  ]);
});

test('materializes Traditional bans as limits', () => {
  const advanced = {
    ...first,
    id:     'advanced',
    format: 'tcg-advanced' as const,
    items:  [{ type: 'card_change' as const, cardId: '1', status: 'banned' as const, effectiveDate: null }],
  };
  const replay = replayAnnouncements([advanced], new Set(['1']), '2026-04-01');
  expect(replay.banlists.get('tcg-advanced')).toEqual([
    { cardId: '1', status: 'banned', date: '2026-04-01' },
  ]);
  expect(replay.banlists.get('tcg-traditional')).toEqual([
    { cardId: '1', status: 'limited', date: '2026-04-01' },
  ]);
});
