import { expect, test } from 'bun:test';
import { call } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { yugiohAnnouncementRouter as router } from '../../orpc/yugioh-announcement';
import { readLocalDatabaseUrl, setLocalDatabaseUrlOverride } from '../../runtime-config';
import { createDb } from '@tcg-cards/db';
import { Card, Format } from '@tcg-cards/db/schema/local/yugioh';
import { Format as RemoteFormat } from '@tcg-cards/db/schema/remote/yugioh';
import { initialFormats } from '@tcg-cards/model/yugioh/schema/format';
import type { ReportProgress } from './publish-progress';
import { apply, get, list, publish, remove, save } from './announcement-workflow';

// Only disposable databases with the shared schema and fixture cards 1 and 2.
const origin = process.env.YUGIOH_ANNOUNCEMENT_TEST_ORIGIN;
test.skipIf(!origin)('OCG publication keeps the last successful edition until an applied replacement commits', async () => {
  const previous = readLocalDatabaseUrl();
  setLocalDatabaseUrlOverride(origin + '/local01');
  const local = createDb(origin + '/local01');
  const remote = createDb(origin + '/remote01');
  const notice = {
    name:          'OCG April',
    source:        'konami' as const,
    mode:          'changes' as const,
    date:          '2026-03-20',
    effectiveDate: '2026-04-01',
    link:          [{ url: 'https://example.org/ocg' }],
    items:         [{ type: 'card_change' as const, cardId: '1', status: 'limited' as const, effectiveDate: '2026-04-02' }],
  };
  try {
    await local.insert(Card).values({ id: '3' }).onConflictDoNothing();
    await expect(call(router.create, {
      ...notice,
      items: [...notice.items, { ...notice.items[0]!, effectiveDate: '2026-02-30' }],
    })).rejects.toThrow('第 2 条');
    const id = await call(router.create, notice);
    expect((await call(router.get, { id }))?.items[0]?.cardId).toBe('1');
    expect(await call(router.list, undefined)).toContainEqual(expect.objectContaining({ id, itemCount: 1 }));
    await expect(publish(local, remote)).rejects.toThrow('应用');
    await call(router.apply, { dryRun: false });
    const updates = new Map<string, number>();
    /** Captures the final count for each step. */
    const record: ReportProgress = async (step, done) => {
      updates.set(step, done);
    };
    expect(await publish(local, remote, true, record)).toMatchObject({ announcementCount: 1, itemCount: 1, dryRun: true });
    expect(await get(remote, id)).toBeNull();
    expect([...updates]).toEqual([['validate', 1]]);
    await publish(local, remote, false, record);
    expect([...updates]).toEqual([['validate', 1], ['notices', 1], ['items', 1]]);
    expect(await list(remote)).toContainEqual(expect.objectContaining({ id, itemCount: 1 }));
    expect((await get(remote, id))?.projection?.[0]?.effectiveDate).toBe('2026-04-02');
    await save(local, {
      ...notice,
      name:  'Broken',
      items: [{ ...notice.items[0]!, cardId: '3' }],
    }, id);
    await apply(local);
    // The target lacks card 3. Validation must preserve the published header.
    await expect(publish(local, remote)).rejects.toThrow(/Broken.*第 1 条/);
    expect((await get(remote, id))?.name).toBe('OCG April');
    await call(router.update, { ...notice, name: 'Revised', id });
    await expect(publish(local, remote)).rejects.toThrow('应用');
    expect((await get(remote, id))?.name).toBe('OCG April');
    await apply(local);
    await publish(local, remote);
    expect((await get(remote, id))?.name).toBe('Revised');
    const full = await save(local, {
      ...notice,
      mode:          'full',
      effectiveDate: '2026-07-01',
      items:         [{ ...notice.items[0]!, effectiveDate: null }],
    });
    await apply(local);
    await publish(local, remote);
    const unchanged = await get(remote, full);
    expect(unchanged?.projection).toEqual([]);
    expect(unchanged?.items).toMatchObject([{ cardId: '1', status: 'limited', effectiveDate: null }]);
    await remove(local, full);
    await remove(local, id);
    await apply(local);
    await publish(local, remote);
    expect(await get(remote, id)).toBeNull();
  } finally {
    setLocalDatabaseUrlOverride(previous);
    await Promise.all([local.$client.end(), remote.$client.end()]);
  }
});

test.skipIf(!origin)('official notices publish separate lists and share only actual TCG changes', async () => {
  const previous = readLocalDatabaseUrl();
  setLocalDatabaseUrlOverride(origin + '/local01');
  const local = createDb(origin + '/local01');
  const remote = createDb(origin + '/remote01');
  const ids: string[] = [];
  const item = { type: 'card_change', cardId: '1', effectiveDate: null };
  const notice = {
    name:          'Sample',
    source:        'konami',
    mode:          'changes',
    date:          '2026-03-20',
    effectiveDate: '2026-04-01',
    link:          [],
    items:         [{ ...item, status: 'limited' }],
  };
  try {
    for (const format of ['ocg-sc', 'ocg-ae', 'ocg-kr', 'master-duel', 'tcg-advanced']) {
      const name = format === 'master-duel' ? 'Master Duel 游戏内公告' : notice.name;
      ids.push(await call(router.create, { ...notice, format, name }));
    }
    ids.push(await call(router.create, {
      ...notice,
      format:        'tcg-advanced',
      effectiveDate: '2026-05-01',
      items:         [{ ...item, status: 'banned' }],
    }));
    for (const [format, score] of [['ocg-genesys', 26], ['tcg-genesys', 20]] as const) {
      ids.push(await call(router.create, { ...notice, format, items: [{ ...item, status: 'score', score }] }));
    }
    await expect(call(router.create, { ...notice, format: 'ocg-genesys' })).rejects.toThrow('第 1 条');
    expect(await apply(local)).toMatchObject({ formatCount: 8 });
    await publish(local, remote);
    const rows = await Promise.all(ids.map(id => get(remote, id)));
    for (const row of rows.slice(0, 4)) {
      expect(row?.projection).toMatchObject([{ formatId: row!.format, status: 'limited' }]);
    }
    expect(rows[3]).toMatchObject({ name: 'Master Duel 游戏内公告', source: 'konami', link: [] });
    expect(rows[4]?.projection?.map(change => change.formatId)).toEqual(['tcg-advanced', 'tcg-traditional']);
    expect(rows[5]?.projection).toMatchObject([{ formatId: 'tcg-advanced', status: 'banned' }]);
    expect(rows.slice(6).map(row => row?.projection?.[0]?.score)).toEqual([26, 20]);
  } finally {
    setLocalDatabaseUrlOverride(previous);
    for (const id of ids) {
      await remove(local, id);
    }
    await apply(local);
    await publish(local, remote);
    await Promise.all([local.$client.end(), remote.$client.end()]);
  }
});

test.skipIf(!origin)('community publishers and direct Trinity transitions survive publication', async () => {
  const previous = readLocalDatabaseUrl();
  setLocalDatabaseUrlOverride(origin + '/local01');
  const local = createDb(origin + '/local01');
  const remote = createDb(origin + '/remote01');
  const ids: string[] = [];
  const card = { type: 'card_change', cardId: '1', effectiveDate: null };
  const notice = {
    name:   'Community sample',
    source: 'konami',
    mode:   'changes',
    date:   '2026-01-01',
    link:   [],
  };
  try {
    for (const [date, score] of [['2026-01-01', 0.5], ['2026-02-01', null], ['2026-03-01', 1], ['2026-04-01', 0]] as const) {
      ids.push(await call(router.create, {
        ...notice,
        format:        'trinity',
        effectiveDate: date,
        items:         [{ ...card, status: score == null ? 'banned' : 'score', score }],
      }));
    }
    for (const format of ['domain', 'goat', 'edison', 'the-project']) {
      ids.push(await call(router.create, {
        ...notice,
        format,
        effectiveDate: '2026-01-01',
        items:         [{ ...card, status: 'banned' }],
      }));
    }
    expect(await apply(local)).toMatchObject({ formatCount: 5 });
    await publish(local, remote);
    const rows = await Promise.all(ids.map(id => get(remote, id)));
    expect(rows.map(row => row?.source)).toEqual([
      'trinity', 'trinity', 'trinity', 'trinity', 'domain', 'goat', 'edison', 'the-project',
    ]);
    expect(rows[0]?.items[0]?.score).toBe(0.5);
    expect(rows[1]?.projection).toMatchObject([{ previous: 'score', previousScore: 0.5, status: 'banned' }]);
    expect(rows[2]?.projection).toMatchObject([{ previous: 'banned', status: 'score', score: 1 }]);
    expect(rows[3]?.items[0]).toMatchObject({ status: 'legal', score: null });
    expect(rows[3]?.projection).toMatchObject([{ previousScore: 1, status: 'legal' }]);
  } finally {
    setLocalDatabaseUrlOverride(previous);
    for (const id of ids) {
      await remove(local, id);
    }
    await apply(local);
    await publish(local, remote);
    await Promise.all([local.$client.end(), remote.$client.end()]);
  }
});

test.skipIf(!origin)('announcement apply materializes current banlists without changing format publication', async () => {
  const previous = readLocalDatabaseUrl();
  setLocalDatabaseUrlOverride(origin + '/local01');
  const local = createDb(origin + '/local01');
  const remote = createDb(origin + '/remote01');
  const ids: string[] = [];
  const base = {
    name:          'Points sample',
    source:        'konami' as const,
    mode:          'changes' as const,
    date:          '2026-01-01',
    effectiveDate: '2026-01-01',
    link:          [],
    format:        'trinity' as const,
  };
  type FormatRow = typeof Format.$inferSelect;
  let originalTrinity: FormatRow['banlist'] = [];
  let originalGoat: FormatRow['banlist'] = [];
  let remoteTrinity: FormatRow['banlist'] = [];
  const goatStatic = [{ cardId: '2', status: 'limited' as const, date: '2005-04-01' }];
  const trinityFilter = eq(Format.formatId, 'trinity');
  const goatFilter = eq(Format.formatId, 'goat');
  const remoteTrinityFilter = eq(RemoteFormat.formatId, 'trinity');
  try {
    await local.insert(Format).values(initialFormats).onConflictDoNothing();
    await remote.insert(Format).values(initialFormats).onConflictDoNothing();
    originalTrinity = (await local.select().from(Format).where(trinityFilter))[0]?.banlist ?? [];
    originalGoat = (await local.select().from(Format).where(goatFilter))[0]?.banlist ?? [];
    remoteTrinity = (await remote.select().from(RemoteFormat).where(remoteTrinityFilter))[0]?.banlist ?? [];
    await local.update(Format).set({ banlist: goatStatic }).where(goatFilter);

    ids.push(await call(router.create, {
      ...base,
      items: [
        { type: 'card_change', cardId: '1', status: 'score', score: 0.5, effectiveDate: null },
        { type: 'card_change', cardId: '2', status: 'banned', effectiveDate: null },
      ],
    }));
    ids.push(await call(router.create, {
      ...base,
      date:          '2026-02-01',
      effectiveDate: '2026-03-01',
      items:         [{ type: 'card_change', cardId: '1', status: 'legal', effectiveDate: null }],
    }));
    ids.push(await call(router.create, {
      ...base,
      date:          '2026-04-01',
      effectiveDate: '2999-01-01',
      items:         [{ type: 'card_change', cardId: '2', status: 'score', score: 10, effectiveDate: null }],
    }));

    await apply(local, '2026-02-01');
    const february = (await local.select().from(Format).where(trinityFilter))[0]?.banlist ?? [];
    expect(february).toContainEqual({ cardId: '1', status: 'score', score: 0.5, date: '2026-01-01' });
    expect(february).toContainEqual({ cardId: '2', status: 'banned', date: '2026-01-01' });
    expect(february.some(item => item.cardId === '2' && item.status === 'score')).toBe(false);

    await apply(local, '2026-03-02');
    const march = (await local.select().from(Format).where(trinityFilter))[0]?.banlist ?? [];
    expect(march).not.toContainEqual(expect.objectContaining({ cardId: '1' }));
    expect(march).toContainEqual({ cardId: '2', status: 'banned', date: '2026-01-01' });

    expect((await local.select().from(Format).where(goatFilter))[0]?.banlist).toEqual(goatStatic);
    await publish(local, remote);
    expect((await remote.select().from(RemoteFormat).where(remoteTrinityFilter))[0]?.banlist).toEqual(remoteTrinity);
  } finally {
    setLocalDatabaseUrlOverride(previous);
    for (const id of ids) {
      await remove(local, id);
    }
    await apply(local, '2026-03-02');
    await local.update(Format).set({ banlist: originalTrinity }).where(trinityFilter);
    await local.update(Format).set({ banlist: originalGoat }).where(goatFilter);
    await remote.update(RemoteFormat).set({ banlist: remoteTrinity }).where(remoteTrinityFilter);
    await Promise.all([local.$client.end(), remote.$client.end()]);
  }
});
