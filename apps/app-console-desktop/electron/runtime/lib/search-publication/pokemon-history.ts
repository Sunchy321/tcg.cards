import { desc, inArray } from 'drizzle-orm';

import { TaskRun } from '@tcg-cards/db/schema/local/task';
import {
  pokemonSearchPublishHistoryEntry,
  pokemonSearchPublishReport,
  type PokemonSearchPublishHistoryEntry,
} from '@tcg-cards/model/pokemon/search-publish';

import type { LocalDb } from '../local-db';

/** Task types whose persisted runs back the Pokémon remote search library history. */
export const POKEMON_SEARCH_PUBLISH_TASK_TYPES = [
  'pokemon_search_d1_publish',
  'pokemon_search_sqlite_export',
] as const;

/** Persisted task run fields projected into one history row. */
export interface PokemonSearchPublishHistoryRow {
  id:           string;
  taskType:     string;
  status:       string;
  params:       Record<string, unknown> | null;
  result:       Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt:    Date | string;
  startedAt:    Date | string | null;
  finishedAt:   Date | string | null;
}

/** Converts one persisted timestamp into its ISO representation. */
function toIso(value: Date | string | null): string | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Builds typed history entries from persisted task rows, keeping saved unit reports. */
export function buildPokemonSearchPublishHistory(
  rows: readonly PokemonSearchPublishHistoryRow[],
): PokemonSearchPublishHistoryEntry[] {
  const entries: PokemonSearchPublishHistoryEntry[] = [];
  for (const row of rows) {
    const createdAt = toIso(row.createdAt);
    if (createdAt == null) continue;
    const report = pokemonSearchPublishReport.safeParse(row.result);
    const params = row.params ?? {};
    const target = report.success
      ? report.data.target
      : typeof params.target === 'string' && params.target.trim() !== ''
        ? params.target
        : null;
    const directory = report.success
      ? report.data.directory
      : row.result != null && typeof row.result.directory === 'string'
        ? row.result.directory
        : typeof params.directory === 'string' ? params.directory : null;
    const parsed = pokemonSearchPublishHistoryEntry.safeParse({
      taskRunId:    row.id,
      taskType:     row.taskType,
      status:       row.status,
      target,
      directory,
      errorMessage: row.errorMessage,
      createdAt,
      startedAt:    toIso(row.startedAt),
      finishedAt:   toIso(row.finishedAt),
      report:       report.success ? report.data : null,
    });
    if (parsed.success) entries.push(parsed.data);
  }
  return entries;
}

/** Loads recent Pokémon remote search library task runs, newest first. */
export async function listPokemonSearchPublishHistory(
  database: LocalDb,
  limit = 20,
): Promise<PokemonSearchPublishHistoryEntry[]> {
  const rows = await database.select({
    id:           TaskRun.id,
    taskType:     TaskRun.taskType,
    status:       TaskRun.status,
    params:       TaskRun.params,
    result:       TaskRun.result,
    errorMessage: TaskRun.errorMessage,
    createdAt:    TaskRun.createdAt,
    startedAt:    TaskRun.startedAt,
    finishedAt:   TaskRun.finishedAt,
  }).from(TaskRun)
    .where(inArray(TaskRun.taskType, [...POKEMON_SEARCH_PUBLISH_TASK_TYPES]))
    .orderBy(desc(TaskRun.createdAt))
    .limit(limit);
  return buildPokemonSearchPublishHistory(rows);
}
