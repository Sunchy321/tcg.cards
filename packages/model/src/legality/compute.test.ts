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
        legalities:      { standard: 'unavailable' },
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
        legalities:      { standard: 'legal', wild: 'unavailable' },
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
