import { expect, test } from 'bun:test';

import { announcementRuleId, type Config } from '@tcg-cards/model/legality/config';
import { computeLegalityBatch, type BatchCard } from './bulk';
import { compareHearthstonePool, hearthstoneCardClientPool, hearthstoneClientMarkers, hearthstoneClientPool, hearthstoneComparisonBuilds } from './hearthstone-comparison';
import { replayBattlegroundsAnnouncements, selectHearthstoneTerminalPatch } from './hearthstone-history';
import { replayConstructedAnnouncements } from '../hearthstone/announcement/apply-constructed';

const announcementRule = { id: announcementRuleId, slug: 'announcement', kind: 'announcement' } as const;
const fallbackRule = { id: '10000000-0000-4000-8000-000000000002', slug: 'pool', status: 'legal', formats: [], cardIds: [], payload: {} };

/** Builds one batch card with source eligibility already resolved at the selected build. */
function card(cardId: string, clientPool: BatchCard['hearthstoneClientPool']): BatchCard {
  return { cardId, name: cardId, version: '', legalities: {}, facts: {}, prints: [], hearthstoneClientPool: clientPool };
}

test('locates the effective announcements for the eleven marked heroes in local build 256589', () => {
  const groups = [
    { id: '29.2', date: '2024-04-11', status: 'unavailable', ids: ['BG24_HERO_100', 'BG25_HERO_105'] },
    { id: '19.2', date: '2020-12-14', status: 'unavailable', ids: ['TB_BaconShop_HERO_21'] },
    { id: '34.4.2', date: '2026-01-27', status: 'banned', ids: ['BG33_HERO_001'] },
    { id:     '36.6.1', date:   '2026-09-22', status: 'banned_in_card_pool', ids:    [
      'BG23_HERO_306', 'BG25_HERO_103', 'BG34_HERO_000', 'BG34_HERO_004', 'TB_BaconShop_HERO_22',
      'TB_BaconShop_HERO_33', 'TB_BaconShop_HERO_93',
    ] },
    { id: 'future', date: '2026-11-04', status: 'legal', ids: ['BG24_HERO_100'] },
  ];
  const replay = replayBattlegroundsAnnouncements({
    today:         '2026-11-03',
    announcements: groups.map(group => ({
      id:            group.id, date:          group.date, effectiveDate: null,
      items:         group.ids.map((cardId, order) => ({
        cardId, order, type: 'card_change', effectiveDate: null, status: group.status, format: 'battlegrounds',
      })),
    })),
  });
  const config: Config = { formats: ['battlegrounds'], overallRules: [], rules: [announcementRule, fallbackRule] };
  const input = {
    game:                           'hearthstone' as const, config, availableFormats:               config.formats, formatNames:                    {},
    formatFacts:                    { formatBanlist: { battlegrounds: Object.fromEntries(replay.banlist.map(item => [item.cardId, item.status])) } },
    hearthstoneAnnouncementSources: { battlegrounds: replay.cardSources },
    cards:                          groups.slice(0, -1).flatMap(group => group.ids.map(id => card(id, { battlegrounds: true }))),
  };
  const result = computeLegalityBatch(input);
  // A pool-status announcement that says "unavailable" while the client still lists
  // the hero in the pool is a mismatch, not an explanation.
  expect(result.hearthstoneComparison?.unresolved).toHaveLength(3);
  expect(result.hearthstoneComparison?.explained).toHaveLength(8);
  expect(result.cardChanges.find(item => item.cardId === 'BG33_HERO_001')?.legalities).toEqual({ battlegrounds: 'banned' });

  const reordered = computeLegalityBatch({ ...input, config: { ...config, rules: [fallbackRule, announcementRule] } });
  expect(reordered.hearthstoneComparison?.same).toBe(11);

  const redundant = computeLegalityBatch({
    ...input,
    config: { ...config, rules: [announcementRule, { ...fallbackRule, status: 'minor' }] },
  });
  expect(redundant.hearthstoneComparison?.explained).toHaveLength(0);
  expect(redundant.hearthstoneComparison?.unresolved).toHaveLength(11);
});

test('explains only restriction statuses and ignores markers of a switched-off mechanic', () => {
  const config: Config = { formats: ['battlegrounds'], overallRules: [], rules: [announcementRule, fallbackRule] };
  const base = {
    game:                           'hearthstone' as const,
    config,
    availableFormats:               config.formats,
    formatNames:                    {},
    hearthstoneAnnouncementSources: {},
  };

  const unavailable = computeLegalityBatch({
    ...base,
    formatFacts: { formatBanlist: { battlegrounds: { BG_A: 'unavailable' } } },
    cards:       [card('BG_A', { battlegrounds: true })],
  });
  expect(unavailable.hearthstoneComparison?.unresolved).toHaveLength(1);

  const banned = computeLegalityBatch({
    ...base,
    formatFacts:                    { formatBanlist: { battlegrounds: { BG_B: 'banned' } } },
    hearthstoneAnnouncementSources: { battlegrounds: new Map([['BG_B', { id: 'ban', effectiveDate: '2026-08-01' }]]) },
    cards:                          [card('BG_B', { battlegrounds: true })],
  });
  expect(banned.hearthstoneComparison?.explained).toHaveLength(1);
  expect(banned.hearthstoneComparison?.unresolved).toHaveLength(0);

  const trinket = { ...card('BG_T', { battlegrounds: true }), facts: { type: 'trinket' } };
  const switchedOff = computeLegalityBatch({
    ...base,
    formatFacts: { formatBanlist: { battlegrounds: { BG_T: 'unavailable' } }, enabledMechanics: new Set<string>() },
    cards:       [trinket],
  });
  expect(switchedOff.hearthstoneComparison?.same).toBe(1);

  const switchedOn = computeLegalityBatch({
    ...base,
    formatFacts: { formatBanlist: { battlegrounds: { BG_T: 'unavailable' } }, enabledMechanics: new Set(['trinket']) },
    cards:       [trinket],
  });
  expect(switchedOn.hearthstoneComparison?.unresolved).toHaveLength(1);
});

test('uses Classic terminal entities and distinguishes all four report outcomes', () => {
  const formatId = 'classic' as const;
  const terminal = selectHearthstoneTerminalPatch('2023-06-26', [
    { buildNumber: 1, releaseDate: '2023-06-25' },
    { buildNumber: 2, releaseDate: '2023-06-26' },
    { buildNumber: 3, releaseDate: '2023-06-27' },
  ]);
  expect(terminal?.buildNumber).toBe(2);
  const builds = hearthstoneComparisonBuilds([formatId], { classic: terminal!.buildNumber }, 3);
  const replay = replayConstructedAnnouncements({
    formatIds:     [formatId], today:         '2023-06-27', formatCutoffs: { classic: '2023-06-26' },
    announcements: [{
      id:            'classic-ban', date:          '2023-06-26', effectiveDate: null,
      items:         [
        { order: 0, type: 'set_change', effectiveDate: null, format: formatId, status: 'legal', score: null, group: null, cardId: null, setId: 'VANILLA' },
        { order: 1, type: 'card_change', effectiveDate: null, format: formatId, status: 'banned', score: null, group: null, cardId: 'banned', setId: null },
        { order: 2, type: 'set_change', effectiveDate: '2023-06-27', format: formatId, status: 'unavailable', score: null, group: null, cardId: null, setId: 'VANILLA' },
      ],
    }],
  });
  const sets = replay.formats.find(format => format.formatId === formatId)?.sets;
  expect(sets).toEqual(['VANILLA']);
  const cardIds = ['same', 'manual', 'banned', 'unresolved', 'late'];
  const config: Config = {
    formats:      [formatId], overallRules: [], rules:        [
      announcementRule,
      { ...fallbackRule, cardIds: ['same', 'banned'] },
      { ...fallbackRule, id: '10000000-0000-4000-8000-000000000003', slug: 'derived', status: 'derived' },
    ],
  };
  const input = {
    game:                           'hearthstone' as const, config, availableFormats:               [formatId], formatNames:                    {},
    formatFacts:                    { formatBanlist: { classic: { banned: 'banned' } }, formatSets: { classic: sets ?? [] } },
    hearthstoneAnnouncementSources: replay.cardSourcesByFormat,
    cards:                          cardIds.map(id => {
      const entities = id === 'late'
        ? [{ version: [3], set: 'VANILLA', type: 'minion' }]
        : [{ version: [2], set: 'VANILLA', type: 'minion' }, { version: [3], set: 'OTHER', type: 'minion' }];
      const markers = hearthstoneClientMarkers([{ cardId: id, tagName: 'COLLECTIBLE', tagValue: 1, isReferenceTag: false }]);
      return card(id, hearthstoneCardClientPool(id, entities, builds, new Map([[2, markers], [3, markers]]), { classic: sets ?? [] }));
    }),
  };
  const exceptions = [{ cardId: 'manual', formatId, computedStatus: 'derived', clientInPool: true }] as const;
  const result = computeLegalityBatch({ ...input, hearthstoneComparisonExceptions: [...exceptions] });
  expect(result.hearthstoneComparison).toMatchObject({
    same:       1, missing:    1,
    explained:  [{ cardId: 'manual' }, { cardId: 'banned', announcement: { id: 'classic-ban' } }],
    unresolved: [{ cardId: 'unresolved' }],
  });
  expect(result.cardChanges).toEqual(computeLegalityBatch(input).cardChanges);
  const differentStatus = computeLegalityBatch({
    ...input,
    hearthstoneComparisonExceptions: [{ ...exceptions[0], computedStatus: 'minor' }],
  });
  expect(differentStatus.hearthstoneComparison?.unresolved.map(item => item.cardId)).toEqual(['manual', 'unresolved']);
});

test('compares explicit applicable client markers and only treats legal as direct entry', () => {
  const markerRows = [
    { cardId: 'minion', tagName: 'IS_BACON_POOL_MINION', tagValue: 0, isReferenceTag: false },
    { cardId: 'spell', tagName: 'IS_BACON_POOL_SPELL', tagValue: 1, isReferenceTag: false },
    { cardId: 'reference', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 1, isReferenceTag: true },
  ];
  const markers = hearthstoneClientMarkers(markerRows);
  expect(hearthstoneClientPool('battlegrounds', { type: 'minion', set: 'BG' }, markers.get('minion'))).toBe(false);
  expect(hearthstoneClientPool('battlegrounds', { type: 'spell', set: 'BG' }, markers.get('spell'))).toBe(true);
  expect(hearthstoneClientPool('battlegrounds', { type: 'hero', set: 'BG' }, markers.get('reference'))).toBeUndefined();
  expect(hearthstoneClientPool('battlegrounds', { type: 'weapon', set: 'BG' }, markers.get('minion'))).toBeUndefined();
  for (const formatId of ['standard', 'wild', 'twist', 'classic'] as const) {
    expect(hearthstoneClientPool(formatId, { type: 'minion', set: 'SET' }, { COLLECTIBLE: true }, ['SET'])).toBe(true);
  }
  const report = compareHearthstonePool(
    card('minion', { battlegrounds: false }),
    'minor',
    [{ formatId: 'battlegrounds', formatName: 'Battlegrounds' }],
    new Set(), () => ({}),
  );
  expect(report.same).toBe(1);
});

test('links a Wild announcement that changes the result of a Standard rule', () => {
  const formats = ['standard', 'wild'];
  const config: Config = {
    formats,
    overallRules: [],
    rules:        [
      announcementRule,
      {
        id:      '10000000-0000-4000-8000-000000000004',
        slug:    'standard-follows-wild',
        formats: ['standard'],
        cardIds: [],
        status:  'unavailable',
        payload: { condition: { kind: 'formatStatus', format: 'wild', status: 'banned' } },
      },
      fallbackRule,
    ],
  };
  const announcement = { id: 'wild-ban', effectiveDate: '2026-11-01' };
  const result = computeLegalityBatch({
    game:                           'hearthstone', config, availableFormats:               formats, formatNames:                    {},
    formatFacts:                    { formatBanlist: { wild: { example: 'banned' } } },
    hearthstoneAnnouncementSources: { wild: new Map([['example', announcement]]) },
    cards:                          [card('example', { standard: true, wild: true })],
  });
  expect(result.hearthstoneComparison?.explained.map(item => [item.formatId, item.announcement])).toEqual([
    ['standard', announcement],
    ['wild', announcement],
  ]);
});
