import { ZodError } from 'zod';

import type { ImportConnection } from './types';

/** Formats a Zod failure into one source-identifying message without dumping raw payloads. */
export function parseErrorReason(error: unknown): string {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? issue.path.join('.') : '根对象';
    return `${path}：${issue?.message ?? '格式无效'}`;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Drops and recreates one temp staging table with the exact columns copied by the engine. */
export async function recreateStagingTable(
  connection: ImportConnection,
  stagingTable: string,
  definition: string,
): Promise<void> {
  const [existing] = await connection`SELECT to_regclass(${`pg_temp.${stagingTable}`}) AS name`;
  if (existing?.name) {
    await connection`DROP TABLE pg_temp.${connection(stagingTable)}`;
  }
  await connection.unsafe(`CREATE TEMP TABLE ${stagingTable} (${definition})`);
}

/** Rejects duplicate natural keys in one staged table before any merge begins. */
export async function assertUniqueKeys(
  connection: ImportConnection,
  stagingTable: string,
  keyColumns: readonly string[],
  label: string,
): Promise<void> {
  const columns = keyColumns.join(', ');
  const rows = await connection.unsafe(`
    SELECT ${columns}
    FROM pg_temp.${stagingTable}
    GROUP BY ${columns}
    HAVING count(*) > 1
    LIMIT 1
  `) as unknown as Array<Record<string, string>>;
  const row = rows[0];
  if (row) {
    throw new Error(`CardCorpus ${label}主键重复：${keyColumns.map(column => row[column]).join('/')}。`);
  }
}
