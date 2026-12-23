import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq, sql } from 'drizzle-orm';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import { Card, CardLocalization } from '@tcg-cards/db/schema/shared/pokemon/card';
import { Print } from '@tcg-cards/db/schema/shared/pokemon/print';
import { Set as PokemonSet, SetLocalization } from '@tcg-cards/db/schema/shared/pokemon/set';
import {
  Species,
  SpeciesForm,
  SpeciesLocalization,
} from '@tcg-cards/db/schema/shared/pokemon/species';
import { SearchCard as PokemonSearchCard } from '@tcg-cards/db/schema/shared/pokemon/search';
import {
  PublishBaseline,
  PublishBatch,
  PublishBatchRow,
} from '@tcg-cards/db/schema/local/pokemon';
import { PublishLedger } from '@tcg-cards/db/schema/remote/publish';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import { searchPublicationManifest } from '@tcg-cards/model/search/publication';

import { resolvePokemonPublishTarget } from '../runtime/desktop-database';
import { closeLocalDb } from '../local-db';
import { activateSearchPublication, loadPokemonSearchProjectionRows } from '../search-publication';
import {
  readLocalDatabaseUrl,
  readPublishTargets,
  setLocalDatabaseUrlOverride,
  setPublishTargets,
} from '../../runtime-config';
import {
  getIncompletePokemonPublishBatch,
  listPokemonPublishBatches,
  publishPokemonData,
} from './publish';
import type { PokemonPublishProgress } from './publish-progress';
import { persistPreparedReleaseHash } from '../search-publication/release-hash';
import { rebuildPokemonSearchData } from './search-data';
import { publishPokemonSearchProjection } from './search-publish';

// Disposable databases only: PTCG_PUBLISH_TEST_ORIGIN points at a server whose
// pokemon_publish_local_test (local migrations) and pokemon_publish_remote_test
// (remote migrations) databases start empty after each test cleanup.
const origin = process.env.PTCG_PUBLISH_TEST_ORIGIN;
const describePostgres = origin == null ? describe.skip : describe;
const localUrl = origin == null ? '' : `${origin}/pokemon_publish_local_test`;
const remoteUrl = origin == null ? '' : `${origin}/pokemon_publish_remote_test`;
const localDb = origin == null ? null : createDb(localUrl);
const remoteDb = origin == null ? null : createDb(remoteUrl);

/** Drizzle database shape shared by local and remote test connections. */
type TestDb = ReturnType<typeof createDb>;

const localClean = `TRUNCATE
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.species_forms,
  pokemon.species_localizations,
  pokemon.species,
  pokemon.search_costs,
  pokemon.search_card_candidate_prints,
  pokemon.search_card_localization_texts,
  pokemon.search_card_localization_moves,
  pokemon.search_card_localizations,
  pokemon.search_card_modifiers,
  pokemon.search_card_attacks,
  pokemon.search_cards,
  public.search_publication_metadata,
  pokemon_data.publish_batch_rows,
  pokemon_data.publish_batches,
  pokemon_data.publish_baselines
CASCADE`;

const remoteClean = `TRUNCATE
  pokemon.prints,
  pokemon.card_localizations,
  pokemon.cards,
  pokemon.set_localizations,
  pokemon.sets,
  pokemon.species_forms,
  pokemon.species_localizations,
  pokemon.species,
  pokemon.search_costs,
  pokemon.search_card_candidate_prints,
  pokemon.search_card_localization_texts,
  pokemon.search_card_localization_moves,
  pokemon.search_card_localizations,
  pokemon.search_card_modifiers,
  pokemon.search_card_attacks,
  pokemon.search_cards,
  public.search_publication_metadata,
  public.publish_ledgers,
  public.publish_stream_registrations
CASCADE`;

const domainTables = [
  'cards',
  'card_localizations',
  'prints',
  'sets',
  'set_localizations',
  'species',
  'species_forms',
  'species_localizations',
];

const printImageResources = {
  defaultKey:        'aa/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.avif',
  finishKeys:        { reverse: 'bb/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.avif' },
  defaultDimensions: { width: 600, height: 840 },
  finishDimensions:  { reverse: { width: 600, height: 840 } },
};

const updatedPrintImageResources = {
  defaultKey:        'cc/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc.avif',
  finishKeys:        { reverse: 'dd/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd.avif' },
  defaultDimensions: { width: 640, height: 896 },
  finishDimensions:  { reverse: { width: 640, height: 896 } },
};

let previousLocalUrl: string | null = null;
let previousTargets: ReturnType<typeof readPublishTargets> = [];
let remoteFingerprint = '';
let devTarget = {
  id:                'dev',
  name:              'dev',
  kind:              'direct' as const,
  connectionString:  remoteUrl,
  targetFingerprint: '',
};

/** Loads every Pokémon domain table ordered by its primary key. */
async function loadDomain(db: TestDb) {
  const [cards, cardLocalizations, prints, sets, setLocalizations, species, speciesForms, speciesLocalizations] = await Promise.all([
    db.select().from(Card),
    db.select().from(CardLocalization),
    db.select().from(Print),
    db.select().from(PokemonSet),
    db.select().from(SetLocalization),
    db.select().from(Species),
    db.select().from(SpeciesForm),
    db.select().from(SpeciesLocalization),
  ]);

  return {
    cards:                [...cards].sort((a, b) => a.cardId.localeCompare(b.cardId)),
    cardLocalizations:    [...cardLocalizations].sort((a, b) => `${a.cardId}:${a.locale}`.localeCompare(`${b.cardId}:${b.locale}`)),
    prints:               [...prints].sort((a, b) => `${a.cardId}:${a.set}:${a.number}:${a.lang}`.localeCompare(`${b.cardId}:${b.set}:${b.number}:${b.lang}`)),
    sets:                 [...sets].sort((a, b) => a.setId.localeCompare(b.setId)),
    setLocalizations:     [...setLocalizations].sort((a, b) => `${a.setId}:${a.lang}`.localeCompare(`${b.setId}:${b.lang}`)),
    species:              [...species].sort((a, b) => a.dex - b.dex),
    speciesForms:         [...speciesForms].sort((a, b) => `${a.dex}:${a.id}`.localeCompare(`${b.dex}:${b.id}`)),
    speciesLocalizations: [...speciesLocalizations].sort((a, b) => `${a.dex}:${a.locale}`.localeCompare(`${b.dex}:${b.locale}`)),
  };
}

/** Counts rows in every table of the requested schemas on one database. */
async function tableRowCounts(db: TestDb, schemas: string[]) {
  const tables = await db.execute<{ schemaname: string, tablename: string }>(sql`
    select schemaname, tablename
    from pg_tables
    where schemaname in (${sql.join(schemas.map(schema => sql`${schema}`), sql`, `)})
    order by schemaname, tablename
  `) as unknown as Array<{ schemaname: string, tablename: string }>;
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const rows = await db.execute<{ count: number }>(sql`
      select count(*)::int as count from ${sql.identifier(table.schemaname)}.${sql.identifier(table.tablename)}
    `) as unknown as Array<{ count: number }>;
    counts[`${table.schemaname}.${table.tablename}`] = rows[0]?.count ?? 0;
  }
  return counts;
}

/** Seeds a representative Pokémon domain dataset into the local database. */
async function seedLocalDomain() {
  const db = localDb!;
  await db.insert(PokemonSet).values({
    setId:       'english/base',
    code:        'BASE',
    type:        'main',
    name:        'Base Set',
    printedSize: 102,
    releaseDate: '1999-01-09',
    langs:       ['en'],
  });
  await db.insert(SetLocalization).values({
    setId: 'english/base',
    lang:  'en',
    name:  'Base Set',
  });
  await db.insert(Species).values({
    dex:        4,
    name:       'Charmander',
    generation: 1,
    category:   'Lizard',
    family:     'charmander',
    types:      ['R'],
  });
  await db.insert(SpeciesForm).values({
    dex:        4,
    id:         'charmander',
    name:       'Charmander',
    generation: 1,
  });
  await db.insert(SpeciesLocalization).values({
    dex:    4,
    locale: 'en',
    name:   'Charmander',
  });
  await db.insert(Card).values([
    { cardId: 'card-a', kind: 'pokemon', hp: 60, types: ['R'], retreat: 1 },
    { cardId: 'card-b', kind: 'trainer', subtype: 'Item' },
  ]);
  await db.insert(CardLocalization).values([
    { cardId: 'card-a', locale: 'en', name: 'Charmander' },
    { cardId: 'card-a', locale: 'ja', name: 'ヒトカゲ' },
    { cardId: 'card-b', locale: 'en', name: 'Potion' },
  ]);
  await db.insert(Print).values([
    {
      cardId:         'card-a',
      set:            'english/base',
      number:         '001/010',
      lang:           'en',
      releaseDate:    '1999-01-09',
      rarity:         'common',
      artists:        ['Mitsuhiro Arita'],
      finishes:       ['normal', 'reverse'],
      imageResources: printImageResources,
    },
    {
      cardId: 'card-a',
      set:    'english/base',
      number: '001/010',
      lang:   'ja',
    },
    {
      cardId: 'card-b',
      set:    'english/base',
      number: '002/010',
      lang:   'en',
    },
  ]);
}

beforeAll(async () => {
  if (origin == null) {
    return;
  }
  previousLocalUrl = readLocalDatabaseUrl();
  previousTargets = readPublishTargets();
  remoteFingerprint = (await resolvePokemonPublishTarget({
    game:             'pokemon',
    target:           'dev',
    connectionString: remoteUrl,
  })).targetFingerprint;
  devTarget = { ...devTarget, targetFingerprint: remoteFingerprint };
});

beforeEach(async () => {
  if (origin == null) {
    return;
  }
  await assertDisposableTestDatabase(localDb!);
  await assertDisposableTestDatabase(remoteDb!);
  await localDb!.$client.unsafe(localClean);
  await remoteDb!.$client.unsafe(remoteClean);
  await seedLocalDomain();
  setLocalDatabaseUrlOverride(localUrl);
  setPublishTargets([devTarget]);
});

afterEach(() => {
  if (origin == null) {
    return;
  }
  setPublishTargets([devTarget]);
});

afterAll(async () => {
  if (origin == null) {
    return;
  }
  await closeLocalDb();
  await Promise.all([
    localDb?.$client.end({ timeout: 1 }),
    remoteDb?.$client.end({ timeout: 1 }),
  ]);
  setLocalDatabaseUrlOverride(previousLocalUrl);
  setPublishTargets(previousTargets);
});

describePostgres('Pokémon domain publication', () => {
  test('publishes the eight domain tables with image facts and records batch, baseline and ledger', async () => {
    const localBefore = await loadDomain(localDb!);
    const first = await publishPokemonData({ target: 'dev', operatorUserId: 'operator-1' });

    expect(first).toMatchObject({
      game:              'pokemon',
      target:            'dev',
      status:            'completed',
      totalRowCount:     13,
      changedRowCount:   13,
      insertedRowCount:  13,
      updatedRowCount:   0,
      unchangedRowCount: 0,
    });
    expect(first.completedAt).not.toBeNull();
    expect(await loadDomain(remoteDb!)).toEqual(localBefore);

    const remotePrint = await remoteDb!.select().from(Print).where(and(
      eq(Print.cardId, 'card-a'),
      eq(Print.lang, 'en'),
    ));
    expect(remotePrint[0]?.imageResources).toEqual(printImageResources);

    const batchRows = await localDb!.select()
      .from(PublishBatchRow)
      .where(eq(PublishBatchRow.batchId, first.batchId));
    expect(batchRows).toHaveLength(13);
    expect(batchRows.every(row => row.status === 'applied')).toBe(true);

    const [batch] = await localDb!.select()
      .from(PublishBatch)
      .where(eq(PublishBatch.id, first.batchId));
    expect(batch?.status).toBe('completed');

    const [baseline] = await localDb!.select()
      .from(PublishBaseline)
      .where(and(eq(PublishBaseline.game, 'pokemon'), eq(PublishBaseline.target, 'dev')));
    expect(baseline).toMatchObject({
      batchId:           first.batchId,
      manifestHash:      first.manifestHash,
      totalRowCount:     first.totalRowCount,
      targetFingerprint: first.targetFingerprint,
    });

    const [ledger] = await remoteDb!.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, 'pokemon'),
        eq(PublishLedger.target, 'dev'),
        eq(PublishLedger.publishType, 'card_data'),
      ));
    expect(ledger).toMatchObject({
      batchId:           first.batchId,
      targetFingerprint: first.targetFingerprint,
      manifestHash:      first.manifestHash,
      totalRowCount:     first.totalRowCount,
      changedRowCount:   first.changedRowCount,
      operatorUserId:    'operator-1',
    });

    const counts = await tableRowCounts(remoteDb!, ['pokemon', 'pokemon_data', 'pokemon_app']);
    const domainNames = new Set(domainTables.map(table => `pokemon.${table}`));
    for (const [name, count] of Object.entries(counts)) {
      if (domainNames.has(name)) {
        expect(count).toBeGreaterThan(0);
      } else {
        expect(count, `${name} must stay empty on the remote`).toBe(0);
      }
    }
    expect(await getIncompletePokemonPublishBatch('dev')).toBeNull();

    const second = await publishPokemonData({ target: 'dev' });
    expect(second).toMatchObject({
      status:               'completed',
      totalRowCount:        13,
      changedRowCount:      0,
      insertedRowCount:     0,
      updatedRowCount:      0,
      unchangedRowCount:    13,
      previousManifestHash: first.manifestHash,
      manifestHash:         first.manifestHash,
    });

    const [ledgerAfterRepeat] = await remoteDb!.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, 'pokemon'),
        eq(PublishLedger.target, 'dev'),
        eq(PublishLedger.publishType, 'card_data'),
      ));
    expect(ledgerAfterRepeat).toMatchObject({
      batchId:         second.batchId,
      manifestHash:    first.manifestHash,
      changedRowCount: 0,
    });

    const [baselineAfterRepeat] = await localDb!.select()
      .from(PublishBaseline)
      .where(and(eq(PublishBaseline.game, 'pokemon'), eq(PublishBaseline.target, 'dev')));
    expect(baselineAfterRepeat?.batchId).toBe(second.batchId);

    const history = await listPokemonPublishBatches(20, 'dev');
    expect(history.map(item => item.batchId)).toEqual(expect.arrayContaining([first.batchId, second.batchId]));
  });

  test('updates only the changed print image facts on re-publish', async () => {
    const first = await publishPokemonData({ target: 'dev' });

    await localDb!.update(Print)
      .set({ imageResources: updatedPrintImageResources, updatedAt: new Date() })
      .where(and(eq(Print.cardId, 'card-a'), eq(Print.lang, 'en')));

    const second = await publishPokemonData({ target: 'dev' });
    expect(second).toMatchObject({
      status:               'completed',
      totalRowCount:        13,
      changedRowCount:      1,
      insertedRowCount:     0,
      updatedRowCount:      1,
      unchangedRowCount:    12,
      previousManifestHash: first.manifestHash,
    });
    expect(second.manifestHash).not.toBe(first.manifestHash);
    expect(await loadDomain(remoteDb!)).toEqual(await loadDomain(localDb!));

    const remotePrint = await remoteDb!.select().from(Print).where(and(
      eq(Print.cardId, 'card-a'),
      eq(Print.lang, 'en'),
    ));
    expect(remotePrint[0]?.imageResources).toEqual(updatedPrintImageResources);
  });

  test('resumes after an interrupted row chunk without advancing the baseline early', async () => {
    const first = await publishPokemonData({ target: 'dev' });
    await localDb!.insert(Card).values(Array.from({ length: 510 }, (_, index) => ({
      cardId: `bulk-${String(index).padStart(4, '0')}`,
      kind:   'pokemon' as const,
    })));

    const pause: PokemonPublishProgress = async (step, done, _total, checkpoint) => {
      if (step === 'publish' && checkpoint && done === 500) {
        throw new Error('pause after first chunk');
      }
    };
    await expect(publishPokemonData({ target: 'dev', onProgress: pause }))
      .rejects.toThrow('pause after first chunk');

    const incomplete = await getIncompletePokemonPublishBatch('dev');
    expect(incomplete?.status).toBe('applying');
    expect(incomplete?.changedRowCount).toBe(510);
    expect(incomplete?.pendingRowCount).toBe(10);

    const appliedRows = await localDb!.select()
      .from(PublishBatchRow)
      .where(and(
        eq(PublishBatchRow.batchId, incomplete!.batchId),
        eq(PublishBatchRow.status, 'applied'),
      ));
    expect(appliedRows).toHaveLength(500);

    const [baselineDuringPause] = await localDb!.select()
      .from(PublishBaseline)
      .where(and(eq(PublishBaseline.game, 'pokemon'), eq(PublishBaseline.target, 'dev')));
    expect(baselineDuringPause?.batchId).toBe(first.batchId);

    const [ledgerDuringPause] = await remoteDb!.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, 'pokemon'),
        eq(PublishLedger.target, 'dev'),
        eq(PublishLedger.publishType, 'card_data'),
      ));
    expect(ledgerDuringPause).toMatchObject({
      batchId:      first.batchId,
      manifestHash: first.manifestHash,
    });

    const remoteCardsDuringPause = await remoteDb!.select().from(Card);
    expect(remoteCardsDuringPause).toHaveLength(502);

    const updates: Parameters<PokemonPublishProgress>[] = [];
    const resumed = await publishPokemonData({
      target:     'dev',
      onProgress: async (...update) => {
        updates.push(update);
      },
    });
    expect(resumed).toMatchObject({
      batchId:          incomplete!.batchId,
      status:           'completed',
      totalRowCount:    523,
      changedRowCount:  510,
      insertedRowCount: 510,
      updatedRowCount:  0,
    });
    expect(updates[0]).toEqual(['prepare', 0, 1]);
    expect(updates.find(([step]) => step === 'publish')).toEqual(['publish', 500, 510]);
    expect(updates.at(-1)).toEqual(['verify', 1, 1]);
    expect(await loadDomain(remoteDb!)).toEqual(await loadDomain(localDb!));

    const [baselineAfterResume] = await localDb!.select()
      .from(PublishBaseline)
      .where(and(eq(PublishBaseline.game, 'pokemon'), eq(PublishBaseline.target, 'dev')));
    expect(baselineAfterResume).toMatchObject({
      batchId:      resumed.batchId,
      manifestHash: resumed.manifestHash,
    });
  });

  test('refuses target drift and remote-only rows without advancing the published baseline', async () => {
    const first = await publishPokemonData({ target: 'dev' });
    setPublishTargets([{ ...devTarget, targetFingerprint: 'wrong' }]);
    await expect(publishPokemonData({ target: 'dev' })).rejects.toThrow('发布目标');

    setPublishTargets([devTarget]);
    await remoteDb!.insert(Card).values({ cardId: 'remote-only', kind: 'pokemon' });
    await expect(publishPokemonData({ target: 'dev' })).rejects.toThrow('远端存在本地没有的数据');

    const [baseline] = await localDb!.select()
      .from(PublishBaseline)
      .where(and(eq(PublishBaseline.game, 'pokemon'), eq(PublishBaseline.target, 'dev')));
    expect(baseline).toMatchObject({
      batchId:      first.batchId,
      manifestHash: first.manifestHash,
    });

    const [ledger] = await remoteDb!.select()
      .from(PublishLedger)
      .where(and(
        eq(PublishLedger.game, 'pokemon'),
        eq(PublishLedger.target, 'dev'),
        eq(PublishLedger.publishType, 'card_data'),
      ));
    expect(ledger).toMatchObject({
      batchId:      first.batchId,
      manifestHash: first.manifestHash,
    });

    const failedBatches = await localDb!.select()
      .from(PublishBatch)
      .where(and(eq(PublishBatch.game, 'pokemon'), eq(PublishBatch.target, 'dev'), eq(PublishBatch.status, 'failed')));
    expect(failedBatches).toHaveLength(2);
  });

  test('publishes the search projection with an unavailable window and matching metadata', async () => {
    await remoteDb!.insert(SearchPublicationMetadata).values({
      game:            'pokemon',
      dataVersion:     'stale-version',
      pgFingerprint:   '0'.repeat(64),
      releaseHash:     null,
      schemaVersion:   1,
      ready:           true,
      plannerMetadata: {},
    });
    const rebuilt = await rebuildPokemonSearchData(localDb!);
    let sawUnavailable = false;
    const result = await publishPokemonSearchProjection({
      local:  localDb!,
      remote: remoteDb!,
      async onProgress({ done, total }) {
        if (!sawUnavailable && done > 0) {
          expect(done).toBeLessThanOrEqual(total);
          const [duringWrite] = await remoteDb!.select().from(SearchPublicationMetadata)
            .where(eq(SearchPublicationMetadata.game, 'pokemon'));
          expect(duringWrite?.ready).toBe(false);
          expect(duringWrite?.dataVersion).toBe('stale-version');
          sawUnavailable = true;
        }
      },
    });

    expect(sawUnavailable).toBe(true);
    expect(result).toMatchObject({
      dataVersion:   rebuilt.dataVersion,
      pgFingerprint: rebuilt.dataVersion,
      releaseHash:   null,
      schemaVersion: 1,
    });
    expect(result.rowCounts.cards).toBe(2);
    expect(result.rowCounts.localizations).toBe(3);

    const [localMeta] = await localDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    const [remoteMeta] = await remoteDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(remoteMeta).toMatchObject({
      game:            'pokemon',
      dataVersion:     localMeta!.dataVersion,
      pgFingerprint:   localMeta!.pgFingerprint,
      releaseHash:     localMeta!.releaseHash,
      schemaVersion:   localMeta!.schemaVersion,
      ready:           true,
      plannerMetadata: {},
    });
    expect(await loadPokemonSearchProjectionRows(remoteDb!)).toEqual(
      await loadPokemonSearchProjectionRows(localDb!),
    );
  });

  test('keeps the remote projection unavailable after an interrupted write and activates on retry', async () => {
    await rebuildPokemonSearchData(localDb!);
    await publishPokemonSearchProjection({ local: localDb!, remote: remoteDb! });

    const controller = new AbortController();
    await expect(publishPokemonSearchProjection({
      local:     localDb!,
      remote:    remoteDb!,
      chunkSize: 1,
      signal:    controller.signal,
      onProgress({ done }) {
        if (done >= 1) {
          controller.abort();
        }
      },
    })).rejects.toThrow('已停止');

    const [interrupted] = await remoteDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(interrupted?.ready).toBe(false);

    const retried = await publishPokemonSearchProjection({ local: localDb!, remote: remoteDb! });
    const [reactivated] = await remoteDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(reactivated).toMatchObject({
      dataVersion:   retried.dataVersion,
      pgFingerprint: retried.pgFingerprint,
      ready:         true,
    });
    expect(await loadPokemonSearchProjectionRows(remoteDb!)).toEqual(
      await loadPokemonSearchProjectionRows(localDb!),
    );
  });

  test('rejects a mismatched local projection before touching remote metadata', async () => {
    await rebuildPokemonSearchData(localDb!);
    await publishPokemonSearchProjection({ local: localDb!, remote: remoteDb! });
    await localDb!.update(SearchPublicationMetadata)
      .set({ pgFingerprint: 'f'.repeat(64) })
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));

    await expect(publishPokemonSearchProjection({ local: localDb!, remote: remoteDb! }))
      .rejects.toThrow('本地宝可梦搜索投影与发布记录不一致');
    const [remoteMeta] = await remoteDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(remoteMeta?.ready).toBe(true);
  });

  test('disables remote activation when the copied projection fingerprint does not match', async () => {
    await rebuildPokemonSearchData(localDb!);
    await publishPokemonSearchProjection({ local: localDb!, remote: remoteDb! });

    await remoteDb!.update(PokemonSearchCard)
      .set({ subtype: 'Tampered' })
      .where(eq(PokemonSearchCard.cardId, 'card-a'));
    await expect(activateSearchPublication(localDb!, remoteDb!, 'pokemon')).resolves.toBe(false);

    const [remoteMeta] = await remoteDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(remoteMeta?.ready).toBe(false);
  });

  test('binds the release hash only to the matching prepared publication profile', async () => {
    const rebuilt = await rebuildPokemonSearchData(localDb!);
    const digest = 'a'.repeat(64);
    const releaseHash = 'd'.repeat(64);
    const manifest = searchPublicationManifest.parse({
      manifestVersion: 1,
      game:            'pokemon',
      dataVersion:     rebuilt.dataVersion,
      schemaVersion:   1,
      releaseHash,
      pgFingerprint:   rebuilt.dataVersion,
      generatedAt:     '2026-12-23T00:00:00.000Z',
      packages:        [{
        role:   'base',
        key:    `/search/pokemon/objects/${digest}.sqlite`,
        sha256: digest,
        bytes:  1,
      }],
    });
    await persistPreparedReleaseHash(manifest);

    const [updated] = await localDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(updated?.releaseHash).toBe(releaseHash);

    await expect(persistPreparedReleaseHash({
      ...manifest,
      dataVersion: 'another-version',
    })).rejects.toThrow('本地搜索投影已变化');
    const [unchanged] = await localDb!.select().from(SearchPublicationMetadata)
      .where(eq(SearchPublicationMetadata.game, 'pokemon'));
    expect(unchanged?.releaseHash).toBe(releaseHash);
  });
});
