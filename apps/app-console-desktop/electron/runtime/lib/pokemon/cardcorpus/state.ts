import { and, desc, eq, isNotNull } from 'drizzle-orm';

import { TaskRun } from '@tcg-cards/db/schema/local/task';

import { readLocalDatabaseUrl } from '../../../runtime-config';
import { getLocalDb } from '../../hearthstone/hsdata-local-db';
import { readManifest } from './manifest';
import { resolveCardCorpusRepository, resolveHeadCommit } from './repository';

/** Task type used by CardCorpus import runs; their completion time marks the latest local import. */
export const cardCorpusImportTaskType = 'pokemon_cardcorpus_import';

/** Observed local CardCorpus repository state returned to the desktop page. */
export interface LocalState {
  dataDir:       string | null;
  status:        'unconfigured' | 'ready' | 'error';
  message:       string | null;
  commit:        string | null;
  schemaVersion: string | null;
}

/** Inspects the configured data root and its CardCorpus repository using the current HEAD commit. */
export async function inspectCardCorpus(dataDir: string | null): Promise<LocalState> {
  if (!dataDir) {
    return { dataDir: null, status: 'unconfigured', message: null, commit: null, schemaVersion: null };
  }
  try {
    const repositoryPath = resolveCardCorpusRepository(dataDir);
    const commit = await resolveHeadCommit(repositoryPath);
    const parsed = await readManifest(repositoryPath, commit);
    return { dataDir, status: 'ready', message: null, commit, schemaVersion: parsed.version };
  } catch (error) {
    return {
      dataDir,
      status:        'error',
      message:       error instanceof Error ? error.message : '无法读取本地 CardCorpus 资料。',
      commit:        null,
      schemaVersion: null,
    };
  }
}

/** Reads the most recent completed CardCorpus import time, or null when no history exists. */
export async function readLatestImportAt(): Promise<string | null> {
  if (!readLocalDatabaseUrl()) return null;
  try {
    const rows = await getLocalDb()
      .select({ finishedAt: TaskRun.finishedAt })
      .from(TaskRun)
      .where(and(
        eq(TaskRun.taskType, cardCorpusImportTaskType),
        eq(TaskRun.status, 'completed'),
        isNotNull(TaskRun.finishedAt),
      ))
      .orderBy(desc(TaskRun.finishedAt))
      .limit(1);
    const value = rows[0]?.finishedAt;
    if (value == null) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    // Repository state remains available even when local import history cannot be queried.
    return null;
  }
}
