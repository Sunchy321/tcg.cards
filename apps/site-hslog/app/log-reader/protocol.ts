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
    type:      'error';
    requestId: string;
    fileId:    string;
    code:      'read-failed' | 'file-not-found';
  };
