import { expect, test } from 'bun:test';
import { createDb } from '@tcg-cards/db';
import { Format } from '@tcg-cards/db/schema/shared/yugioh';
import { initialFormats } from '@tcg-cards/model/yugioh/schema/format';
import { publishFormats } from './format-publish';
import { readLocalDatabaseUrl, readPublishTargets, setLocalDatabaseUrlOverride, setPublishTargets } from '../../runtime-config';
import { resolveYugiohPublishTarget } from '../runtime/desktop-database';
import type { ReportProgress } from './publish-progress';
import { publishYugiohCards } from './cards-publish';

// Disposable databases only: local03 has 503 cards, remote03 and remote04 start empty.
const origin = process.env.YUGIOH_PUBLISH_TEST_ORIGIN;
test.skipIf(!origin)('isolates account and direct publications and refuses direct identity drift', async () => {
  const previous = readLocalDatabaseUrl();
  const targets = readPublishTargets();
  const connectionString = origin + '/remote04';
  const direct = await resolveYugiohPublishTarget({ connectionString, game: 'yugioh', target: 'dev' });
  const dev = { ...direct, id: 'dev', name: 'dev', kind: 'direct' as const, connectionString };
  const prod = {
    id:                'prod',
    name:              'prod',
    kind:              'account' as const,
    connectionString:  origin + '/remote03',
    targetFingerprint: 'issued',
  };

  try {
    setLocalDatabaseUrlOverride(origin + '/local03');
    setPublishTargets([prod, dev]);
    /** Simulates a pause after the first durable card chunk. */
    const interrupted: ReportProgress = async (step, done, _total, checkpoint) => {
      if (step === 'cards' && done === 500 && checkpoint) {
        throw new Error('pause after first chunk');
      }
    };
    await expect(publishYugiohCards({ target: 'prod', onProgress: interrupted })).rejects.toThrow('pause after first chunk');
    const updates: Parameters<ReportProgress>[] = [];
    /** Records the first visible count after resuming. */
    const onProgress: ReportProgress = async (...update) => {
      updates.push(update);
    };
    expect((await publishYugiohCards({ target: 'prod', onProgress })).insertedRowCount).toBe(503);
    expect(updates.find(([step]) => step === 'cards')).toEqual(['cards', 500, 503]);
    expect([...new Set(updates.map(([step]) => step))]).toEqual(['prepare', 'cards', 'search', 'verify']);
    expect(updates.at(-1)).toEqual(['verify', 1, 1]);
    expect((await publishYugiohCards({ target: 'dev' })).insertedRowCount).toBe(503);
    expect((await publishYugiohCards({ target: 'prod' })).unchangedRowCount).toBe(503);
    setPublishTargets([{ ...dev, targetFingerprint: 'wrong' }]);
    await expect(publishYugiohCards({ target: 'dev' })).rejects.toThrow('发布目标');
  } finally {
    setLocalDatabaseUrlOverride(previous);
    setPublishTargets(targets);
  }
});

test.skipIf(!origin)('publishes all format fields atomically while retaining remote-only formats', async () => {
  const local = createDb(origin + '/local03');
  const remote = createDb(origin + '/remote03');
  const first = initialFormats[0]!;
  const second = initialFormats[1]!;
  const extra = initialFormats[2]!;
  const updated = {
    ...first,
    tags:     ['official'],
    sets:     ['base'],
    birthday: '2025-01-01',
    banlist:  [{ cardId: '1', status: 'banned' as const, date: '2025-01-01' }],
  };
  try {
    await local.insert(Format).values([updated, second]);
    await remote.insert(Format).values([first, extra]);
    await expect(publishFormats(local, remote, async (name, done) => {
      if (name === 'formats' && done === 1) {
        throw new Error('stop');
      }
    })).rejects.toThrow('stop');
    expect(await remote.select().from(Format)).toEqual(expect.arrayContaining([first, extra]));
    const updates: Parameters<ReportProgress>[] = [];
    /** Records the publication counters. */
    const progress: ReportProgress = async (...update) => {
      updates.push(update);
    };
    expect(await publishFormats(local, remote, progress)).toEqual({ formatCount: 2 });
    expect(await remote.select().from(Format)).toEqual(expect.arrayContaining([updated, second, extra]));
    expect(updates.at(-1)).toEqual(['formats', 2, 2]);
  } finally {
    await Promise.all([local.$client.end(), remote.$client.end()]);
  }
});
