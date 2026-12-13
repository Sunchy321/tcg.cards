import { expect, test } from 'bun:test';
import { applyAnnouncements } from './announcement';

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
    { cardId: '2', status: 'legal', previous: 'banned', effectiveDate: '2026-07-01' },
  ]);
});

test('OCG identifies the announcement and invalid card row', () => {
  expect(() => applyAnnouncements([first], new Set(['1']))).toThrow(/OCG.*第 2 条/);
});
