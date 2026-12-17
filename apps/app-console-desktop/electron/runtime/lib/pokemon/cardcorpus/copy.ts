import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import type { ImportConnection } from './types';

/** Encodes one CSV row for PostgreSQL COPY, keeping null distinct from an empty string. */
export function csvRow(values: readonly (string | null | undefined)[]): string {
  return `${values.map(value => {
    if (value == null) return '';
    return `"${value.replaceAll('"', '""')}"`;
  }).join(',')}\n`;
}

/** Streams encoded CSV rows into one temp staging table on the reserved connection. */
export async function copyRows(
  connection: ImportConnection,
  table: string,
  columns: readonly string[],
  rows: readonly string[],
): Promise<void> {
  if (rows.length === 0) return;
  const stream = await connection`
    COPY pg_temp.${connection(table)} (${connection([...columns])}) FROM STDIN WITH (FORMAT csv)
  `.writable();
  await pipeline(Readable.from(rows), stream);
}
