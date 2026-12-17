import type { createDb } from '@tcg-cards/db';

import type { DiagnosticCollector } from './diagnostics';
import type { Manifest } from './manifest';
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
  manifest:    Manifest;
  control:     ImportControl;
  diagnostics: DiagnosticCollector;
}

/** Shared staging context for source tables that parse the same files once. */
export interface GroupStageContext {
  connection: ImportConnection;
  repoPath:   string;
  commit:     string;
  tree:       CommitTree;
  manifest:   Manifest;
  control:    ImportControl;
  tables:     readonly CardCorpusTableDefinition[];
  diagnosticsFor(tableName: string): DiagnosticCollector;
}

/** Per-table validation context available after shared or individual staging. */
export interface TableValidationContext {
  connection:  ImportConnection;
  repoPath:    string;
  commit:      string;
  tree:        CommitTree;
  manifest:    Manifest;
  diagnostics: DiagnosticCollector;
}

/** Per-table work and timing produced while reading and staging one source table. */
export interface StageOutcome {
  fileCount: number;
  byteCount: number;
  parseMs:   number;
  stageMs:   number;
}

/** Shared staging group that fills related temp tables from one parse of the same files. */
export interface CardCorpusSourceGroup {
  name: string;
  stage(context: GroupStageContext): Promise<Map<string, StageOutcome>>;
}

/** Definition of one CardCorpus source table supported by the shared import engine. */
export interface CardCorpusTableDefinition {
  name:            string;
  label:           string;
  group?:          string;
  keyColumns:      readonly string[];
  /** Natural-key names used in change records when they differ from SQL column names. */
  sourceKeyNames?: readonly string[];
  columns:         readonly string[];
  /** Raw-object SHA-256 column; expanded relation tables omit it and compare structured fields directly. */
  hashColumn?:     string;
  stagingTable:    string;
  createStaging(connection: ImportConnection): Promise<void>;
  stage?(context: TableStageContext): Promise<StageOutcome>;
  validate?(context: TableValidationContext): Promise<void>;
}
