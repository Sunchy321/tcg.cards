import { describe, expect, test } from 'bun:test';

import { announcementRuleId, type Config, type PrintRule } from '@tcg-cards/model/legality/config';
import type { ComparisonException } from '@tcg-cards/model/legality/comparison';
import { computeCard } from '@tcg-cards/shared/legality/compute';
import { computeLegalityBatch, hearthstoneFactsAtPatches, magicFormatFacts } from './bulk';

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
    const cards = [
      {
        cardId:              'old-card',
        version:             '',
        name:                'Old Card',
        legalities:          {},
        facts:               { set: 'CURRENT_SET', collectible: true },
        formatFactsByFormat: hearthstoneFactsAtPatches('old-card', { [format]: 900 }, {}, [
          { cardId: 'other-card', version: [900], set: 'WRONG_SET', collectible: false, rarity: null, releaseDate: null },
          { cardId: 'old-card', version: [900], set: 'CLASSIC_SET', collectible: true, rarity: 'legendary', releaseDate: '2020-01-01' },
          { cardId: 'old-card', version: [1000], set: 'CURRENT_SET', collectible: true, rarity: 'legendary', releaseDate: '2024-01-01' },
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
          { cardId: 'new-card', version: [1000], set: 'FUTURE_SET', collectible: true, rarity: 'legendary', releaseDate: '2024-01-01' },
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
          legalities:         { canadianhighlander: 'score-3', standard: 'legal' },
          scryfallLegalities: { canadianhighlander: 'legal' },
          facts:              {},
          prints:             [],
        },
        { cardId: 'card-b', version: '', name: 'Card B', legalities: {}, facts: {}, prints: [] },
        { cardId: 'card-c', version: '', name: 'Card C', legalities: {}, facts: {}, prints: [] },
      ],
    });

    expect(result.cardChanges).toEqual([
      { cardId: 'card-a', version: '', legalities: { canadianhighlander: 'score-4', standard: 'legal' } },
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
});
