import { expect, test } from 'bun:test';
import { call } from '@orpc/server';
import { yugiohAnnouncementRouter as router } from '../../orpc/yugioh-announcement';
import { readLocalDatabaseUrl, setLocalDatabaseUrlOverride } from '../../runtime-config';
import { createDb } from '@tcg-cards/db';
import { Card } from '@tcg-cards/db/schema/local/yugioh';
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
    expect(await publish(local, remote, true)).toMatchObject({ announcementCount: 1, itemCount: 1, dryRun: true });
    expect(await get(remote, id)).toBeNull();
    await publish(local, remote);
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
