/// <reference types="bun" />

import { describe, expect, it } from 'bun:test';
import { createChangesCsv } from './csv';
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

const analysisLog = [
  'D 12:00:00.0000000 GameState.DebugPrintPower() - CREATE_GAME',
  'D 12:00:00.0010000 PowerTaskList.DebugPrintPower() - CREATE_GAME',
  'D 12:00:01.0000000 GameState.DebugPrintPower() - GameEntity EntityID=1',
  'D 12:00:01.0010000 PowerTaskList.DebugPrintPower() - GameEntity EntityID=1',
  'D 12:00:01.0100000 GameState.DebugPrintPower() -     tag=TURN value=1',
  'D 12:00:01.0110000 PowerTaskList.DebugPrintPower() -     tag=TURN value=1',
  'D 12:00:02.0000000 GameState.DebugPrintPowerList() - Count=2',
  'D 12:00:02.0010000 PowerTaskList.DebugDump() - ID=7 Type=POWER_TASK_LIST TaskCount=2',
  'D 12:00:03.0000000 GameState.DebugPrintPower() -     BLOCK_START BlockType=PLAY Entity=[entityName=Player1 id=2 cardId=CS2_029 zone=HAND zonePos=1 player=1]',
  'D 12:00:03.0010000 PowerTaskList.DebugPrintPower() -     BLOCK_START BlockType=PLAY Entity=[entityName=Player1 id=2 cardId=CS2_029 zone=HAND zonePos=1 player=1]',
  'D 12:00:03.0100000 GameState.DebugPrintPower() -         FULL_ENTITY - Creating ID=42 CardID=EX1_001',
  'D 12:00:03.0110000 PowerTaskList.DebugPrintPower() -         FULL_ENTITY - Creating ID=42 CardID=EX1_001',
  'D 12:00:03.0200000 GameState.DebugPrintPower() -             tag=CARDTYPE value=MINION',
  'D 12:00:03.0210000 PowerTaskList.DebugPrintPower() -             tag=CARDTYPE value=MINION',
  'D 12:00:03.0300000 GameState.DebugPrintPower() -     TAG_CHANGE Entity=[entityName=Flamestrike id=42 cardId=EX1_001 zone=HAND zonePos=1 player=1] tag=ZONE value=PLAY',
  'D 12:00:03.0310000 PowerTaskList.DebugPrintPower() -     TAG_CHANGE Entity=[entityName=Flamestrike id=42 cardId=EX1_001 zone=HAND zonePos=1 player=1] tag=ZONE value=PLAY',
  'D 12:00:03.0400000 GameState.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=ATK value=3',
  'D 12:00:03.0410000 PowerTaskList.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=ATK value=3',
  'D 12:00:04.0000000 GameState.DebugPrintPowerList() - Count=1',
  'D 12:00:04.0010000 PowerTaskList.DebugDump() - ID=8 Type=POWER_TASK_LIST TaskCount=1',
  'D 12:00:05.0000000 GameState.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=ATK value=4',
  'D 12:00:05.0010000 PowerTaskList.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=ATK value=4',
  'D 12:00:06.0000000 GameState.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=NOTE value=hello,"world"',
  'D 12:00:06.0010000 PowerTaskList.DebugPrintPower() -     TAG_CHANGE Entity=42 tag=NOTE value=hello,"world"',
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

  it('builds event timelines, entity history, and matches for both streams', () => {
    const result = parsePowerLog(analysisLog);
    const gameState = result.analysis.GameState;
    const powerTaskList = result.analysis.PowerTaskList;
    const card = gameState.entities.find(entity => entity.id === 42);

    expect(gameState.events.map(event => event.changeIndices.length)).toEqual([1, 3, 2]);
    expect(gameState.changes.map(change => [change.tag, change.oldValue, change.value, change.matchedIndex >= 0])).toEqual([
      ['TURN', null, '1', true],
      ['CARDTYPE', null, 'MINION', true],
      ['ZONE', null, 'PLAY', true],
      ['ATK', null, '3', true],
      ['ATK', '3', '4', true],
      ['NOTE', null, 'hello,"world"', true],
    ]);
    expect(card).toMatchObject({
      gameIndex: 0,
      name:      'Flamestrike',
      cardId:    'EX1_001',
    });
    expect(powerTaskList.events.some(event => event.taskListId === 7)).toBe(true);
    expect(result.analysis.comparison).toMatchObject({
      matched: 6,
      gsOnly:  0,
      ptOnly:  0,
    });
  });

  it('exports the selected stream using the original columns and CSV quoting', () => {
    const result = parsePowerLog(analysisLog);
    const exported = createChangesCsv(result.analysis.GameState, 'Power.log', {
      query:         '',
      entityUid:     null,
      tagQuery:      '',
      noise:         'all',
      onlyUnmatched: false,
    });

    expect(exported).toMatchObject({
      filename: 'Power-changes.csv',
      rowCount: 6,
    });
    expect(exported.csv.split('\r\n')[0]).toBe('\ufeffgame,event,time,entity_id,entity_name,card_id,tag,old,new,kind,has_pt');
    expect(exported.csv).toContain('1,3,12:00:04.000,42,Flamestrike,EX1_001,NOTE,,"hello,""world""",set,1');
  });
});
