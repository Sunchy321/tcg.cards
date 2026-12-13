import { and, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { createDb } from '@tcg-cards/db';
import { Announcement as Notice, AnnouncementItem as Item } from '@tcg-cards/db/schema/remote/yugioh';

/** Database bound to the published site. */
type Db = ReturnType<typeof createDb>;

const published = and(isNull(Notice.deletedAt), isNotNull(Notice.projection));
const activeItems = and(eq(Item.announcementId, Notice.id), isNull(Item.deletedAt));

/** Counts authored entries even when an entire list is unchanged. */
export function listPublished(db: Db) {
  return db.select({
    id: Notice.id,
    name: Notice.name,
    source: Notice.source,
    date: Notice.date,
    itemCount: count(Item.id),
  }).from(Notice).leftJoin(Item, activeItems).where(published)
    .groupBy(Notice.id).orderBy(desc(Notice.date), desc(Notice.createdAt));
}

/** Keeps the header, actual changes and authored list on the same published edition. */
export async function readPublished(db: Db, id: string) {
  return db.transaction(async tx => {
    const [notice] = await tx.select().from(Notice).where(and(published, eq(Notice.id, id)));
    if (!notice) {
      return null;
    }
    const items = await tx.select({
      cardId: Item.cardId,
      status: Item.status,
      effectiveDate: Item.effectiveDate,
    }).from(Item).where(and(eq(Item.announcementId, id), isNull(Item.deletedAt))).orderBy(Item.order);
    return {
      ...notice,
      items: items.map(item => ({
        ...item,
        effectiveDate: item.effectiveDate ?? notice.effectiveDate,
      })),
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
