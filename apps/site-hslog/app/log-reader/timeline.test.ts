/// <reference types="bun" />

import { describe, expect, it } from 'bun:test';
import { parsePowerLog } from './parser';
import { groupTimelineByTurn } from './timeline';

describe('groupTimelineByTurn', () => {
  it('groups consecutive rows from the same game and turn', () => {
    const rows = [
      { index: 0, gameIndex: 1, turn: 0 },
      { index: 1, gameIndex: 1, turn: 0 },
      { index: 2, gameIndex: 1, turn: 1 },
      { index: 3, gameIndex: 1, turn: 1 },
    ];

    expect(groupTimelineByTurn(rows).map(section => [section.gameIndex, section.turn, section.items.map(row => row.index)])).toEqual([
      [1, 0, [0, 1]],
      [1, 1, [2, 3]],
    ]);
  });

  it('starts a new section when the game changes even if the turn number matches', () => {
    const rows = [
      { index: 0, gameIndex: 1, turn: 2 },
      { index: 1, gameIndex: 2, turn: 2 },
    ];

    expect(groupTimelineByTurn(rows).map(section => [section.gameIndex, section.turn, section.items.map(row => row.index)])).toEqual([
      [1, 2, [0]],
      [2, 2, [1]],
    ]);
  });

  it('uses parsed turn changes for both event and operation sections', () => {
    const log = [
      'D 12:00:00.0000000 GameState.DebugPrintPower() - CREATE_GAME',
      'D 12:00:00.0010000 GameState.DebugPrintPower() - GameEntity EntityID=1',
      'D 12:00:00.0020000 GameState.DebugPrintPower() -     tag=TURN value=1',
      'D 12:00:00.0030000 GameState.DebugPrintPowerList() - Count=1',
      'D 12:00:00.0040000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=TURN value=2',
      'D 12:00:00.0050000 GameState.DebugPrintPowerList() - Count=1',
      'D 12:00:00.0060000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=STEP value=MAIN_ACTION',
    ].join('\n');
    const analysis = parsePowerLog(log).analysis.GameState;

    expect(groupTimelineByTurn(analysis.events).map(section => section.turn)).toEqual([0, 1, 2]);
    expect(groupTimelineByTurn(analysis.groups).map(section => section.turn)).toEqual([0, 1, 2]);
  });
});
