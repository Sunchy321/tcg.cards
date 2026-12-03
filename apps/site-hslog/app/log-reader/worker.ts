import type { PowerChange, PowerEntity, StreamAnalysis } from './analysis';
import { createChangesCsv } from './csv';
import { passesChange } from './filters';
import { parsePowerLog, type LogStream, type ParsedLogLine, type ParsedPowerLog } from './parser';
import { buildBattlefieldSnapshot } from './snapshot';
import type {
  ReaderAnalysisFilters,
  ReaderAnalysisSummary,
  ReaderChangeDetail,
  ReaderCsvExport,
  ReaderEntityHistory,
  ReaderEntitySearch,
  ReaderEntitySummary,
  ReaderEventDetail,
  ReaderEventSummary,
  ReaderOperationSummary,
  ReaderWorkerRequest,
  ReaderWorkerResponse,
} from './protocol';

/** Keeps one parsed file and its per-game stream indexes in Worker memory. */
export interface WorkerDocument {
  parsed:      ParsedPowerLog;
  linesByGame: Map<number, Record<LogStream, ParsedLogLine[]>>;
  name:        string;
}

/** Limits event raw output to the same visible range as the original reader. */
const maxEventRawLines = 3000;

const documents = new Map<string, WorkerDocument>();

/** Groups the two streams by game so later page reads stay small. */
function indexLinesByGame(parsed: ParsedPowerLog): Map<number, Record<LogStream, ParsedLogLine[]>> {
  const linesByGame = new Map<number, Record<LogStream, ParsedLogLine[]>>();

  for (const game of parsed.games) {
    linesByGame.set(game.index, {
      GameState:     [],
      PowerTaskList: [],
    });
  }

  for (const stream of ['GameState', 'PowerTaskList'] as const) {
    for (const line of parsed.streams[stream]) {
      linesByGame.get(line.gameIndex)?.[stream].push(line);
    }
  }

  return linesByGame;
}

/** Reads a file and keeps its raw lines and parsed model inside the Worker. */
async function parseFile(request: Extract<ReaderWorkerRequest, { type: 'parse-file' }>): Promise<void> {
  const text = await request.file.text();
  const parsed = parsePowerLog(text);
  const document: WorkerDocument = {
    parsed,
    linesByGame: indexLinesByGame(parsed),
    name:        request.name,
  };

  documents.set(request.fileId, document);

  const summary = {
    id:          request.fileId,
    name:        request.name,
    size:        request.size,
    lineCount:   parsed.lineCount,
    buildNumber: parsed.buildNumber,
    games:       parsed.games,
  };

  self.postMessage({
    type:      'file-parsed',
    requestId: request.requestId,
    summary,
  } satisfies ReaderWorkerResponse);
}

/** Sends only the requested records back to the UI thread. */
function readPage(request: Extract<ReaderWorkerRequest, { type: 'read-page' }>): void {
  const document = documents.get(request.fileId);

  if (!document) {
    self.postMessage({
      type:      'error',
      requestId: request.requestId,
      fileId:    request.fileId,
      code:      'file-not-found',
    } satisfies ReaderWorkerResponse);
    return;
  }

  const lines = document.linesByGame.get(request.gameIndex)?.[request.stream] ?? [];
  const pageLines = lines.slice(request.offset, request.offset + request.limit);
  const rows = pageLines.map(line => ({
    ...line,
    rawLine: document.parsed.lines[line.lineIndex] ?? '',
  }));

  self.postMessage({
    type:      'page-read',
    requestId: request.requestId,
    page:      {
      fileId:    request.fileId,
      gameIndex: request.gameIndex,
      stream:    request.stream,
      offset:    request.offset,
      total:     lines.length,
      rows,
    },
  } satisfies ReaderWorkerResponse);
}

/** Converts a parsed event into the compact metadata used by the timeline. */
function eventSummary(event: StreamAnalysis['events'][number]): ReaderEventSummary {
  return {
    index:         event.index,
    gameIndex:     event.gameIndex,
    timestamp:     event.timestamp,
    endTimestamp:  event.endTimestamp,
    lineStart:     event.lineStart,
    lineEnd:       event.lineEnd,
    changeIndices: event.changeIndices,
    count:         event.count,
    taskListId:    event.taskListId,
    taskCount:     event.taskCount,
    turn:          event.turn,
    step:          event.step,
    topAction:     event.topAction,
    isAction:      event.isAction,
    turnChanged:   event.turnChanged,
    stepChanged:   event.stepChanged,
    markersBefore: event.markersBefore.map(({ kind, text, seen }) => ({ kind, text, seen })),
  };
}

/** Converts one operation group into the timeline response shape. */
function operationSummary(group: StreamAnalysis['groups'][number], analysis: StreamAnalysis): ReaderOperationSummary {
  const changeCount = group.eventIndices.reduce((count, eventIndex) => count + (analysis.events[eventIndex]?.changeIndices.length ?? 0), 0);

  return {
    index:        group.index,
    gameIndex:    group.gameIndex,
    startEvent:   group.startEvent,
    endEvent:     group.endEvent,
    eventIndices: group.eventIndices,
    turn:         group.turn,
    hasAction:    group.hasAction,
    primary:      group.primary,
    marker:       group.marker ? { kind: group.marker.kind, text: group.marker.text, seen: group.marker.seen } : null,
    step:         group.step,
    newTurn:      group.newTurn,
    changeCount,
  };
}

/** Builds the text searched by the original event search field. */
function eventSearchText(event: StreamAnalysis['events'][number], analysis: StreamAnalysis): string {
  const searchable = [event.topAction?.blockType ?? ''];

  for (const changeIndex of event.changeIndices) {
    const change = analysis.changes[changeIndex];
    if (!change) {
      continue;
    }

    const entity = analysis.entities.find(candidate => candidate.uid === change.entityUid);
    searchable.push(entity?.name ?? '', entity?.cardId ?? '', change.tag, change.value);
  }

  return searchable.join(' ').toLowerCase();
}

/** Returns whether an event matches the text and entity focus fields. */
function eventMatches(event: StreamAnalysis['events'][number], analysis: StreamAnalysis, filters: ReaderAnalysisFilters): boolean {
  if (filters.entityUid != null && !event.changeIndices.some(index => analysis.changes[index]?.entityUid === filters.entityUid)) {
    return false;
  }

  const query = filters.query.trim().toLowerCase();
  return !query || eventSearchText(event, analysis).includes(query);
}

/** Adds the entity identity and counterpart status to one visible change. */
function changeDetail(change: StreamAnalysis['changes'][number], analysis: StreamAnalysis): ReaderChangeDetail {
  const entity = analysis.entities.find(candidate => candidate.uid === change.entityUid);

  return {
    ...change,
    entity:  entity ? entitySummary(entity) : null,
    matched: change.matchedIndex >= 0,
  };
}

/** Keeps parser-only identity history inside the Worker. */
function entitySummary(entity: PowerEntity): ReaderEntitySummary {
  return {
    uid:           entity.uid,
    id:            entity.id,
    gameIndex:     entity.gameIndex,
    name:          entity.name,
    names:         entity.names,
    cardId:        entity.cardId,
    player:        entity.player,
    zone:          entity.zone,
    cardType:      entity.cardType,
    controller:    entity.controller,
    isPlayer:      entity.isPlayer,
    isGame:        entity.isGame,
    firstLine:     entity.firstLine,
    firstEvent:    entity.firstEvent,
    tags:          entity.tags,
    changeIndices: entity.changeIndices,
  };
}

/** Returns the analysis rows visible for one selected game. */
function readAnalysis(request: Extract<ReaderWorkerRequest, { type: 'read-analysis' }>, document: WorkerDocument): ReaderAnalysisSummary {
  const analysis = document.parsed.analysis[request.stream];
  const gameEvents = analysis.events.filter(event => event.gameIndex === request.gameIndex);
  const visibleEvents = gameEvents.filter(event => eventMatches(event, analysis, request.filters));
  const visibleEventIndices = new Set(visibleEvents.map(event => event.index));
  const gameGroups = analysis.groups.filter(group => group.gameIndex === request.gameIndex);
  const visibleGroups = gameGroups
    .filter(group => group.eventIndices.some(eventIndex => visibleEventIndices.has(eventIndex)))
    .map(group => operationSummary(group, analysis));
  const entities = analysis.entities
    .filter(entity => entity.gameIndex === request.gameIndex)
    .map(entitySummary);
  const gameChanges = analysis.changes.filter(change => change.gameIndex === request.gameIndex);
  const stats = {
    ...analysis.stats,
    changes:  gameChanges.length,
    events:   gameEvents.length,
    groups:   gameGroups.length,
    entities: entities.length,
    tags:     new Set(gameChanges.map(change => change.tag)).size,
  };

  return {
    fileId:      request.fileId,
    gameIndex:   request.gameIndex,
    stream:      request.stream,
    events:      visibleEvents.map(eventSummary),
    groups:      visibleGroups,
    entities,
    stats,
    comparison:  document.parsed.analysis.comparison,
    totalEvents: gameEvents.length,
    totalGroups: gameGroups.length,
  };
}

/** Returns the selected event and only its requested source lines. */
export function readEvent(request: Extract<ReaderWorkerRequest, { type: 'read-event' }>, document: WorkerDocument): ReaderEventDetail | null {
  const analysis = document.parsed.analysis[request.stream];
  const event = analysis.events[request.eventIndex];

  if (!event) {
    return null;
  }

  const snapshot = buildBattlefieldSnapshot(analysis, event.gameIndex, event.index);
  if (!snapshot) {
    return null;
  }

  const start = Math.max(0, event.lineStart);
  const end = Math.min(event.lineEnd, start + maxEventRawLines - 1, document.parsed.lines.length - 1);
  const rawRows = document.parsed.lines.slice(start, end + 1).map((rawLine, offset) => ({
    lineIndex: start + offset,
    rawLine,
  }));

  return {
    event:   eventSummary(event),
    snapshot,
    nodes:   event.nodes,
    changes: event.changeIndices
      .map(index => analysis.changes[index])
      .filter((change): change is PowerChange => change !== undefined && passesChange(change, request.filters))
      .map(change => changeDetail(change, analysis)),
    rawRows,
    totalChanges: event.changeIndices.length,
    clipped:      event.lineEnd > end,
  };
}

/** Returns the ordered tag history for one entity. */
function readEntityHistory(request: Extract<ReaderWorkerRequest, { type: 'read-entity-history' }>, document: WorkerDocument): ReaderEntityHistory | null {
  const analysis = document.parsed.analysis[request.stream];
  const entity = analysis.entities.find(candidate => candidate.uid === request.entityUid);

  if (!entity) {
    return null;
  }

  const changes = entity.changeIndices
    .map(index => analysis.changes[index])
    .filter((change): change is PowerChange => change !== undefined && passesChange(change, request.filters));

  return {
    entity:  entitySummary(entity),
    changes: changes.slice(request.offset, request.offset + request.limit).map(change => changeDetail(change, analysis)),
    total:   changes.length,
    offset:  request.offset,
    limit:   request.limit,
  };
}

/** Finds a bounded set of entities by id, player name, or CardID. */
function searchEntities(request: Extract<ReaderWorkerRequest, { type: 'search-entities' }>, document: WorkerDocument): ReaderEntitySearch {
  const entities = document.parsed.analysis[request.stream].entities.filter(entity => entity.gameIndex === request.gameIndex);
  const query = request.query.trim().toLowerCase().replace(/^#/, '');

  if (!query) {
    return { entities: [], total: 0 };
  }

  const matches = entities.filter(entity => String(entity.id) === query
    || entity.cardId.toLowerCase().includes(query)
    || entity.name.toLowerCase().includes(query));

  return { entities: matches.slice(0, 20).map(entitySummary), total: matches.length };
}

/** Exports the visible changes from every game in the selected file. */
function exportCsv(request: Extract<ReaderWorkerRequest, { type: 'export-csv' }>, document: WorkerDocument): ReaderCsvExport {
  return createChangesCsv(document.parsed.analysis[request.stream], document.name, request.filters);
}

/** Routes one UI request to the matching local parser operation. */
async function handleRequest(request: ReaderWorkerRequest): Promise<void> {
  try {
    if (request.type === 'parse-file') {
      await parseFile(request);
      return;
    }

    const document = documents.get(request.fileId);

    if (!document) {
      self.postMessage({
        type:      'error',
        requestId: request.requestId,
        fileId:    request.fileId,
        code:      'file-not-found',
      } satisfies ReaderWorkerResponse);
      return;
    }

    switch (request.type) {
    case 'read-page': {
      readPage(request);
      break;
    }
    case 'read-analysis': {
      self.postMessage({
        type:      'analysis-read',
        requestId: request.requestId,
        analysis:  readAnalysis(request, document),
      } satisfies ReaderWorkerResponse);
      break;
    }
    case 'read-event': {
      const detail = readEvent(request, document);
      if (!detail) {
        throw new Error('event-not-found');
      }
      self.postMessage({
        type:      'event-read',
        requestId: request.requestId,
        detail,
      } satisfies ReaderWorkerResponse);
      break;
    }
    case 'read-entity-history': {
      const history = readEntityHistory(request, document);
      if (!history) {
        throw new Error('entity-not-found');
      }
      self.postMessage({
        type:      'entity-history-read',
        requestId: request.requestId,
        history,
      } satisfies ReaderWorkerResponse);
      break;
    }
    case 'search-entities': {
      self.postMessage({
        type:      'entities-searched',
        requestId: request.requestId,
        result:    searchEntities(request, document),
      } satisfies ReaderWorkerResponse);
      break;
    }
    case 'export-csv': {
      self.postMessage({
        type:      'csv-exported',
        requestId: request.requestId,
        result:    exportCsv(request, document),
      } satisfies ReaderWorkerResponse);
      break;
    }
    }
  } catch (error) {
    const code = error instanceof Error && (error.message === 'event-not-found' || error.message === 'entity-not-found')
      ? error.message
      : 'read-failed';

    self.postMessage({
      type:      'error',
      requestId: request.requestId,
      fileId:    request.fileId,
      code,
    } satisfies ReaderWorkerResponse);
  }
}

self.addEventListener('message', (event: MessageEvent<ReaderWorkerRequest>) => {
  void handleRequest(event.data);
});
