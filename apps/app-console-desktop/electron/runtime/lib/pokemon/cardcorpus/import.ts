import { and, desc, eq } from 'drizzle-orm';

import { CardCorpusImport, type CardCorpusDiagnosticGroup } from '@tcg-cards/db/schema/local/pokemon';
import type { createDb } from '@tcg-cards/db';
import { TaskBoundarySignal } from '../../../../task/registry';

import { cardCorpusImporterVersion } from './constants';
import { DiagnosticCollector } from './diagnostics';
import { readManifestFromTree } from './manifest';
import { readCommitTree, resolveCardCorpusRepository, resolveHeadCommit } from './repository';
import { cardCorpusSourceGroups, selectedCardCorpusTables } from './tables';
import type {
  CardCorpusTableDefinition,
  ImportConnection,
  ImportControl,
  ImportCounts,
  StageOutcome,
} from './types';

type LocalDb = ReturnType<typeof createDb>;

/** Source table status retained in the task result. */
export type CardCorpusImportStatus = 'completed' | 'failed' | 'skipped' | 'not_run';

/** Per-table timing breakdown reported by one import run. */
export interface CardCorpusTimings {
  fileCount: number;
  byteCount: number;
  parseMs:   number;
  stageMs:   number;
  mergeMs:   number;
  totalMs:   number;
}

/** One source table's outcome inside a completed CardCorpus import task. */
export interface CardCorpusTableResult {
  table:       string;
  label:       string;
  status:      CardCorpusImportStatus;
  counts:      ImportCounts;
  diagnostics: CardCorpusDiagnosticGroup[];
  error:       string | null;
  timings:     CardCorpusTimings;
}

/** Task result persisted for the desktop CardCorpus import page. */
export interface CardCorpusImportResult {
  dryRun:          boolean;
  force:           boolean;
  commit:          string;
  schemaVersion:   string;
  importerVersion: string;
  tables:          CardCorpusTableResult[];
}

/** Inputs required to execute one fixed-commit CardCorpus import task. */
export interface CardCorpusImportOptions {
  db:               LocalDb;
  rootPath:         string;
  taskRunId:        string;
  params:           Record<string, unknown>;
  control:          ImportControl;
  importerVersion?: string;
}

const emptyCounts: ImportCounts = { inserted: 0, updated: 0, deleted: 0, unchanged: 0 };
const emptyTimings: CardCorpusTimings = {
  fileCount: 0,
  byteCount: 0,
  parseMs:   0,
  stageMs:   0,
  mergeMs:   0,
  totalMs:   0,
};

/** Quotes one trusted SQL identifier from a registered table definition. */
function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/** Checks whether one failure is a task boundary control signal that must unwind. */
function isBoundarySignal(error: unknown): boolean {
  return error instanceof TaskBoundarySignal
    || (error instanceof Error && error.name === 'TaskBoundarySignal');
}

/** Drops one temp staging table without masking the table or task failure. */
async function dropStagingTable(connection: ImportConnection, table: string): Promise<void> {
  try {
    const [row] = await connection`SELECT to_regclass(${`pg_temp.${table}`}) AS name`;
    if (row?.name) {
      await connection`DROP TABLE pg_temp.${connection(table)}`;
    }
  } catch {
    // The reserved session is released afterwards, which also removes temp objects.
  }
}

/** Reads the most recent successful non-preview import row for one source table. */
async function latestSuccessfulImport(db: LocalDb, tableName: string) {
  const [row] = await db.select({
    commit:          CardCorpusImport.commit,
    importerVersion: CardCorpusImport.importerVersion,
  }).from(CardCorpusImport)
    .where(and(
      eq(CardCorpusImport.tableName, tableName),
      eq(CardCorpusImport.status, 'completed'),
      eq(CardCorpusImport.dryRun, false),
    ))
    .orderBy(desc(CardCorpusImport.finishedAt))
    .limit(1);
  return row ?? null;
}

/** Builds the SQL predicate joining staging and formal rows by natural key. */
function keyJoin(table: CardCorpusTableDefinition, left: string, right: string): string {
  return table.keyColumns
    .map(column => `${left}.${quoteIdent(column)} = ${right}.${quoteIdent(column)}`)
    .join(' AND ');
}

/** Builds the SQL source-key JSON expression from one table alias. */
function sourceKeyExpression(table: CardCorpusTableDefinition, alias: string): string {
  const names = table.sourceKeyNames ?? table.keyColumns;
  const pairs = table.keyColumns.map((column, index) => (
    `'${(names[index] ?? column).replaceAll('\'', '\'\'')}', ${alias}.${quoteIdent(column)}`
  ));
  return `jsonb_build_object(${pairs.join(', ')})`;
}

/** Merges one staged source table in its own transaction and advances its successful version. */
async function mergeStagedTable(options: {
  connection:   ImportConnection;
  table:        CardCorpusTableDefinition;
  importId:     string;
  dryRun:       boolean;
  diagnostics:  CardCorpusDiagnosticGroup[];
  outcome:      StageOutcome;
  tableStarted: number;
}): Promise<{ counts: ImportCounts, mergeMs: number, totalMs: number }> {
  const { connection, table, importId, dryRun, diagnostics, outcome, tableStarted } = options;
  const mergeStarted = performance.now();
  const staging = `pg_temp.${quoteIdent(table.stagingTable)}`;
  const formal = `pokemon_data.${quoteIdent(`cardcorpus_${table.name}`)}`;
  const columns = table.columns.map(quoteIdent).join(', ');
  const keyColumns = table.keyColumns.map(quoteIdent);
  const firstKey = keyColumns[0]!;
  const hashColumn = table.hashColumn ? quoteIdent(table.hashColumn) : null;
  const nonKeys = table.columns.filter(column => !table.keyColumns.includes(column));
  const stagingDiffers = hashColumn
    ? `s.${hashColumn} IS DISTINCT FROM t.${hashColumn}`
    : nonKeys.map(column => `s.${quoteIdent(column)} IS DISTINCT FROM t.${quoteIdent(column)}`).join(' OR ');
  const targetDiffers = hashColumn
    ? `target.${hashColumn} IS DISTINCT FROM EXCLUDED.${hashColumn}`
    : nonKeys.map(column => `target.${quoteIdent(column)} IS DISTINCT FROM EXCLUDED.${quoteIdent(column)}`).join(' OR ');
  const join = (left: string, right: string) => keyJoin(table, left, right);

  await connection.unsafe('BEGIN');
  try {
    const [priorRow] = await connection`
      SELECT EXISTS (
        SELECT 1 FROM pokemon_data.${connection('cardcorpus_imports')}
        WHERE table_name = ${table.name}
          AND status = 'completed'
          AND dry_run = false
          AND id <> ${importId}
      ) AS prior
    `;
    const priorExists = priorRow?.prior === true;

    const countRows = await connection.unsafe(`
      WITH inserted AS (
        SELECT 1 FROM ${staging} s
        LEFT JOIN ${formal} t ON ${join('s', 't')}
        WHERE t.${firstKey} IS NULL
      ), updated AS (
        SELECT 1 FROM ${staging} s
        JOIN ${formal} t ON ${join('s', 't')}
        WHERE ${stagingDiffers}
      ), deleted AS (
        SELECT 1 FROM ${formal} t
        LEFT JOIN ${staging} s ON ${join('s', 't')}
        WHERE s.${firstKey} IS NULL
      ), total AS (
        SELECT count(*)::int AS count FROM ${staging}
      )
      SELECT
        (SELECT count(*)::int FROM inserted) AS inserted,
        (SELECT count(*)::int FROM updated) AS updated,
        (SELECT count(*)::int FROM deleted) AS deleted,
        (SELECT count FROM total) - (SELECT count(*)::int FROM inserted) - (SELECT count(*)::int FROM updated) AS unchanged
    `) as unknown as Array<Record<'inserted' | 'updated' | 'deleted' | 'unchanged', number | string>>;
    const counted = countRows[0];
    let counts: ImportCounts = {
      inserted:  Number(counted?.inserted ?? 0),
      updated:   Number(counted?.updated ?? 0),
      deleted:   Number(counted?.deleted ?? 0),
      unchanged: Number(counted?.unchanged ?? 0),
    };

    if (!dryRun) {
      if (priorExists) {
        if (hashColumn) {
          const changesSql = `
            INSERT INTO pokemon_data.${quoteIdent('cardcorpus_changes')}
              (import_id, table_name, source_key, change_type, before_hash, after_hash)
            SELECT $1::uuid, $2::text, ${sourceKeyExpression(table, 's')}, 'inserted'::pokemon_data.card_corpus_change_type, NULL, s.${hashColumn}
            FROM ${staging} s
            LEFT JOIN ${formal} t ON ${join('s', 't')}
            WHERE t.${firstKey} IS NULL
            UNION ALL
            SELECT $1::uuid, $2::text, ${sourceKeyExpression(table, 's')}, 'updated'::pokemon_data.card_corpus_change_type, t.${hashColumn}, s.${hashColumn}
            FROM ${staging} s
            JOIN ${formal} t ON ${join('s', 't')}
            WHERE ${stagingDiffers}
            UNION ALL
            SELECT $1::uuid, $2::text, ${sourceKeyExpression(table, 't')}, 'deleted'::pokemon_data.card_corpus_change_type, t.${hashColumn}, NULL
            FROM ${formal} t
            LEFT JOIN ${staging} s ON ${join('s', 't')}
            WHERE s.${firstKey} IS NULL
          `;
          await connection.unsafe(changesSql, [importId, table.name]);
        }

        // Source rows are a rebuildable current snapshot, so disappeared keys are hard-deleted;
        // import batches and per-object change history remain in their management tables.
        await connection.unsafe(`
          DELETE FROM ${formal} AS t
          WHERE NOT EXISTS (
            SELECT 1 FROM ${staging} s WHERE ${join('s', 't')}
          )
        `);

        const updates = nonKeys
          .map(column => `${quoteIdent(column)} = EXCLUDED.${quoteIdent(column)}`)
          .join(', ');
        await connection.unsafe(`
          INSERT INTO ${formal} AS target (${columns})
          SELECT ${columns} FROM ${staging}
          ON CONFLICT (${keyColumns.join(', ')}) DO UPDATE SET ${updates}
          WHERE ${targetDiffers}
        `);
      } else {
        // The first successful import establishes the baseline with counts only, without per-row history.
        const total = counts.inserted + counts.updated + counts.unchanged;
        await connection.unsafe(`DELETE FROM ${formal}`);
        await connection.unsafe(`INSERT INTO ${formal} (${columns}) SELECT ${columns} FROM ${staging}`);
        counts = { inserted: total, updated: 0, deleted: 0, unchanged: 0 };
      }
    }

    const finishedAt = new Date();
    const now = performance.now();
    const mergeMs = Math.max(0, Math.round(now - mergeStarted));
    const totalMs = Math.max(0, Math.round(now - tableStarted));

    await connection`
      UPDATE pokemon_data.${connection('cardcorpus_imports')} SET
        status = 'completed',
        inserted_count = ${counts.inserted},
        updated_count = ${counts.updated},
        deleted_count = ${counts.deleted},
        unchanged_count = ${counts.unchanged},
        diagnostics = ${JSON.stringify(diagnostics)}::jsonb,
        error = NULL,
        file_count = ${outcome.fileCount},
        byte_count = ${outcome.byteCount},
        parse_ms = ${outcome.parseMs},
        stage_ms = ${outcome.stageMs},
        merge_ms = ${mergeMs},
        total_ms = ${totalMs},
        finished_at = ${finishedAt.toISOString()}::timestamptz
      WHERE id = ${importId}
    `;

    await connection.unsafe('COMMIT');
    return { counts, mergeMs, totalMs };
  } catch (error) {
    try {
      await connection.unsafe('ROLLBACK');
    } catch {
      // The reserved session is released on failure, discarding the open transaction.
    }
    throw error;
  }
}

/** Runs one fixed-commit CardCorpus import across the selected source tables. */
export async function runCardCorpusImport(options: CardCorpusImportOptions): Promise<CardCorpusImportResult> {
  const { db, rootPath, taskRunId, params, control } = options;
  const importerVersion = options.importerVersion ?? cardCorpusImporterVersion;
  const dryRun = params.dryRun === true;
  const force = params.force === true;
  const tables = selectedCardCorpusTables(params);

  const repoPath = resolveCardCorpusRepository(rootPath);
  const commit = await resolveHeadCommit(repoPath);
  const tree = await readCommitTree(repoPath, commit);
  const manifest = await readManifestFromTree(repoPath, tree);

  const initialRows = tables.map(table => ({
    taskRunId,
    tableName:        table.name,
    commit,
    structureVersion: manifest.version,
    importerVersion,
    dryRun,
    status:           'not_run' as const,
  }));
  const inserted = await db.insert(CardCorpusImport).values(initialRows)
    .returning({ id: CardCorpusImport.id, tableName: CardCorpusImport.tableName });
  const importIdByTable = new Map(inserted.map(row => [row.tableName, row.id]));

  const connection = await db.$client.reserve();
  const results: CardCorpusTableResult[] = [];
  const skipCache = new Map<string, boolean>();
  const groupDiagnostics = new Map<string, Map<string, DiagnosticCollector>>();
  const stagedGroups = new Map<string, Map<string, StageOutcome>>();
  const groupStartedAt = new Map<string, number>();
  const temporaryStagingTables = new Set<string>();

  const shouldSkip = async (table: CardCorpusTableDefinition): Promise<boolean> => {
    const cached = skipCache.get(table.name);
    if (cached !== undefined) return cached;
    let skip = false;
    if (!dryRun && !force) {
      const latest = await latestSuccessfulImport(db, table.name);
      skip = !!latest && latest.commit === commit && latest.importerVersion === importerVersion;
    }
    skipCache.set(table.name, skip);
    return skip;
  };

  try {
    let processed = 0;
    for (const table of tables) {
      const importId = importIdByTable.get(table.name);
      if (!importId) {
        throw new Error('无法创建资料导入记录。');
      }

      if (await shouldSkip(table)) {
        const finishedAt = new Date();
        await db.update(CardCorpusImport).set({
          status:    'skipped',
          startedAt: finishedAt,
          finishedAt,
          error:     null,
        }).where(eq(CardCorpusImport.id, importId));
        results.push({
          table:       table.name,
          label:       table.label,
          status:      'skipped',
          counts:      { ...emptyCounts },
          diagnostics: [],
          error:       null,
          timings:     { ...emptyTimings },
        });
        processed++;
        await control.progress({ done: processed, total: tables.length });
        await control.checkpoint({ phase: 'skipped', tableName: table.name });
        continue;
      }

      await db.update(CardCorpusImport).set({ startedAt: new Date() })
        .where(eq(CardCorpusImport.id, importId));

      const tableStarted = performance.now();
      let diagnostics = new DiagnosticCollector();
      let outcome: StageOutcome = { fileCount: 0, byteCount: 0, parseMs: 0, stageMs: 0 };

      try {
        const groupName = table.group;
        if (groupName) {
          let diagnosticsByName = groupDiagnostics.get(groupName);
          if (!diagnosticsByName) {
            const group = cardCorpusSourceGroups.get(groupName);
            if (!group) {
              throw new Error('无法找到资料共享解析阶段。');
            }
            const members: CardCorpusTableDefinition[] = [];
            for (const candidate of tables) {
              if (candidate.group !== groupName) continue;
              if (!(await shouldSkip(candidate))) members.push(candidate);
            }
            diagnosticsByName = new Map(members.map(member => [member.name, new DiagnosticCollector()]));
            groupDiagnostics.set(groupName, diagnosticsByName);
            const currentDiagnostics = diagnosticsByName.get(table.name);
            if (currentDiagnostics) diagnostics = currentDiagnostics;
            for (const member of members) {
              await member.createStaging(connection);
              temporaryStagingTables.add(member.stagingTable);
            }
            groupStartedAt.set(groupName, performance.now());
            const outcomes = await group.stage({
              connection,
              repoPath,
              commit,
              tree,
              manifest,
              control,
              tables: members,
              diagnosticsFor(name) {
                const found = diagnosticsByName!.get(name);
                if (!found) throw new Error('无法找到资料暂存上下文。');
                return found;
              },
            });
            stagedGroups.set(groupName, outcomes);
          }
          const currentDiagnostics = diagnosticsByName.get(table.name);
          if (!currentDiagnostics) {
            throw new Error('无法找到资料暂存上下文。');
          }
          diagnostics = currentDiagnostics;
          const outcomes = stagedGroups.get(groupName);
          if (!outcomes) {
            throw new Error('无法找到资料共享解析结果。');
          }
          outcome = outcomes.get(table.name) ?? outcome;
        } else {
          await table.createStaging(connection);
          temporaryStagingTables.add(table.stagingTable);
          if (!table.stage) {
            throw new Error('资料表缺少暂存阶段。');
          }
          outcome = await table.stage({
            connection,
            repoPath,
            commit,
            tree,
            manifest,
            control,
            diagnostics,
          });
        }

        await table.validate?.({
          connection,
          repoPath,
          commit,
          tree,
          manifest,
          diagnostics,
        });

        const merged = await mergeStagedTable({
          connection,
          table,
          importId,
          dryRun,
          diagnostics:  diagnostics.list(),
          outcome,
          tableStarted: groupName ? (groupStartedAt.get(groupName) ?? tableStarted) : tableStarted,
        });
        results.push({
          table:       table.name,
          label:       table.label,
          status:      'completed',
          counts:      merged.counts,
          diagnostics: diagnostics.list(),
          error:       null,
          timings:     {
            fileCount: outcome.fileCount,
            byteCount: outcome.byteCount,
            parseMs:   outcome.parseMs,
            stageMs:   outcome.stageMs,
            mergeMs:   merged.mergeMs,
            totalMs:   merged.totalMs,
          },
        });
        processed++;
        await control.progress({ done: processed, total: tables.length });
        await control.checkpoint({ phase: 'merged', tableName: table.name });
      } catch (error) {
        if (isBoundarySignal(error)) {
          throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        const finishedAt = new Date();
        const totalMs = Math.max(0, Math.round(performance.now() - tableStarted));
        await db.update(CardCorpusImport).set({
          status:      'failed',
          error:       message,
          diagnostics: diagnostics.list(),
          fileCount:   outcome.fileCount,
          byteCount:   outcome.byteCount,
          parseMs:     outcome.parseMs,
          stageMs:     outcome.stageMs,
          totalMs,
          finishedAt,
        }).where(eq(CardCorpusImport.id, importId));
        throw error;
      } finally {
        await dropStagingTable(connection, table.stagingTable);
        temporaryStagingTables.delete(table.stagingTable);
      }
    }

    return {
      dryRun,
      force,
      commit,
      schemaVersion: manifest.version,
      importerVersion,
      tables:        results,
    };
  } finally {
    for (const stagingTable of [...temporaryStagingTables]) {
      await dropStagingTable(connection, stagingTable);
    }
    connection.release();
  }
}
