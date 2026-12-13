import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createDb } from '@tcg-cards/db';
import { Announcement, AnnouncementItem } from '@tcg-cards/db/schema/remote/yugioh';
import { listPublished, readPublished } from './announcements';

// The disposable publication target contains fixture cards 1 and 2.
const origin = process.env.YUGIOH_ANNOUNCEMENT_TEST_ORIGIN;

test.skipIf(!origin)('published OCG lists retain unchanged entries and resolve individual dates', async () => {
  const db = createDb(origin + '/remote01');
  const id = crypto.randomUUID();
  try {
    await db.insert(Announcement).values({
      id,
      name:          'OCG July',
      source:        'konami',
      mode:          'full',
      date:          '2026-06-20',
      effectiveDate: '2026-07-01',
      link:          [],
    });
    expect(await readPublished(db, id)).toBeNull();
    expect((await listPublished(db)).some(row => row.id === id)).toBe(false);

    await db.insert(AnnouncementItem).values([
      { announcementId: id, order: 0, type: 'card_change', cardId: '1', status: 'limited' },
      { announcementId: id, order: 1, type: 'card_change', cardId: '2', status: 'banned', effectiveDate: '2026-07-15' },
    ]);
    await db.update(Announcement).set({ projection: [] }).where(eq(Announcement.id, id));
    expect(await listPublished(db)).toContainEqual(expect.objectContaining({ id, itemCount: 2 }));
    expect((await readPublished(db, id))?.items).toEqual([
      { cardId: '1', status: 'limited', effectiveDate: '2026-07-01' },
      { cardId: '2', status: 'banned', effectiveDate: '2026-07-15' },
    ]);
    await db.update(Announcement).set({ deletedAt: new Date() }).where(eq(Announcement.id, id));
    expect(await readPublished(db, id)).toBeNull();
  } finally {
    await db.update(AnnouncementItem).set({ deletedAt: new Date() }).where(eq(AnnouncementItem.announcementId, id));
    await db.update(Announcement).set({ deletedAt: new Date() }).where(eq(Announcement.id, id));
    await db.$client.end();
  }
});
