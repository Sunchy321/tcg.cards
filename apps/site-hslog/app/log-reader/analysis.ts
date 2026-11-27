import type { GameBoundary, LogStream } from './parser';

const gameStride = 1_000_000;
const placeholderName = /^UNKNOWN HUMAN PLAYER/;

/** Describes a tag attached to one parsed operation node. */
export interface PowerTagValue {
  tag:   string;
  value: string;
}

/** Records a local player choice printed before its resulting event. */
export interface PowerMarker {
  lineIndex:  number;
  timestamp:  string;
  kind:       'option' | 'choice';
  text:       string;
  seen:       boolean;
  eventIndex: number;
}

/** Identifies a parsed operation node and its nested log records. */
export interface PowerNode {
  kind:            'game' | 'entity' | 'block' | 'tag' | 'create' | 'update' | 'show' | 'hide' | 'change' | 'meta' | 'sub';
  lineIndex:       number;
  timestamp:       string;
  depth:           number;
  entityUid:       number | null;
  label:           string;
  blockType:       string;
  sourceEntityUid: number | null;
  targetEntityUid: number | null;
  cardId:          string;
  tag:             string;
  value:           string;
  tags:            PowerTagValue[];
  changeIndices:   number[];
  children:        PowerNode[];
}

/** Describes one tag update and the entity state immediately after it. */
export interface PowerChange {
  index:        number;
  entityUid:    number;
  entityId:     number;
  gameIndex:    number;
  tag:          string;
  known:        boolean;
  oldValue:     string | null;
  value:        string;
  kind:         'set' | 'create' | 'update' | 'show' | 'transform' | 'init' | 'hide';
  eventIndex:   number;
  lineIndex:    number;
  zone:         string;
  cardType:     string;
  matchedIndex: number;
}

/** Records an entity name or card ID as soon as the selected log stream reveals it. */
export interface PowerIdentityHint {
  eventIndex: number;
  lineIndex:  number;
  name:       string;
  cardId:     string;
}

/** Records a player ownership hint at the line where the log supplied it. */
export interface PowerOwnerHint {
  eventIndex: number;
  lineIndex:  number;
  playerId:   number;
}

/** Holds the latest known identity and tag history for one game entity. */
export interface PowerEntity {
  uid:             number;
  id:              number;
  gameIndex:       number;
  name:            string;
  names:           string[];
  cardId:          string;
  player:          number | null;
  zone:            string;
  cardType:        string;
  controller:      number | null;
  isPlayer:        boolean;
  isGame:          boolean;
  firstLine:       number;
  firstEvent:      number;
  tags:            Record<string, string>;
  identityHistory: PowerIdentityHint[];
  ownerHistory:    PowerOwnerHint[];
  changeIndices:   number[];
}

/** Summarizes one task result or one task-list boundary. */
export interface PowerEvent {
  index:         number;
  gameIndex:     number;
  timestamp:     string;
  endTimestamp:  string;
  lineStart:     number;
  lineEnd:       number;
  nodes:         PowerNode[];
  changeIndices: number[];
  markersBefore: PowerMarker[];
  count:         number;
  taskListId:    number | null;
  taskCount:     number | null;
  turn:          number;
  step:          string;
  topAction:     PowerAction | null;
  isAction:      boolean;
  turnChanged:   boolean;
  stepChanged:   boolean;
}

/** Describes the first meaningful block in an event. */
export interface PowerAction {
  blockType:       string;
  entityUid:       number | null;
  targetEntityUid: number | null;
  subOption:       string;
  triggerKeyword:  string;
}

/** Groups adjacent events into the operations shown in the timeline. */
export interface PowerOperationGroup {
  index:        number;
  gameIndex:    number;
  startEvent:   number;
  endEvent:     number;
  eventIndices: number[];
  turn:         number;
  hasAction:    boolean;
  primary:      PowerAction | null;
  marker:       PowerMarker | null;
  step:         string;
  newTurn:      boolean;
}

/** Holds all events, groups, entities, and changes for one stream. */
export interface StreamAnalysis {
  events:   PowerEvent[];
  groups:   PowerOperationGroup[];
  entities: PowerEntity[];
  changes:  PowerChange[];
  markers:  PowerMarker[];
  stats:    StreamAnalysisStats;
}

/** Counts the parsed parts that the reader can inspect. */
export interface StreamAnalysisStats {
  blocks:   number;
  created:  number;
  changes:  number;
  events:   number;
  groups:   number;
  entities: number;
  tags:     number;
}

/** Counts ordered changes that appear in both streams. */
export interface StreamMatchStats {
  matched:   number;
  gsOnly:    number;
  ptOnly:    number;
  keys:      number;
  gsTotal:   number;
  ptTotal:   number;
  ptMatched: number;
}

/** Holds both stream analyses and their matched tag changes. */
export interface PowerLogAnalysis {
  GameState:     StreamAnalysis;
  PowerTaskList: StreamAnalysis;
  comparison:    StreamMatchStats;
}

/** Parses one timestamped Hearthstone log record. */
interface LogRecord {
  lineIndex: number;
  timestamp: string;
  source:    string;
  method:    string;
  payload:   string;
}

/** Resolves the identity fields carried by a log entity reference. */
interface EntityReference {
  raw:     string;
  id:      number | null;
  name:    string;
  cardId:  string;
  zone:    string;
  zonePos: number | null;
  player:  number | null;
}

/** Tracks the player names and current turn within a game. */
interface GameInfo {
  index:        number;
  playerNames:  Record<number, string>;
  playerEntity: Record<number, number>;
  refNames:     string[];
  nameToPlayer: Map<string, number>;
  localPlayer:  number;
  turn:         number;
  step:         string;
}

/** Stores mutable entity state while one stream is being parsed. */
interface EntityState extends PowerEntity {
  tagValues: Map<string, string>;
}

/** Collects one stream's mutable parse output before it is returned. */
interface StreamState {
  stream:           LogStream;
  lines:            string[];
  boundaries:       GameBoundary[];
  games:            Map<number, GameInfo>;
  entities:         Map<number, EntityState>;
  events:           PowerEvent[];
  changes:          PowerChange[];
  markers:          PowerMarker[];
  currentGameIndex: number;
  activeGameIndex:  number;
  currentLineIndex: number;
  currentEvent:     PowerEvent | null;
  stack:            PowerNode[];
  pendingMarkers:   PowerMarker[];
  pseudoIds:        Map<string, number>;
  pseudoSequence:   number;
  gameEntityUid:    number;
  blocks:           number;
  created:          number;
}

/** Matches the timestamp and method envelope used by Power.log. */
const recordPattern = /^\S\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?\s+([^\s.]+)\.(\w+)\(\) - ?(.*)$/;

/** Retains tags that the original reader exposes in its compact filter. */
const coreTags = new Set(('ZONE ZONE_POSITION CONTROLLER CARDTYPE ATK HEALTH DAMAGE ARMOR COST EXHAUSTED '
  + 'TAUNT DIVINE_SHIELD STEALTH FROZEN WINDFURY MEGA_WINDFURY LIFESTEAL POISONOUS REBORN IMMUNE '
  + 'SILENCED DEATHRATTLE BATTLECRY SPELL_DAMAGE JUST_PLAYED ATTACKING DEFENDING PROPOSED_ATTACKER '
  + 'PROPOSED_DEFENDER CARD_TARGET LAST_AFFECTED_BY TURN STEP NEXT_STEP CURRENT_PLAYER FIRST_PLAYER '
  + 'RESOURCES RESOURCES_USED TEMP_RESOURCES MAXRESOURCES '
  + 'NUM_CARDS_PLAYED_THIS_TURN NUM_CARDS_DRAWN_THIS_TURN NUM_MINIONS_PLAYED_THIS_TURN '
  + 'NUM_ATTACKS_THIS_TURN NUM_TURNS_IN_HAND NUM_TURNS_IN_PLAY NUM_OPTIONS_PLAYED_THIS_TURN '
  + 'MULLIGAN_STATE PLAYSTATE SHATTERED TIMES_BEEN_TRANSFORMED '
  + 'HERO_ENTITY LINKED_ENTITY CREATOR CARDRACE CLASS RARITY FACTION ELITE PREMIUM '
  + 'COMBO_ACTIVE TAG_LAST_KNOWN_COST_IN_HAND DISPLAYED_CREATOR CORPSES').split(' '));

/** Returns the stable timestamp used in event headers. */
function readRecord(raw: string, lineIndex: number): LogRecord | null {
  const match = recordPattern.exec(raw);

  if (!match) {
    return null;
  }

  const [, hour, minute, second, fraction, source, method, payload] = match;

  return {
    lineIndex,
    timestamp: `${hour!}:${minute!}:${second!}${fraction ? `.${fraction}` : ''}`,
    source:    source!,
    method:    method!,
    payload:   payload!.replace(/\s+$/, ''),
  };
}

/** Returns the game boundary that contains one source line. */
function gameIndexAtLine(boundaries: GameBoundary[], lineIndex: number): number {
  let low = 0;
  let high = boundaries.length - 1;
  let found = boundaries[0]?.index ?? 0;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const boundary = boundaries[middle]!;

    if (lineIndex < boundary.startLine) {
      high = middle - 1;
    } else if (lineIndex >= boundary.endLineExclusive) {
      low = middle + 1;
    } else {
      return boundary.index;
    }
  }

  if (low > 0) {
    found = boundaries[Math.min(low - 1, boundaries.length - 1)]!.index;
  }

  return found;
}

/** Parses the bracketed or plain entity reference used by Power.log. */
function parseEntityReference(raw: string | null | undefined): EntityReference | null {
  if (raw == null) {
    return null;
  }

  const value = String(raw).trim();

  if (!value) {
    return null;
  }

  const result: EntityReference = {
    raw:     value,
    id:      null,
    name:    '',
    cardId:  '',
    zone:    '',
    zonePos: null,
    player:  null,
  };

  if (value === 'GameEntity') {
    result.id = 1;
    return result;
  }

  if (value.startsWith('[')) {
    const id = /\bid=(\d+)/.exec(value)?.[1];
    const name = /entityName=(.*?) id=/.exec(value)?.[1];
    const cardId = /\bcardId=([^\s\]]*)/.exec(value)?.[1];
    const zone = /\bzone=([A-Z_]+)/.exec(value)?.[1];
    const zonePos = /\bzonePos=(-?\d+)/.exec(value)?.[1];
    const player = /\bplayer=(\d+)/.exec(value)?.[1];

    result.id = id ? Number(id) : null;
    result.name = name ?? '';
    result.cardId = cardId ?? '';
    result.zone = zone ?? '';
    result.zonePos = zonePos ? Number(zonePos) : null;
    result.player = player ? Number(player) : null;
    return result;
  }

  if (/^-?\d+$/.test(value)) {
    result.id = Number(value);
    return result;
  }

  result.name = value;
  return result;
}

/** Splits a block header without breaking spaces inside entity references. */
function splitAttributes(value: string): Record<string, string> {
  const result: Record<string, string> = {};
  let depth = 0;
  let start = 0;

  for (let index = 0; index < value.length; index++) {
    const character = value.charAt(index);

    if (character === '[') {
      depth++;
    } else if (character === ']') {
      depth = Math.max(0, depth - 1);
    } else if (character === ' ' && depth === 0
      && /^[A-Za-z_][A-Za-z0-9_]*=/.test(value.slice(index + 1))) {
      const part = value.slice(start, index);
      const equals = part.indexOf('=');

      if (equals > 0) {
        result[part.slice(0, equals)] = part.slice(equals + 1);
      }

      start = index + 1;
    }
  }

  const last = value.slice(start).trimEnd();
  const equals = last.indexOf('=');

  if (equals > 0) {
    result[last.slice(0, equals)] = last.slice(equals + 1);
  }

  return result;
}

/** Ignores placeholder names that do not identify a real player. */
function isRealName(name: string): boolean {
  return Boolean(name) && !placeholderName.test(name) && !/^UNKNOWN ENTITY/.test(name);
}

/** Builds the player-name map shared by both stream analyses. */
function createGameInfo(lines: string[], boundary: GameBoundary, stream: LogStream): GameInfo {
  const game: GameInfo = {
    index:        boundary.index,
    playerNames:  {},
    playerEntity: {},
    refNames:     [],
    nameToPlayer: new Map(),
    localPlayer:  0,
    turn:         0,
    step:         '',
  };
  const seenNames = new Set<string>();

  for (let lineIndex = boundary.startLine; lineIndex < boundary.endLineExclusive; lineIndex++) {
    const record = readRecord(lines[lineIndex] ?? '', lineIndex);

    if (!record) {
      continue;
    }

    const playerName = /PlayerID=(\d+), PlayerName=(.*)$/.exec(record.payload);
    const playerEntity = /Player EntityID=(\d+) PlayerID=(\d+)/.exec(record.payload);

    if (playerName) {
      game.playerNames[Number(playerName[1])] = playerName[2]!.trim();
    }

    if (playerEntity) {
      game.playerEntity[Number(playerEntity[2])] = Number(playerEntity[1]);
    }

    const isSelectedStream = stream === 'GameState'
      ? record.source === 'GameState' && record.method === 'DebugPrintPower'
      : record.source === 'PowerTaskList' && record.method === 'DebugPrintPower';

    if (!isSelectedStream || !record.payload.includes('Entity=')) {
      continue;
    }

    const references = [
      /TAG_CHANGE Entity=(.*?) tag=/.exec(record.payload)?.[1],
      /HIDE_ENTITY - Entity=(.*?) tag=/.exec(record.payload)?.[1],
    ].filter((reference): reference is string => Boolean(reference));
    const blockStart = record.payload.indexOf('BLOCK_START ');

    if (blockStart >= 0) {
      const attributes = splitAttributes(record.payload.slice(blockStart + 12));

      if (attributes.Entity) {
        references.push(attributes.Entity);
      }
    }

    for (const rawReference of references) {
      const reference = rawReference.trim();

      if (!reference || reference === 'GameEntity' || reference === '0'
        || reference.startsWith('[') || /^-?\d+$/.test(reference)) {
        continue;
      }

      if (!seenNames.has(reference)) {
        seenNames.add(reference);
        game.refNames.push(reference);
      }
    }
  }

  let playerIds = Object.keys(game.playerEntity).map(Number);

  if (!playerIds.length) {
    playerIds = [1, 2];
  }

  const claimed = new Set<number>();
  const unclaimed: number[] = [];

  for (const playerId of playerIds) {
    const name = game.playerNames[playerId];

    if (name && !placeholderName.test(name)) {
      game.nameToPlayer.set(name, playerId);
      claimed.add(playerId);
    }
  }

  for (const playerId of playerIds) {
    if (!claimed.has(playerId)) {
      unclaimed.push(playerId);
    }

    const name = game.playerNames[playerId];

    if (name && placeholderName.test(name)) {
      game.localPlayer = playerId;
    }
  }

  if (!game.localPlayer) {
    game.localPlayer = unclaimed[0] ?? 0;
  }

  const remainingNames = game.refNames.filter(name => !game.nameToPlayer.has(name) && !placeholderName.test(name));

  for (let index = 0; index < remainingNames.length; index++) {
    const playerId = index === 0 && game.localPlayer
      ? game.localPlayer
      : unclaimed[index] ?? game.localPlayer;

    if (playerId && !game.nameToPlayer.has(remainingNames[index]!)) {
      game.nameToPlayer.set(remainingNames[index]!, playerId);
    }
  }

  for (const name of game.refNames) {
    if (placeholderName.test(name) && game.localPlayer && !game.nameToPlayer.has(name)) {
      game.nameToPlayer.set(name, game.localPlayer);
    }
  }

  return game;
}

/** Creates the state used while parsing a single stream. */
function createStreamState(lines: string[], boundaries: GameBoundary[], stream: LogStream): StreamState {
  return {
    stream,
    lines,
    boundaries,
    games:            new Map(boundaries.map(boundary => [boundary.index, createGameInfo(lines, boundary, stream)])),
    entities:         new Map(),
    events:           [],
    changes:          [],
    markers:          [],
    currentGameIndex: boundaries[0]?.index ?? 0,
    activeGameIndex:  -1,
    currentLineIndex: 0,
    currentEvent:     null,
    stack:            [],
    pendingMarkers:   [],
    pseudoIds:        new Map(),
    pseudoSequence:   0,
    gameEntityUid:    1,
    blocks:           0,
    created:          0,
  };
}

/** Returns the game-specific key for a nonzero game entity id. */
function makeEntityUid(gameIndex: number, entityId: number): number {
  return gameIndex * gameStride + entityId;
}

/** Creates an entity when the log first references its id. */
function createEntity(state: StreamState, uid: number, rawId?: number): EntityState {
  const entity: EntityState = {
    uid,
    id:              rawId ?? (uid > 0 ? uid - state.currentGameIndex * gameStride : 0),
    gameIndex:       state.currentGameIndex,
    name:            '',
    names:           [],
    cardId:          '',
    player:          null,
    zone:            '',
    cardType:        '',
    controller:      null,
    isPlayer:        false,
    isGame:          rawId === 1,
    firstLine:       state.currentLineIndex,
    firstEvent:      state.currentEvent?.index ?? -1,
    tags:            {},
    identityHistory: [],
    ownerHistory:    [],
    changeIndices:   [],
    tagValues:       new Map(),
  };

  state.entities.set(uid, entity);
  return entity;
}

/** Returns an entity record, creating it before its first parsed tag. */
function entityOf(state: StreamState, uid: number, rawId?: number): EntityState {
  return state.entities.get(uid) ?? createEntity(state, uid, rawId);
}

/** Fills identity hints without replacing an already known player name. */
function hintEntity(state: StreamState, uid: number | null, reference: EntityReference | null): EntityState | null {
  if (uid == null) {
    return null;
  }

  const entity = entityOf(state, uid);

  if (reference) {
    if (!entity.player && reference.player) {
      entity.player = reference.player;
    }

    if (reference.player && entity.ownerHistory.at(-1)?.playerId !== reference.player) {
      entity.ownerHistory.push({
        eventIndex: state.currentEvent?.index ?? -1,
        lineIndex:  state.currentLineIndex,
        playerId:   reference.player,
      });
    }

    const identityName = isRealName(reference.name) ? reference.name : '';

    if (identityName) {
      if (!entity.name) {
        entity.name = identityName;
      } else if (entity.name !== identityName && isRealName(entity.name)) {
        entity.names.push(identityName);
      }
    }

    if (reference.cardId && !entity.cardId) {
      entity.cardId = reference.cardId;
    }

    if (reference.zone && !entity.zone) {
      entity.zone = reference.zone;
    }

    if (identityName || reference.cardId) {
      recordIdentityHint(state, entity, identityName, reference.cardId);
    }
  }

  return entity;
}

/** Stores only identity changes to keep history compact on verbose tag records. */
function recordIdentityHint(state: StreamState, entity: EntityState, name: string, cardId: string): void {
  const lastHint = entity.identityHistory.at(-1);
  if (lastHint?.name === name && lastHint.cardId === cardId) {
    return;
  }

  entity.identityHistory.push({
    eventIndex: state.currentEvent?.index ?? -1,
    lineIndex:  state.currentLineIndex,
    name,
    cardId,
  });
}

/** Records a card identity written directly by a create, update, or reveal record. */
function setEntityCardId(state: StreamState, entity: EntityState, cardId: string): void {
  if (!cardId) {
    return;
  }

  entity.cardId = cardId;
  recordIdentityHint(state, entity, '', cardId);
}

/** Resolves an entity reference to its game-scoped id. */
function entityUidFromReference(state: StreamState, raw: string): number | null {
  const reference = parseEntityReference(raw);

  if (!reference) {
    return null;
  }

  if (reference.id != null) {
    return reference.id === 0 ? null : makeEntityUid(state.currentGameIndex, reference.id);
  }

  const game = state.games.get(state.currentGameIndex);
  const playerId = game?.nameToPlayer.get(reference.name);

  if (playerId != null && game) {
    return makeEntityUid(state.currentGameIndex, game.playerEntity[playerId] ?? playerId + 1);
  }

  let uid = state.pseudoIds.get(reference.name);

  if (uid == null) {
    uid = -(++state.pseudoSequence);
    state.pseudoIds.set(reference.name, uid);
    const entity = createEntity(state, uid, 0);
    entity.name = reference.name;
  }

  return uid;
}

/** Creates one event at a task-list boundary or at the first parsed node. */
function openEvent(state: StreamState, lineIndex: number, timestamp: string, extra?: { count?: number, taskListId?: number | null, taskCount?: number | null }): PowerEvent {
  const event: PowerEvent = {
    index:         state.events.length,
    gameIndex:     state.currentGameIndex,
    timestamp,
    endTimestamp:  timestamp,
    lineStart:     lineIndex,
    lineEnd:       lineIndex,
    nodes:         [],
    changeIndices: [],
    markersBefore: state.pendingMarkers,
    count:         extra?.count ?? 0,
    taskListId:    extra?.taskListId ?? null,
    taskCount:     extra?.taskCount ?? null,
    turn:          state.games.get(state.currentGameIndex)?.turn ?? 0,
    step:          state.games.get(state.currentGameIndex)?.step ?? '',
    topAction:     null,
    isAction:      false,
    turnChanged:   false,
    stepChanged:   false,
  };

  state.events.push(event);
  state.pendingMarkers = [];
  state.currentEvent = event;
  state.stack = [];
  return event;
}

/** Closes the active event at its final source line. */
function closeEvent(state: StreamState, lineIndex: number, timestamp: string): void {
  if (!state.currentEvent) {
    return;
  }

  state.currentEvent.lineEnd = lineIndex;
  state.currentEvent.endTimestamp = timestamp;
  state.currentEvent = null;
  state.stack = [];
}

/** Creates a typed node in the event tree at the requested indentation. */
function attachNode(state: StreamState, node: PowerNode, depth: number, nested: boolean): PowerNode {
  if (!state.currentEvent) {
    openEvent(state, node.lineIndex, node.timestamp);
  }

  state.stack.length = depth;
  const parent = depth > 0 ? state.stack[depth - 1] : undefined;
  node.depth = depth;

  if (parent) {
    parent.children.push(node);
  } else {
    state.currentEvent!.nodes.push(node);
  }

  if (nested) {
    state.stack[depth] = node;
  }

  return node;
}

/** Creates a node with empty child and tag collections. */
function createNode(kind: PowerNode['kind'], lineIndex: number, timestamp: string): PowerNode {
  return {
    kind,
    lineIndex,
    timestamp,
    depth:           0,
    entityUid:       null,
    label:           '',
    blockType:       '',
    sourceEntityUid: null,
    targetEntityUid: null,
    cardId:          '',
    tag:             '',
    value:           '',
    tags:            [],
    changeIndices:   [],
    children:        [],
  };
}

/** Records a tag update and retains its previous value and post-change zone. */
function recordChange(state: StreamState, node: PowerNode, uid: number | null, tag: string, value: string, kind: PowerChange['kind']): PowerChange | null {
  if (uid == null) {
    return null;
  }

  const entity = entityOf(state, uid);
  const known = entity.tagValues.has(tag);
  const oldValue = known ? entity.tagValues.get(tag)! : null;
  entity.tagValues.set(tag, value);
  entity.tags[tag] = value;

  if (tag === 'ZONE') {
    entity.zone = value;
  } else if (tag === 'CARDTYPE') {
    entity.cardType = value;
  } else if (tag === 'CONTROLLER') {
    const numeric = Number(value);
    entity.controller = Number.isFinite(numeric) ? numeric : null;
  }

  if (uid === state.gameEntityUid) {
    const game = state.games.get(state.currentGameIndex);

    if (game && tag === 'TURN') {
      const turn = Number(value);
      if (turn) {
        game.turn = turn;
      }
    } else if (game && tag === 'STEP') {
      game.step = value;
    }
  }

  const change: PowerChange = {
    index:        state.changes.length,
    entityUid:    uid,
    entityId:     entity.id,
    gameIndex:    entity.gameIndex,
    tag,
    known,
    oldValue,
    value,
    kind,
    eventIndex:   state.currentEvent?.index ?? -1,
    lineIndex:    node.lineIndex,
    zone:         entity.zone,
    cardType:     entity.cardType,
    matchedIndex: -1,
  };

  state.changes.push(change);
  entity.changeIndices.push(change.index);
  if (state.currentEvent) {
    state.currentEvent.changeIndices.push(change.index);
  }
  node.changeIndices.push(change.index);
  return change;
}

/** Collects events, entities, and changes from one of the two log streams. */
function parseStream(lines: string[], boundaries: GameBoundary[], stream: LogStream): StreamAnalysis {
  const state = createStreamState(lines, boundaries, stream);
  let lastTimestamp = '00:00:00';

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const record = readRecord(lines[lineIndex] ?? '', lineIndex);

    if (!record) {
      continue;
    }

    state.currentLineIndex = lineIndex;
    lastTimestamp = record.timestamp;
    const { source, method, payload } = record;

    if (method === 'SendOption') {
      const marker: PowerMarker = { lineIndex, timestamp: record.timestamp, kind: 'option', text: payload, seen: false, eventIndex: state.currentEvent?.index ?? -1 };
      state.markers.push(marker);
      state.pendingMarkers.push(marker);
      continue;
    }

    if (method === 'SendChoices') {
      if (payload.startsWith('id=')) {
        const marker: PowerMarker = { lineIndex, timestamp: record.timestamp, kind: 'choice', text: payload, seen: false, eventIndex: state.currentEvent?.index ?? -1 };
        state.markers.push(marker);
        state.pendingMarkers.push(marker);
      }
      continue;
    }

    if (method === 'DebugPrintEntityChoices' || method === 'DebugPrintOptions' || method === 'DebugPrintEntitiesChosen') {
      const marker = state.markers.at(-1);
      if (marker && !marker.seen) {
        marker.seen = true;
      }
      continue;
    }

    if (method === 'DebugPrintGame') {
      continue;
    }

    const isGameStateRecord = source === 'GameState' && method === 'DebugPrintPower';
    const isPowerTaskRecord = source === 'PowerTaskList' && method === 'DebugPrintPower';
    const isTaskDump = source === 'PowerTaskList' && method === 'DebugDump';

    if (stream === 'GameState') {
      if (source === 'GameState' && method === 'DebugPrintPowerList') {
        closeEvent(state, lineIndex, record.timestamp);
        const count = /Count=(\d+)/.exec(payload)?.[1];
        openEvent(state, lineIndex, record.timestamp, { count: count ? Number(count) : 0 });
        continue;
      }

      if (!isGameStateRecord) {
        continue;
      }
    } else {
      if (isTaskDump && payload.startsWith('ID=')) {
        closeEvent(state, lineIndex, record.timestamp);
        const dump = /^ID=(\d+) .*?TaskCount=(\d+)/.exec(payload);
        const taskListId = dump ? Number(dump[1]) : null;
        openEvent(state, lineIndex, record.timestamp, {
          taskListId,
          taskCount: dump ? Number(dump[2]) : 0,
        });
        continue;
      }

      if (!isPowerTaskRecord) {
        continue;
      }
    }

    const gameIndex = gameIndexAtLine(boundaries, lineIndex);
    const indentation = payload.length - payload.replace(/^\s+/, '').length;
    const depth = indentation >> 2;
    const value = payload.replace(/^\s+/, '');
    const keyword = value.split(' ')[0]!;

    if (keyword === 'CREATE_GAME') {
      if (gameIndex !== state.activeGameIndex) {
        if (state.currentEvent && state.currentEvent.nodes.length === 0) {
          state.currentEvent.gameIndex = gameIndex;
          state.currentEvent.turn = state.games.get(gameIndex)?.turn ?? 0;
          state.currentEvent.step = state.games.get(gameIndex)?.step ?? '';
        } else {
          closeEvent(state, lineIndex, record.timestamp);
          openEvent(state, lineIndex, record.timestamp);
        }

        state.activeGameIndex = gameIndex;
        state.currentGameIndex = gameIndex;
        state.gameEntityUid = makeEntityUid(gameIndex, 1);
        state.pseudoIds.clear();
      }

      const gameNode = attachNode(state, createNode('game', lineIndex, record.timestamp), depth, true);
      gameNode.label = 'Game';
      state.created++;
      continue;
    }

    switch (keyword) {
    case 'GameEntity': {
      const rawId = Number(/EntityID=(\d+)/.exec(value)?.[1] ?? 1);
      const node = attachNode(state, createNode('entity', lineIndex, record.timestamp), depth, true);
      node.entityUid = makeEntityUid(gameIndex, rawId);
      node.label = 'GameEntity';
      entityOf(state, node.entityUid, rawId).isGame = true;
      break;
    }
    case 'Player': {
      const match = /EntityID=(\d+) PlayerID=(\d+)/.exec(value);
      const rawId = match ? Number(match[1]) : null;
      const playerId = match ? Number(match[2]) : null;
      const node = attachNode(state, createNode('entity', lineIndex, record.timestamp), depth, true);
      node.entityUid = rawId == null ? null : makeEntityUid(gameIndex, rawId);
      node.label = playerId ? `P${playerId}` : 'Player';

      if (rawId != null) {
        const entity = entityOf(state, node.entityUid!, rawId);
        entity.isPlayer = true;

        if (playerId != null) {
          entity.player = playerId;
          const game = state.games.get(gameIndex);
          if (game && game.playerEntity[playerId] == null) {
            game.playerEntity[playerId] = rawId;
          }
          const playerName = game?.playerNames[playerId];
          if (playerName && isRealName(playerName)) {
            entity.name = playerName;
          }
        }
      }
      break;
    }
    case 'BLOCK_START': {
      const attributes = splitAttributes(value.slice(12));
      const node = attachNode(state, createNode('block', lineIndex, record.timestamp), depth, true);
      node.blockType = attributes.BlockType ?? '';
      node.sourceEntityUid = entityUidFromReference(state, attributes.Entity ?? '');
      node.targetEntityUid = entityUidFromReference(state, attributes.Target ?? '');
      hintEntity(state, node.sourceEntityUid, parseEntityReference(attributes.Entity));
      hintEntity(state, node.targetEntityUid, parseEntityReference(attributes.Target));
      state.blocks++;
      break;
    }
    case 'BLOCK_END':
    case 'SUB_SPELL_END': {
      state.stack.length = depth;
      break;
    }
    case 'TAG_CHANGE': {
      const match = /^TAG_CHANGE Entity=(.*?) tag=(\S*) value=(.*)$/.exec(value);
      if (!match) {
        break;
      }

      const entityUid = entityUidFromReference(state, match[1]!);
      hintEntity(state, entityUid, parseEntityReference(match[1]));
      const node = attachNode(state, createNode('tag', lineIndex, record.timestamp), depth, false);
      node.entityUid = entityUid;
      node.tag = match[2]!;
      node.value = match[3]!;
      recordChange(state, node, entityUid, node.tag, node.value, 'set');
      break;
    }
    case 'FULL_ENTITY': {
      const isCreate = value.includes(' - Creating ');
      let rawId: number | null = null;
      let cardId = '';
      let reference: EntityReference | null = null;

      if (isCreate) {
        const match = /^FULL_ENTITY - Creating ID=(\d+) CardID=(.*)$/.exec(value);
        rawId = match ? Number(match[1]) : null;
        cardId = match?.[2] ?? '';
      } else {
        const marker = value.lastIndexOf(' CardID=');
        if (marker > 0) {
          reference = parseEntityReference(value.slice('FULL_ENTITY - Updating '.length, marker));
          cardId = value.slice(marker + 8);
          rawId = reference?.id ?? null;
        }
      }

      const node = attachNode(state, createNode(isCreate ? 'create' : 'update', lineIndex, record.timestamp), depth, true);
      node.entityUid = rawId == null ? null : makeEntityUid(gameIndex, rawId);
      node.cardId = cardId;
      if (node.entityUid != null) {
        hintEntity(state, node.entityUid, reference);
        const entity = entityOf(state, node.entityUid, rawId!);
        if (cardId) {
          setEntityCardId(state, entity, cardId);
        }
        if (isCreate) {
          state.created++;
        }
      }
      break;
    }
    case 'SHOW_ENTITY':
    case 'CHANGE_ENTITY': {
      const kind = keyword === 'SHOW_ENTITY' ? 'show' : 'change';
      const match = new RegExp(`^${keyword} - Updating Entity=(.*?) CardID=(.*)$`).exec(value);
      const reference = match ? parseEntityReference(match[1]) : null;
      const entityUid = match ? entityUidFromReference(state, match[1]!) : null;
      const cardId = match?.[2] ?? '';
      const node = attachNode(state, createNode(kind, lineIndex, record.timestamp), depth, true);
      node.entityUid = entityUid;
      node.cardId = cardId;
      hintEntity(state, entityUid, reference);
      if (entityUid != null && cardId) {
        setEntityCardId(state, entityOf(state, entityUid), cardId);
      }
      break;
    }
    case 'HIDE_ENTITY': {
      const match = /^HIDE_ENTITY - Entity=(.*?) tag=(\S+) value=(.*)$/.exec(value);
      if (!match) {
        break;
      }

      const entityUid = entityUidFromReference(state, match[1]!);
      hintEntity(state, entityUid, parseEntityReference(match[1]));
      const node = attachNode(state, createNode('hide', lineIndex, record.timestamp), depth, false);
      node.entityUid = entityUid;
      node.tag = match[2]!;
      node.value = match[3]!;
      recordChange(state, node, entityUid, node.tag, node.value, 'hide');
      break;
    }
    case 'META_DATA': {
      const match = /^META_DATA - Meta=(\S*) Data=(-?\d+) InfoCount=(\d+)/.exec(value);
      const node = attachNode(state, createNode('meta', lineIndex, record.timestamp), depth, true);
      node.label = match ? `${match[1]} ${match[2]} ${match[3]}` : '';
      break;
    }
    case 'SUB_SPELL_START': {
      const node = attachNode(state, createNode('sub', lineIndex, record.timestamp), depth, true);
      node.label = value.slice('SUB_SPELL_START - '.length);
      break;
    }
    default: {
      if (value.startsWith('tag=')) {
        const match = /^tag=(\S*) value=(.*)$/.exec(value);
        const parent = state.stack.at(-1);
        if (!match || !parent) {
          break;
        }

        parent.tags.push({ tag: match[1]!, value: match[2]! });
        if (parent.entityUid != null) {
          const kind: PowerChange['kind'] = parent.kind === 'create'
            ? 'create'
            : parent.kind === 'update'
              ? 'update'
              : parent.kind === 'show'
                ? 'show'
                : parent.kind === 'change'
                  ? 'transform'
                  : parent.kind === 'entity' ? 'init' : 'set';
          recordChange(state, parent, parent.entityUid, match[1]!, match[2]!, kind);
        }
        break;
      }

      if (value.startsWith('Info[')) {
        const parent = state.stack.at(-1);
        const match = /^Info\[(\d+)\] = (.*)$/.exec(value);
        if (parent && match) {
          const info = match[2]!;
          parent.tags.push({ tag: `Info[${match[1]}]`, value: info });
        }
        break;
      }

      if (value.startsWith('Source = ') || value.startsWith('Targets[')) {
        const parent = state.stack.at(-1);
        if (parent) {
          parent.tags.push({ tag: 'detail', value });
        }
      }
    }
    }
  }

  closeEvent(state, Math.max(0, lines.length - 1), lastTimestamp);
  const entities = finalizeEntities(state);
  finalizeEvents(state);
  const groups = groupEvents(state.events, state.changes);
  const stats: StreamAnalysisStats = {
    blocks:   state.blocks,
    created:  state.created,
    changes:  state.changes.length,
    events:   state.events.length,
    groups:   groups.length,
    entities: entities.length,
    tags:     new Set(state.changes.map(change => change.tag)).size,
  };

  return {
    events:  state.events,
    groups,
    entities,
    changes: state.changes,
    markers: state.markers,
    stats,
  };
}

/** Applies final player labels after every game entity has been observed. */
function finalizeEntities(state: StreamState): PowerEntity[] {
  for (const game of state.games.values()) {
    for (const [playerIdText, rawId] of Object.entries(game.playerEntity)) {
      const playerId = Number(playerIdText);
      const entity = state.entities.get(makeEntityUid(game.index, rawId));

      if (!entity) {
        continue;
      }

      const playerName = game.playerNames[playerId];
      if (playerName && isRealName(playerName)) {
        entity.name = playerName;
      }

      if (!entity.name || placeholderName.test(entity.name)) {
        for (const [name, mappedPlayer] of game.nameToPlayer) {
          if (mappedPlayer === playerId && isRealName(name) && (!entity.name || placeholderName.test(entity.name))) {
            entity.name = name;
          }
        }
      }

      entity.isPlayer = true;
      entity.player = playerId;
    }
  }

  return Array.from(state.entities.values(), entity => {
    const { tagValues: _tagValues, ...result } = entity;
    return result;
  });
}

/** Derives action labels and turn changes after an event has closed. */
function finalizeEvents(state: StreamState): void {
  for (const event of state.events) {
    const actionBlocks = event.nodes.filter(node => node.kind === 'block');
    const actionBlock = actionBlocks.find(node => ['PLAY', 'ATTACK', 'DECK_ACTION'].includes(node.blockType));
    const firstBlock = actionBlocks[0];
    const top = actionBlock ?? firstBlock;

    if (top) {
      event.topAction = {
        blockType:       top.blockType,
        entityUid:       top.sourceEntityUid,
        targetEntityUid: top.targetEntityUid,
        subOption:       '',
        triggerKeyword:  '',
      };
    }

    event.isAction = Boolean(actionBlock);

    for (const changeIndex of event.changeIndices) {
      const change = state.changes[changeIndex]!;

      if (change.entityUid === makeEntityUid(event.gameIndex, 1)) {
        if (change.tag === 'TURN') {
          event.turnChanged = true;
        } else if (change.tag === 'STEP' || change.tag === 'NEXT_STEP') {
          event.stepChanged = true;
        }
      }
    }
  }
}

/** Groups consecutive event packages by game, turn, choice, and action. */
function groupEvents(events: PowerEvent[], changes: PowerChange[]): PowerOperationGroup[] {
  const groups: PowerOperationGroup[] = [];
  let current: PowerOperationGroup | null = null;

  for (const event of events) {
    const startsGroup = !current || event.gameIndex !== current.gameIndex || event.turn !== current.turn || event.turnChanged
      || event.markersBefore.length > 0 || (event.isAction && current.hasAction);

    if (startsGroup) {
      current = {
        index:        groups.length,
        gameIndex:    event.gameIndex,
        startEvent:   event.index,
        endEvent:     event.index,
        eventIndices: [event.index],
        turn:         event.turn,
        hasAction:    false,
        primary:      null,
        marker:       event.markersBefore[0] ?? null,
        step:         '',
        newTurn:      false,
      };
      groups.push(current);
    } else {
      const existing = current;
      if (!existing) {
        continue;
      }

      existing.endEvent = event.index;
      existing.eventIndices.push(event.index);
    }

    const group = current;
    if (!group) {
      continue;
    }

    if (event.isAction && !group.hasAction) {
      group.hasAction = true;
      group.primary = event.topAction;
    }

    if (event.turnChanged) {
      group.newTurn = true;
    }

    if (!group.step && event.stepChanged) {
      const stepChange = event.changeIndices
        .map(changeIndex => changes[changeIndex])
        .find(change => change && change.entityUid === makeEntityUid(event.gameIndex, 1) && change.tag === 'STEP');
      if (stepChange) {
        group.step = stepChange.value;
      }
    }
  }

  return groups;
}

/** Matches each same-entity, same-tag value sequence across both streams. */
function matchStreams(gameState: StreamAnalysis, powerTaskList: StreamAnalysis): StreamMatchStats {
  const stats: StreamMatchStats = { matched: 0, gsOnly: 0, ptOnly: 0, keys: 0, gsTotal: 0, ptTotal: 0, ptMatched: 0 };
  const gsIndex = buildChangeIndex(gameState);
  const ptIndex = buildChangeIndex(powerTaskList);
  const matchedGameState = new Uint8Array(gameState.changes.length);
  const matchedPowerTaskList = new Uint8Array(powerTaskList.changes.length);

  for (const [key, gameChanges] of gsIndex) {
    const taskChanges = ptIndex.get(key);
    if (!taskChanges) {
      continue;
    }

    stats.keys++;
    const pairs = matchChangeValues(gameChanges, taskChanges, gameState.changes, powerTaskList.changes);

    for (const [gameOffset, taskOffset] of pairs) {
      const gameChangeIndex = gameChanges[gameOffset]!;
      const taskChangeIndex = taskChanges[taskOffset]!;
      gameState.changes[gameChangeIndex]!.matchedIndex = taskChangeIndex;
      powerTaskList.changes[taskChangeIndex]!.matchedIndex = gameChangeIndex;
      matchedGameState[gameChangeIndex] = 1;
      matchedPowerTaskList[taskChangeIndex] = 1;
    }
  }

  stats.matched = countMarked(matchedGameState);
  stats.ptMatched = countMarked(matchedPowerTaskList);
  stats.gsTotal = gameState.changes.length;
  stats.ptTotal = powerTaskList.changes.length;
  stats.gsOnly = stats.gsTotal - stats.matched;
  stats.ptOnly = stats.ptTotal - stats.ptMatched;
  return stats;
}

/** Indexes changes by the identity and tag that must match. */
function buildChangeIndex(analysis: StreamAnalysis): Map<string, number[]> {
  const index = new Map<string, number[]>();

  for (const change of analysis.changes) {
    const key = `${change.entityUid}|${change.tag}`;
    const changes = index.get(key) ?? [];
    changes.push(change.index);
    index.set(key, changes);
  }

  return index;
}

/** Returns the longest ordered sequence of equal values for one tag. */
function matchChangeValues(gameChanges: number[], taskChanges: number[], gameState: PowerChange[], powerTaskList: PowerChange[]): Array<[number, number]> {
  const gameLength = gameChanges.length;
  const taskLength = taskChanges.length;

  if (!gameLength || !taskLength) {
    return [];
  }

  if (gameLength * taskLength > 160_000) {
    const pairs: Array<[number, number]> = [];
    let taskOffset = 0;

    for (let gameOffset = 0; gameOffset < gameLength && taskOffset < taskLength; gameOffset++) {
      for (let candidate = taskOffset; candidate < taskLength; candidate++) {
        if (gameState[gameChanges[gameOffset]!]!.value === powerTaskList[taskChanges[candidate]!]!.value) {
          pairs.push([gameOffset, candidate]);
          taskOffset = candidate + 1;
          break;
        }
      }
    }

    return pairs;
  }

  const width = taskLength + 1;
  const table = new Uint32Array((gameLength + 1) * width);

  for (let gameOffset = gameLength - 1; gameOffset >= 0; gameOffset--) {
    for (let taskOffset = taskLength - 1; taskOffset >= 0; taskOffset--) {
      const gameValue = gameState[gameChanges[gameOffset]!]!.value;
      const taskValue = powerTaskList[taskChanges[taskOffset]!]!.value;
      const cell = gameOffset * width + taskOffset;
      table[cell] = gameValue === taskValue
        ? table[(gameOffset + 1) * width + taskOffset + 1]! + 1
        : Math.max(table[(gameOffset + 1) * width + taskOffset]!, table[cell + 1]!);
    }
  }

  const pairs: Array<[number, number]> = [];
  let gameOffset = 0;
  let taskOffset = 0;

  while (gameOffset < gameLength && taskOffset < taskLength) {
    const gameValue = gameState[gameChanges[gameOffset]!]!.value;
    const taskValue = powerTaskList[taskChanges[taskOffset]!]!.value;

    if (gameValue === taskValue) {
      pairs.push([gameOffset, taskOffset]);
      gameOffset++;
      taskOffset++;
    } else if (table[(gameOffset + 1) * width + taskOffset]! >= table[gameOffset * width + taskOffset + 1]!) {
      gameOffset++;
    } else {
      taskOffset++;
    }
  }

  return pairs;
}

/** Counts nonzero entries in a match bitmap. */
function countMarked(values: Uint8Array): number {
  let count = 0;

  for (const value of values) {
    if (value) {
      count++;
    }
  }

  return count;
}

/** Builds both stream models and links changes that have the same result. */
export function analyzePowerLog(lines: string[], boundaries: GameBoundary[]): PowerLogAnalysis {
  const GameState = parseStream(lines, boundaries, 'GameState');
  const PowerTaskList = parseStream(lines, boundaries, 'PowerTaskList');
  const comparison = matchStreams(GameState, PowerTaskList);

  return { GameState, PowerTaskList, comparison };
}

/** Identifies the core tags used by the original compact filter. */
export function isCoreTag(tag: string): boolean {
  return coreTags.has(tag);
}
