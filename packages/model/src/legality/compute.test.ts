import { describe, expect, test } from 'bun:test';

import type { Config, Game } from './config';
import { computeCard } from './compute';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

/** Exercises the same observable behavior for both games. */
function cases(game: Game, extension: string) {
  describe(game, () => {
    const formats = ['standard', 'wild'];
    const config: Config = {
      formats:      ['standard'],
      overallRules: [],
      rules:        [
        { id: first, formats: ['standard'], cardIds: ['card-a'], status: 'legal', payload: {} },
        { id: second, formats: ['standard'], cardIds: ['card-a'], status: extension, payload: {} },
      ],
    };

    test('first matching rule wins after reordering', () => {
      expect(computeCard(game, 'card-a', config, formats).legalities).toEqual({ standard: 'legal' });
      expect(computeCard(game, 'card-a', { ...config, rules: [...config.rules].reverse() }, formats).legalities).toEqual({ standard: extension });
    });

    test('overall rule applies its status to every selected format before format rules', () => {
      const result = computeCard(game, 'card-a', {
        formats:      ['standard', 'wild'],
        overallRules: [{ id: first, cardIds: ['card-a'], status: extension, payload: {} }],
        rules:        [{ id: second, formats: [], cardIds: [], status: 'banned', payload: {} }],
      }, formats);

      expect(result).toEqual({
        overallStatus:   extension,
        legalities:      { standard: extension, wild: extension },
        fallbackFormats: [],
      });
    });

    test('omits unselected formats and reports fixed fallback', () => {
      expect(computeCard(game, 'card-a', { ...config, rules: [] }, formats)).toEqual({
        overallStatus:   null,
        legalities:      { standard: 'legal' },
        fallbackFormats: ['standard'],
      });
    });

    test('unrestricted rules apply across selected cards and formats', () => {
      const result = computeCard(game, 'card-b', {
        formats:      ['standard', 'wild'],
        overallRules: [],
        rules:        [{ id: first, formats: [], cardIds: [], status: extension, payload: {} }],
      }, formats);
      expect(result).toEqual({
        overallStatus:   null,
        legalities:      { standard: extension, wild: extension },
        fallbackFormats: [],
      });
    });

    test('a format restriction leaves other selected formats at fallback', () => {
      const result = computeCard(game, 'card-a', config, formats);
      expect(result).toEqual({ overallStatus: null, legalities: { standard: 'legal' }, fallbackFormats: [] });
      expect(computeCard(game, 'card-a', { ...config, formats: ['standard', 'wild'] }, formats)).toEqual({
        overallStatus:   null,
        legalities:      { standard: 'legal', wild: 'legal' },
        fallbackFormats: ['wild'],
      });
    });

    test('rejects a status belonging to another game', () => {
      expect(() => computeCard(game, 'card-a', {
        ...config,
        rules: [{ ...config.rules[0]!, status: game === 'magic' ? 'minor' : 'restricted' }],
      }, formats)).toThrow();
    });
  });
}

cases('magic', 'restricted');
cases('hearthstone', 'minor');

describe('composite print conditions', () => {
  const formats = ['pauper'];
  const common = { set: 'ONE', rarity: 'common', releaseDate: '2024-01-01' };
  const rare = { set: 'TWO', rarity: 'rare', releaseDate: '2024-02-01' };
  const condition = {
    kind:  'anyPrint' as const,
    child: {
      kind:     'and' as const,
      children: [
        { kind: 'compare' as const, field: 'print.rarity', operator: 'eq' as const, value: 'common' },
        { kind: 'not' as const, child: { kind: 'compare' as const, field: 'print.set', operator: 'eq' as const, value: 'ONE' } },
      ],
    },
  };

  const config: Config = {
    formats,
    overallRules: [],
    rules:        [
      { id: first, formats: [], cardIds: [], status: 'legal', payload: { condition } },
      { id: second, formats: [], cardIds: [], status: 'banned', payload: {} },
    ],
  };

  test('one eligible print wins even when another print is rare', () => {
    const anyCommon = { ...condition, child: { ...condition.child, children: condition.child.children.slice(0, 1) } };
    const value = { ...config, rules: [{ ...config.rules[0]!, payload: { condition: anyCommon } }, config.rules[1]!] };
    expect(computeCard('magic', 'card-a', value, formats, { card: { id: 'card-a' }, prints: [common, rare] }).legalities).toEqual({ pauper: 'legal' });
  });

  test('excluding the only common set falls through to the next rule', () => {
    expect(computeCard('magic', 'card-a', config, formats, { card: { id: 'card-a' }, prints: [common, rare] }).legalities).toEqual({ pauper: 'banned' });
  });

  test('an empty print collection cannot satisfy either print quantifier', () => {
    const facts = { card: { id: 'card-a' }, prints: [] };
    expect(computeCard('magic', 'card-a', config, formats, facts).legalities).toEqual({ pauper: 'banned' });
    const all = { ...config, rules: [{ ...config.rules[0]!, payload: { condition: { kind: 'allPrint' as const, child: condition.child } } }] };
    expect(computeCard('magic', 'card-a', all, formats, facts).fallbackFormats).toEqual(['pauper']);
  });

  test('rejects unregistered fields and incompatible comparisons', () => {
    const invalid = (field: string, operator: 'eq' | 'contains') => ({
      ...config,
      rules: [{ ...config.rules[0]!, payload: { condition: { kind: 'compare' as const, field, operator, value: 'common' } } }],
    });
    expect(() => computeCard('magic', 'card-a', invalid('card.unknown', 'eq'), formats)).toThrow();
    expect(() => computeCard('magic', 'card-a', invalid('card.id', 'contains'), formats)).toThrow();
    expect(() => computeCard('magic', 'card-a', invalid('print.rarity', 'eq'), formats)).toThrow();
  });

  test('the same print condition works with Hearthstone facts after JSON round trip', () => {
    const value: Config = {
      formats:      ['standard'],
      overallRules: [],
      rules:        [{
        id:      first,
        formats: [],
        cardIds: [],
        status:  'legal',
        payload: { condition: { kind: 'anyPrint', child: { kind: 'compare', field: 'print.rarity', operator: 'eq', value: 'common' } } },
      }],
    };
    const saved = JSON.parse(JSON.stringify(value)) as Config;
    expect(computeCard('hearthstone', 'card-a', saved, ['standard'], {
      card:   {},
      prints: [{ set: 'CORE', rarity: 'rare' }, { set: 'EXPERT', rarity: 'common' }],
    }).legalities).toEqual({ standard: 'legal' });
  });

  test('release date and the current format set are evaluated from current facts', () => {
    const value: Config = {
      formats:      ['pauper'],
      overallRules: [],
      rules:        [{
        id:      first,
        formats: [],
        cardIds: [],
        status:  'legal',
        payload: { condition: { kind:  'anyPrint', child: { kind:     'and', children: [
          { kind: 'compare', field: 'print.releaseDate', operator: 'lteToday', value: '' },
          { kind: 'compare', field: 'print.set', operator: 'inFormatSets', value: '' },
        ] } } },
      }],
    };
    const facts = { card: {}, prints: [common, rare], today: '2024-01-15', formatSets: { pauper: ['ONE'] } };
    expect(computeCard('magic', 'card-a', value, formats, facts).legalities).toEqual({ pauper: 'legal' });
    expect(computeCard('magic', 'card-a', value, formats, { ...facts, formatSets: { pauper: ['TWO'] } }).fallbackFormats).toEqual(['pauper']);
  });
});
