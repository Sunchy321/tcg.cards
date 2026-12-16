import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Announcement as Notice, AnnouncementItem as Item, Card, Format } from '@tcg-cards/db/schema/shared/yugioh';
import { affectedFormats, type Announcement } from '@tcg-cards/model/yugioh/schema/announcement';
import type { ReportProgress } from './publish-progress';
import type { YugiohLocalDb as Db } from './yugioh-local-db';
import { AnnouncementError, applyAnnouncements, replayAnnouncements } from './announcement';

/** Serializes edits, replay and publication of the same announcement stream. */
async function locked<T>(db: Db, run: (tx: Parameters<Parameters<Db['transaction']>[0]>[0]) => Promise<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`set local lock_timeout = '5s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('yugioh.announcements'))`);
    return run(tx);
  });
}

/** Lists local drafts including notices awaiting application. */
export function list(db: Db) {
  return db.select({
    id:        Notice.id,
    date:      Notice.date,
    name:      Notice.name,
    source:    Notice.source,
    itemCount: count(Item.id),
  }).from(Notice).leftJoin(Item, and(eq(Item.announcementId, Notice.id), isNull(Item.deletedAt)))
    .where(isNull(Notice.deletedAt)).groupBy(Notice.id).orderBy(desc(Notice.date), desc(Notice.createdAt));
}

/** Loads the authored entries, preserving explicit rather than inherited dates. */
export function get(db: Db, id: string) {
  return locked(db, async tx => {
    const [row] = await tx.select().from(Notice).where(and(eq(Notice.id, id), isNull(Notice.deletedAt)));
    if (!row) {
      return null;
    }
    const items = await tx.select().from(Item).where(and(eq(Item.announcementId, id), isNull(Item.deletedAt))).orderBy(Item.order);
    return { ...row, items };
  });
}

/** Replaces a draft and invalidates the replay in the same transaction. */
export function save(db: Db, notice: Announcement, id?: string) {
  return locked(db, async tx => {
    const { items, format = 'ocg', ...fields } = notice;
    const header = { ...fields, format };
    const ids = items.map(item => item.cardId);
    const cards = await tx.select({ id: Card.id }).from(Card).where(and(inArray(Card.id, ids), isNull(Card.deletedAt)));
    applyAnnouncements([{ ...notice, id: id ?? '' }], new Set(cards.map(card => card.id)));

    const [row] = id
      ? await tx.update(Notice).set({ ...header, projection: null }).where(and(eq(Notice.id, id), isNull(Notice.deletedAt))).returning()
      : await tx.insert(Notice).values(header).returning();
    if (!row) {
      throw new AnnouncementError('找不到公告');
    }
    await tx.update(Item).set({ deletedAt: new Date() }).where(and(eq(Item.announcementId, row.id), isNull(Item.deletedAt)));
    if (items.length) {
      await tx.insert(Item).values(items.map((item, order) => ({
        ...item,
        format,
        order,
        announcementId: row.id,
      })));
    }
    return row.id;
  });
}

/** Keeps a tombstone until the deletion has participated in replay. */
export function remove(db: Db, id: string) {
  return locked(db, async tx => {
    const deletedAt = new Date();
    await tx.update(Notice).set({ deletedAt, projection: null }).where(and(eq(Notice.id, id), isNull(Notice.deletedAt)));
    await tx.update(Item).set({ deletedAt }).where(and(eq(Item.announcementId, id), isNull(Item.deletedAt)));
  });
}

/** Rebuilds actual changes and materializes current format banlists across saved notices. */
export function apply(db: Db, today = new Date().toISOString().slice(0, 10)) {
  return locked(db, async tx => {
    const rows = await tx.select().from(Notice).where(isNull(Notice.deletedAt)).orderBy(asc(Notice.createdAt), Notice.id);
    const items = await tx.select().from(Item).where(isNull(Item.deletedAt)).orderBy(Item.order);
    const groups = new Map<string, typeof items>();
    for (const item of items) {
      const group = groups.get(item.announcementId) ?? [];
      group.push(item);
      groups.set(item.announcementId, group);
    }
    const cards = await tx.select({ id: Card.id }).from(Card).where(isNull(Card.deletedAt));
    const replay = replayAnnouncements(rows.map(row => ({
      ...row,
      items: groups.get(row.id) ?? [],
    })), new Set(cards.map(card => card.id)), today);
    for (const [id, projection] of replay.changes) {
      await tx.update(Notice).set({ projection }).where(eq(Notice.id, id));
    }
    await tx.update(Notice).set({ projection: [] }).where(isNull(Notice.projection));
    for (const [formatId, banlist] of replay.banlists) {
      await tx.update(Format).set({ banlist }).where(eq(Format.formatId, formatId));
    }
    return { formatCount: new Set(rows.flatMap(row => affectedFormats(row.format))).size, warnings: [] };
  });
}

/** Mirrors an applied stream atomically, keeping stable ids across retries. */
export function publish(local: Db, remote: Db, dryRun = false, progress?: ReportProgress) {
  return locked(local, async tx => {
    await progress?.('validate', 0, 1);
    const stream = await tx.select().from(Notice);
    if (!stream.length || stream.some(row => row.projection == null)) {
      throw new AnnouncementError('请先应用已保存的公告');
    }
    const rows = stream.filter(row => row.deletedAt == null);
    const items = await tx.select().from(Item).where(isNull(Item.deletedAt));
    await locked(remote, async target => {
      const cards = await target.select({ id: Card.id }).from(Card).where(isNull(Card.deletedAt));
      const available = new Set(cards.map(card => card.id));
      const missing = items.find(item => !available.has(item.cardId));
      if (missing) {
        const name = rows.find(row => row.id === missing.announcementId)?.name;
        throw new AnnouncementError(name + ' 第 ' + (missing.order + 1) + ' 条：请先发布卡牌 ' + missing.cardId);
      }
      await progress?.('validate', 1, 1);
      if (dryRun) {
        return;
      }
      await progress?.('notices', 0, rows.length);
      const deletedAt = new Date();
      await target.update(Item).set({ deletedAt }).where(isNull(Item.deletedAt));
      await target.update(Notice).set({ deletedAt }).where(isNull(Notice.deletedAt));
      for (const [index, row] of rows.entries()) {
        await target.insert(Notice).values(row).onConflictDoUpdate({ target: Notice.id, set: row });
        if ((index + 1) % 10 === 0 || index + 1 === rows.length) {
          await progress?.('notices', index + 1, rows.length);
        }
      }
      await progress?.('items', 0, items.length);
      // Item ids are immutable. Editing replaces them, so a retry only needs to restore visibility.
      for (let index = 0; index < items.length; index += 1000) {
        await target.insert(Item).values(items.slice(index, index + 1000))
          .onConflictDoUpdate({ target: Item.id, set: { deletedAt: null } });
        if (index + 1000 < items.length) {
          await progress?.('items', index + 1000, items.length);
        }
      }
    });
    if (!dryRun) {
      await progress?.('items', items.length, items.length);
    }
    return { announcementCount: rows.length, itemCount: items.length, dryRun };
  });
}
