import type { createDb } from '@tcg-cards/db';

import type { DiagnosticCollector } from './diagnostics';
import type { CommitTree } from './repository';

type LocalDb = ReturnType<typeof createDb>;

/** Reserved PostgreSQL session used for temp staging tables and per-table merge transactions. */
export type ImportConnection = Awaited<ReturnType<LocalDb['$client']['reserve']>>;

/** Source table counters shared by import rows and task result entries. */
export interface ImportCounts {
  inserted:  number;
  updated:   number;
  deleted:   number;
  unchanged: number;
}

/** Task-side controls injected into the import engine at safe boundaries. */
export interface ImportControl {
  checkpoint(token?: Record<string, unknown>): Promise<void>;
  progress(update: { done: number, total: number }): Promise<void>;
}

/** One parsed source table definition whose files are staged from a fixed commit. */
export interface TableStageContext {
  connection:  ImportConnection;
  repoPath:    string;
  commit:      string;
  tree:        CommitTree;
  control:     ImportControl;
  diagnostics: DiagnosticCollector;
}

/** Per-table work and timing produced while reading and staging one source table. */
export interface StageOutcome {
  fileCount: number;
  byteCount: number;
  parseMs:   number;
  stageMs:   number;
}

/** Definition of one CardCorpus source table supported by the shared import engine. */
export interface CardCorpusTableDefinition {
  name:         string;
  label:        string;
  keyColumns:   readonly string[];
  columns:      readonly string[];
  hashColumn:   string;
  stagingTable: string;
  createStaging(connection: ImportConnection): Promise<void>;
  stage(context: TableStageContext): Promise<StageOutcome>;
}
