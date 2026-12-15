import { describe, expect, test } from 'bun:test';

import { announcementRuleId, type Config, type Game, type PrintRule, type Rule } from '@tcg-cards/model/legality/config';
import { battlegroundsTrinketPool } from '@tcg-cards/model/legality/condition';
import { parseConfig, parsePrintRules } from './config';
import * as conditionHelpers from './condition';
import { computeCard, computeCardWithPrintRules, createLegalityCalculator } from './compute';

const first = '00000000-0000-4000-8000-000000000001';
const second = '00000000-0000-4000-8000-000000000002';

test('shares first matching Hearthstone rules across versions present at each cutoff', () => {
  const formats = ['standard', 'wild', 'twist'];
  const config: Config = {
    formats,
    overallRules: [],
    rules:        [
      { id: first, slug: 'core', formats: ['standard'], cardIds: ['CORE_EX1_116'], status: 'legal', payload: {} },
      { id: second, slug: 'original', formats: ['wild', 'twist'], cardIds: ['EX1_116'], status: 'legal', payload: {} },
    ],
  };
  const original = { card: { id: 'EX1_116', set: 'classic' }, prints: [] };
  const core = { card: { id: 'CORE_EX1_116', set: 'core22' }, prints: [] };
  for (const version of [original, core]) {
    /** Keeps the later core entity outside the ended format's cutoff. */
    const factsForFormat = (format: string) => ({
      ...version,
      formatCardExists: { [format]: format !== 'twist' || version === original },
      cardVariants:     format === 'twist' ? [original] : [original, core],
    });
    expect(computeCard('hearthstone', version.card.id, config, formats, version, factsForFormat).legalities)
      .toEqual({ standard: 'legal', wild: 'legal', twist: 'legal' });
  }
});

test('compares a card mana value numerically through a configured rule', () => {
  const format = 'tiny-leader-reborn';
  const settings: Config = {
    formats:      [format],
    overallRules: [],
    rules:        [
      {
        id:      first, slug:    'mana-limit', formats: [format], cardIds: [], status:  'unavailable',
        payload: { condition: { kind: 'compare', field: 'card.maxCharacteristicManaValue', operator: 'gt', value: '3' } },
      },
      { id: second, slug: 'allow', formats: [format], cardIds: [], status: 'legal', payload: {} },
    ],
  };
  const calculate = (value: number) => computeCard('magic', 'card-a', settings, [format], {
    card: { maxCharacteristicManaValue: value }, prints: [],
  }).legalities;
  expect(calculate(10)).toEqual({ [format]: 'unavailable' });
  expect(calculate(3.5)).toEqual({ [format]: 'unavailable' });
  expect(calculate(3)).toEqual({ [format]: 'legal' });
});

test('matches a Hearthstone rule against a manual classification list', () => {
  const poolId = '00000000-0000-4000-8000-000000000010';
  const config: Config = {
    formats:      ['battlegrounds'],
    overallRules: [],
    rules:        [
      {
        id:      first,
        slug:    'manual-hero',
        formats: ['battlegrounds'],
        cardIds: [],
        status:  'legal',
        payload: { condition: { kind: 'poolMember', poolId } },
      },
      { id: second, slug: 'fallback', formats: ['battlegrounds'], cardIds: [], status: 'minor', payload: {} },
    ],
  };

  expect(computeCard('hearthstone', 'hero-a', config, ['battlegrounds'], {
    card:                  {},
    prints:                [],
    classificationPoolIds: new Set([poolId]),
  }).legalities).toEqual({ battlegrounds: 'legal' });
  expect(computeCard('hearthstone', 'hero-b', config, ['battlegrounds'], {
    card:                  {},
    prints:                [],
    classificationPoolIds: new Set(),
  }).legalities).toEqual({ battlegrounds: 'minor' });
});

test('rejects classification-list conditions in Magic rules', () => {
  const config: Config = {
    formats:      ['standard'],
    overallRules: [],
    rules:        [{
      id:      first,
      slug:    'manual-list',
      formats: ['standard'],
      cardIds: [],
      status:  'legal',
      payload: { condition: { kind: 'poolMember', poolId: '00000000-0000-4000-8000-000000000010' } },
    }],
  };

  expect(() => parseConfig(config, 'magic', ['standard'])).toThrow('Classification pool conditions are available only to Hearthstone card rules');
});

test('allows Hearthstone rules to read a replayed status from another selected format', () => {
  const formats = ['battlegrounds', 'wild'];
  const config: Config = {
    formats,
    overallRules: [],
    rules:        [
      { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
      {
        id:      first,
        slug:    'wild-after-battlegrounds-ban',
        formats: ['wild'],
        cardIds: [],
        status:  'minor',
        payload: { condition: { kind: 'formatStatus', format: 'battlegrounds', status: 'unavailable' } },
      },
    ],
  };

  expect(computeCard('hearthstone', 'hero-a', config, formats, {
    card:          {},
    prints:        [],
    formatBanlist: { battlegrounds: { 'hero-a': 'unavailable' } },
  }).legalities).toEqual({ battlegrounds: 'unavailable', wild: 'minor' });
});

test('keeps Hearthstone cross-format status references scoped and acyclic', () => {
  const oneFormat: Config = {
    formats:      ['battlegrounds'],
    overallRules: [],
    rules:        [{
      id:      first,
      slug:    'self-reference',
      formats: ['battlegrounds'],
      cardIds: [],
      status:  'minor',
      payload: { condition: { kind: 'formatStatus', format: 'battlegrounds', status: 'unavailable' } },
    }],
  };
  const cycle: Config = {
    formats:      ['battlegrounds', 'wild'],
    overallRules: [],
    rules:        [
      {
        id:      first, slug:    'battlegrounds-from-wild', formats: ['battlegrounds'], cardIds: [], status:  'minor',
        payload: { condition: { kind: 'formatStatus', format: 'wild', status: 'unavailable' } },
      },
      {
        id:      second, slug:    'wild-from-battlegrounds', formats: ['wild'], cardIds: [], status:  'minor',
        payload: { condition: { kind: 'formatStatus', format: 'battlegrounds', status: 'unavailable' } },
      },
    ],
  };
  const unselected: Config = {
    ...oneFormat,
    rules: [{
      id:      first,
      slug:    'unselected-format',
      formats: ['battlegrounds'],
      cardIds: [],
      status:  'minor',
      payload: { condition: { kind: 'formatStatus', format: 'wild', status: 'unavailable' } },
    }],
  };

  expect(() => parseConfig(oneFormat, 'hearthstone', ['battlegrounds', 'wild'])).toThrow('Cross-format condition cannot reference its own format: battlegrounds');
  expect(() => parseConfig(unselected, 'hearthstone', ['battlegrounds', 'wild']))
    .toThrow('Cross-format condition references an unknown or unselected format: wild');
  expect(() => parseConfig(cycle, 'hearthstone', ['battlegrounds', 'wild'])).toThrow('Cross-format conditions contain a cycle at battlegrounds');
});

test('collects classification-list rule references and reports deleted lists generically', () => {
  const firstPoolId = '00000000-0000-4000-8000-000000000010';
  const secondPoolId = '00000000-0000-4000-8000-000000000011';
  const config: Config = {
    formats:      ['battlegrounds'],
    overallRules: [{
      id:      first,
      slug:    'overall-pool-rule',
      cardIds: [],
      status:  'minor',
      payload: { condition: { kind: 'poolMember', poolId: firstPoolId } },
    }],
    rules: [{
      id:      second,
      slug:    'nested-pool-rule',
      formats: ['battlegrounds'],
      cardIds: [],
      status:  'legal',
      payload: { condition: {
        kind:     'and',
        children: [
          { kind: 'poolMember', poolId: firstPoolId },
          { kind:     'or', children: [
            { kind: 'poolMember', poolId: secondPoolId },
            { kind: 'not', child: { kind: 'poolMember', poolId: firstPoolId } },
          ] },
        ],
      } },
    }],
  };
  const helpers = conditionHelpers as unknown as {
    classificationPoolRuleReferences?: (value: Config) => Map<string, Set<string>>;
    assertClassificationPoolsExist?:   (value: Config, activePoolIds: ReadonlySet<string>) => void;
  };

  expect(typeof helpers.classificationPoolRuleReferences).toBe('function');
  expect(typeof helpers.assertClassificationPoolsExist).toBe('function');
  if (!helpers.classificationPoolRuleReferences || !helpers.assertClassificationPoolsExist) {
    return;
  }

  expect(helpers.classificationPoolRuleReferences(config)).toEqual(new Map([
    [firstPoolId, new Set([first, second])],
    [secondPoolId, new Set([second])],
  ]));

  let errorMessage = '';
  try {
    helpers.assertClassificationPoolsExist(config, new Set([firstPoolId]));
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : String(error);
  }
  expect(errorMessage).toBe('有规则引用了不存在的名单，请修复规则后重试。');
  expect(errorMessage).not.toContain(secondPoolId);
  expect(() => helpers.assertClassificationPoolsExist!({ ...config, overallRules: [], rules: [] }, new Set())).not.toThrow();
});

/** Narrows a format rule from an ordered rule list. */
function asRule(value: Config['rules'][number]): Rule {
  if ('kind' in value) {
    throw new Error('Expected a manual format rule');
  }
  return value;
}

/** Exercises the same observable behavior for both games. */
function cases(game: Game, extension: string) {
  describe(game, () => {
    const formats = ['standard', 'wild'];
    const config: Config = {
      formats:      ['standard'],
      overallRules: [],
      rules:        [
        { id: first, slug: 'first', formats: ['standard'], cardIds: ['card-a'], status: 'legal', payload: {} },
        { id: second, slug: 'second', formats: ['standard'], cardIds: ['card-a'], status: extension, payload: {} },
      ],
    };

    test('first matching rule wins after reordering', () => {
      expect(computeCard(game, 'card-a', config, formats).legalities).toEqual({ standard: 'legal' });
      expect(computeCard(game, 'card-a', { ...config, rules: [...config.rules].reverse() }, formats).legalities).toEqual({ standard: extension });
    });

    test('overall rule returns a single state before format rules', () => {
      const result = computeCard(game, 'card-a', {
        formats:      ['standard', 'wild'],
        overallRules: [{ id: first, slug: 'first', cardIds: ['card-a'], status: extension, payload: {} }],
        rules:        [{ id: second, slug: 'second', formats: [], cardIds: [], status: 'banned', payload: {} }],
      }, formats);

      expect(result).toEqual({
        legalities:      extension,
        fallbackFormats: [],
      });
    });

    test('omits unselected formats and reports fixed fallback', () => {
      expect(computeCard(game, 'card-a', { ...config, rules: [] }, formats)).toEqual({
        legalities:      { standard: 'unavailable' },
        fallbackFormats: ['standard'],
      });
    });

    test('unrestricted rules apply across selected cards and formats', () => {
      const result = computeCard(game, 'card-b', {
        formats:      ['standard', 'wild'],
        overallRules: [],
        rules:        [{ id: first, slug: 'first', formats: [], cardIds: [], status: extension, payload: {} }],
      }, formats);
      expect(result).toEqual({
        legalities:      { standard: extension, wild: extension },
        fallbackFormats: [],
      });
    });

    test('a format restriction leaves other selected formats at fallback', () => {
      const result = computeCard(game, 'card-a', config, formats);
      expect(result).toEqual({ legalities: { standard: 'legal' }, fallbackFormats: [] });
      expect(computeCard(game, 'card-a', { ...config, formats: ['standard', 'wild'] }, formats)).toEqual({
        legalities:      { standard: 'legal', wild: 'unavailable' },
        fallbackFormats: ['wild'],
      });
    });

    test('rejects a status belonging to another game', () => {
      const firstRule = asRule(config.rules[0]!);
      expect(() => computeCard(game, 'card-a', {
        ...config,
        rules: [{ ...firstRule, status: game === 'magic' ? 'minor' : 'restricted' }],
      }, formats)).toThrow();
    });
  });
}

cases('magic', 'restricted');
cases('hearthstone', 'minor');
cases('yugioh', 'limited');

test('Yu-Gi-Oh! rules allow restriction states but never author points', () => {
  const formats = ['ocg', 'ocg-genesys'];
  const base: Config = {
    formats,
    overallRules: [],
    rules:        [
      { id: first, slug: 'limited', formats: ['ocg'], cardIds: ['card-a'], status: 'limited', payload: {} },
      { id: second, slug: 'semi-limited', formats: ['ocg'], cardIds: ['card-b'], status: 'semi-limited', payload: {} },
    ],
  };
  expect(parseConfig(base, 'yugioh', formats).rules).toContainEqual(expect.objectContaining({ status: 'limited' }));
  expect(() => parseConfig({
    ...base,
    rules: [{ ...asRule(base.rules[0]!), status: 'score' }],
  }, 'yugioh', formats)).toThrow();
  expect(() => parseConfig({
    ...base,
    overallRules: [{ id: first, slug: 'overall-score', cardIds: [], status: 'score', payload: {} }],
  }, 'yugioh', formats)).toThrow();
});

test('Yu-Gi-Oh! announcement rule reads encoded points and card facts match card ids', () => {
  const format = 'ocg-genesys';
  const config: Config = {
    formats:      [format],
    overallRules: [],
    rules:        [
      { id: announcementRuleId, slug: 'announcement', kind: 'announcement' },
      {
        id:      second,
        slug:    'pendulum-link',
        formats: [format],
        cardIds: [],
        status:  'unavailable',
        payload: { condition: { kind: 'compare', field: 'card.id', operator: 'eq', value: 'card-a' } },
      },
      { id: first, slug: 'allow', formats: [], cardIds: [], status: 'legal', payload: {} },
    ],
  };
  const facts = {
    card:          { id: 'card-b' },
    prints:        [],
    formatBanlist: { [format]: { 'card-b': 'score:1.5' } },
  };
  expect(computeCard('yugioh', 'card-b', config, [format], facts).legalities).toEqual({ [format]: 'score:1.5' });
  expect(computeCard('yugioh', 'card-a', config, [format], facts).legalities).toEqual({ [format]: 'unavailable' });
});

test('Yu-Gi-Oh! skill card facts can exclude non-playable records', () => {
  const formats = ['ocg'];
  const config: Config = {
    formats,
    overallRules: [{
      id:      first,
      slug:    'skill-unavailable',
      cardIds: [],
      status:  'unavailable',
      payload: { condition: { kind: 'compare', field: 'card.skill', operator: 'eq', value: 'true' } },
    }],
    rules: [{ id: second, slug: 'allow', formats: [], cardIds: [], status: 'legal', payload: {} }],
  };

  expect(computeCard('yugioh', 'skill', config, formats, { card: { id: 'skill', skill: true }, prints: [] }).legalities).toBe('unavailable');
  expect(computeCard('yugioh', 'normal', config, formats, { card: { id: 'normal', skill: false }, prints: [] }).legalities).toEqual({ ocg: 'legal' });
});

test('a card absent at a format cutoff stays unavailable unless an overall rule matches', () => {
  const format = 'classic';
  const config: Config = {
    formats:      [format],
    overallRules: [],
    rules:        [{ id: first, slug: 'allow-card', formats: [format], cardIds: ['card-a'], status: 'legal', payload: {} }],
  };
  const facts = { card: {}, prints: [], formatCardExists: { [format]: false } };

  expect(computeCard('hearthstone', 'card-a', config, [format], facts).legalities).toEqual({ [format]: 'unavailable' });
  expect(computeCard('hearthstone', 'card-a', {
    ...config,
    overallRules: [{ id: second, slug: 'global-override', cardIds: ['card-a'], status: 'minor', payload: {} }],
  }, [format], facts).legalities).toBe('minor');
});

test('evaluates a format rule against card facts from that format cutoff', () => {
  const format = 'classic';
  const config: Config = {
    formats:      [format],
    overallRules: [],
    rules:        [{
      id:      first,
      slug:    'classic-set',
      formats: [format],
      cardIds: ['card-a'],
      status:  'legal',
      payload: { condition: { kind: 'compare', field: 'card.set', operator: 'eq', value: 'OLD_SET' } },
    }],
  };
  const currentFacts = { card: { set: 'NEW_SET' }, prints: [] };

  expect(computeCard('hearthstone', 'card-a', config, [format], currentFacts, () => ({
    card:             { set: 'OLD_SET' },
    prints:           [],
    formatCardExists: { [format]: true },
  })).legalities).toEqual({ [format]: 'legal' });
});

test('reads announcement status from the selected format facts', () => {
  const format = 'classic';
  const config: Config = {
    formats:      [format],
    overallRules: [],
    rules:        [{ id: announcementRuleId, slug: 'announcement', kind: 'announcement' }],
  };
  const currentFacts = { card: {}, prints: [], formatBanlist: { [format]: { 'card-a': 'legal' } } };

  expect(computeCard('hearthstone', 'card-a', config, [format], currentFacts, () => ({
    card:          {},
    prints:        [],
    formatBanlist: { [format]: { 'card-a': 'banned' } },
  })).legalities).toEqual({ [format]: 'banned' });
});

describe('announcement format rule', () => {
  const formats = ['standard'];
  const announcement = { id: announcementRuleId, slug: 'announcement', kind: 'announcement' as const };
  const manual: Rule = { id: first, slug: 'first', formats, cardIds: ['card-a'], status: 'legal', payload: {} };
  const config: Config = { formats, overallRules: [], rules: [announcement, manual] };
  const facts = { card: {}, prints: [], formatBanlist: { standard: { 'card-a': 'banned' } } };

  test('returns the replayed status when the announcement rule comes first', () => {
    expect(computeCard('magic', 'card-a', config, formats, facts).legalities).toEqual({ standard: 'banned' });
  });

  test('a manual rule wins when it comes first', () => {
    expect(computeCard('magic', 'card-a', { ...config, rules: [manual, announcement] }, formats, facts).legalities).toEqual({ standard: 'legal' });
  });

  test('a missing announcement entry falls through to the next rule', () => {
    expect(computeCard('magic', 'card-a', config, formats, { card: {}, prints: [], formatBanlist: {} }).legalities).toEqual({ standard: 'legal' });
  });

  test('does not expand announcement groups during availability evaluation', () => {
    const grouped = { ...config, rules: [announcement] };
    const groupedFacts = { card: {}, prints: [], formatBanlist: { standard: { '#group': 'banned' } } };
    expect(computeCard('magic', 'card-a', grouped, formats, groupedFacts)).toEqual({
      legalities:      { standard: 'unavailable' },
      fallbackFormats: ['standard'],
    });
  });
});

describe('format keyword configuration', () => {
  const base: Config = { formats: ['standard'], overallRules: [], rules: [] };

  test('accepts editable keywords with empty targets', () => {
    const value = parseConfig({ ...base, formatKeywords: [{ keyword: '#custom', formats: [] }] }, 'magic', ['standard']);
    expect(value.formatKeywords).toEqual([{ keyword: '#custom', formats: [] }]);
  });

  test('rejects duplicate names, duplicate targets, and unknown targets', () => {
    const duplicateNames = { ...base, formatKeywords: [{ keyword: '#custom', formats: [] }, { keyword: '#custom', formats: [] }] };
    const duplicateTargets = { ...base, formatKeywords: [{ keyword: '#custom', formats: ['standard', 'standard'] }] };
    const unknownTarget = { ...base, formatKeywords: [{ keyword: '#custom', formats: ['missing'] }] };
    expect(() => parseConfig(duplicateNames, 'magic', ['standard'])).toThrow();
    expect(() => parseConfig(duplicateTargets, 'magic', ['standard'])).toThrow();
    expect(() => parseConfig(unknownTarget, 'magic', ['standard'])).toThrow();
  });

  test('inserts the fixed announcement rule for existing Magic configurations', () => {
    expect(parseConfig(base, 'magic', ['standard']).rules).toContainEqual({ id: announcementRuleId, slug: 'announcement', kind: 'announcement' });
  });
});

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
      { id: first, slug: 'first', formats: [], cardIds: [], status: 'legal', payload: { condition } },
      { id: second, slug: 'second', formats: [], cardIds: [], status: 'banned', payload: {} },
    ],
  };

  test('one eligible print wins even when another print is rare', () => {
    const anyCommon = { ...condition, child: { ...condition.child, children: condition.child.children.slice(0, 1) } };
    const value = { ...config, rules: [{ ...asRule(config.rules[0]!), payload: { condition: anyCommon } }, asRule(config.rules[1]!)] };
    expect(computeCard('magic', 'card-a', value, formats, { card: { id: 'card-a' }, prints: [common, rare] }).legalities).toEqual({ pauper: 'legal' });
  });

  test('excluding the only common set falls through to the next rule', () => {
    expect(computeCard('magic', 'card-a', config, formats, { card: { id: 'card-a' }, prints: [common, rare] }).legalities).toEqual({ pauper: 'banned' });
  });

  test('an empty print collection cannot satisfy either print quantifier', () => {
    const facts = { card: { id: 'card-a' }, prints: [] };
    expect(computeCard('magic', 'card-a', config, formats, facts).legalities).toEqual({ pauper: 'banned' });
    const all = { ...config, rules: [{ ...asRule(config.rules[0]!), payload: { condition: { kind: 'allPrint' as const, child: condition.child } } }] };
    expect(computeCard('magic', 'card-a', all, formats, facts).fallbackFormats).toEqual(['pauper']);
  });

  test('rejects unregistered fields and incompatible comparisons', () => {
    const invalid = (field: string, operator: 'eq' | 'contains') => ({
      ...config,
      rules: [{ ...asRule(config.rules[0]!), payload: { condition: { kind: 'compare' as const, field, operator, value: 'common' } } }],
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
        slug:    'first',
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
        slug:    'first',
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

describe('Magic print availability', () => {
  const formats = ['pauper', 'commander'];
  const config: Config = {
    formats:      ['pauper', 'commander'],
    overallRules: [],
    rules:        [
      { id:      first, slug:    'first', formats: [], cardIds: [], status:  'legal', payload: {
        condition: { kind: 'anyPrint', child: { kind: 'compare', field: 'print.rarity', operator: 'eq', value: 'common' } },
      } },
      { id: '00000000-0000-4000-8000-000000000004', slug: 'second', formats: ['pauper'], cardIds: [], status: 'banned', payload: {} },
    ],
  };
  const special = { set: 'PROMO', number: '1', lang: 'en', source: '', rarity: 'rare' };
  const normal = { set: 'SET', number: '2', lang: 'en', source: '', rarity: 'common' };
  const unavailablePromo: PrintRule = {
    id:      second,
    slug:    'second',
    mode:    'overall',
    payload: { condition: { kind: 'compare', field: 'print.set', operator: 'eq', value: 'PROMO' } },
  };

  test('an unavailable print is excluded while a normal print still qualifies the card', () => {
    const result = computeCardWithPrintRules('magic', 'card-a', config, formats, {
      card:   {},
      prints: [special, normal],
    }, [unavailablePromo]);

    expect(result.printLegalities).toEqual(['unavailable', { pauper: 'legal', commander: 'legal' }]);
    expect(result.legalities).toEqual({ pauper: 'legal', commander: 'legal' });
  });

  test('overall exclusion applies to all formats and cannot satisfy an any-print condition', () => {
    const result = computeCardWithPrintRules('magic', 'card-a', { ...config, rules: config.rules.slice(0, 1) }, formats, {
      card:   {},
      prints: [special, normal],
    }, [{ id: second, slug: 'second', mode: 'overall', payload: {} }]);

    expect(result.printLegalities).toEqual(['unavailable', 'unavailable']);
    expect(result.legalities).toEqual({ pauper: 'unavailable', commander: 'unavailable' });
    expect(result.fallbackFormats).toEqual(['pauper', 'commander']);
  });

  test('a format print rule only excludes that format', () => {
    const result = computeCardWithPrintRules('magic', 'card-a', config, formats, {
      card:   {},
      prints: [special, normal],
    }, [{
      id:      second,
      slug:    'second',
      mode:    'format',
      format:  'pauper',
      payload: { condition: { kind: 'compare', field: 'print.set', operator: 'eq', value: 'SET' } },
    }]);

    expect(result.printLegalities).toEqual([
      { pauper: 'legal', commander: 'legal' },
      { pauper: 'unavailable', commander: 'legal' },
    ]);
    expect(result.legalities).toEqual({ pauper: 'banned', commander: 'legal' });
  });

  test('cards without prints keep card rules and the fixed fallback', () => {
    const result = computeCardWithPrintRules('magic', 'card-a', {
      formats:      ['pauper'],
      overallRules: [],
      rules:        [],
    }, formats, { card: {}, prints: [] }, [{ id: second, slug: 'second', mode: 'overall', payload: {} }]);

    expect(result.printLegalities).toEqual([]);
    expect(result.legalities).toEqual({ pauper: 'unavailable' });
    expect(result.fallbackFormats).toEqual(['pauper']);
  });

  test('all-print exclusion leaves the card overall result independent', () => {
    const result = computeCardWithPrintRules('magic', 'card-a', {
      formats:      ['pauper'],
      overallRules: [{
        id:      first,
        slug:    'first',
        cardIds: [],
        status:  'banned',
        payload: { condition: { kind: 'anyPrint', child: { kind: 'compare', field: 'print.set', operator: 'eq', value: 'PROMO' } } },
      }],
      rules: [],
    }, formats, { card: {}, prints: [special, normal] }, [{ id: second, slug: 'second', mode: 'overall', payload: {} }]);

    expect(result.legalities).toBe('banned');
    expect(result.printLegalities).toEqual(['unavailable', 'unavailable']);
  });

  test('recomputing after a rule change restores print state without changing the card state', () => {
    const cardConfig: Config = {
      formats:      ['pauper'],
      overallRules: [{
        id:      first,
        slug:    'first',
        cardIds: [],
        status:  'banned',
        payload: { condition: { kind: 'anyPrint', child: { kind: 'compare', field: 'print.set', operator: 'eq', value: 'PROMO' } } },
      }],
      rules: [],
    };
    const restricted = computeCardWithPrintRules('magic', 'card-a', cardConfig, formats, { card: {}, prints: [special, normal] }, [unavailablePromo]);
    const restored = computeCardWithPrintRules('magic', 'card-a', cardConfig, formats, { card: {}, prints: [special, normal] }, []);

    expect(restricted.printLegalities).toEqual(['unavailable', { pauper: 'legal' }]);
    expect(restored.printLegalities).toEqual([{ pauper: 'legal' }, { pauper: 'legal' }]);
    expect(restricted.legalities).toBe('banned');
    expect(restored.legalities).toBe('banned');
  });

  test('recomputing after print facts change uses the new imported values', () => {
    const current = computeCardWithPrintRules('magic', 'card-a', config, formats, { card: {}, prints: [special] }, [unavailablePromo]);
    const imported = computeCardWithPrintRules('magic', 'card-a', config, formats, {
      card:   {},
      prints: [{ ...special, set: 'REPRINT' }],
    }, [unavailablePromo]);

    expect(current.printLegalities).toEqual(['unavailable']);
    expect(imported.printLegalities).toEqual([{ pauper: 'legal', commander: 'legal' }]);
  });

  test('print rules reject card facts and nested print collections', () => {
    expect(() => parsePrintRules([{ id:      first, mode:    'overall', payload: { condition: {
      kind: 'compare', field: 'card.id', operator: 'eq', value: 'card-a',
    } } }], 'magic', formats)).toThrow();
    expect(() => parsePrintRules([{ id:      first, mode:    'overall', payload: { condition: {
      kind: 'anyPrint', child: { kind: 'compare', field: 'print.set', operator: 'eq', value: 'SET' },
    } } }], 'magic', formats)).toThrow();
    expect(() => parsePrintRules([{ id: first, mode: 'format', format: 'missing', payload: {} }], 'magic', formats)).toThrow();
  });

  test('print rule identities are unique within the independent list', () => {
    expect(() => parsePrintRules([
      { id: first, slug: 'first', mode: 'overall', payload: {} },
      { id: first, slug: 'first', mode: 'format', format: 'pauper', payload: {} },
    ], 'magic', formats)).toThrow();
  });

  test('legacy print rules retain their overall mode when loaded', () => {
    expect(parsePrintRules([{ id: first, payload: {} }], 'magic', formats)).toEqual([
      { id: first, slug: 'rule-00000000000040008000000000000001', mode: 'overall', payload: {} },
    ]);
  });
});

describe('prepared legality calculator', () => {
  const formats = ['standard'];
  const config: Config = {
    formats:      ['standard'],
    overallRules: [],
    rules:        [{ id: first, slug: 'first', formats: ['standard'], cardIds: ['card-a'], status: 'banned', payload: {} }],
  };

  test('reuses validated card and print rules with the same results as single-card entry points', () => {
    const printRules: PrintRule[] = [{ id: second, slug: 'second', mode: 'overall', payload: {} }];
    const calculator = createLegalityCalculator('magic', config, formats, printRules);
    const facts = { card: {}, prints: [{ set: 'SET', rarity: 'common' }] };

    expect(calculator.computeCard('card-a', facts)).toEqual(computeCard('magic', 'card-a', config, formats, facts));
    expect(calculator.computeCardWithPrintRules('card-a', facts)).toEqual(
      computeCardWithPrintRules('magic', 'card-a', config, formats, facts, printRules),
    );
  });

  test('validates configuration when the calculator is created', () => {
    expect(() => createLegalityCalculator('magic', {
      ...config,
      formats: ['unknown'],
    }, formats, [])).toThrow();
  });
});

test('does not assign a status to an automatically classified trinket without a configured rule', () => {
  const config: Config = { formats: ['battlegrounds'], overallRules: [], rules: [] };
  const facts = {
    card:                  { battlegroundsTrinketInPool: true },
    prints:                [],
    enabledMechanics:      new Set(['trinket']),
    classificationPoolIds: new Set([battlegroundsTrinketPool.id]),
  };

  expect(parseConfig(config, 'hearthstone', config.formats).rules).toHaveLength(1);
  expect(computeCard('hearthstone', 'trinket', config, config.formats, facts).legalities).toEqual({ battlegrounds: 'unavailable' });
});

test('allows a positive derivation condition on a derived rule and rejects using it as a ban', () => {
  const format = 'wild';
  const rule: Rule = {
    id:      first,
    slug:    'derived',
    formats: [format],
    cardIds: [],
    status:  'derived',
    payload: { condition: {
      kind:     'and',
      children: [
        { kind: 'derivable' },
        { kind: 'compare', field: 'card.id', operator: 'eq', value: 'child' },
      ],
    } },
  };
  const config: Config = { formats: [format], overallRules: [], rules: [rule] };

  expect(computeCard('hearthstone', 'child', config, [format], { card: {}, prints: [] }, undefined, {
    derivation: new Map([[format, new Set(['child'])]]),
  }).legalities).toEqual({ [format]: 'derived' });

  expect(() => parseConfig({ ...config, rules: [{ ...rule, status: 'banned' }] }, 'hearthstone', [format]))
    .toThrow('可在对局中生成');
  expect(() => parseConfig({
    ...config,
    rules: [{ ...rule, payload: { condition: { kind: 'not', child: { kind: 'derivable' } } } }],
  }, 'hearthstone', [format])).toThrow('可在对局中生成');
});
