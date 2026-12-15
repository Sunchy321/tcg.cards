import { describe, expect, test } from 'bun:test';

import { announcementRuleId, type Config, type PrintRule } from '@tcg-cards/model/legality/config';
import { battlegroundsTrinketPool, type Facts } from '@tcg-cards/model/legality/condition';
import type { ComparisonException } from '@tcg-cards/model/legality/comparison';
import { computeCard } from '@tcg-cards/shared/legality/compute';
import { computeLegalityBatch, hearthstoneFactsAtPatches, magicFormatFacts } from './bulk';
import type { BatchCard } from './bulk';
import { battlegroundsPoolFacts } from './hearthstone-pool-facts';
import { yugiohFormatFacts } from './yugioh-facts';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

describe('batch legality calculation', () => {
  const availableFormats = ['standard'];
  const formatNames = { standard: 'Standard' };
  const config: Config = {
    formats:      ['standard'],
    overallRules: [],
    rules:        [{ id: first, slug: 'ban-card-a', formats: ['standard'], cardIds: ['card-a'], status: 'banned', payload: {} }],
  };

  test('matches single-card calculation and reports only fallback formats', () => {
    const result = computeLegalityBatch({
      game:        'magic',
      config,
      availableFormats,
      formatNames,
      formatFacts: {},
      printRules:  [],
      cards:       [{
        cardId:     'card-a',
        version:    '',
        name:       'Card A',
        legalities: {},
        facts:      { category: 'normal' },
        prints:     [],
      }],
    });

    expect(result).toEqual({
      processedCards:   1,
      cardChanges:      [{ cardId: 'card-a', version: '', legalities: { standard: 'banned' } }],
      printChanges:     [],
      fallbackWarnings: [],
      fallbackCounts:   [],
      comparison:       { covered: 0, missing: 1, same: 0, explained: [], unresolved: [] },
    });
  });

  test('uses terminal format facts consistently for an old card and a later release', () => {
    const format = 'classic';
    const formatConfig: Config = {
      formats:      [format],
      overallRules: [],
      rules:        [{
        id:      first,
        slug:    'classic-card',
        formats: [format],
        cardIds: ['old-card'],
        status:  'legal',
        payload: { condition: { kind: 'compare', field: 'card.set', operator: 'eq', value: 'CLASSIC_SET' } },
      }, {
        id:      second,
        slug:    'after-classic',
        formats: [format],
        cardIds: ['new-card'],
        status:  'legal',
        payload: {},
      }],
    };
    const cards: BatchCard[] = [
      {
        cardId:              'old-card',
        version:             '',
        name:                'Old Card',
        legalities:          {},
        facts:               { set: 'CURRENT_SET', collectible: true },
        formatFactsByFormat: hearthstoneFactsAtPatches('old-card', { [format]: 900 }, {}, [
          { cardId: 'other-card', version: [900], set: 'WRONG_SET', type: 'minion', inBobsTavern: false, collectible: false, rarity: null, releaseDate: null },
          { cardId: 'old-card', version: [900], set: 'CLASSIC_SET', type: 'hero', inBobsTavern: true, collectible: true, rarity: 'legendary', releaseDate: '2020-01-01' },
          { cardId: 'old-card', version: [1000], set: 'CURRENT_SET', type: 'minion', inBobsTavern: false, collectible: true, rarity: 'legendary', releaseDate: '2024-01-01' },
        ]),
        prints: [],
      },
      {
        cardId:              'new-card',
        version:             '',
        name:                'New Card',
        legalities:          {},
        facts:               { set: 'CURRENT_SET', collectible: true },
        formatFactsByFormat: hearthstoneFactsAtPatches('new-card', { [format]: 900 }, {}, [
          { cardId: 'new-card', version: [1000], set: 'FUTURE_SET', type: 'minion', inBobsTavern: false, collectible: true, rarity: 'legendary', releaseDate: '2024-01-01' },
        ]),
        prints: [],
      },
    ];
    const batch = computeLegalityBatch({
      game:             'hearthstone',
      config:           formatConfig,
      availableFormats: [format],
      formatNames:      { [format]: 'Classic' },
      formatFacts:      {},
      cards,
    });

    expect(batch.cardChanges.map(({ cardId, legalities }) => ({ cardId, legalities }))).toEqual([
      { cardId: 'old-card', legalities: { [format]: 'legal' } },
      { cardId: 'new-card', legalities: { [format]: 'unavailable' } },
    ]);
    for (const card of cards) {
      const currentFacts = { card: card.facts, prints: [] };
      const change = batch.cardChanges.find(item => item.cardId === card.cardId);
      if (!change) {
        throw new Error(`Expected a result for ${card.cardId}`);
      }
      expect(computeCard('hearthstone', card.cardId, formatConfig, [format], currentFacts, currentFormat => card.formatFactsByFormat?.[currentFormat] ?? currentFacts).legalities)
        .toEqual(change.legalities);
    }
  });

  test('matches single-card and batch results for Battlegrounds markers, list membership, and announcements', () => {
    const format = 'battlegrounds';
    const poolId = '00000000-0000-4000-8000-000000000010';
    const formats = [format];
    const directFacts = battlegroundsPoolFacts([
      { cardId: 'spell-a', tagName: 'IS_BACON_POOL_SPELL', tagValue: 1, isReferenceTag: false },
      { cardId: 'blocked-hero', tagName: 'BACON_HERO_CAN_BE_DRAFTED', tagValue: 1, isReferenceTag: false },
    ], ['minion-a', 'spell-a', 'blocked-hero', 'manual-hero']);
    const config: Config = {
      formats,
      overallRules: [],
      rules:        [
        { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
        {
          id:      first,
          slug:    'minion-in-tavern',
          formats: [format],
          cardIds: [],
          status:  'legal',
          payload: { condition: { kind: 'compare', field: 'card.inBobsTavern', operator: 'eq', value: 'true' } },
        },
        {
          id:      second,
          slug:    'tavern-spell',
          formats: [format],
          cardIds: [],
          status:  'legal',
          payload: { condition: { kind: 'compare', field: 'card.battlegroundsTavernSpell', operator: 'eq', value: 'true' } },
        },
        {
          id:      '00000000-0000-4000-8000-000000000005',
          slug:    'draftable-hero',
          formats: [format],
          cardIds: [],
          status:  'legal',
          payload: { condition: { kind: 'compare', field: 'card.battlegroundsHeroDraftable', operator: 'eq', value: 'true' } },
        },
        {
          id:      '00000000-0000-4000-8000-000000000006',
          slug:    'manual-hero',
          formats: [format],
          cardIds: [],
          status:  'legal',
          payload: { condition: { kind: 'poolMember', poolId } },
        },
      ],
    };
    const cards = [
      { cardId: 'minion-a', inBobsTavern: true },
      { cardId: 'spell-a', inBobsTavern: false },
      { cardId: 'blocked-hero', inBobsTavern: false },
      { cardId: 'manual-hero', inBobsTavern: false },
    ].map(({ cardId, inBobsTavern }) => {
      const historyFacts = hearthstoneFactsAtPatches(cardId, { [format]: 1000 }, {}, [{
        cardId,
        version:     [1000],
        set:         'BATTLEGROUNDS',
        type:        cardId === 'spell-a' ? 'tavern_spell' : cardId.includes('hero') ? 'hero' : 'minion',
        collectible: false,
        rarity:      null,
        releaseDate: null,
        inBobsTavern,
      }])[format]!;
      const formatFactsByFormat: Record<string, Facts> = {
        [format]: {
          ...historyFacts,
          card:                  { ...historyFacts.card, ...directFacts[cardId] },
          classificationPoolIds: cardId === 'manual-hero' ? new Set([poolId]) : new Set<string>(),
          ...(cardId === 'blocked-hero' ? { formatBanlist: { [format]: { [cardId]: 'unavailable' } } } : {}),
        },
      };
      return {
        cardId,
        version:    '',
        name:       cardId,
        legalities: {},
        facts:      {},
        formatFactsByFormat,
        prints:     [],
      };
    });
    const batch = computeLegalityBatch({
      game:             'hearthstone',
      config,
      availableFormats: formats,
      formatNames:      { [format]: '战棋' },
      formatFacts:      {},
      cards,
    });

    expect(batch.cardChanges.map(({ cardId, legalities }) => ({ cardId, legalities }))).toEqual([
      { cardId: 'minion-a', legalities: { [format]: 'legal' } },
      { cardId: 'spell-a', legalities: { [format]: 'legal' } },
      { cardId: 'blocked-hero', legalities: { [format]: 'unavailable' } },
      { cardId: 'manual-hero', legalities: { [format]: 'legal' } },
    ]);
    for (const card of cards) {
      const facts = { card: card.facts, prints: [] };
      const batchChange = batch.cardChanges.find(change => change.cardId === card.cardId);
      if (!batchChange) {
        throw new Error(`Expected a result for ${card.cardId}`);
      }
      expect(computeCard('hearthstone', card.cardId, config, formats, facts, currentFormat => card.formatFactsByFormat[currentFormat] ?? facts).legalities)
        .toEqual(batchChange.legalities);
    }
  });

  test('passes manual-list facts to overall rules in batch calculation', () => {
    const format = 'battlegrounds';
    const poolId = '00000000-0000-4000-8000-000000000010';
    const config: Config = {
      formats:      [format],
      overallRules: [{
        id:      first,
        slug:    'manual-overall-pool',
        cardIds: [],
        status:  'minor',
        payload: { condition: { kind: 'poolMember', poolId } },
      }],
      rules: [],
    };
    const card = {
      cardId:                'hero-a', version:               '', name:                  'Hero A', legalities:            {}, facts:                 {},
      classificationPoolIds: new Set([poolId]), prints:                [],
    };
    const batch = computeLegalityBatch({
      game: 'hearthstone', config, availableFormats: [format], formatNames: { [format]: '战棋' }, formatFacts: {}, cards: [card],
    });
    const single = computeCard('hearthstone', 'hero-a', config, [format], {
      card: {}, prints: [], classificationPoolIds: new Set([poolId]),
    });

    expect(batch.cardChanges).toEqual([{ cardId: 'hero-a', version: '', legalities: 'minor' }]);
    expect(single.legalities).toBe('minor');
  });

  test('writes announcement points and updates cards whose points changed', () => {
    const formats = ['canadianhighlander', 'standard'];
    const banlist = [
      { cardId: 'card-a', status: 'score', score: 4, group: null },
      { cardId: 'card-b', status: 'score', score: null, group: null },
      { cardId: 'card-c', status: 'score', score: 2, group: null },
    ];
    const result = computeLegalityBatch({
      game:   'magic',
      config: {
        formats,
        overallRules: [],
        rules:        [
          { id: first, slug: 'override-card-c', formats: ['canadianhighlander'], cardIds: ['card-c'], status: 'banned', payload: {} },
          { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
          {
            id:      second,
            slug:    'scored-card',
            formats: ['standard'],
            cardIds: [],
            status:  'legal',
            payload: { condition: { kind: 'formatStatus', format: 'canadianhighlander', status: 'score' } },
          },
        ],
      },
      availableFormats:     formats,
      formatNames,
      formatFacts:          magicFormatFacts([{ formatId: 'canadianhighlander', sets: null, banlist }]),
      comparisonExceptions: [{ id: first, slug: 'scored-is-legal', computedStatus: 'score', scryfallStatus: 'legal', payload: {} }],
      cards:                [
        {
          cardId:             'card-a',
          version:            '',
          name:               'Card A',
          legalities:         { canadianhighlander: 'score:3', standard: 'legal' },
          scryfallLegalities: { canadianhighlander: 'legal' },
          facts:              {},
          prints:             [],
        },
        { cardId: 'card-b', version: '', name: 'Card B', legalities: {}, facts: {}, prints: [] },
        { cardId: 'card-c', version: '', name: 'Card C', legalities: {}, facts: {}, prints: [] },
      ],
    });

    expect(result.cardChanges).toEqual([
      { cardId: 'card-a', version: '', legalities: { canadianhighlander: 'score:4', standard: 'legal' } },
      { cardId: 'card-b', version: '', legalities: { canadianhighlander: 'score', standard: 'legal' } },
      { cardId: 'card-c', version: '', legalities: { canadianhighlander: 'banned', standard: 'unavailable' } },
    ]);
    expect(result.comparison.explained).toMatchObject([{ cardId: 'card-a', computedStatus: 'score' }]);
    expect(result.comparison.unresolved).toEqual([]);
  });

  test('records each unmatched card and format as a warning', () => {
    const result = computeLegalityBatch({
      game:        'hearthstone',
      config:      { formats: ['standard'], overallRules: [], rules: [] },
      availableFormats,
      formatNames,
      formatFacts: { formatSets: { standard: ['SET'] } },
      cards:       [{
        cardId:     'card-b',
        version:    '',
        name:       'Card B',
        legalities: { old: 'banned' },
        facts:      {},
        prints:     [],
      }],
    });

    expect(result.cardChanges).toEqual([{ cardId: 'card-b', version: '', legalities: { standard: 'unavailable' } }]);
    expect(result.fallbackWarnings).toEqual([{
      cardId:     'card-b',
      cardName:   'Card B',
      formatId:   'standard',
      formatName: 'Standard',
    }]);
    expect(result.comparison).toEqual({ covered: 0, missing: 0, same: 0, explained: [], unresolved: [] });
  });

  test('aggregates unmatched uncollectible cards by format and type', () => {
    const result = computeLegalityBatch({
      game:        'hearthstone',
      config:      { formats: ['standard'], overallRules: [], rules: [] },
      availableFormats,
      formatNames,
      formatFacts: {},
      cards:       [
        { cardId: 'token-a', version: '', name: 'Token A', legalities: {}, facts: { collectible: false, type: 'minion' }, prints: [] },
        { cardId: 'token-b', version: '', name: 'Token B', legalities: {}, facts: { collectible: false, type: 'minion' }, prints: [] },
        { cardId: 'token-c', version: '', name: 'Token C', legalities: {}, facts: { collectible: false, type: 'spell' }, prints: [] },
        { cardId: 'playable', version: '', name: 'Playable', legalities: {}, facts: { collectible: true, type: 'minion' }, prints: [] },
      ],
    });

    expect(result.fallbackWarnings).toEqual([{
      cardId:     'playable',
      cardName:   'Playable',
      formatId:   'standard',
      formatName: 'Standard',
    }]);
    expect(result.fallbackCounts).toEqual([
      { formatId: 'standard', formatName: 'Standard', type: 'minion', count: 2 },
      { formatId: 'standard', formatName: 'Standard', type: 'spell', count: 1 },
    ]);
  });

  test('does not return unchanged card or print values on a repeated run', () => {
    const printRules: PrintRule[] = [{ id: second, slug: 'print-rule', mode: 'overall', payload: {} }];
    const cards = [{
      cardId:     'card-a',
      version:    '',
      name:       'Card A',
      legalities: { standard: 'banned' },
      facts:      { category: 'normal' },
      prints:     [{
        cardId:     'card-a',
        version:    '',
        set:        'SET',
        number:     '1',
        lang:       'en',
        source:     '',
        legalities: 'unavailable',
        facts:      { set: 'SET', rarity: 'common' },
      }],
    }];

    const result = computeLegalityBatch({
      game:        'magic',
      config,
      availableFormats,
      formatNames,
      formatFacts: {},
      printRules,
      cards,
    });

    expect(result.cardChanges).toEqual([]);
    expect(result.printChanges).toEqual([]);
    expect(result.fallbackWarnings).toEqual([]);
    expect(result.comparison.missing).toBe(1);
  });

  test('computes overall print restrictions separately from card fallbacks', () => {
    const printRules: PrintRule[] = [{
      id:      second,
      slug:    'promo-print-rule',
      mode:    'overall',
      payload: { condition: { kind: 'compare', field: 'print.rarity', operator: 'eq', value: 'promo' } },
    }];
    const result = computeLegalityBatch({
      game:        'magic',
      config:      { formats: ['standard'], overallRules: [], rules: [] },
      availableFormats,
      formatNames,
      formatFacts: {},
      printRules,
      cards:       [{
        cardId:     'card-c',
        version:    '',
        name:       'Card C',
        legalities: {},
        facts:      {},
        prints:     [{
          cardId:     'card-c',
          version:    '',
          set:        'PROMO',
          number:     '1',
          lang:       'en',
          source:     '',
          legalities: {},
          facts:      { set: 'PROMO', rarity: 'promo' },
        }],
      }],
    });

    expect(result.cardChanges).toEqual([{ cardId: 'card-c', version: '', legalities: { standard: 'unavailable' } }]);
    expect(result.printChanges).toEqual([{
      cardId:     'card-c',
      version:    '',
      set:        'PROMO',
      number:     '1',
      lang:       'en',
      source:     '',
      legalities: 'unavailable',
    }]);
    expect(result.fallbackWarnings).toEqual([{
      cardId:     'card-c',
      cardName:   'Card C',
      formatId:   'standard',
      formatName: 'Standard',
    }]);
    expect(result.comparison.missing).toBe(1);
  });

  test('reports same, exactly excepted, and unexplained states in one batch', () => {
    const exception: ComparisonException = {
      id:             second,
      slug:           'card-a-exception',
      computedStatus: 'banned',
      scryfallStatus: 'legal',
      payload:        { condition: { kind: 'compare', field: 'card.id', operator: 'eq', value: 'card-a' } },
    };
    const result = computeLegalityBatch({
      game:   'magic',
      config: {
        formats:      ['standard'],
        overallRules: [],
        rules:        [
          { id: first, slug: 'ban-card-a', formats: ['standard'], cardIds: ['card-a'], status: 'banned', payload: {} },
          { id: '00000000-0000-4000-8000-000000000005', slug: 'legal-card-c', formats: ['standard'], cardIds: ['card-c'], status: 'legal', payload: {} },
        ],
      },
      availableFormats,
      formatNames,
      formatFacts:          {},
      printRules:           [],
      comparisonExceptions: [exception],
      cards:                [
        {
          cardId:             'card-a',
          version:            '',
          name:               'Card A',
          legalities:         {},
          scryfallLegalities: { standard: 'legal' },
          facts:              {},
          prints:             [],
        },
        {
          cardId:             'card-b',
          version:            '',
          name:               'Card B',
          legalities:         {},
          scryfallLegalities: { standard: 'banned' },
          facts:              {},
          prints:             [],
        },
        {
          cardId:             'card-c',
          version:            '',
          name:               'Card C',
          legalities:         {},
          scryfallLegalities: { standard: 'legal' },
          facts:              {},
          prints:             [],
        },
      ],
    });

    expect(result.cardChanges).toEqual([
      { cardId: 'card-a', version: '', legalities: { standard: 'banned' } },
      { cardId: 'card-b', version: '', legalities: { standard: 'unavailable' } },
      { cardId: 'card-c', version: '', legalities: { standard: 'legal' } },
    ]);
    expect(result.comparison).toEqual({
      covered:   3,
      missing:   0,
      same:      1,
      explained: [{
        cardId:         'card-a',
        cardName:       'Card A',
        formatId:       'standard',
        formatName:     'Standard',
        computedStatus: 'banned',
        scryfallStatus: 'legal',
      }],
      unresolved: [{
        cardId:         'card-b',
        cardName:       'Card B',
        formatId:       'standard',
        formatName:     'Standard',
        computedStatus: 'unavailable',
        scryfallStatus: 'banned',
      }],
    });
  });

  test('creates current Battlegrounds facts when the format has no terminal patch snapshot', async () => {
    const bulkModule = await import('./bulk');
    const attachHearthstonePoolFacts = bulkModule.attachHearthstonePoolFacts;
    expect(typeof attachHearthstonePoolFacts).toBe('function');
    if (typeof attachHearthstonePoolFacts !== 'function') {
      return;
    }

    const currentFacts: Facts = {
      card:          { type: 'minion', inBobsTavern: true, set: 'CURRENT', collectible: false },
      prints:        [],
      formatBanlist: { battlegrounds: { 'card-a': 'unavailable' } },
    };
    const poolFacts = {
      battlegroundsTavernSpell:   false,
      battlegroundsHeroDraftable: false,
      battlegroundsTrinketInPool: true,
      battlegroundsDarkGift:      false,
      classificationPoolIds:      new Set(['00000000-0000-4000-8000-000000000010']),
    };

    const attached = attachHearthstonePoolFacts(currentFacts, {}, poolFacts);
    expect(attached.formatFactsByFormat.battlegrounds).toMatchObject({
      card: {
        type:                       'minion',
        inBobsTavern:               true,
        battlegroundsTavernSpell:   false,
        battlegroundsHeroDraftable: false,
        battlegroundsTrinketInPool: true,
        battlegroundsDarkGift:      false,
      },
      formatBanlist: { battlegrounds: { 'card-a': 'unavailable' } },
    });
    const expectedPoolIds = new Set([...poolFacts.classificationPoolIds, battlegroundsTrinketPool.id]);
    expect(attached.facts.classificationPoolIds).toEqual(expectedPoolIds);
    expect(attached.formatFactsByFormat.battlegrounds.classificationPoolIds).toEqual(expectedPoolIds);
    expect(poolFacts.classificationPoolIds.has(battlegroundsTrinketPool.id)).toBe(false);
  });

  test('retains Hearthstone entity type at a historical format cutoff', () => {
    expect(hearthstoneFactsAtPatches('card-a', { classic: 900 }, {}, [{
      cardId:       'card-a',
      version:      [900],
      set:          'CLASSIC',
      type:         'hero',
      inBobsTavern: false,
      collectible:  false,
      rarity:       null,
      releaseDate:  null,
    }]).classic?.card).toMatchObject({ type: 'hero' });
  });

  test('matches single-card and batch results for Yu-Gi-Oh! and reports fallback warnings', () => {
    const formats = ['goat', 'ocg'];
    const yugiohConfig: Config = {
      formats,
      overallRules: [],
      rules:        [
        { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
        { id: first, slug: 'block-card-c', formats: ['ocg'], cardIds: ['card-c'], status: 'unavailable', payload: {} },
        { id: second, slug: 'allow', formats: [], cardIds: [], status: 'legal', payload: {} },
      ],
    };
    const formatFacts = yugiohFormatFacts([
      {
        formatId: 'goat',
        sets:     ['11101000'],
        banlist:  [{ cardId: 'card-a', status: 'banned', date: '2005-04-01' }],
      },
      { formatId: 'ocg', sets: null, banlist: [] },
    ]);
    const cards: BatchCard[] = [
      {
        cardId:     'card-a',
        version:    '',
        name:       'Card A',
        legalities: {},
        facts:      { id: 'card-a' },
        prints:     [],
      },
      {
        cardId:     'card-c',
        version:    '',
        name:       'Card C',
        legalities: { goat: 'legal', ocg: 'legal' },
        facts:      { id: 'card-c' },
        prints:     [],
      },
      {
        cardId:     'card-b',
        version:    '',
        name:       'Card B',
        legalities: { goat: 'legal', ocg: 'legal' },
        facts:      { id: 'card-b' },
        prints:     [],
      },
    ];

    const batch = computeLegalityBatch({
      game:             'yugioh',
      config:           yugiohConfig,
      availableFormats: formats,
      formatNames:      { goat: 'Goat', ocg: '标准 OCG' },
      formatFacts,
      cards,
    });

    expect(batch.cardChanges).toEqual([
      { cardId: 'card-a', version: '', legalities: { goat: 'banned', ocg: 'legal' } },
      { cardId: 'card-c', version: '', legalities: { goat: 'legal', ocg: 'unavailable' } },
    ]);
    expect(batch.fallbackWarnings).toEqual([]);
    for (const card of cards) {
      const change = batch.cardChanges.find(item => item.cardId === card.cardId);
      const expected = change?.legalities ?? card.legalities;
      expect(computeCard('yugioh', card.cardId, yugiohConfig, formats, {
        ...formatFacts,
        card:   { id: card.cardId },
        prints: [],
      }).legalities).toEqual(expected);
    }

    const fallback = computeLegalityBatch({
      game:             'yugioh',
      config:           { formats: ['ocg'], overallRules: [], rules: [] },
      availableFormats: ['ocg'],
      formatNames:      { ocg: '标准 OCG' },
      formatFacts:      {},
      cards:            [{
        cardId:     'card-a',
        version:    '',
        name:       'Card A',
        legalities: {},
        facts:      { id: 'card-a' },
        prints:     [],
      }],
    });
    expect(fallback.cardChanges).toEqual([{ cardId: 'card-a', version: '', legalities: { ocg: 'unavailable' } }]);
    expect(fallback.fallbackWarnings).toEqual([{
      cardId:     'card-a',
      cardName:   'Card A',
      formatId:   'ocg',
      formatName: '标准 OCG',
    }]);
  });

  test('matches single-card and batch results for Yu-Gi-Oh! card categories', () => {
    const formats = ['ocg-genesys'];
    const yugiohConfig: Config = {
      formats,
      overallRules: [],
      rules:        [
        {
          id:      first,
          slug:    'no-pendulum-or-link',
          formats,
          cardIds: [],
          status:  'unavailable',
          payload: {
            condition: {
              kind:     'and',
              children: [
                { kind: 'compare', field: 'card.typeMain', operator: 'contains', value: 'monster' },
                {
                  kind:     'or',
                  children: [
                    { kind: 'compare', field: 'card.typeSub', operator: 'contains', value: 'pendulum' },
                    { kind: 'compare', field: 'card.typeSub', operator: 'contains', value: 'link' },
                  ],
                },
              ],
            },
          },
        },
        { id: second, slug: 'allow', formats: [], cardIds: [], status: 'legal', payload: {} },
      ],
    };
    const cards: BatchCard[] = [
      {
        cardId:     'pendulum',
        version:    '',
        name:       'Pendulum',
        legalities: {},
        facts:      { id: 'pendulum', typeMain: ['monster'], typeSub: ['effect', 'pendulum'] },
        prints:     [],
      },
      {
        cardId:     'link',
        version:    '',
        name:       'Link',
        legalities: {},
        facts:      { id: 'link', typeMain: ['monster'], typeSub: ['effect', 'link'] },
        prints:     [],
      },
      {
        cardId:     'normal',
        version:    '',
        name:       'Normal',
        legalities: {},
        facts:      { id: 'normal', typeMain: ['monster'], typeSub: ['effect'] },
        prints:     [],
      },
    ];

    const batch = computeLegalityBatch({
      game:             'yugioh',
      config:           yugiohConfig,
      availableFormats: formats,
      formatNames:      { 'ocg-genesys': 'OCG Genesys' },
      formatFacts:      {},
      cards,
    });

    expect(batch.cardChanges).toEqual([
      { cardId: 'pendulum', version: '', legalities: { 'ocg-genesys': 'unavailable' } },
      { cardId: 'link', version: '', legalities: { 'ocg-genesys': 'unavailable' } },
      { cardId: 'normal', version: '', legalities: { 'ocg-genesys': 'legal' } },
    ]);
    expect(batch.fallbackWarnings).toEqual([]);
    for (const card of cards) {
      const change = batch.cardChanges.find(item => item.cardId === card.cardId);
      const expected = change?.legalities ?? card.legalities;
      expect(computeCard('yugioh', card.cardId, yugiohConfig, formats, {
        card:   card.facts,
        prints: [],
      }).legalities).toEqual(expected);
    }
  });

  test('matches single-card and batch results for Yu-Gi-Oh! materialized announcement points', () => {
    const formats = ['trinity'];
    const yugiohConfig: Config = {
      formats,
      overallRules: [],
      rules:        [
        { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
        { id: first, slug: 'allow', formats: [], cardIds: [], status: 'legal', payload: {} },
      ],
    };
    const formatFacts = yugiohFormatFacts([{
      formatId: 'trinity',
      sets:     null,
      banlist:  [
        { cardId: 'pointed', status: 'score', score: 0.5, date: '2026-01-01' },
        { cardId: 'banned', status: 'banned', date: '2026-01-01' },
      ],
    }]);
    const cards: BatchCard[] = [
      {
        cardId:     'pointed',
        version:    '',
        name:       'Pointed',
        legalities: {},
        facts:      { id: 'pointed' },
        prints:     [],
      },
      {
        cardId:     'banned',
        version:    '',
        name:       'Banned',
        legalities: {},
        facts:      { id: 'banned' },
        prints:     [],
      },
      {
        cardId:     'ordinary',
        version:    '',
        name:       'Ordinary',
        legalities: {},
        facts:      { id: 'ordinary' },
        prints:     [],
      },
    ];

    const batch = computeLegalityBatch({
      game:             'yugioh',
      config:           yugiohConfig,
      availableFormats: formats,
      formatNames:      { trinity: 'Trinity' },
      formatFacts,
      cards,
    });

    expect(batch.cardChanges).toEqual([
      { cardId: 'pointed', version: '', legalities: { trinity: 'score:0.5' } },
      { cardId: 'banned', version: '', legalities: { trinity: 'banned' } },
      { cardId: 'ordinary', version: '', legalities: { trinity: 'legal' } },
    ]);
    for (const card of cards) {
      const change = batch.cardChanges.find(item => item.cardId === card.cardId);
      expect(computeCard('yugioh', card.cardId, yugiohConfig, formats, {
        ...formatFacts,
        card:   card.facts,
        prints: [],
      }).legalities).toEqual(change!.legalities);
    }
  });
});
