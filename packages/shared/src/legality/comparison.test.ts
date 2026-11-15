import { describe, expect, test } from 'bun:test';

import {
  compareCardLegalities,
  parseComparisonExceptions,
} from './comparison';
import type { ComparisonCard, ComparisonFormat } from '@tcg-cards/model/legality/comparison';

const exceptionId = '00000000-0000-4000-8000-000000000001';
const cardId = 'card-a';

const formats: ComparisonFormat[] = [
  { formatId: 'standard', formatName: 'Standard' },
  { formatId: 'pioneer', formatName: 'Pioneer' },
];

const baseCard: ComparisonCard = {
  cardId,
  cardName: 'Card A',
  facts:    { card: { category: 'normal' }, prints: [] },
  computed: { standard: 'banned', pioneer: 'legal' },
  scryfall: { standard: 'legal', pioneer: 'legal' },
};

describe('Scryfall legality comparison', () => {
  test('passes matching card and format states', () => {
    const result = compareCardLegalities(baseCard, formats, []);

    expect(result).toEqual({
      covered:    2,
      missing:    0,
      same:       1,
      explained:  [],
      unresolved: [{
        cardId,
        cardName:       'Card A',
        formatId:       'standard',
        formatName:     'Standard',
        computedStatus: 'banned',
        scryfallStatus: 'legal',
      }],
    });
  });

  test('explains a difference only when both states and its condition match', () => {
    const exceptions = parseComparisonExceptions([{
      id:             exceptionId,
      computedStatus: 'banned',
      scryfallStatus: 'legal',
      payload:        { condition: { kind: 'compare', field: 'card.id', operator: 'eq', value: cardId } },
    }]);
    const result = compareCardLegalities(baseCard, formats, exceptions);

    expect(result.same).toBe(1);
    expect(result.explained).toHaveLength(1);
    expect(result.unresolved).toEqual([]);
  });

  test('reports a difference again when the exception status pair no longer matches', () => {
    const exceptions = parseComparisonExceptions([{
      id:             exceptionId,
      computedStatus: 'banned',
      scryfallStatus: 'legal',
      payload:        { condition: { kind: 'compare', field: 'card.id', operator: 'eq', value: cardId } },
    }]);
    const result = compareCardLegalities({
      ...baseCard,
      computed: { standard: 'restricted', pioneer: 'legal' },
    }, formats, exceptions);

    expect(result.explained).toEqual([]);
    expect(result.unresolved.map(item => [item.computedStatus, item.scryfallStatus])).toEqual([['restricted', 'legal']]);
  });

  test('does not apply an exception to a card outside its condition', () => {
    const exceptions = parseComparisonExceptions([{
      id:             exceptionId,
      computedStatus: 'banned',
      scryfallStatus: 'legal',
      payload:        { condition: { kind: 'compare', field: 'card.id', operator: 'eq', value: 'card-b' } },
    }]);
    const result = compareCardLegalities(baseCard, formats, exceptions);

    expect(result.explained).toEqual([]);
    expect(result.unresolved).toHaveLength(1);
  });

  test('counts missing source statuses without creating comparison errors', () => {
    const result = compareCardLegalities({
      ...baseCard,
      scryfall: { pioneer: 'legal' },
    }, formats, []);

    expect(result.covered).toBe(1);
    expect(result.missing).toBe(1);
    expect(result.unresolved).toEqual([]);
  });

  test('compares an overall calculated state against each selected format', () => {
    const result = compareCardLegalities({
      ...baseCard,
      computed: 'legal',
      scryfall: { standard: 'legal', pioneer: 'banned' },
    }, formats, []);

    expect(result.same).toBe(1);
    expect(result.unresolved).toHaveLength(1);
    expect(result.unresolved[0]?.formatId).toBe('pioneer');
  });
});
