import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/** Reads the FTS5 virtual-table definition shared by D1 and local Yu-Gi-Oh! search packages. */
export async function yugiohSearchFtsSql(): Promise<string> {
  return await readFile(
    fileURLToPath(import.meta.resolve('@tcg-cards/db/schema/sqlite/yugioh/search-fts.sql')),
    'utf8',
  );
}
