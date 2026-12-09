import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { timelineAssetKey, type Timeline } from '@tcg-cards/model/hearthstone/schema/timeline';
import { writeHearthstoneTimeline } from '@tcg-cards/shared/hearthstone/timeline-file';

const run = promisify(execFile);

/** Resolves the resource mirror and destination for the selected reference publish target. */
export function hearthstoneTimelineAssetTarget(target: string) {
  const configuredTarget = process.env.HEARTHSTONE_TIMELINE_PUBLISH_TARGET?.trim();
  if (target !== configuredTarget) {
    return null;
  }

  const remote = process.env.HEARTHSTONE_TIMELINE_ASSET_REMOTE?.trim();
  const mirror = process.env.HEARTHSTONE_TIMELINE_ASSET_ROOT?.trim();
  if (!remote || !mirror) {
    throw new Error('Set HEARTHSTONE_TIMELINE_ASSET_REMOTE and HEARTHSTONE_TIMELINE_ASSET_ROOT for the timeline publish target.');
  }

  return { remote, mirror };
}

/** Publishes only the timeline and keeps a copy in the root used for full asset syncs. */
export async function publishHearthstoneTimelineAsset(target: { remote: string, mirror: string }, timeline: Timeline) {
  const source = join(target.mirror, timelineAssetKey);
  await writeHearthstoneTimeline(source, timeline);

  const destination = `${target.remote.replace(/\/+$/, '')}/${timelineAssetKey}`;
  await run(process.env.HEARTHSTONE_TIMELINE_RCLONE?.trim() || 'rclone', [
    'copyto',
    '--ignore-times',
    '--metadata-set', 'content-type=application/json',
    '--metadata-set', 'cache-control=public,max-age=60',
    source,
    destination,
  ]);
}
