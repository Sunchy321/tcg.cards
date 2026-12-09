import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { Timeline } from '@tcg-cards/model/hearthstone/schema/timeline';

/** Atomically replaces a generated timeline after the new file is complete. */
export async function writeHearthstoneTimeline(output: string, timeline: Timeline) {
  const temporary = `${output}.${randomUUID()}.tmp`;
  await mkdir(dirname(output), { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(timeline)}\n`);
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}
