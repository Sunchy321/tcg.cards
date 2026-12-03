import { describe, expect, test } from 'bun:test';

import { replayConstructedAnnouncements } from './apply-constructed';

describe('constructed Hearthstone announcement replay', () => {
  test('applies and clears an announcement across equivalent card versions', () => {
    const original = 'EX1_116';
    const core = 'CORE_EX1_116';
    const versions = [original, core];
    /** Replays the same two notices at different effective dates. */
    const replay = (today: string) => replayConstructedAnnouncements({
      today,
      formatIds:         ['standard'],
      equivalentCardIds: new Map(versions.map(id => [id, versions])),
      announcements:     [
        { id:            'ban', date:          '2026-03-01', effectiveDate: null, items:         [
          { order: 0, type: 'card_change', effectiveDate: null, format: 'standard', status: 'banned_in_deck', score: null, group: null, cardId: original, setId: null },
        ] },
        { id:            'lift', date:          '2026-03-08', effectiveDate: null, items:         [
          { order: 0, type: 'card_change', effectiveDate: null, format: 'standard', status: 'unavailable', score: null, group: null, cardId: core, setId: null },
        ] },
      ],
    });
    const restricted = replay('2026-03-07');
    expect(restricted.formats[0]?.banlist.map(({ cardId, status }) => [cardId, status]))
      .toEqual([[core, 'banned_in_deck'], [original, 'banned_in_deck']]);
    expect(restricted.cardSourcesByFormat.standard?.get(core)?.id).toBe('ban');
    const cleared = replay('2026-03-08');
    expect(cleared.formats[0]?.banlist).toEqual([]);
    expect(cleared.cardSourcesByFormat.standard?.size).toBe(0);
  });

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
