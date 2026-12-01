import { describe, expect, test } from 'bun:test';

import { replayConstructedAnnouncements } from './apply-constructed';

describe('constructed Hearthstone announcement replay', () => {
  test('replays ended formats only through their cutoff while open formats reach today', () => {
    const result = replayConstructedAnnouncements({
      formatIds:     ['classic', 'standard'],
      today:         '2024-12-31',
      formatCutoffs: { classic: '2024-06-30' },
      announcements: [
        {
          id:            'before-end',
          date:          '2024-06-01',
          effectiveDate: null,
          items:         [{ order: 0, type: 'set_change', effectiveDate: '2024-06-30', format: 'classic', status: 'legal', score: null, group: null, cardId: null, setId: 'OLD_SET' }],
        },
        {
          id:            'after-end',
          date:          '2024-07-01',
          effectiveDate: null,
          items:         [{ order: 0, type: 'set_change', effectiveDate: '2024-07-01', format: 'classic', status: 'unavailable', score: null, group: null, cardId: null, setId: 'OLD_SET' }],
        },
        {
          id:            'current-standard',
          date:          '2024-07-01',
          effectiveDate: null,
          items:         [{ order: 0, type: 'set_change', effectiveDate: '2024-07-01', format: 'standard', status: 'legal', score: null, group: null, cardId: null, setId: 'CURRENT_SET' }],
        },
      ],
    });

    expect(result.formats).toEqual([
      { formatId: 'classic', sets: ['OLD_SET'], banlist: [] },
      { formatId: 'standard', sets: ['CURRENT_SET'], banlist: [] },
    ]);
  });
});
