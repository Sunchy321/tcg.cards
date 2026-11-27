import type { PowerEntity, PowerIdentityHint, PowerOwnerHint, StreamAnalysis } from './analysis';

/** Carries a visible card and the combat values used in the battlefield view. */
export interface SnapshotCard {
  entityId:   number;
  name:       string | null;
  cardId:     string | null;
  attack:     number | null;
  health:     number | null;
  armor:      number | null;
  durability: number | null;
  position:   number | null;
}

/** Holds the known cards and the count of hidden identities in one zone. */
export interface SnapshotZone {
  cards:        SnapshotCard[];
  unknownCount: number;
  total:        number;
}

/** Describes the board and card zones for one player after an event. */
export interface SnapshotPlayer {
  playerId:  number;
  name:      string | null;
  hero:      SnapshotCard | null;
  minions:   SnapshotCard[];
  weapon:    SnapshotCard | null;
  hand:      SnapshotZone;
  secrets:   SnapshotZone;
  deck:      SnapshotZone;
  graveyard: SnapshotZone;
}

/** Holds the reconstructed two-player state at one event boundary. */
export interface BattlefieldSnapshot {
  gameIndex:  number;
  eventIndex: number;
  players:    SnapshotPlayer[];
}

/** Holds the event-bounded tags and identity collected for one entity. */
interface MutableEntityState {
  entity:        PowerEntity;
  tags:          Map<string, string>;
  identity:      { name: string, cardId: string };
  ownerPlayerId: number | null;
}

const playerIds = [1, 2];

/** Rebuilds visible zones from changes and identities known by the end of an event. */
export function buildBattlefieldSnapshot(
  analysis: StreamAnalysis,
  gameIndex: number,
  eventIndex: number,
): BattlefieldSnapshot | null {
  const event = analysis.events.find(candidate => candidate.index === eventIndex && candidate.gameIndex === gameIndex);

  if (!event) {
    return null;
  }

  const isVisibleAtEvent = (historyEventIndex: number, lineIndex: number): boolean => lineIndex <= event.lineEnd
    && (historyEventIndex < 0 || historyEventIndex <= eventIndex);
  const entities = analysis.entities
    .filter(entity => entity.gameIndex === gameIndex && entity.firstEvent <= eventIndex)
    .map((entity): MutableEntityState => ({
      entity,
      tags:          new Map(),
      identity:      { name: '', cardId: '' },
      ownerPlayerId: null,
    }));
  const statesByUid = new Map(entities.map(state => [state.entity.uid, state]));
  const statesById = new Map(entities.map(state => [state.entity.id, state]));

  for (const change of analysis.changes) {
    if (change.gameIndex !== gameIndex || !isVisibleAtEvent(change.eventIndex, change.lineIndex)) {
      continue;
    }

    statesByUid.get(change.entityUid)?.tags.set(change.tag, change.value);
  }

  for (const state of entities) {
    for (const hint of state.entity.identityHistory) {
      if (isVisibleAtEvent(hint.eventIndex, hint.lineIndex)) {
        applyIdentityHint(state.identity, hint);
      }
    }

    for (const hint of state.entity.ownerHistory) {
      if (isVisibleAtEvent(hint.eventIndex, hint.lineIndex)) {
        applyOwnerHint(state, hint);
      }
    }
  }

  const playerEntities = new Map<number, MutableEntityState>();

  for (const state of entities) {
    const playerId = numericTag(state.tags, 'PLAYER_ID') ?? (state.entity.isPlayer ? state.entity.player : null);
    if (playerId != null && state.entity.isPlayer) {
      playerEntities.set(playerId, state);
    }
  }

  const players = playerIds.map((playerId): SnapshotPlayer => {
    const playerEntity = playerEntities.get(playerId);
    const heroId = playerEntity ? numericTag(playerEntity.tags, 'HERO_ENTITY') : null;
    const heroState = heroId == null ? undefined : statesById.get(heroId);
    const result: SnapshotPlayer = {
      playerId,
      name:      playerEntity?.entity.name || null,
      hero:      heroState && belongsToPlayer(heroState, playerId) ? snapshotCard(heroState) : null,
      minions:   [],
      weapon:    null,
      hand:      emptyZone(),
      secrets:   emptyZone(),
      deck:      emptyZone(),
      graveyard: emptyZone(),
    };

    for (const state of entities) {
      if (state.entity.isPlayer || !belongsToPlayer(state, playerId)) {
        continue;
      }

      const zone = state.tags.get('ZONE') ?? '';
      const cardType = state.tags.get('CARDTYPE') ?? '';
      const card = snapshotCard(state);

      if (zone === 'PLAY' && state.entity.id === heroId) {
        continue;
      }

      if (zone === 'PLAY' && cardType === 'MINION') {
        result.minions.push(card);
      } else if (zone === 'PLAY' && cardType === 'WEAPON') {
        result.weapon = card;
      } else if (zone === 'HAND') {
        addHiddenZoneCard(result.hand, card);
      } else if (zone === 'SECRET') {
        addHiddenZoneCard(result.secrets, card);
      } else if (zone === 'DECK') {
        addHiddenZoneCard(result.deck, card);
      } else if (zone === 'GRAVEYARD') {
        addHiddenZoneCard(result.graveyard, card);
      }
    }

    result.minions.sort(comparePosition);
    for (const zone of [result.hand, result.secrets, result.deck, result.graveyard]) {
      zone.cards.sort(comparePosition);
      zone.total = zone.cards.length + zone.unknownCount;
    }

    return result;
  });

  return { gameIndex, eventIndex, players };
}

/** Applies only identity fields supplied by the log record. */
function applyIdentityHint(identity: MutableEntityState['identity'], hint: PowerIdentityHint): void {
  if (hint.cardId && hint.cardId !== identity.cardId) {
    identity.cardId = hint.cardId;
    identity.name = hint.name;
  }
  if (hint.name) {
    identity.name = hint.name;
  }
}

/** Applies the most recent ownership hint available by the selected event. */
function applyOwnerHint(state: MutableEntityState, hint: PowerOwnerHint): void {
  state.ownerPlayerId = hint.playerId;
}

/** Reads a numeric tag without interpreting missing values as zero. */
function numericTag(tags: Map<string, string>, tag: string): number | null {
  const value = tags.get(tag);
  if (value == null || value === '') {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Finds the current controller, falling back to the entity's known owner. */
function belongsToPlayer(state: MutableEntityState, playerId: number): boolean {
  const controller = numericTag(state.tags, 'CONTROLLER') ?? state.ownerPlayerId;
  return controller === playerId;
}

/** Builds a card row from the tags and identity known at the selected event. */
function snapshotCard(state: MutableEntityState): SnapshotCard {
  const health = numericTag(state.tags, 'HEALTH');
  const damage = numericTag(state.tags, 'DAMAGE') ?? 0;

  return {
    entityId:   state.entity.id,
    name:       state.identity.name || null,
    cardId:     state.identity.cardId || null,
    attack:     numericTag(state.tags, 'ATK'),
    health:     health == null ? null : Math.max(0, health - damage),
    armor:      numericTag(state.tags, 'ARMOR'),
    durability: numericTag(state.tags, 'DURABILITY'),
    position:   numericTag(state.tags, 'ZONE_POSITION'),
  };
}

/** Adds a known hidden card or increments the hidden-card count. */
function addHiddenZoneCard(zone: SnapshotZone, card: SnapshotCard): void {
  if (card.cardId || card.name) {
    zone.cards.push(card);
  } else {
    zone.unknownCount++;
  }
}

/** Creates a zone without any inferred contents. */
function emptyZone(): SnapshotZone {
  return { cards: [], unknownCount: 0, total: 0 };
}

/** Orders board and card-zone rows by the positions recorded in the log. */
function comparePosition(left: SnapshotCard, right: SnapshotCard): number {
  return (left.position ?? Number.MAX_SAFE_INTEGER) - (right.position ?? Number.MAX_SAFE_INTEGER)
    || left.entityId - right.entityId;
}
