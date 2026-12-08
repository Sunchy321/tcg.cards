// Adapted from packages/console-api/src/orpc/hearthstone/announcement.ts
// to use getLocalDb() instead of @tcg-cards/db/db.

import { ORPCError, os } from '@orpc/server';
import { z } from 'zod';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';

import { Announcement, AnnouncementItem, Format as HearthstoneFormat } from '@tcg-cards/db/schema/local/hearthstone';

import { getLocalDb, type LocalDb } from '../../../lib/hearthstone/hsdata-local-db';
import { announcementFormatKeywords, replayConstructedAnnouncements } from '../../../lib/hearthstone/announcement/apply-constructed';
import { loadCardVariants } from '../../../lib/hearthstone/announcement/card-variants';
import { readProjectionUpdates } from '../../../lib/hearthstone/announcement/projection';
import { loadCardSetLookup } from '../../../lib/legality/hearthstone-card-sets';
import { sortGlow } from '@tcg-cards/shared/hearthstone/glow';
import { changeStatus, gameChangeType, group } from '@tcg-cards/model/hearthstone/schema/announcement';

const list = os
  .route({
    method:      'GET', description: 'Get the list of announcements',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.any())
  .output(z.any())
  .handler(async () => {
    const db = getLocalDb();
    const announcements = await db.select({
      id:     Announcement.id, source: Announcement.source,
      date:   Announcement.date, name:   Announcement.name,
    })
      .from(Announcement)
      .orderBy(desc(Announcement.date));

    const counts = announcements.length > 0
      ? await db.select({
        announcementId: AnnouncementItem.announcementId,
        count:          sql<number>`count(*)::int`,
      })
        .from(AnnouncementItem)
        .where(inArray(AnnouncementItem.announcementId, announcements.map(a => a.id)))
        .groupBy(AnnouncementItem.announcementId)
      : [];

    const countByAnnouncement = new Map(counts.map(c => [c.announcementId, c.count]));
    return announcements.map(a => ({ ...a, itemCount: countByAnnouncement.get(a.id) ?? 0 }));
  });

const get = os
  .route({
    method:      'GET', description: 'Get announcement by ID',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ id: z.uuid() }))
  .output(z.any())
  .handler(async ({ input }) => {
    const db = getLocalDb();
    const row = await db.select().from(Announcement).where(eq(Announcement.id, input.id)).then(r => r[0]);
    if (!row) throw new ORPCError('NOT_FOUND');
    const items = await db.select().from(AnnouncementItem).where(eq(AnnouncementItem.announcementId, input.id)).orderBy(asc(AnnouncementItem.order));
    return {
      ...row,
      link:      row.link,
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      items:     items.map(item => ({
        ...item,
        glow:      item.glow, delta:     item.delta,
        createdAt: item.createdAt.toISOString(), updatedAt: item.updatedAt.toISOString(),
      })),
    };
  });

const itemInput = z.object({
  type:          gameChangeType,
  effectiveDate: z.string().nullish(),
  format:        z.string().nullish(),
  status:        changeStatus.nullish(),
  score:         z.number().int().nullish(),
  group:         group.nullish(),
  version:       z.number().int().nullish(),
  lastVersion:   z.number().int().nullish(),
  delta:         z.any().nullish(),
  glow:          z.any().nullish(),
  cardId:        z.string().nullish(),
  setId:         z.string().nullish(),
  ruleId:        z.string().nullish(),
  relatedCards:  z.string().array().default([]),
});

type ItemInput = z.infer<typeof itemInput>;

function toItemRow(item: ItemInput, announcementId: string, order?: number) {
  return {
    announcementId,
    order:         order ?? 0,
    type:          item.type,
    effectiveDate: item.effectiveDate ?? null,
    format:        item.format ?? null,
    status:        item.status ?? null,
    score:         item.score ?? null,
    group:         item.group ?? null,
    version:       item.version ?? null,
    lastVersion:   item.lastVersion ?? null,
    delta:         item.delta ?? null,
    glow:          item.glow ? sortGlow(item.glow) : null,
    cardId:        item.cardId ?? null,
    setId:         item.setId ?? null,
    ruleId:        item.ruleId ?? null,
    relatedCards:  item.relatedCards,
  };
}

/**
 * Rejects item format strings that are neither a saved format id nor a known
 * keyword, so a typo cannot silently remove the item from every pool.
 */
async function assertKnownItemFormats(items: ItemInput[]): Promise<void> {
  const requested = [...new Set(items.flatMap(item => item.format == null ? [] : [item.format]))];
  if (requested.length === 0) {
    return;
  }
  const rows = await getLocalDb().select({ formatId: HearthstoneFormat.formatId }).from(HearthstoneFormat);
  const known = new Set([...rows.map(row => row.formatId), ...announcementFormatKeywords]);
  const unknown = requested.filter(format => !known.has(format));
  if (unknown.length > 0) {
    throw new ORPCError('BAD_REQUEST', { message: `无法识别的赛制：${unknown.join('、')}` });
  }
}

const create = os
  .route({
    method:      'POST', description: 'Create a new announcement',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({
    source:        z.string(), date:          z.string(), name:          z.string(),
    version:       z.number().int(), lastVersion:   z.number().int().nullable().optional(),
    effectiveDate: z.string().nullable().optional(),
    link:          z.array(z.object({ url: z.string(), label: z.string().optional() })).default([]),
    items:         itemInput.array().default([]),
  }))
  .output(z.any())
  .handler(async ({ input }) => {
    await assertKnownItemFormats(input.items);
    return getLocalDb().transaction(async db => {
      const result = await db.insert(Announcement).values({
        source:        input.source, date:          input.date, name:          input.name,
        version:       input.version, lastVersion:   input.lastVersion,
        effectiveDate: input.effectiveDate ?? null, link:          input.link,
      }).returning();
      const row = result[0]!;

      if (input.items.length > 0) {
        await db.insert(AnnouncementItem).values(input.items.map((item, i) => toItemRow(item, row.id, i)));
      }

      return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
    });
  });

const update = os
  .route({
    method:      'PUT', description: 'Update an announcement',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({
    id:            z.uuid(), source:        z.string(), date:          z.string(), name:          z.string(),
    version:       z.number().int(), lastVersion:   z.number().int().nullable().optional(),
    effectiveDate: z.string().nullable().optional(),
    link:          z.array(z.object({ url: z.string(), label: z.string().optional() })).default([]),
    items:         itemInput.array().default([]),
  }))
  .output(z.void())
  .handler(async ({ input }) => {
    await assertKnownItemFormats(input.items);
    return getLocalDb().transaction(async db => {
      const { id, ...data } = input;
      const [updated] = await db.update(Announcement).set({
        source:        data.source, date:          data.date, name:          data.name,
        version:       data.version, lastVersion:   data.lastVersion,
        effectiveDate: data.effectiveDate ?? null, link:          data.link,
      }).where(eq(Announcement.id, id)).returning({ id: Announcement.id });
      if (!updated) {
        throw new ORPCError('NOT_FOUND', { message: '公告已删除。' });
      }

      // Full replace: the form edits the complete item list and rows carry no user-facing identity.
      await db.delete(AnnouncementItem).where(eq(AnnouncementItem.announcementId, id));
      if (data.items.length > 0) {
        await db.insert(AnnouncementItem).values(data.items.map((item, i) => toItemRow(item, id, i)));
      }
    });
  });

const remove = os
  .route({
    method:      'DELETE', description: 'Delete an announcement',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ id: z.uuid() }))
  .output(z.void())
  .handler(async ({ input }) => {
    return getLocalDb().transaction(async db => {
      // Match the save lock order so a concurrent edit cannot leave orphaned items.
      await db.delete(Announcement).where(eq(Announcement.id, input.id));
      await db.delete(AnnouncementItem).where(eq(AnnouncementItem.announcementId, input.id));
    });
  });

const apply = os
  .route({
    method:      'POST', description: 'Rebuild announcement projections and constructed format state',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ dryRun: z.boolean().optional() }))
  .output(z.object({ warnings: z.string().array(), formatCount: z.number().int(), dryRun: z.boolean() }))
  .handler(async ({ input }) => {
    return getLocalDb().transaction(async tx => {
      const [formats, announcements, items] = await Promise.all([
        tx.select({ formatId: HearthstoneFormat.formatId }).from(HearthstoneFormat),
        tx.select().from(Announcement).orderBy(asc(Announcement.date), asc(Announcement.id)),
        tx.select().from(AnnouncementItem).orderBy(asc(AnnouncementItem.order), asc(AnnouncementItem.id)),
      ]);
      const itemsByAnnouncement = new Map<string, typeof items>();
      for (const item of items) {
        const announcementItems = itemsByAnnouncement.get(item.announcementId) ?? [];
        announcementItems.push(item);
        itemsByAnnouncement.set(item.announcementId, announcementItems);
      }

      const legalCardIds = [...new Set(items
        .filter(item => item.type === 'card_change' && item.status === 'legal' && item.cardId != null)
        .map(item => item.cardId!))];
      const cardSetAt = await loadCardSetLookup(tx as unknown as LocalDb, legalCardIds);
      const result = replayConstructedAnnouncements({
        formatIds:     formats.map(format => format.formatId),
        cardSetAt,
        announcements: announcements.map(announcement => ({
          id:            announcement.id,
          date:          announcement.date,
          effectiveDate: announcement.effectiveDate,
          version:       announcement.version,
          items:         (itemsByAnnouncement.get(announcement.id) ?? []).map(item => ({
            order:         item.order,
            type:          item.type,
            effectiveDate: item.effectiveDate,
            format:        item.format,
            status:        item.status,
            score:         item.score,
            group:         item.group,
            cardId:        item.cardId,
            setId:         item.setId,
          })),
        })),
        today: new Date().toISOString().slice(0, 10),
      });

      if (!input.dryRun) {
        const cardVariants = await loadCardVariants(tx as unknown as LocalDb);
        const updates = await readProjectionUpdates(tx, items, cardVariants);
        if (updates.length > 0) {
          await tx.execute(sql`
            update ${AnnouncementItem}
            set projection = changes.projection, updated_at = now()
            from jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) as changes(id uuid, projection jsonb)
            where ${AnnouncementItem.id} = changes.id
          `);
        }
        for (const format of result.formats) {
          await tx.update(HearthstoneFormat).set({
            sets:    format.sets,
            banlist: format.banlist,
          }).where(eq(HearthstoneFormat.formatId, format.formatId));
        }
      }

      return { warnings: result.warnings, formatCount: result.formats.length, dryRun: input.dryRun ?? false };
    }, { isolationLevel: 'repeatable read' });
  });

export const announcementCrudRouter = {
  list,
  get,
  create,
  update,
  remove,
  apply,
};
