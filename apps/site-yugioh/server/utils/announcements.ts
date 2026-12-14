import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import type { createDb } from '@tcg-cards/db';
import { Announcement as Notice, AnnouncementItem as Item } from '@tcg-cards/db/schema/remote/yugioh';

/** Database bound to the published site. */
type Db = ReturnType<typeof createDb>;

const published = and(isNull(Notice.deletedAt), isNotNull(Notice.projection));
const activeItems = and(eq(Item.announcementId, Notice.id), isNull(Item.deletedAt));

/** Older published editions encoded both ends of a release as numeric points. */
function publishedChange(change: RestrictionChange) {
  if (change.previousScore === 0) {
    change.previous = 'legal';
    delete change.previousScore;
  }
  if (change.score === 0) {
    change.status = 'legal';
    delete change.score;
  }
  return change;
}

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
      score: Item.score,
      effectiveDate: Item.effectiveDate,
    }).from(Item).where(and(eq(Item.announcementId, id), isNull(Item.deletedAt))).orderBy(Item.order);
    return {
      ...notice,
      projection: notice.projection?.map(publishedChange),
      items: items.map(item => ({
        cardId: item.cardId,
        status: item.score === 0 ? 'legal' as const : item.status,
        ...(item.score ? { score: item.score } : {}),
        effectiveDate: item.effectiveDate ?? notice.effectiveDate,
      })),
    };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

/** Reads actual changes, including releases implied by omissions from a full list. */
export async function readChanges(db: Db, cardId?: string, formatId?: string) {
  const rows = await db.select({
    announcementId: Notice.id,
    title: Notice.name,
    projection: Notice.projection,
  }).from(Notice).where(and(
    published,
    formatId && formatId !== 'ocg' ? sql`${Notice.projection} @> ${JSON.stringify([{ formatId }])}::jsonb` : undefined,
    cardId ? sql`${Notice.projection} @> ${JSON.stringify([{ cardId }])}::jsonb` : undefined,
  )).orderBy(Notice.date, Notice.createdAt, Notice.id);

  // Stable sorting preserves the editor's publication and creation order for same-day changes.
  return rows.flatMap(({ announcementId, title, projection }) => (projection ?? [])
    .filter(change => !cardId || change.cardId === cardId)
    .map(change => ({ ...publishedChange(change), formatId: change.formatId ?? 'ocg', announcementId, title }))
    .filter(change => !formatId || change.formatId === formatId))
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
}
