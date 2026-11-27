/// <reference types="bun" />

import { describe, expect, it } from 'bun:test';
import { parsePowerLog } from './parser';
import { buildBattlefieldSnapshot } from './snapshot';
import { readEvent } from './worker';

const snapshotLog = [
  'D 12:00:00.0000000 GameState.DebugPrintPower() - CREATE_GAME',
  'D 12:00:00.0010000 GameState.DebugPrintPower() - GameEntity EntityID=1',
  'D 12:00:00.0020000 GameState.DebugPrintPower() -     tag=TURN value=1',
  'D 12:00:00.0030000 GameState.DebugPrintPower() -     Player EntityID=2 PlayerID=1',
  'D 12:00:00.0040000 GameState.DebugPrintPower() -         tag=CARDTYPE value=PLAYER',
  'D 12:00:00.0050000 GameState.DebugPrintPower() -         tag=PLAYER_ID value=1',
  'D 12:00:00.0060000 GameState.DebugPrintPower() -         tag=HERO_ENTITY value=64',
  'D 12:00:00.0070000 GameState.DebugPrintPower() -     Player EntityID=3 PlayerID=2',
  'D 12:00:00.0080000 GameState.DebugPrintPower() -         tag=CARDTYPE value=PLAYER',
  'D 12:00:00.0090000 GameState.DebugPrintPower() -         tag=PLAYER_ID value=2',
  'D 12:00:00.0100000 GameState.DebugPrintPower() -         tag=HERO_ENTITY value=66',
  'D 12:00:00.0110000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=64 CardID=HERO_1',
  'D 12:00:00.0120000 GameState.DebugPrintPower() -         tag=CARDTYPE value=HERO',
  'D 12:00:00.0130000 GameState.DebugPrintPower() -         tag=ZONE value=PLAY',
  'D 12:00:00.0140000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0150000 GameState.DebugPrintPower() -         tag=HEALTH value=30',
  'D 12:00:00.0160000 GameState.DebugPrintPower() -         tag=ARMOR value=2',
  'D 12:00:00.0170000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=66 CardID=HERO_2',
  'D 12:00:00.0180000 GameState.DebugPrintPower() -         tag=CARDTYPE value=HERO',
  'D 12:00:00.0190000 GameState.DebugPrintPower() -         tag=ZONE value=PLAY',
  'D 12:00:00.0200000 GameState.DebugPrintPower() -         tag=CONTROLLER value=2',
  'D 12:00:00.0210000 GameState.DebugPrintPower() -         tag=HEALTH value=30',
  'D 12:00:00.0220000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=70 CardID=',
  'D 12:00:00.0230000 GameState.DebugPrintPower() -         tag=CARDTYPE value=MINION',
  'D 12:00:00.0240000 GameState.DebugPrintPower() -         tag=ZONE value=DECK',
  'D 12:00:00.0250000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0260000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=71 CardID=DECK_CARD',
  'D 12:00:00.0270000 GameState.DebugPrintPower() -         tag=ZONE value=DECK',
  'D 12:00:00.0280000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0285000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=76 CardID=',
  'D 12:00:00.0286000 GameState.DebugPrintPower() -         tag=ZONE value=DECK',
  'D 12:00:00.0287000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0290000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=72 CardID=',
  'D 12:00:00.0300000 GameState.DebugPrintPower() -         tag=ZONE value=SECRET',
  'D 12:00:00.0310000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0320000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=73 CardID=GRAVE_CARD',
  'D 12:00:00.0330000 GameState.DebugPrintPower() -         tag=ZONE value=GRAVEYARD',
  'D 12:00:00.0340000 GameState.DebugPrintPower() -         tag=CONTROLLER value=2',
  'D 12:00:00.0350000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=74 CardID=MINION_CARD',
  'D 12:00:00.0360000 GameState.DebugPrintPower() -         tag=CARDTYPE value=MINION',
  'D 12:00:00.0370000 GameState.DebugPrintPower() -         tag=ZONE value=PLAY',
  'D 12:00:00.0380000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0390000 GameState.DebugPrintPower() -         tag=ZONE_POSITION value=1',
  'D 12:00:00.0400000 GameState.DebugPrintPower() -         tag=ATK value=3',
  'D 12:00:00.0410000 GameState.DebugPrintPower() -         tag=HEALTH value=5',
  'D 12:00:00.0420000 GameState.DebugPrintPower() -         tag=DAMAGE value=1',
  'D 12:00:00.0430000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=75 CardID=WEAPON_CARD',
  'D 12:00:00.0440000 GameState.DebugPrintPower() -         tag=CARDTYPE value=WEAPON',
  'D 12:00:00.0450000 GameState.DebugPrintPower() -         tag=ZONE value=PLAY',
  'D 12:00:00.0460000 GameState.DebugPrintPower() -         tag=CONTROLLER value=1',
  'D 12:00:00.0470000 GameState.DebugPrintPower() -         tag=ATK value=4',
  'D 12:00:00.0480000 GameState.DebugPrintPower() -         tag=DURABILITY value=2',
  'D 12:00:00.0485000 GameState.DebugPrintPower() -     FULL_ENTITY - Creating ID=77 CardID=',
  'D 12:00:00.0486000 GameState.DebugPrintPower() -         tag=ZONE value=DECK',
  'D 12:00:00.0490000 GameState.DebugPrintPowerList() - Count=1',
  'D 12:00:00.0500000 GameState.DebugPrintPower() - TAG_CHANGE Entity=64 tag=DAMAGE value=5',
  'D 12:00:00.0510000 GameState.DebugPrintPower() - TAG_CHANGE Entity=70 tag=ZONE value=HAND',
  'D 12:00:00.0515000 GameState.DebugPrintPower() - TAG_CHANGE Entity=77 tag=ZONE value=HAND',
  'D 12:00:00.0520000 GameState.DebugPrintPowerList() - Count=1',
  'D 12:00:00.0525000 GameState.DebugPrintPower() - TAG_CHANGE Entity=[entityName=UNKNOWN ENTITY [cardType=INVALID] id=77 zone=HAND zonePos=1 cardId= player=2] tag=ZONE value=HAND',
  'D 12:00:00.0530000 GameState.DebugPrintPower() - SHOW_ENTITY - Updating Entity=[entityName=Hidden Card id=70 zone=HAND zonePos=1 cardId= player=1] CardID=REVEALED_CARD',
].join('\n');

const parsedLog = parsePowerLog(snapshotLog);
const analysis = parsedLog.analysis.GameState;

describe('buildBattlefieldSnapshot', () => {
  it('reconstructs both players and their post-event zones and combat stats', () => {
    const snapshot = buildBattlefieldSnapshot(analysis, 0, 1);
    if (!snapshot) {
      throw new Error('Expected a snapshot for the selected event.');
    }

    expect(snapshot.players).toHaveLength(2);
    expect(snapshot.players.map(player => player.playerId)).toEqual([1, 2]);
    expect(snapshot.players[0]).toMatchObject({
      hero: {
        cardId: 'HERO_1',
        health: 25,
        armor:  2,
      },
      minions: [{ cardId: 'MINION_CARD', attack: 3, health: 4 }],
      weapon:  { cardId: 'WEAPON_CARD', attack: 4, durability: 2 },
      hand:    { cards: [], unknownCount: 1, total: 1 },
      secrets: { cards: [], unknownCount: 1, total: 1 },
      deck:    { cards: [{ cardId: 'DECK_CARD' }], unknownCount: 1, total: 2 },
    });
    expect(snapshot.players[1]?.graveyard).toMatchObject({
      cards:        [{ cardId: 'GRAVE_CARD' }],
      unknownCount: 0,
      total:        1,
    });
  });

  it('only shows a hidden card identity after the selected event reveals it', () => {
    const beforeSnapshot = buildBattlefieldSnapshot(analysis, 0, 1);
    const afterSnapshot = buildBattlefieldSnapshot(analysis, 0, 2);
    if (!beforeSnapshot || !afterSnapshot) {
      throw new Error('Expected snapshots for both selected events.');
    }

    const beforeReveal = beforeSnapshot.players[0]?.hand;
    const afterReveal = afterSnapshot.players[0]?.hand;

    expect(beforeReveal).toMatchObject({ cards: [], unknownCount: 1, total: 1 });
    expect(afterReveal).toMatchObject({ cards: [{ cardId: 'REVEALED_CARD' }], unknownCount: 0, total: 1 });
  });

  it('does not use a player ownership hint that appears after the selected event', () => {
    const beforeHint = buildBattlefieldSnapshot(analysis, 0, 1);
    const afterHint = buildBattlefieldSnapshot(analysis, 0, 2);
    if (!beforeHint || !afterHint) {
      throw new Error('Expected snapshots for both selected events.');
    }

    expect(beforeHint.players[1]?.hand.total).toBe(0);
    expect(afterHint.players[1]?.hand).toMatchObject({ cards: [], unknownCount: 1, total: 1 });
  });

  it('returns the selected snapshot in the worker event detail result', () => {
    const detail = readEvent({
      type:       'read-event',
      requestId:  'snapshot-test',
      fileId:     'snapshot-log',
      stream:     'GameState',
      eventIndex: 1,
      filters:    {
        query:         '',
        entityUid:     null,
        tagQuery:      '',
        noise:         'all',
        onlyUnmatched: false,
      },
    }, {
      parsed:      parsedLog,
      linesByGame: new Map(),
      name:        'snapshot.log',
    });

    if (!detail) {
      throw new Error('Expected the Worker to return the selected event detail.');
    }

    expect(detail.event.index).toBe(1);
    expect(detail.snapshot.players[0]?.hand).toMatchObject({ cards: [], unknownCount: 1, total: 1 });
    expect(detail.rawRows.length).toBeGreaterThan(0);
  });
});
