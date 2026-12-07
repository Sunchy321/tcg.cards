import { expect, test } from 'bun:test';

import { announcementRuleId, type Config } from '@tcg-cards/model/legality/config';
import { battlegroundsTrinketPool } from '@tcg-cards/model/legality/condition';
import { assertClassificationPoolsExist } from '@tcg-cards/shared/legality/condition';
import { computeCard } from '@tcg-cards/shared/legality/compute';
import { parseConfig } from '@tcg-cards/shared/legality/config';
import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { loadHearthstoneLegalityHistory } from './hearthstone-history-data';
import { attachHearthstonePoolFacts, createLegalityBatchCalculator, hearthstoneFormatFacts } from './bulk';
import {
  latestImportedBuildNumber,
  mergeBattlegroundsBanlist,
  replayBattlegroundsAnnouncements,
  unusedBattlegroundsMechanics,
} from './hearthstone-history';

test('replays only effective Battlegrounds mechanic toggles in announcement order', () => {
  const result = replayBattlegroundsAnnouncements({
    today:         '2026-12-02',
    formatCutoff:  '2026-12-01',
    announcements: [{
      id:            'announcement-a',
      date:          '2026-11-29',
      effectiveDate: '2026-11-30',
      items:         [
        { order: 3, type: 'rule_change', effectiveDate: '2026-12-02', format: 'battlegrounds', status: null, cardId: null, ruleId: 'trinket:on' },
        { order: 1, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'trinket:off' },
        { order: 0, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'trinket:on' },
        { order: 2, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'anomaly:on' },
        { order: 4, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'season:14' },
        { order: 5, type: 'rule_change', effectiveDate: null, format: 'standard', status: null, cardId: null, ruleId: 'other:on' },
      ],
    }],
  });

  expect(result.enabledMechanics).toEqual(new Set(['anomaly']));
  expect(result.banlist).toEqual([]);
});

test('switching a mechanic off closes the content its groups listed', () => {
  const result = replayBattlegroundsAnnouncements({
    today:         '2026-12-02',
    announcements: [{
      id:            'announcement-a',
      date:          '2026-04-13',
      effectiveDate: '2026-04-14',
      items:         [
        { order: 0, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'trinket:on' },
        { order: 1, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_TRINKET_A', group: 'bg_trinket' },
        { order: 2, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_MINION_A', group: 'bg_minion' },
      ],
    }, {
      id:            'announcement-b',
      date:          '2026-11-23',
      effectiveDate: '2026-12-01',
      items:         [
        { order: 0, type: 'rule_change', effectiveDate: null, format: 'battlegrounds', status: null, cardId: null, ruleId: 'trinket:off' },
      ],
    }],
  });

  expect(result.enabledMechanics).toEqual(new Set());
  expect(result.banlist).toEqual([
    { cardId: 'BG_MINION_A', status: 'legal' },
    { cardId: 'BG_TRINKET_A', status: 'unavailable' },
  ]);
});

test('a #full entry closes every card its group listed earlier, then later entries re-open', () => {
  const result = replayBattlegroundsAnnouncements({
    today:         '2026-12-02',
    announcements: [{
      id:            'announcement-a',
      date:          '2026-08-03',
      effectiveDate: '2026-08-04',
      items:         [
        { order: 0, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_ANOMALY_A', group: 'bg_anomaly' },
        { order: 1, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_ANOMALY_B', group: 'bg_anomaly' },
        { order: 2, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_MINION_A', group: 'bg_minion' },
      ],
    }, {
      id:            'announcement-b',
      date:          '2026-09-01',
      effectiveDate: '2026-09-01',
      items:         [
        { order: 0, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'unavailable', cardId: '#full', group: 'bg_anomaly' },
        { order: 1, type: 'card_change', effectiveDate: null, format: 'battlegrounds', status: 'legal', cardId: 'BG_ANOMALY_A', group: 'bg_anomaly' },
      ],
    }],
  });

  expect(result.banlist).toEqual([
    { cardId: 'BG_ANOMALY_A', status: 'legal' },
    { cardId: 'BG_ANOMALY_B', status: 'unavailable' },
    { cardId: 'BG_MINION_A', status: 'legal' },
  ]);
  expect(result.warnings).toEqual([]);
});

test('configured rules use automatic trinket membership and manual anomaly membership in preview and batch', () => {
  const poolId = '00000000-0000-4000-8000-000000000010';
  const config: Config = {
    formats:      ['battlegrounds', 'standard'],
    overallRules: [],
    rules:        [{ id: announcementRuleId, slug: 'announcement', kind: 'announcement' }, {
      id:      '00000000-0000-4000-8000-000000000002',
      slug:    'trinkets',
      formats: ['battlegrounds'],
      cardIds: [],
      status:  'minor',
      payload: { condition: {
        kind:     'and',
        children: [
          { kind: 'mechanicEnabled', mechanic: 'trinket' },
          { kind: 'poolMember', poolId: battlegroundsTrinketPool.id },
        ],
      } },
    }, {
      id:      '00000000-0000-4000-8000-000000000001',
      slug:    'anomalies',
      formats: ['battlegrounds', 'standard'],
      cardIds: [],
      status:  'minor',
      payload: { condition: {
        kind:     'and',
        children: [
          { kind: 'mechanicEnabled', mechanic: 'anomaly' },
          { kind: 'poolMember', poolId },
        ],
      } },
    }],
  };
  expect(() => assertClassificationPoolsExist(config, new Set([poolId]))).not.toThrow();
  const cards = [
    { card: { id: 'inactive', type: 'trinket', battlegroundsTrinketInPool: false }, prints: [] },
    { card: { id: 'active', type: 'trinket', battlegroundsTrinketInPool: true }, prints: [] },
    { card: { id: 'removed', type: 'trinket', battlegroundsTrinketInPool: true }, prints: [] },
    { card: { id: 'listed', type: 'anomaly', battlegroundsTrinketInPool: false }, prints: [], classificationPoolIds: new Set([poolId]) },
  ];
  const expectedWhileEnabled: Record<string, string> = {
    inactive: 'unavailable', active: 'minor', removed: 'unavailable', listed: 'minor',
  };
  for (const enabled of [true, false]) {
    const formatFacts = {
      enabledMechanics: new Set(enabled ? ['trinket', 'anomaly'] : []),
      formatBanlist:    { battlegrounds: { removed: 'unavailable' } },
    };
    const batch = createLegalityBatchCalculator({
      game:             'hearthstone',
      config,
      availableFormats: config.formats,
      formatNames:      {},
      formatFacts,
    })(cards.map(card => {
      const attached = attachHearthstonePoolFacts(card, {}, {
        battlegroundsTrinketInPool: card.card.battlegroundsTrinketInPool,
        battlegroundsHeroDraftable: false,
        battlegroundsTavernSpell:   false,
        battlegroundsDarkGift:      false,
        classificationPoolIds:      card.classificationPoolIds ?? new Set(),
      });
      return {
        cardId:                card.card.id,
        version:               '1',
        name:                  card.card.id,
        legalities:            {},
        facts:                 attached.facts.card,
        prints:                [],
        classificationPoolIds: attached.facts.classificationPoolIds,
        formatFactsByFormat:   attached.formatFactsByFormat,
      };
    }));
    for (const card of cards) {
      const trialFacts = attachHearthstonePoolFacts({ ...card, ...formatFacts }, {}, {
        battlegroundsTrinketInPool: card.card.battlegroundsTrinketInPool,
        battlegroundsHeroDraftable: false,
        battlegroundsTavernSpell:   false,
        battlegroundsDarkGift:      false,
        classificationPoolIds:      card.classificationPoolIds ?? new Set(),
      });
      const preview = computeCard('hearthstone', card.card.id, config, config.formats, trialFacts.facts,
        format => trialFacts.formatFactsByFormat[format] ?? trialFacts.facts);
      expect(trialFacts.facts.classificationPoolIds?.has(battlegroundsTrinketPool.id)).toBe(card.card.battlegroundsTrinketInPool);
      expect(preview.legalities).toEqual({
        battlegrounds: enabled ? expectedWhileEnabled[card.card.id] : 'unavailable',
        standard:      'unavailable',
      });
      expect(batch.cardChanges.find(change => change.cardId === card.card.id)?.legalities).toEqual(preview.legalities);
    }
  }
});

test('reports enabled mechanics unless a rule in Battlegrounds reads them', () => {
  const config = parseConfig({
    formats:      ['battlegrounds', 'standard'],
    overallRules: [],
    rules:        [
      {
        id:      '00000000-0000-4000-8000-000000000001',
        slug:    'gifts',
        formats: [],
        cardIds: [],
        status:  'minor',
        payload: { condition: { kind: 'and', children: [{ kind: 'mechanicEnabled', mechanic: 'dark-gift' }] } },
      },
      {
        id:      '00000000-0000-4000-8000-000000000002',
        slug:    'other-format',
        formats: ['standard'],
        cardIds: [],
        status:  'minor',
        payload: { condition: { kind: 'mechanicEnabled', mechanic: 'anomaly' } },
      },
    ],
  }, 'hearthstone', ['battlegrounds', 'standard']);
  const enabled = new Set(['trinket', 'anomaly', 'dark-gift']);
  expect(unusedBattlegroundsMechanics(config, enabled)).toEqual(['anomaly', 'trinket']);
  expect(enabled).toEqual(new Set(['trinket', 'anomaly', 'dark-gift']));
  expect(unusedBattlegroundsMechanics({ ...config, formats: ['standard'] }, enabled)).toEqual([]);
});

test('selects the newest completed imported build even when Battlegrounds is ongoing', () => {
  expect(latestImportedBuildNumber([
    { buildNumber: 3000 },
    { buildNumber: 3100 },
    { buildNumber: 3200 },
  ])).toBe(3200);
  expect(latestImportedBuildNumber([])).toBeUndefined();
});

test('replays effective Battlegrounds card changes and retains unavailable status', () => {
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

test('keeps replayed Battlegrounds adjustments when no format metadata has been saved', async () => {
  const resultSets = [
    [],
    [{ id: 'patch-notes', name: 'Patch notes', effectiveDate: null, date: '2026-11-01' }],
    [{
      announcementId: 'patch-notes', order:          0, cardId:         'hero-a', type:           'card_change', format:         'battlegrounds',
      effectiveDate:  null, status:         'unavailable',
    }],
    [{ buildNumber: 256589, releaseDate: '2026-11-03' }],
  ];
  const database = {
    select() {
      const rows = Promise.resolve(resultSets.shift());
      return { from: () => Object.assign(rows, { orderBy: () => rows, where: () => rows }) };
    },
  };
  const history = await loadHearthstoneLegalityHistory(database as unknown as LocalDb, ['battlegrounds'], undefined, '2026-11-03');
  expect(history.formatFacts.formatBanlist?.battlegrounds).toEqual({ 'hero-a': 'unavailable' });
  expect(history.cardAnnouncementSources?.battlegrounds?.get('hero-a'))
    .toEqual({ id: 'patch-notes', effectiveDate: '2026-11-01', name: 'Patch notes' });
});
