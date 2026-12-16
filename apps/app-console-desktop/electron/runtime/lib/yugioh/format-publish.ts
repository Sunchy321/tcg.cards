import { Format } from '@tcg-cards/db/schema/shared/yugioh';
import type { ReportProgress } from './publish-progress';
import type { YugiohLocalDb as Db } from './yugioh-local-db';

/** Publishes one consistent set of formats, including their already applied restrictions. */
export async function publishFormats(local: Db, remote: Db, progress: ReportProgress) {
  await progress('read', 0, 1);
  const formats = await local.select().from(Format).orderBy(Format.formatId);
  await progress('read', 1, 1);
  await progress('formats', 0, formats.length);
  await remote.transaction(async tx => {
    for (const [index, row] of formats.entries()) {
      await tx.insert(Format).values(row).onConflictDoUpdate({ target: Format.formatId, set: row });
      if (index + 1 < formats.length) {
        await progress('formats', index + 1, formats.length);
      }
    }
  });
  await progress('formats', formats.length, formats.length);
  return { formatCount: formats.length };
}
