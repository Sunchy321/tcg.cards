/// <reference types="bun" />

import { describe, expect, it } from 'bun:test';
import { parsePowerLog } from './parser';

const sampleLog = [
  'D 12:00:00.0000000 GameState.DebugPrintGame() - BuildNumber=120000',
  'D 12:00:01.0000000 GameState.DebugPrintPower() - CREATE_GAME',
  'D 12:00:01.0010000 PowerTaskList.DebugPrintPower() - CREATE_GAME',
  'D 12:00:02.0000000 GameState.DebugPrintPower() - FULL_ENTITY - Creating ID=42 CardID=EX1_001',
  'D 12:00:02.0010000 PowerTaskList.DebugPrintPower() - FULL_ENTITY - Creating ID=42 CardID=EX1_001',
  'D 12:00:03.0000000 GameState.DebugPrintPower() - TAG_CHANGE Entity=[entityName=Example id=42 zone=PLAY zonePos=1] tag=ATK value=3',
  'D 12:05:00.0000000 GameState.DebugPrintPower() - CREATE_GAME',
  'D 12:05:00.0010000 PowerTaskList.DebugPrintPower() - CREATE_GAME',
  'D 12:05:01.0000000 GameState.DebugPrintPower() - FULL_ENTITY - Creating ID=7 CardID=CS2_029',
  'D 12:05:01.0010000 PowerTaskList.DebugPrintPower() - FULL_ENTITY - Creating ID=7 CardID=CS2_029',
].join('\n');

describe('parsePowerLog', () => {
  it('splits games on GameState CREATE_GAME and retains both streams', () => {
    const result = parsePowerLog(sampleLog);

    expect(result.buildNumber).toBe('120000');
    expect(result.games.map(game => [game.startLine, game.endLineExclusive])).toEqual([
      [0, 1],
      [1, 6],
      [6, 10],
    ]);
    expect(result.games.map(game => game.preamble)).toEqual([true, false, false]);
    expect(result.games.map(game => game.lineCounts)).toEqual([
      { GameState: 0, PowerTaskList: 0 },
      { GameState: 3, PowerTaskList: 2 },
      { GameState: 2, PowerTaskList: 2 },
    ]);
    expect(result.streams.GameState.map(line => line.gameIndex)).toEqual([1, 1, 1, 2, 2]);
    expect(result.streams.PowerTaskList.map(line => line.gameIndex)).toEqual([1, 1, 2, 2]);
  });

  it('keeps numeric entity IDs separate from string CardIDs', () => {
    const result = parsePowerLog(sampleLog);
    const gameStateCard = result.streams.GameState.find(line => line.cardId === 'EX1_001');
    const entityTag = result.streams.GameState.find(line => line.lineIndex === 5);

    expect(gameStateCard?.entityId).toBe(42);
    expect(gameStateCard?.cardId).toBe('EX1_001');
    expect(entityTag?.entityId).toBe(42);
    expect(gameStateCard).not.toHaveProperty('dbfId');
  });
});
