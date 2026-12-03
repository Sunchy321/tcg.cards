import { describe, expect, test } from 'bun:test';

import { selectHearthstoneTerminalPatch } from './hearthstone-history';

describe('Hearthstone terminal patch selection', () => {
  const patches = [
    { buildNumber: 100, releaseDate: '2024-06-20' },
    { buildNumber: 101, releaseDate: '2024-06-30' },
    { buildNumber: 102, releaseDate: '2024-06-30' },
    { buildNumber: 103, releaseDate: '2024-07-01' },
    { buildNumber: 104, releaseDate: null },
  ];

  test('chooses the latest dated patch no later than the format end', () => {
    expect(selectHearthstoneTerminalPatch('2024-06-30', patches)).toEqual(patches[2]);
  });

  test('returns no patch when every imported patch is after the format end or has no date', () => {
    expect(selectHearthstoneTerminalPatch('2024-06-30', patches.slice(3))).toBeNull();
  });
});
