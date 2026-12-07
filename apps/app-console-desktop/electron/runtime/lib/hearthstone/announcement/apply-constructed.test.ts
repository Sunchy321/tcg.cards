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

  test('resets an arena season with #full before applying the season sets', () => {
    const result = replayConstructedAnnouncements({
      formatIds:     ['arena'],
      today:         '2026-10-13',
      announcements: [
        {
          id:            'opening', date:          '2026-01-12', effectiveDate: '2026-01-13', items:         [
            { order: 0, type: 'set_change', effectiveDate: null, format: 'arena', status: 'unavailable', score: null, group: null, cardId: null, setId: '#full' },
            { order: 1, type: 'set_change', effectiveDate: null, format: 'arena', status: 'legal', score: null, group: null, cardId: null, setId: 'OLD_SET' },
          ],
        },
        {
          id:            'rotation', date:          '2026-10-12', effectiveDate: '2026-10-13', items:         [
            { order: 0, type: 'set_change', effectiveDate: null, format: 'arena', status: 'unavailable', score: null, group: null, cardId: null, setId: '#full' },
            { order: 1, type: 'set_change', effectiveDate: null, format: 'arena', status: 'legal', score: null, group: null, cardId: null, setId: 'NEW_SET' },
          ],
        },
      ],
    });

    expect(result.formats).toEqual([{ formatId: 'arena', sets: ['NEW_SET'], banlist: [] }]);
  });

  test('expires a legal override only when its set left the format', () => {
    const timeline = new Map([
      ['OLD_CARD', { entry: 'OLD_SET', current: 'OLD_SET' }],
      ['KEPT_CARD', { entry: 'NEW_SET', current: 'NEW_SET' }],
      ['LATE_CARD', { entry: 'OLD_SET', current: 'OLD_SET' }],
      ['CONTAINER_CARD', { entry: 'PROMO', current: 'PROMO' }],
      ['MOVED_CARD', { entry: 'OLD_SET', current: 'PROMO' }],
      ['MOVED_OUT_CARD', { entry: 'NEW_SET', current: 'OLD_SET' }],
    ]);
    const result = replayConstructedAnnouncements({
      formatIds: ['standard'],
      today:     '2026-01-01',
      cardSetAt: (cardId, date) => {
        const entry = timeline.get(cardId);
        return entry == null ? undefined : date === '2026-01-01' ? entry.current : entry.entry;
      },
      announcements: [
        {
          id:            'opening', date:          '2020-01-01', effectiveDate: null, items:         [
            { order: 0, type: 'set_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: null, setId: 'OLD_SET' },
            { order: 1, type: 'set_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: null, setId: 'NEW_SET' },
            { order: 2, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'OLD_CARD', setId: null },
            { order: 3, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'KEPT_CARD', setId: null },
            { order: 4, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'CONTAINER_CARD', setId: null },
            { order: 5, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'MOVED_CARD', setId: null },
            { order: 6, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'MOVED_OUT_CARD', setId: null },
          ],
        },
        {
          id:            'rotation', date:          '2021-01-01', effectiveDate: null, items:         [
            { order: 0, type: 'set_change', effectiveDate: null, format: 'standard', status: 'unavailable', score: null, group: null, cardId: null, setId: 'OLD_SET' },
          ],
        },
        {
          id:            'late', date:          '2022-01-01', effectiveDate: null, items:         [
            { order: 0, type: 'card_change', effectiveDate: null, format: 'standard', status: 'legal', score: null, group: null, cardId: 'LATE_CARD', setId: null },
          ],
        },
      ],
    });

    expect(result.formats).toEqual([{
      formatId: 'standard',
      sets:     ['NEW_SET'],
      banlist:  [
        { cardId: 'CONTAINER_CARD', status: 'legal', score: null, date: '2020-01-01', group: null },
        { cardId: 'KEPT_CARD', status: 'legal', score: null, date: '2020-01-01', group: null },
      ],
    }]);
  });

  test('applies null items to every replayed format and warns on unknown formats', () => {
    const result = replayConstructedAnnouncements({
      formatIds:     ['arena', 'standard'],
      today:         '2026-01-01',
      announcements: [{
        id:            'typo', date:          '2026-01-01', effectiveDate: null, items:         [
          { order: 0, type: 'card_change', effectiveDate: null, format: 'Contracted', status: 'banned', score: null, group: null, cardId: 'EXAMPLE', setId: null },
          { order: 1, type: 'set_change', effectiveDate: null, format: null, status: 'legal', score: null, group: null, cardId: null, setId: 'OLD_SET' },
        ],
      }],
    });

    expect(result.warnings.some(warning => warning.includes('Contracted'))).toBe(true);
    expect(result.formats).toEqual([
      { formatId: 'arena', sets: ['OLD_SET'], banlist: [] },
      { formatId: 'standard', sets: ['OLD_SET'], banlist: [] },
    ]);
  });
});
