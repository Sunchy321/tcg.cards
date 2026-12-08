import { z } from 'zod';

import { createDb } from '@tcg-cards/db';
import {
  Announcement as LocalAnnouncement,
  AnnouncementItem as LocalAnnouncementItem,
} from '@tcg-cards/db/schema/local/hearthstone';
import {
  Announcement as RemoteAnnouncement,
  AnnouncementItem as RemoteAnnouncementItem,
} from '@tcg-cards/db/schema/remote/hearthstone';

import { createDefinition } from '#task/definition';
import { loadCardVariants } from '../../announcement/card-variants';
import { readProjectionUpdates } from '../../announcement/projection';
import { getLocalDb, type LocalDb } from '../../hsdata-local-db';
import { requireHearthstonePublishTargetByIdentity } from '../../hsdata-publish-target';
import { chunkValues } from '../../hsdata-publish';

export const announcementPublishTaskType = 'hearthstone_announcement_publish';

const input = z.object({
  dryRun: z.boolean().optional().default(false),
});

const output = z.object({
  announcementCount: z.number(),
  itemCount:         z.number(),
  totalRowCount:     z.number(),
  changedRowCount:   z.number(),
  dryRun:            z.boolean(),
});

const publishStreamScope = z.object({
  game:   z.string(),
  target: z.string(),
});

/** Mirrors the local announcement tables to the publish target as a full replace. */
export const announcementPublishTaskDefinition = createDefinition(announcementPublishTaskType, { version: '2026-08-07:v1' })
  .scope(publishStreamScope, {
    type:    'publish_stream' as const,
    resolve: scope => ({
      key:      `${scope.game}:${scope.target}:announcement_data`,
      snapshot: scope,
    }),
  })
  .input(input)
  .output(output)
  .context({
    init: (input, scope) => {
      const target = requireHearthstonePublishTargetByIdentity(scope.game, scope.target);
      return {
        target,
        dryRun: input.dryRun ?? false,
      };
    },
  })
  .stage('mirror_announcements', { label: 'Mirror announcements to remote', progressMode: 'simple' })
  .handler(async ({ ctx }) => {
    const { target, dryRun } = ctx;
    const localDb = getLocalDb();

    const { localAnnouncements, localItems } = await localDb.transaction(async tx => {
      const localAnnouncements = await tx.select().from(LocalAnnouncement);
      const localItems = await tx.select().from(LocalAnnouncementItem);
      const cardVariants = await loadCardVariants(tx as unknown as LocalDb);
      const updates = await readProjectionUpdates(tx, localItems, cardVariants);
      if (updates.length > 0) {
        throw new Error('有公告变更尚未应用。请在公告编辑页点击「应用」后再发布。');
      }
      return { localAnnouncements, localItems };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });

    if (!dryRun) {
      const remoteDb = createDb(target.connectionString);
      try {
        // Full mirror: replace the remote tables with the local rows (ids are
        // preserved UUIDs, so existing site references stay valid). Inserts are
        // chunked so a large item set stays under the driver's parameter limit.
        await remoteDb.transaction(async tx => {
          await tx.delete(RemoteAnnouncementItem);
          await tx.delete(RemoteAnnouncement);
          for (const chunk of chunkValues(localAnnouncements)) {
            await tx.insert(RemoteAnnouncement).values(chunk);
          }
          for (const chunk of chunkValues(localItems)) {
            await tx.insert(RemoteAnnouncementItem).values(chunk);
          }
        });
      } finally {
        await remoteDb.$client.end({ timeout: 1 });
      }
    }

    const totalRowCount = localAnnouncements.length + localItems.length;
    return {
      announcementCount: localAnnouncements.length,
      itemCount:         localItems.length,
      totalRowCount,
      changedRowCount:   totalRowCount,
      dryRun,
    };
  })
  .build();
