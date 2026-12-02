import { expect, test } from 'bun:test';

import { announcementRuleId, type Config } from '@tcg-cards/model/legality/config';
import { computeCard } from '@tcg-cards/shared/legality/compute';
import { hearthstoneFormatFacts } from './bulk';

test('selects the newest completed imported build even when Battlegrounds is ongoing', async () => {
  const history = await import('./hearthstone-history-data');
  const latestImportedBuildNumber = history.latestImportedBuildNumber;
  expect(typeof latestImportedBuildNumber).toBe('function');
  if (typeof latestImportedBuildNumber !== 'function') {
    return;
  }

  expect(latestImportedBuildNumber([
    { buildNumber: 3000 },
    { buildNumber: 3100 },
    { buildNumber: 3200 },
  ])).toBe(3200);
  expect(latestImportedBuildNumber([])).toBeUndefined();
});

test('replays effective Battlegrounds card changes and retains unavailable status', async () => {
  const history = await import('./hearthstone-history-data');
  const replayBattlegroundsAnnouncements = history.replayBattlegroundsAnnouncements;
  const mergeBattlegroundsBanlist = history.mergeBattlegroundsBanlist;
  expect(typeof replayBattlegroundsAnnouncements).toBe('function');
  expect(typeof mergeBattlegroundsBanlist).toBe('function');
  if (typeof replayBattlegroundsAnnouncements !== 'function' || typeof mergeBattlegroundsBanlist !== 'function') {
    return;
  }

  const replay = replayBattlegroundsAnnouncements({
    today:         '2026-12-02',
    announcements: [{
      id:            'announcement-a',
      date:          '2026-12-01',
      effectiveDate: '2026-12-02',
      items:         [{
        order:         0,
        type:          'card_change',
        effectiveDate: null,
        format:        'battlegrounds',
        status:        'unavailable',
        cardId:        'card-a',
      }],
    }],
  });

  expect(replay.banlist).toEqual([{ cardId: 'card-a', status: 'unavailable' }]);
  expect(mergeBattlegroundsBanlist([
    { cardId: 'card-a', status: 'legal' },
    { cardId: 'card-b', status: 'minor' },
  ], replay.banlist)).toEqual([
    { cardId: 'card-a', status: 'unavailable' },
    { cardId: 'card-b', status: 'minor' },
  ]);

  const config: Config = {
    formats:      ['battlegrounds', 'standard'],
    overallRules: [],
    rules:        [
      { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
      {
        id:      '00000000-0000-4000-8000-000000000001', slug:    'marker', formats: ['battlegrounds'], cardIds: [], status:  'legal',
        payload: { condition: { kind: 'compare', field: 'card.battlegroundsHeroDraftable', operator: 'eq', value: 'true' } },
      },
      {
        id:      '00000000-0000-4000-8000-000000000002', slug:    'cross-format-status', formats: ['standard'], cardIds: [], status:  'minor',
        payload: { condition: { kind: 'formatStatus', format: 'battlegrounds', status: 'unavailable' } },
      },
    ],
  };
  const facts = {
    card:   { id: 'card-a', battlegroundsHeroDraftable: true },
    prints: [],
    ...hearthstoneFormatFacts([{ formatId: 'battlegrounds', sets: null, banlist: replay.banlist }]),
  };
  expect(computeCard('hearthstone', 'card-a', config, ['battlegrounds', 'standard'], facts).legalities).toEqual({
    battlegrounds: 'unavailable',
    standard:      'minor',
  });
});
