import { z } from 'zod';

import { createDb } from '@tcg-cards/db';
import {
  Set as LocalSet,
  Format as LocalFormat,
  Patch as LocalPatch,
  Tag as LocalTag,
  Year as LocalYear,
} from '@tcg-cards/db/schema/local/hearthstone';
import {
  Set as RemoteSet,
  Format as RemoteFormat,
  Patch as RemotePatch,
  Tag as RemoteTag,
  Year as RemoteYear,
} from '@tcg-cards/db/schema/remote/hearthstone';
import { buildHearthstoneTimeline } from '@tcg-cards/shared/hearthstone/timeline';

import { createDefinition } from '#task/definition';
import { getLocalDb } from '../../hsdata-local-db';
import { requireHearthstonePublishTargetByIdentity } from '../../hsdata-publish-target';
import { chunkValues } from '../../hsdata-publish';
import { hearthstoneTimelineAssetTarget, publishHearthstoneTimelineAsset } from './timeline-asset';

export const referencePublishTaskType = 'hearthstone_reference_publish';

const input = z.object({
  dryRun: z.boolean().optional().default(false),
});

const output = z.object({
  setsCount:         z.number(),
  formatsCount:      z.number(),
  patchesCount:      z.number(),
  tagsCount:         z.number(),
  yearsCount:        z.number(),
  totalRowCount:     z.number(),
  changedRowCount:   z.number(),
  dryRun:            z.boolean(),
  timelinePublished: z.boolean(),
});

const publishStreamScope = z.object({
  game:   z.string(),
  target: z.string(),
});

/** Mirrors Hearthstone reference tables and publishes the combined timeline to the configured asset target. */
export const referencePublishTaskDefinition = createDefinition(referencePublishTaskType, { version: '2026-12-09:v2' })
  .scope(publishStreamScope, {
    type:    'publish_stream' as const,
    resolve: scope => ({
      key:      `${scope.game}:${scope.target}:reference_data`,
      snapshot: scope,
    }),
  })
  .input(input)
  .output(output)
  .context({
    init: (input, scope) => {
      const target = requireHearthstonePublishTargetByIdentity(scope.game, scope.target);
      return { target, dryRun: input.dryRun ?? false };
    },
  })
  .stage('mirror_reference', { label: 'Mirror reference tables to remote', progressMode: 'simple' })
  .handler(async ({ ctx }) => {
    const { target, dryRun } = ctx;
    const localDb = getLocalDb();

    const [sets, formats, patches, tags, years] = await localDb.transaction(tx => Promise.all([
      tx.select().from(LocalSet),
      tx.select().from(LocalFormat),
      tx.select().from(LocalPatch),
      tx.select().from(LocalTag),
      tx.select().from(LocalYear),
    ]), { isolationLevel: 'repeatable read', accessMode: 'read only' });

    const timelineRemote = hearthstoneTimelineAssetTarget(target.target);
    const timeline = timelineRemote ? buildHearthstoneTimeline(patches, sets, years) : null;

    if (!dryRun) {
      const remoteDb = createDb(target.connectionString);
      try {
        await remoteDb.transaction(async tx => {
          await tx.delete(RemoteSet);
          await tx.delete(RemoteYear);
          await tx.delete(RemoteFormat);
          await tx.delete(RemotePatch);
          await tx.delete(RemoteTag);
          for (const chunk of chunkValues(years)) {
            await tx.insert(RemoteYear).values(chunk);
          }
          for (const chunk of chunkValues(sets)) {
            await tx.insert(RemoteSet).values(chunk);
          }
          for (const chunk of chunkValues(formats)) {
            await tx.insert(RemoteFormat).values(chunk);
          }
          for (const chunk of chunkValues(patches)) {
            await tx.insert(RemotePatch).values(chunk);
          }
          for (const chunk of chunkValues(tags)) {
            await tx.insert(RemoteTag).values(chunk);
          }
        });
      } finally {
        await remoteDb.$client.end({ timeout: 1 });
      }
    }

    const timelinePublished = !dryRun && timelineRemote != null && timeline != null;
    if (timelinePublished) {
      await publishHearthstoneTimelineAsset(timelineRemote, timeline);
    }

    const totalRowCount = sets.length + formats.length + patches.length + tags.length + years.length;
    return {
      setsCount:       sets.length,
      formatsCount:    formats.length,
      patchesCount:    patches.length,
      tagsCount:       tags.length,
      yearsCount:      years.length,
      totalRowCount,
      changedRowCount: totalRowCount,
      dryRun,
      timelinePublished,
    };
  })
  .build();
