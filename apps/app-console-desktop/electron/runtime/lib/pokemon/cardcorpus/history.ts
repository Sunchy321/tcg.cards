import { CardCorpusImport } from '@tcg-cards/db/schema/local/pokemon';
import type { CardCorpusDiagnosticGroup } from '@tcg-cards/db/schema/local/pokemon';
import {
  cardCorpusImportCatalogEntry,
  cardCorpusImportTableNames,
  type CardCorpusImportHistoryTable,
  type CardCorpusImportHistoryTask,
  type CardCorpusImportTaskStatus,
  type CardCorpusImportTimings,
  type CardCorpusImportTableStatus,
} from '@tcg-cards/model/pokemon/cardcorpus-import';

import { readLocalDatabaseUrl } from '../../../runtime-config';
import { getLocalDb, type LocalDb } from '../../hearthstone/hsdata-local-db';
import { diagnosticSampleLimit } from './diagnostics';

/** Minimal persisted per-table import facts needed to construct task history. */
export interface CardCorpusImportHistoryRow {
  taskRunId:        string;
  tableName:        string;
  commit:           string;
  structureVersion: string;
  importerVersion:  string;
  dryRun:           boolean;
  status:           CardCorpusImportTableStatus;
  insertedCount:    number;
  updatedCount:     number;
  deletedCount:     number;
  unchangedCount:   number;
  diagnostics:      CardCorpusDiagnosticGroup[];
  error:            string | null;
  fileCount:        number;
  byteCount:        number;
  parseMs:          number;
  stageMs:          number;
  mergeMs:          number;
  totalMs:          number;
  startedAt:        Date | string | null;
  finishedAt:       Date | string | null;
}

/** Parses one persisted timestamp into epoch milliseconds, or null when absent or invalid. */
function timestampMs(value: Date | string | null): number | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? null : time;
}

/** Formats epoch milliseconds as an ISO timestamp, or null when no usable time exists. */
function isoTime(value: number | null): string | null {
  return value == null ? null : new Date(value).toISOString();
}

/** Orders rows by the page catalog so result and history tables stay stable across tasks. */
function catalogOrder(table: string): number {
  const index = cardCorpusImportTableNames.indexOf(table);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

/** Retains at most the configured sample count per diagnostic type while preserving its total. */
function boundedDiagnostics(groups: readonly CardCorpusDiagnosticGroup[]) {
  return groups.map(group => ({
    type:    group.type,
    total:   group.total,
    samples: group.samples.slice(0, diagnosticSampleLimit),
  }));
}

/** Derives the user-visible task status from its per-item records. */
function taskStatus(tables: readonly CardCorpusImportHistoryTable[]): CardCorpusImportTaskStatus {
  if (tables.some(table => table.status === 'failed')) return 'failed';
  if (tables.some(table => table.status === 'not_run')) return 'incomplete';
  return 'completed';
}

/** Converts one persisted import row into its history table entry. */
function historyTable(row: CardCorpusImportHistoryRow): CardCorpusImportHistoryTable {
  const catalog = cardCorpusImportCatalogEntry(row.tableName);
  return {
    table:      row.tableName,
    label:      catalog?.label ?? '其他资料',
    group:      catalog?.group ?? 'other',
    groupLabel: catalog?.groupLabel ?? '其他资料',
    status:     row.status,
    counts:     {
      inserted:  row.insertedCount,
      updated:   row.updatedCount,
      deleted:   row.deletedCount,
      unchanged: row.unchangedCount,
    },
    diagnostics: boundedDiagnostics(row.diagnostics),
    error:       row.error,
    timings:     {
      fileCount: row.fileCount,
      byteCount: row.byteCount,
      parseMs:   row.parseMs,
      stageMs:   row.stageMs,
      mergeMs:   row.mergeMs,
      totalMs:   row.totalMs,
    },
  };
}

/** Groups persisted per-table import rows by task, aggregating shared-work-safe timings. */
export function buildCardCorpusImportHistory(rows: readonly CardCorpusImportHistoryRow[]): CardCorpusImportHistoryTask[] {
  const byTask = new Map<string, CardCorpusImportHistoryRow[]>();
  for (const row of rows) {
    const list = byTask.get(row.taskRunId) ?? [];
    list.push(row);
    byTask.set(row.taskRunId, list);
  }

  const tasks: CardCorpusImportHistoryTask[] = [];
  for (const [taskRunId, groupRows] of byTask) {
    const ordered = [...groupRows].sort((left, right) => (
      catalogOrder(left.tableName) - catalogOrder(right.tableName)
      || left.tableName.localeCompare(right.tableName)
    ));
    const tables = ordered.map(historyTable);
    const startedTimes = ordered.map(row => timestampMs(row.startedAt)).filter((value): value is number => value != null);
    const finishedTimes = ordered.map(row => timestampMs(row.finishedAt)).filter((value): value is number => value != null);
    const started = startedTimes.length > 0 ? Math.min(...startedTimes) : null;
    const finished = finishedTimes.length > 0 ? Math.max(...finishedTimes) : null;
    const wallMs = started != null && finished != null ? Math.max(0, finished - started) : 0;
    const totalMs = wallMs > 0 ? wallMs : Math.max(0, ...ordered.map(row => row.totalMs));
    const timings: CardCorpusImportTimings = {
      fileCount: ordered.reduce((sum, row) => sum + row.fileCount, 0),
      byteCount: ordered.reduce((sum, row) => sum + row.byteCount, 0),
      parseMs:   ordered.reduce((sum, row) => sum + row.parseMs, 0),
      stageMs:   ordered.reduce((sum, row) => sum + row.stageMs, 0),
      mergeMs:   ordered.reduce((sum, row) => sum + row.mergeMs, 0),
      totalMs,
    };
    const first = ordered[0]!;
    tasks.push({
      taskRunId,
      commit:          first.commit,
      schemaVersion:   first.structureVersion,
      importerVersion: first.importerVersion,
      dryRun:          first.dryRun,
      status:          taskStatus(tables),
      startedAt:       isoTime(started),
      finishedAt:      isoTime(finished),
      totalMs,
      timings,
      tables,
    });
  }

  return tasks.sort((left, right) => {
    const leftTime = timestampMs(left.finishedAt ?? left.startedAt) ?? 0;
    const rightTime = timestampMs(right.finishedAt ?? right.startedAt) ?? 0;
    return rightTime - leftTime || right.taskRunId.localeCompare(left.taskRunId);
  });
}

/** Reads all persisted CardCorpus import rows grouped into history tasks, newest first. */
export async function listCardCorpusImportHistory(database?: LocalDb): Promise<CardCorpusImportHistoryTask[]> {
  const db = database ?? (readLocalDatabaseUrl() ? getLocalDb() : null);
  if (!db) return [];
  const rows = await db.select({
    taskRunId:        CardCorpusImport.taskRunId,
    tableName:        CardCorpusImport.tableName,
    commit:           CardCorpusImport.commit,
    structureVersion: CardCorpusImport.structureVersion,
    importerVersion:  CardCorpusImport.importerVersion,
    dryRun:           CardCorpusImport.dryRun,
    status:           CardCorpusImport.status,
    insertedCount:    CardCorpusImport.insertedCount,
    updatedCount:     CardCorpusImport.updatedCount,
    deletedCount:     CardCorpusImport.deletedCount,
    unchangedCount:   CardCorpusImport.unchangedCount,
    diagnostics:      CardCorpusImport.diagnostics,
    error:            CardCorpusImport.error,
    fileCount:        CardCorpusImport.fileCount,
    byteCount:        CardCorpusImport.byteCount,
    parseMs:          CardCorpusImport.parseMs,
    stageMs:          CardCorpusImport.stageMs,
    mergeMs:          CardCorpusImport.mergeMs,
    totalMs:          CardCorpusImport.totalMs,
    startedAt:        CardCorpusImport.startedAt,
    finishedAt:       CardCorpusImport.finishedAt,
  }).from(CardCorpusImport);
  return buildCardCorpusImportHistory(rows);
}
