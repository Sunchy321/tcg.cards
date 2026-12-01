// Adapted from packages/console-api/src/orpc/hearthstone/announcement.ts
// to use getLocalDb() instead of @tcg-cards/db/db.

import { ORPCError, os } from '@orpc/server';
import { z } from 'zod';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';

import { Announcement, AnnouncementItem, Entity, Format as HearthstoneFormat } from '@tcg-cards/db/schema/local/hearthstone';

import { getLocalDb } from '../../../lib/hearthstone/hsdata-local-db';
import { replayConstructedAnnouncements } from '../../../lib/hearthstone/announcement/apply-constructed';
import { sortGlow } from '@tcg-cards/shared/hearthstone/glow';
import { changeStatus, gameChangeType, group } from '@tcg-cards/model/hearthstone/schema/announcement';

const FORMAT_KEYWORD_MAP: Record<string, string[]> = {
  standard:    ['standard'],
  wild:        ['wild'],
  constructed: ['standard', 'wild'],
  twist:       ['twist'],
  mercenaries: ['mercenaries'],
};

function resolveFormats(format: string | null): string[] {
  if (!format) return [];
  return FORMAT_KEYWORD_MAP[format] ?? [format];
}

async function resolveCards(
  type: string,
  cardId: string | null,
  setId: string | null,
  relatedCards: string[],
): Promise<string[]> {
  const ids = new Set<string>();
  if (cardId) ids.add(cardId);
  // A set_change fans out to every card in the set so the card page can surface it.
  if (type === 'set_change' && setId) {
    const db = getLocalDb();
    const rows = await db.select({ cardId: Entity.cardId }).from(Entity).where(eq(Entity.set, setId));
    for (const row of rows) {
      if (row.cardId) ids.add(row.cardId);
    }
  }
  for (const id of relatedCards) ids.add(id);
  return [...ids];
}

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
    const db = getLocalDb();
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
    const db = getLocalDb();
    const { id, ...data } = input;
    await db.update(Announcement).set({
      source:        data.source, date:          data.date, name:          data.name,
      version:       data.version, lastVersion:   data.lastVersion,
      effectiveDate: data.effectiveDate ?? null, link:          data.link,
    }).where(eq(Announcement.id, id));

    // Full replace: the form edits the complete item list and rows carry no user-facing identity.
    await db.delete(AnnouncementItem).where(eq(AnnouncementItem.announcementId, id));
    if (data.items.length > 0) {
      await db.insert(AnnouncementItem).values(data.items.map((item, i) => toItemRow(item, id, i)));
    }
  });

const remove = os
  .route({
    method:      'DELETE', description: 'Delete an announcement',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ id: z.uuid() }))
  .output(z.void())
  .handler(async ({ input }) => {
    const db = getLocalDb();
    await db.delete(AnnouncementItem).where(eq(AnnouncementItem.announcementId, input.id));
    await db.delete(Announcement).where(eq(Announcement.id, input.id));
  });

const projectItems = os
  .route({
    method:      'POST', description: 'Run projection on all items of an announcement',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ announcementId: z.uuid() }))
  .output(z.void())
  .handler(async ({ input }) => {
    const db = getLocalDb();
    const items = await db.select().from(AnnouncementItem).where(eq(AnnouncementItem.announcementId, input.announcementId));
    for (const item of items) {
      const cards = await resolveCards(item.type, item.cardId, item.setId, item.relatedCards);
      await db.update(AnnouncementItem).set({
        projection: {
          formats: resolveFormats(item.format),
          cards,
        },
      }).where(eq(AnnouncementItem.id, item.id));
    }
  });

const applyConstructed = os
  .route({
    method:      'POST', description: 'Rebuild constructed formats from their announcement history',
    tags:        ['Desktop', 'Hearthstone', 'Announcement'],
  })
  .input(z.object({ dryRun: z.boolean().optional() }))
  .output(z.object({ warnings: z.string().array(), formatCount: z.number().int(), dryRun: z.boolean() }))
  .handler(async ({ input }) => {
    const db = getLocalDb();
    const [formats, announcements, items] = await Promise.all([
      db.select({ formatId: HearthstoneFormat.formatId }).from(HearthstoneFormat),
      db.select().from(Announcement).orderBy(asc(Announcement.date), asc(Announcement.id)),
      db.select().from(AnnouncementItem).orderBy(asc(AnnouncementItem.order), asc(AnnouncementItem.id)),
    ]);
    const itemsByAnnouncement = new Map<string, typeof items>();
    for (const item of items) {
      const announcementItems = itemsByAnnouncement.get(item.announcementId) ?? [];
      announcementItems.push(item);
      itemsByAnnouncement.set(item.announcementId, announcementItems);
    }

    const result = replayConstructedAnnouncements({
      formatIds:     formats.map(format => format.formatId),
      announcements: announcements.map(announcement => ({
        id:            announcement.id,
        date:          announcement.date,
        effectiveDate: announcement.effectiveDate,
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
      await db.transaction(async tx => {
        for (const format of result.formats) {
          await tx.update(HearthstoneFormat).set({
            sets:    format.sets,
            banlist: format.banlist,
          }).where(eq(HearthstoneFormat.formatId, format.formatId));
        }
      });
    }

    return { warnings: result.warnings, formatCount: result.formats.length, dryRun: input.dryRun ?? false };
  });

export const announcementCrudRouter = {
  list,
  get,
  create,
  update,
  remove,
  project: projectItems,
  apply:   applyConstructed,
};
