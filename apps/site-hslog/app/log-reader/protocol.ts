import type {
  PowerChange,
  PowerEntity,
  PowerEvent,
  PowerMarker,
  PowerNode,
  PowerOperationGroup,
  StreamAnalysisStats,
  StreamMatchStats,
} from './analysis';
import type { BattlefieldSnapshot } from './snapshot';
import type { GameBoundary, LogStream, ParsedLogLine } from './parser';

/** Summarizes an imported file without exposing its text to the UI thread. */
export interface ReaderFileSummary {
  id:          string;
  name:        string;
  size:        number;
  lineCount:   number;
  buildNumber: string | null;
  games:       GameBoundary[];
}

/** Carries one visible raw line and its parsed identity fields. */
export interface ReaderLogRow extends ParsedLogLine {
  rawLine: string;
}

/** Describes a page of records from one game and one log stream. */
export interface ReaderStreamPage {
  fileId:    string;
  gameIndex: number;
  stream:    LogStream;
  offset:    number;
  total:     number;
  rows:      ReaderLogRow[];
}

/** Carries the active filters used for local search and CSV export. */
export interface ReaderAnalysisFilters {
  query:         string;
  entityUid:     number | null;
  tagQuery:      string;
  noise:         'all' | 'noscript' | 'core';
  onlyUnmatched: boolean;
}

/** Exposes the identity and latest state shown in event and entity views. */
export type ReaderEntitySummary = Pick<PowerEntity,
  'uid' | 'id' | 'gameIndex' | 'name' | 'names' | 'cardId' | 'player' | 'zone' | 'cardType' | 'controller' | 'isPlayer' | 'isGame' | 'firstLine' | 'firstEvent' | 'tags' | 'changeIndices'
>;

/** Describes one timeline event without transferring its source lines. */
export type ReaderEventSummary = Pick<PowerEvent,
  'index' | 'gameIndex' | 'timestamp' | 'endTimestamp' | 'lineStart' | 'lineEnd' | 'changeIndices' | 'count' | 'taskListId' | 'taskCount' | 'turn' | 'step' | 'topAction' | 'isAction' | 'turnChanged' | 'stepChanged'
> & { markersBefore: Array<Pick<PowerMarker, 'kind' | 'text' | 'seen'>> };

/** Carries the operation grouping visible in the main timeline. */
export type ReaderOperationSummary = Pick<PowerOperationGroup,
  'index' | 'gameIndex' | 'startEvent' | 'endEvent' | 'eventIndices' | 'turn' | 'hasAction' | 'primary' | 'step' | 'newTurn'
> & { marker: Pick<PowerMarker, 'kind' | 'text' | 'seen'> | null, changeCount: number };

/** Returns the events, operations, and counts for one selected game. */
export interface ReaderAnalysisSummary {
  fileId:      string;
  gameIndex:   number;
  stream:      LogStream;
  events:      ReaderEventSummary[];
  groups:      ReaderOperationSummary[];
  entities:    ReaderEntitySummary[];
  stats:       StreamAnalysisStats;
  comparison:  StreamMatchStats;
  totalEvents: number;
  totalGroups: number;
}

/** Adds the latest entity identity to a visible tag change. */
export interface ReaderChangeDetail extends PowerChange {
  entity:  ReaderEntitySummary | null;
  matched: boolean;
}

/** Returns the detail and source rows for one selected event. */
export interface ReaderEventDetail {
  event:        ReaderEventSummary;
  snapshot:     BattlefieldSnapshot;
  nodes:        PowerNode[];
  changes:      ReaderChangeDetail[];
  rawRows:      Array<{ lineIndex: number, rawLine: string }>;
  totalChanges: number;
  clipped:      boolean;
}

/** Returns one entity and a page of its ordered tag history. */
export interface ReaderEntityHistory {
  entity:  ReaderEntitySummary;
  changes: ReaderChangeDetail[];
  total:   number;
  offset:  number;
  limit:   number;
}

/** Returns a bounded list of entities matching the search field. */
export interface ReaderEntitySearch {
  entities: ReaderEntitySummary[];
  total:    number;
}

/** Returns a downloadable CSV assembled from the selected stream. */
export interface ReaderCsvExport {
  filename: string;
  csv:      string;
  rowCount: number;
}

/** Identifies a local file read or a request for visible log rows. */
export type ReaderWorkerRequest
  = | {
    type:      'parse-file';
    requestId: string;
    fileId:    string;
    name:      string;
    size:      number;
    file:      File;
  }
  | {
    type:      'read-page';
    requestId: string;
    fileId:    string;
    gameIndex: number;
    stream:    LogStream;
    offset:    number;
    limit:     number;
  }
  | {
    type:      'read-analysis';
    requestId: string;
    fileId:    string;
    gameIndex: number;
    stream:    LogStream;
    filters:   ReaderAnalysisFilters;
  }
  | {
    type:       'read-event';
    requestId:  string;
    fileId:     string;
    stream:     LogStream;
    eventIndex: number;
    filters:    ReaderAnalysisFilters;
  }
  | {
    type:      'read-entity-history';
    requestId: string;
    fileId:    string;
    stream:    LogStream;
    entityUid: number;
    offset:    number;
    limit:     number;
    filters:   ReaderAnalysisFilters;
  }
  | {
    type:      'search-entities';
    requestId: string;
    fileId:    string;
    gameIndex: number;
    stream:    LogStream;
    query:     string;
  }
  | {
    type:      'export-csv';
    requestId: string;
    fileId:    string;
    stream:    LogStream;
    filters:   ReaderAnalysisFilters;
  };

/** Reports the result of a file parse or a page read to the UI thread. */
export type ReaderWorkerResponse
  = | {
    type:      'file-parsed';
    requestId: string;
    summary:   ReaderFileSummary;
  }
  | {
    type:      'page-read';
    requestId: string;
    page:      ReaderStreamPage;
  }
  | {
    type:      'analysis-read';
    requestId: string;
    analysis:  ReaderAnalysisSummary;
  }
  | {
    type:      'event-read';
    requestId: string;
    detail:    ReaderEventDetail;
  }
  | {
    type:      'entity-history-read';
    requestId: string;
    history:   ReaderEntityHistory;
  }
  | {
    type:      'entities-searched';
    requestId: string;
    result:    ReaderEntitySearch;
  }
  | {
    type:      'csv-exported';
    requestId: string;
    result:    ReaderCsvExport;
  }
  | {
    type:      'error';
    requestId: string;
    fileId:    string;
    code:      'read-failed' | 'file-not-found' | 'analysis-not-found' | 'event-not-found' | 'entity-not-found';
  };
