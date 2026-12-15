import { expect, test } from 'bun:test';

import { yugiohFormatFacts } from './yugioh-facts';

test('indexes Yu-Gi-Oh! format sets and non-legal banlist entries', () => {
  expect(yugiohFormatFacts([{
    formatId: 'goat',
    sets:     ['11101000'],
    banlist:  [
      { cardId: '1', status: 'banned', date: '2005-04-01' },
      { cardId: '2', status: 'legal', date: '2005-04-01' },
      { cardId: '3', status: 'limited', date: '2005-04-01' },
    ],
  }])).toEqual({
    formatSets: {
      goat: ['11101000'],
    },
    formatBanlist: {
      goat: {
        1: 'banned',
        3: 'limited',
      },
    },
  });
});

test('encodes current point costs for the announcement rule', () => {
  expect(yugiohFormatFacts([{
    formatId: 'ocg-genesys',
    sets:     null,
    banlist:  [
      { cardId: '1', status: 'score', score: 26, date: '2026-12-01' },
      { cardId: '2', status: 'score', score: 0.5, date: '2026-12-01' },
      { cardId: '3', status: 'banned', date: '2026-12-01' },
      { cardId: '4', status: 'legal', date: '2026-12-01' },
    ],
  }])).toEqual({
    formatSets: {
      'ocg-genesys': null,
    },
    formatBanlist: {
      'ocg-genesys': {
        1: 'score:26',
        2: 'score:0.5',
        3: 'banned',
      },
    },
  });
});
