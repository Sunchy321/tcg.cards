import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupCardHistory } from './card-history';

test('groups events by announcement identity and preserves their formats and order', () => {
  const date = '2022-04-05';
  const name = '23.0';
  const arena = { announcementId: 'patch', id: 'arena-event', date, name, format: 'arena', type: 'set_change' } as const;
  const duel = { announcementId: 'patch', id: 'duel-event', date, name, format: 'duel', type: 'card_change' } as const;
  const update = { announcementId: 'other', id: 'update', date, name, format: null, type: 'card_update' } as const;

  assert.deepEqual(groupCardHistory([arena, update, duel]), [
    { id: 'patch', date, name, events: [arena, duel] },
    { id: 'other', date, name, events: [update] },
  ]);
});

test('shows the oldest announcement first and preserves the order within each date', () => {
  const first = { announcementId: 'old', id: 'first', date: '2022-04-05', name: '23.0', type: 'card_update' } as const;
  const second = { ...first, id: 'second' };
  const sameDate = { ...first, announcementId: 'same-date', id: 'same-date' };
  const recent = { ...first, announcementId: 'new', id: 'recent', date: '2024-04-01', name: '29.0' };

  assert.deepEqual(groupCardHistory([recent, first, second, sameDate], 'card').map(group => group.events), [
    [first, second],
    [sameDate],
    [recent],
  ]);
});

test('filters mixed announcements by change type and removes empty groups', () => {
  const date = '2022-04-05';
  const name = '23.0';
  const setEntry = { announcementId: 'patch', date, name, type: 'set_change' } as const;
  const restriction = { announcementId: 'patch', date, name, type: 'card_change' } as const;
  const buff = { announcementId: 'patch', date, name, type: 'card_update' } as const;
  const otherBuff = { ...buff, announcementId: 'other' };
  const history = [setEntry, restriction, buff, otherBuff];

  assert.deepEqual(groupCardHistory(history, 'availability').map(group => group.events), [[setEntry, restriction]]);
  assert.deepEqual(groupCardHistory(history, 'card').map(group => group.events), [[buff], [otherBuff]]);
  assert.deepEqual(groupCardHistory(history, 'all').map(group => group.events), [[setEntry, restriction, buff], [otherBuff]]);
  assert.deepEqual(groupCardHistory([setEntry, restriction], 'card'), []);
});
