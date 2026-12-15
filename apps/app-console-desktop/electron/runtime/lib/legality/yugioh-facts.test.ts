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
