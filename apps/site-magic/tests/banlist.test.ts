import { expect, test } from 'bun:test';
import { compareBanlistEntries, compareBanlistStatuses } from '../app/utils/banlist';

test('banned cards precede Game Changers regardless of card name or facet', () => {
  const cards = [
    { status: 'game-changer', facet: 'tutor', cardId: 'a' },
    { status: 'banned', cardId: 'z' },
  ];

  expect(cards.sort(compareBanlistEntries).map(card => card.status)).toEqual(['banned', 'game-changer']);
});

test('unclassified cards precede the five fixed facets, then other facets group by their identifiers', () => {
  const cards = [
    'zeta', 'alpha', 'combo-piece', 'permanent-fast-mana', 'resource-advantage',
    'tutor', 'zeta', 'disruption', undefined, 'alpha',
  ].map((facet, index) => ({ status: 'game-changer', facet, cardId: String(index) }));

  expect(cards.sort(compareBanlistEntries).map(card => card.facet)).toEqual([
    undefined, 'disruption', 'tutor', 'resource-advantage', 'permanent-fast-mana',
    'combo-piece', 'alpha', 'alpha', 'zeta', 'zeta',
  ]);
});

test('unknown statuses follow known statuses and group by identifier before comparing facets', () => {
  const cards = [
    { status: 'zeta', cardId: 'a' },
    { status: 'alpha', facet: 'tutor', cardId: 'b' },
    { status: 'zeta', facet: 'disruption', cardId: 'c' },
    { status: 'game-changer', cardId: 'd' },
    { status: 'alpha', facet: 'disruption', cardId: 'e' },
  ];

  expect(cards.sort(compareBanlistEntries).map(card => card.cardId)).toEqual(['d', 'e', 'b', 'a', 'c']);
  expect(['zeta', 'legal', 'alpha', 'unavailable', 'banned'].sort(compareBanlistStatuses))
    .toEqual(['banned', 'legal', 'unavailable', 'alpha', 'zeta']);
});

test('cards in the same facet retain descending score, source and card name as tie breakers', () => {
  const cards = [
    { cardId: 'a', score: 1, group: 'ante' },
    { cardId: 'c', score: 1 },
    { cardId: 'b', score: 1 },
    { cardId: 'd', score: 2 },
  ].map(card => ({ ...card, status: 'score', facet: 'extra' }));

  expect(cards.sort(compareBanlistEntries).map(card => card.cardId)).toEqual(['d', 'b', 'c', 'a']);
});
