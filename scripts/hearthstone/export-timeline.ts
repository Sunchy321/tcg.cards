import { parseArgs } from 'node:util';

import { createDb } from '@tcg-cards/db';
import { Patch, Set, Year } from '@tcg-cards/db/schema/local/hearthstone';
import { timelineAssetKey } from '@tcg-cards/model/hearthstone/schema/timeline';
import { buildHearthstoneTimeline } from '@tcg-cards/shared/hearthstone/timeline';
import { writeHearthstoneTimeline } from '@tcg-cards/shared/hearthstone/timeline-file';

const { values } = parseArgs({
  options: {
    output: { type: 'string', default: `.scratch/hearthstone-assets/${timelineAssetKey}` },
  },
});

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL must point to the local reference database.');
}

const db = createDb(connectionString);
try {
  const [patches, sets, years] = await db.transaction(tx => Promise.all([
    tx.select().from(Patch), tx.select().from(Set), tx.select().from(Year),
  ]), { isolationLevel: 'repeatable read', accessMode: 'read only' });
  const timeline = buildHearthstoneTimeline(patches, sets, years);
  await writeHearthstoneTimeline(values.output, timeline);
  console.log(`Wrote ${values.output} (${timeline.patches.length} patch dates, ${timeline.series.length} series, ${timeline.years.length} years)`);
} finally {
  await db.$client.end({ timeout: 1 });
}
