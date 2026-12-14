import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createDb } from '@tcg-cards/db';
import { Announcement, AnnouncementItem, Format } from '@tcg-cards/db/schema/remote/yugioh';
import { initialFormats } from '@tcg-cards/model/yugioh/schema/format';
import { readFormat, readCardHistory, formatSets } from './formats';
import { banlistAt, timeline } from '../../app/utils/banlist';
import { listPublished, readPublished, readChanges } from './announcements';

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
    const projection = [
      { cardId: '1', previous: 'legal', status: 'limited', effectiveDate: '2026-07-01' },
      { cardId: '2', previous: 'legal', status: 'banned', effectiveDate: '2026-07-15' },
    ] as const;
    await db.update(Announcement).set({ projection: [...projection] }).where(eq(Announcement.id, id));
    await db.insert(Format).values(initialFormats).onConflictDoNothing();
    const ocg = await readFormat(db, 'ocg', 'en');
    expect(ocg?.groups.map(group => group.length)).toEqual([6, 3, 5]);
    expect(ocg?.name).toBe('Standard OCG');
    expect(await readFormat(db, 'missing', 'zhs')).toBeNull();

    for (const { formatId } of initialFormats.slice(1)) {
      const other = await readFormat(db, formatId, 'zhs');
      expect(other?.formatId).toBe(formatId);
      expect(other?.changes).toEqual([]);
    }

    const changes = ocg!.changes.filter(change => change.announcementId === id);
    expect(changes.map(change => change.effectiveDate)).toEqual(['2026-07-01', '2026-07-15']);
    const history = (await readChanges(db, '2')).filter(change => change.announcementId === id);
    expect(await readCardHistory(db, '2', 'zhs')).toContainEqual(expect.objectContaining({
      announcementId: id,
      formatId: 'ocg',
      formatName: '标准 OCG',
    }));
    expect(history).toEqual(changes.slice(1));
    expect(banlistAt(changes, '2026-07-14')).toEqual(changes.slice(0, 1));
    expect(banlistAt(changes, '2026-07-15')).toEqual(changes);
    expect(timeline(changes)[1]?.changes).toEqual(history);
    expect(changes[1]).toMatchObject({ ...projection[1], announcementId: id, title: 'OCG July' });

    const tcg = { ...projection[0], formatId: 'tcg-advanced', status: 'banned' as const };
    await db.update(Announcement).set({ projection: [...projection, tcg] }).where(eq(Announcement.id, id));
    expect((await readFormat(db, 'ocg', 'zhs'))?.changes.filter(row => row.announcementId === id)).toEqual(changes);
    expect((await readFormat(db, 'tcg-advanced', 'en'))?.changes).toEqual([
      { ...tcg, announcementId: id, title: 'OCG July' },
    ]);
    expect(await readCardHistory(db, '1', 'en')).toContainEqual(expect.objectContaining({
      formatId: 'tcg-advanced',
      formatName: 'TCG Advanced',
      status: 'banned',
    }));

    await db.update(Announcement).set({ deletedAt: new Date() }).where(eq(Announcement.id, id));
    expect(await readPublished(db, id)).toBeNull();
    expect((await readChanges(db)).some(change => change.announcementId === id)).toBe(false);
  } finally {
    await db.update(AnnouncementItem).set({ deletedAt: new Date() }).where(eq(AnnouncementItem.announcementId, id));
    await db.update(Announcement).set({ deletedAt: new Date() }).where(eq(Announcement.id, id));
    await db.$client.end();
  }
});

test.skipIf(!origin)('published Genesys scores retain their format and effective date in card history', async () => {
  const db = createDb(origin + '/remote01');
  const ids: string[] = [];
  try {
    await db.insert(Format).values(initialFormats).onConflictDoNothing();
    for (const [format, score] of [['ocg-genesys', 26], ['tcg-genesys', 20]] as const) {
      const id = crypto.randomUUID();
      ids.push(id);
      const change = {
        formatId: format,
        cardId: '1',
        effectiveDate: '2026-04-02',
        previous: 'legal' as const,
        status: 'score' as const,
        score,
      };
      await db.insert(Announcement).values({
        id,
        format,
        name: 'Sample',
        source: 'konami',
        mode: 'changes',
        date: '2026-03-20',
        effectiveDate: '2026-04-01',
        link: [],
        projection: [{ ...change, previous: 'score', previousScore: 0 }],
      });
      await db.insert(AnnouncementItem).values({
        announcementId: id,
        order: 0,
        type: 'card_change',
        format,
        cardId: '1',
        status: 'score',
        score,
        effectiveDate: change.effectiveDate,
      });
      expect((await readPublished(db, id))?.items).toMatchObject([{ score, effectiveDate: change.effectiveDate }]);
      expect((await readFormat(db, format, 'en'))?.changes).toMatchObject([{ ...change, announcementId: id }]);
    }
    const history = await readCardHistory(db, '1', 'en');
    expect(history.find(row => row.formatId === 'ocg-genesys')?.score).toBe(26);
    expect(history.find(row => row.formatId === 'tcg-genesys')?.score).toBe(20);
  } finally {
    for (const id of ids) {
      await db.update(AnnouncementItem).set({ deletedAt: new Date() }).where(eq(AnnouncementItem.announcementId, id));
      await db.update(Announcement).set({ deletedAt: new Date() }).where(eq(Announcement.id, id));
    }
    await db.$client.end();
  }
});

test.skipIf(!origin)('fixed community lists preserve their own sets without inventing changes', async () => {
  const db = createDb(origin + '/remote01');
  try {
    await db.insert(Format).values(initialFormats).onConflictDoNothing();
    for (const [formatId, date, cardId] of [['goat', '2005-04-01', '1'], ['edison', '2010-03-01', '2']] as const) {
      const banlist = [{ cardId, date, status: 'limited' as const }];
      const sets = formatId === 'goat' ? ['11101000'] : ['11109000'];
      const filter = eq(Format.formatId, formatId);
      const [original] = await db.select().from(Format).where(filter);
      try {
        await db.update(Format).set({ banlist, sets }).where(filter);
        const result = await readFormat(db, formatId, 'en');
        expect(result).toMatchObject({ banlist, sets, changes: [] });
        expect(formatSets(result!.sets)).toEqual([{
          id: sets[0]!,
          name: formatId === 'goat' ? 'LEGEND OF BLUE EYES WHITE DRAGON' : 'ABSOLUTE POWERFORCE',
        }]);
      } finally {
        await db.update(Format).set({ banlist: original!.banlist, sets: original!.sets }).where(filter);
      }
    }
    expect(await readFormat(db, 'the-project', 'en')).toMatchObject({ banlist: [], sets: [], changes: [] });
  } finally {
    await db.$client.end();
  }
});
