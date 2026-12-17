import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createDb } from '@tcg-cards/db';
import { eq } from 'drizzle-orm';
import {
  CardCorpusChange,
  CardCorpusImport,
  CardCorpusMetadata,
} from '@tcg-cards/db/schema/local/pokemon';

import { closeLocalDb } from '../../hearthstone/hsdata-local-db';
import { setLocalDatabaseUrlOverride, setPathOverride } from '../../../runtime-config';
import { getTask, TaskBoundarySignal } from '../../../../task/registry';
import type { TaskStageContext } from '../../../../task/registry';
import '../../../../task/pokemon.task';
import { hashJson } from './canonical';
import { cardCorpusImporterVersion, cardCorpusImportTaskType } from './constants';
import { DiagnosticCollector } from './diagnostics';

// Set PTCG_CARDCORPUS_TEST_DATABASE_URL to a disposable database with the local migrations applied.
const testDatabase = process.env.PTCG_CARDCORPUS_TEST_DATABASE_URL;
const database = testDatabase ? createDb(testDatabase) : null;
const roots: string[] = [];

/** Runs one git command in a test repository. */
function git(repo: string, args: string[]): string {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    env:      { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || `git ${args.join(' ')} failed`);
  }
  return result.stdout.trim();
}

/** Writes one repository file, creating its parent directories. */
function writeFile(repo: string, path: string, content: string): void {
  const target = join(repo, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}

/** Commits the current test repository state and returns its full commit identifier. */
function commitAll(repo: string, message = 'commit'): string {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '--allow-empty', '-m', message]);
  return git(repo, ['rev-parse', 'HEAD']);
}

/** Creates a temporary data root removed after the test. */
function createRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'ptcg-cardcorpus-import-'));
  roots.push(root);
  return root;
}

/** Minimal valid metadata manifest fixture. */
function manifestFixture() {
  return {
    name:        'CardCorpus',
    description: 'Fixture dataset',
    version:     '2.0.0',
    extra:       'kept',
    pictures:    { sized: 'https://img.example/{width}/{id}', widths: [240] },
    prices:      {
      latest:  'https://prices.example/{set}',
      sets:    'https://prices.example/sets?sets={sets}',
      history: 'https://prices.example/history/{set}/{card}',
      rates:   'https://prices.example/rates',
      schemas: { latest: 'a', sets: 'b', history: 'c', rates: 'd' },
    },
    docs:         { guide: 'docs/guide.md', reference: 'docs/reference.md' },
    marketplaces: { tcgplayer: 'https://tcgplayer.example/{product}', cardmarket: 'https://cardmarket.example/{product}' },
    catalogs:     [{
      id:           'english',
      name:         'English',
      language:     'en',
      languages:    ['en'],
      setCount:     1,
      cardCount:    2,
      variantCount: 3,
    }],
    counts:   { setCount: 1, cardCount: 2 },
    files:    [{ file: 'index.json', schema: 'schema/index.schema.json' }],
    pointers: { set: { file: 'sets/{id}.json', path: [] } },
  };
}

/** Minimal valid vocabulary fixture. */
function vocabularyFixture() {
  return {
    role: {
      standard: { label: 'Standard copy', description: 'Ordinary copy.', useCount: 1, extra: 'kept' },
    },
    differs:      {},
    finish:       {},
    material:     {},
    edition:      { first_edition: { label: '1st Edition', mark: 'first_edition', order: 1, useCount: 1 } },
    stamp:        {},
    errorState:   {},
    distribution: {},
    rarity:       {},
    rarityTier:   {},
    catalog:      { english: { label: 'English', short: 'EN', language: 'en', order: 1, useCount: 1 } },
    language:     { en: { label: 'English', catalog: 'english', codeMark: 'EN', useCount: 1 } },
    setType:      {},
    setLink:      {},
    cardType:     {},
    piece:        {},
  };
}

/** Minimal valid eras fixture. */
function erasFixture() {
  return {
    eraCount: 1,
    eras:     [{
      catalog:  'english',
      id:       'english/original-series',
      name:     'Original Series',
      position: 300,
      sets:     [{ $kind: 'set', id: 'english/base-set' }],
    }],
  };
}

/** Minimal valid lines fixture. */
function linesFixture() {
  return {
    lineCount: 1,
    lines:     [{
      id:      'english/trainer-deck',
      catalog: 'english',
      name:    'Trainer Deck',
      sets:    [
        { $kind: 'set', id: 'english/trainer-deck-a', name: 'Trainer Deck A', part: 'A' },
        { $kind: 'set', id: 'english/trainer-deck-b', name: 'Trainer Deck B', part: 'B' },
      ],
    }],
  };
}

/** Minimal valid collections fixture. */
function collectionsFixture() {
  return {
    collections: [{
      id:          'sample-collection',
      title:       'Sample Collection',
      updated:     '2026-01-01',
      description: 'A sample.',
      coverage:    'Everything.',
      sections:    [{
        id:          'section',
        title:       'Section',
        description: { text: 'Section text.' },
        variants:    [{
          $kind:    'card',
          set:      'english/base-set',
          id:       '001',
          language: 'en',
        }],
      }],
    }],
  };
}

/** Minimal valid formats fixture. */
function formatsFixture() {
  return {
    asOf:         '2026-01-01',
    catalogCount: 1,
    catalogs:     [{
      catalog:   'english',
      organizer: 'Play! Pokémon',
      formats:   [{
        id:    'standard',
        name:  'Standard',
        marks: ['H'],
        since: '2026-01-01',
      }],
    }],
  };
}

/** Full metadata file set for one test commit. */
function metadataFiles() {
  return {
    'v1/index.json':       manifestFixture(),
    'v1/vocabulary.json':  vocabularyFixture(),
    'v1/eras.json':        erasFixture(),
    'v1/lines.json':       linesFixture(),
    'v1/collections.json': collectionsFixture(),
    'v1/formats.json':     formatsFixture(),
  };
}

/** Creates a temporary CardCorpus repository with one initial metadata commit. */
function createRepository(files = metadataFiles()): { root: string, repo: string, commit: string } {
  const root = createRoot();
  const repo = join(root, 'pokemon-card-dataset');
  mkdirSync(repo, { recursive: true });
  git(repo, ['init', '-q']);
  git(repo, ['config', 'user.name', 'CardCorpus Test']);
  git(repo, ['config', 'user.email', 'cardcorpus@example.com']);
  git(repo, ['config', 'commit.gpgsign', 'false']);
  for (const [path, value] of Object.entries(files)) {
    writeFile(repo, path, JSON.stringify(value, null, 2));
  }
  return { root, repo, commit: commitAll(repo, 'initial') };
}

/** Writes updated metadata files and commits them as a new revision. */
function commitMetadata(repo: string, updates: Record<string, unknown>): string {
  for (const [path, value] of Object.entries(updates)) {
    writeFile(repo, path, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  }
  return commitAll(repo, 'update');
}

/** Inputs for one task-stage test invocation. */
interface RunOptions {
  root:          string;
  params?:       Record<string, unknown>;
  taskRunId?:    string;
  onCheckpoint?: (token: Record<string, unknown>) => Promise<void> | void;
  result?:       { value: Record<string, unknown> | null };
}

/** Runs the registered desktop CardCorpus task stage with test controls. */
async function runImportTask(options: RunOptions) {
  const definition = (await getTask(cardCorpusImportTaskType).load!()).default;
  const params = options.params ?? {};
  const stages = await definition.stages(params);
  const stage = stages[0]!;
  const taskRunId = options.taskRunId ?? crypto.randomUUID();
  const prepared = await stage.prepare?.({ taskRunId, params });
  if (prepared) {
    stage.total = prepared.total;
  }
  const progress: unknown[] = [];
  const checkpoints: Record<string, unknown>[] = [];
  let savedResult: Record<string, unknown> | null = null;
  const context: TaskStageContext = {
    taskRunId,
    params,
    signal: new AbortController().signal,
    async progress(update) {
      progress.push(update);
    },
    async checkpoint(token, update) {
      checkpoints.push(token);
      await options.onCheckpoint?.(token);
      if (update) progress.push(update);
    },
    async saveResult(result) {
      savedResult = result;
      if (options.result) options.result.value = result;
    },
  };
  await stage.run(context);
  return { taskRunId, result: savedResult as Record<string, unknown> | null, progress, checkpoints };
}

/** Reads metadata rows keyed by kind from the isolated test database. */
async function readMetadataMap() {
  const rows = await database!.select().from(CardCorpusMetadata);
  return new Map(rows.map(row => [row.kind, row]));
}

/** Lists all import rows for a test assertion. */
async function allImports() {
  return database!.select().from(CardCorpusImport);
}

/** Lists all recorded change rows. */
async function allChanges() {
  return database!.select().from(CardCorpusChange);
}

beforeEach(async () => {
  if (!database) return;
  await database.$client`TRUNCATE pokemon_data.cardcorpus_changes, pokemon_data.cardcorpus_imports, pokemon_data.cardcorpus_metadata`;
});

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

afterAll(async () => {
  await closeLocalDb();
  setPathOverride('pokemon.data', null);
  setLocalDatabaseUrlOverride(null);
  await database?.$client.end();
});

describe('CardCorpus metadata import task', () => {
  test.skipIf(!testDatabase)('imports the metadata baseline from the fixed commit and records versions and metrics', async () => {
    const { root, repo, commit } = createRepository();
    const files = metadataFiles();
    const expectedBytes = Object.values(files)
      .map(value => Buffer.byteLength(JSON.stringify(value, null, 2)))
      .reduce((sum, size) => sum + size, 0);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root });
    expect(run.result).not.toBeNull();
    const result = run.result as {
      dryRun:        boolean;
      commit:        string;
      schemaVersion: string;
      tables: Array<{
        table:   string;
        status:  string;
        counts:  { inserted: number, updated: number, deleted: number, unchanged: number };
        timings: { fileCount: number, byteCount: number, parseMs: number, stageMs: number, mergeMs: number, totalMs: number };
      }>;
    };
    expect(result.dryRun).toBe(false);
    expect(result.commit).toBe(commit);
    expect(result.schemaVersion).toBe('2.0.0');
    expect(result.tables).toHaveLength(1);
    expect(result.tables[0]).toMatchObject({
      table:   'metadata',
      status:  'completed',
      counts:  { inserted: 6, updated: 0, deleted: 0, unchanged: 0 },
      timings: { fileCount: 6 },
    });
    expect(result.tables[0]!.timings.byteCount).toBe(expectedBytes);
    expect(result.tables[0]!.timings.parseMs).toBeGreaterThanOrEqual(0);
    expect(result.tables[0]!.timings.stageMs).toBeGreaterThanOrEqual(0);
    expect(result.tables[0]!.timings.mergeMs).toBeGreaterThanOrEqual(0);
    expect(result.tables[0]!.timings.totalMs).toBeGreaterThanOrEqual(0);

    const metadata = await readMetadataMap();
    expect(metadata.size).toBe(6);
    for (const [path, value] of Object.entries(files)) {
      const kind = path.replace(/^v1\//, '').replace(/\.json$/, '');
      const row = metadata.get(kind);
      expect(row).toBeDefined();
      expect(row!.data).toEqual(value);
      expect(row!.hash).toBe(hashJson(value));
      expect(row!.hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(metadata.get('index')?.data.extra).toBe('kept');

    const imports = await allImports();
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({
      taskRunId:        run.taskRunId,
      tableName:        'metadata',
      commit,
      structureVersion: '2.0.0',
      importerVersion:  cardCorpusImporterVersion,
      dryRun:           false,
      status:           'completed',
      insertedCount:    6,
      updatedCount:     0,
      deletedCount:     0,
      unchangedCount:   0,
      fileCount:        6,
      byteCount:        expectedBytes,
      error:            null,
      diagnostics:      [],
    });
    expect(imports[0]!.startedAt).toBeInstanceOf(Date);
    expect(imports[0]!.finishedAt).toBeInstanceOf(Date);
    expect(await allChanges()).toHaveLength(0);

    // A follow-up run with the same commit and importer version skips without rewriting.
    const skipped = await runImportTask({ root });
    const skippedTable = (skipped.result as { tables: Array<{ status: string, counts: Record<string, number> }> }).tables[0]!;
    expect(skippedTable.status).toBe('skipped');
    expect(skippedTable.counts).toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 0 });
    const skippedImport = (await allImports()).find(row => row.taskRunId === skipped.taskRunId);
    expect(skippedImport?.status).toBe('skipped');
    expect(await allChanges()).toHaveLength(0);
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(commit);
  });

  test.skipIf(!testDatabase)('skips only when commit and importer version match, while force and importer upgrade reread', async () => {
    const { root, repo, commit } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const first = await runImportTask({ root });
    expect((first.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('completed');

    const second = await runImportTask({ root });
    expect((second.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('skipped');

    // Upgrade the importer version on the latest successful row and rerun: it must reread.
    await database!.update(CardCorpusImport).set({ importerVersion: 'old-importer:v0' });
    const upgraded = await runImportTask({ root });
    expect((upgraded.result as { tables: Array<{ status: string, counts: Record<string, number> }> }).tables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 6 },
    });

    const forced = await runImportTask({ root, params: { force: true } });
    expect((forced.result as { tables: Array<{ status: string, counts: Record<string, number> }> }).tables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 6 },
    });
    expect(await allChanges()).toHaveLength(0);
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe(commit);

    const latest = await database!.select().from(CardCorpusImport);
    expect(latest).toHaveLength(4);
    expect(latest.filter(row => row.status === 'completed')).toHaveLength(3);
  });

  test.skipIf(!testDatabase)('previews same-commit differences without writing formal data, changes, baselines or success versions', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const previewFirst = await runImportTask({ root, params: { dryRun: true } });
    const previewTable = previewFirst.result as {
      dryRun: boolean;
      tables: Array<{ status: string, counts: Record<string, number> }>;
    };
    expect(previewTable.dryRun).toBe(true);
    expect(previewTable.tables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 6, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(await readMetadataMap()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);
    const previewImports = await allImports();
    expect(previewImports).toHaveLength(1);
    expect(previewImports[0]?.dryRun).toBe(true);
    expect(previewImports[0]?.status).toBe('completed');

    // Preview must not consume the first-import baseline.
    const baseline = await runImportTask({ root });
    expect((baseline.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 6, updated: 0, deleted: 0, unchanged: 0 });
    expect(await allChanges()).toHaveLength(0);
    const realSuccesses = (await allImports()).filter(row => row.status === 'completed' && !row.dryRun);
    expect(realSuccesses).toHaveLength(1);

    // Introduce a local deviation without moving the source commit.
    const staleData = { stale: true };
    const staleHash = hashJson(staleData);
    await database!.update(CardCorpusMetadata)
      .set({ data: staleData, hash: staleHash })
      .where(eq(CardCorpusMetadata.kind, 'formats'));

    const sameVersionPreview = await runImportTask({ root, params: { dryRun: true } });
    expect((sameVersionPreview.result as {
      tables: Array<{ counts: Record<string, number> }>;
    }).tables[0]?.counts).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    // Preview reports the predicted change but leaves the local row untouched.
    expect((await readMetadataMap()).get('formats')?.hash).toBe(staleHash);
    expect(await allChanges()).toHaveLength(0);
    expect((await allImports()).filter(row => row.status === 'completed' && !row.dryRun)).toHaveLength(1);

    // A normal import now sees the same version and skips; forced import repairs the row and records the change.
    const skipped = await runImportTask({ root });
    expect((skipped.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('skipped');
    const repaired = await runImportTask({ root, params: { force: true } });
    expect((repaired.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    expect((await readMetadataMap()).get('formats')?.data).toEqual(formatsFixture());
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'metadata',
      sourceKey:  { kind: 'formats' },
      changeType: 'updated',
      beforeHash: staleHash,
      afterHash:  hashJson(formatsFixture()),
    });
    expect(git(repo, ['rev-parse', 'HEAD'])).toBe((await database!.select().from(CardCorpusImport))[0]!.commit);
  });

  test.skipIf(!testDatabase)('records per-object changes, ignores key order, detects array order, hard-deletes and keeps history', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    await runImportTask({ root });

    // Object key order changes do not alter the canonical hash.
    const vocab = vocabularyFixture();
    const reorderedVocabulary = {
      piece:        vocab.piece,
      cardType:     vocab.cardType,
      setLink:      vocab.setLink,
      setType:      vocab.setType,
      language:     vocab.language,
      catalog:      vocab.catalog,
      rarityTier:   vocab.rarityTier,
      rarity:       vocab.rarity,
      distribution: vocab.distribution,
      errorState:   vocab.errorState,
      stamp:        vocab.stamp,
      edition:      vocab.edition,
      material:     vocab.material,
      finish:       vocab.finish,
      differs:      vocab.differs,
      role:         vocab.role,
    };
    await commitMetadata(repo, { 'v1/vocabulary.json': reorderedVocabulary });
    const afterKeyOrder = await runImportTask({ root });
    expect((afterKeyOrder.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 0, deleted: 0, unchanged: 6 });
    expect(await allChanges()).toHaveLength(0);

    // Array order changes are meaningful, and a disappeared local row is hard-deleted with a history row.
    const legacyData = { legacy: true };
    const legacyHash = hashJson(legacyData);
    await database!.insert(CardCorpusMetadata).values({ kind: 'legacy', data: legacyData, hash: legacyHash });

    const changedFormats = formatsFixture();
    changedFormats.asOf = '2026-02-02';
    const changedLines = linesFixture();
    changedLines.lines[0]!.sets.reverse();
    const commit3 = await commitMetadata(repo, {
      'v1/formats.json': changedFormats,
      'v1/lines.json':   changedLines,
    });
    const changed = await runImportTask({ root });
    expect((changed.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 2, deleted: 1, unchanged: 4 });

    const metadata = await readMetadataMap();
    expect(metadata.size).toBe(6);
    expect(metadata.has('legacy')).toBe(false);
    expect(metadata.get('formats')?.data).toEqual(changedFormats);
    expect(metadata.get('lines')?.data).toEqual(changedLines);

    const imports = await allImports();
    const changedImport = imports.find(row => row.taskRunId === changed.taskRunId)!;
    expect(changedImport).toMatchObject({
      commit:         commit3,
      status:         'completed',
      insertedCount:  0,
      updatedCount:   2,
      deletedCount:   1,
      unchangedCount: 4,
    });
    const changes = await allChanges();
    const latestChanges = changes.filter(row => row.importId === changedImport.id);
    expect(latestChanges).toHaveLength(3);
    expect(latestChanges.find(row => row.sourceKey.kind === 'formats')).toMatchObject({
      changeType: 'updated',
      beforeHash: hashJson(formatsFixture()),
      afterHash:  hashJson(changedFormats),
    });
    expect(latestChanges.find(row => row.sourceKey.kind === 'lines')).toMatchObject({
      changeType: 'updated',
      beforeHash: hashJson(linesFixture()),
      afterHash:  hashJson(changedLines),
    });
    expect(latestChanges.find(row => row.sourceKey.kind === 'legacy')).toMatchObject({
      changeType: 'deleted',
      beforeHash: legacyHash,
      afterHash:  null,
    });

    // Deleting a local row and forcing a reimport records an insert without dropping earlier history.
    await database!.delete(CardCorpusMetadata).where(eq(CardCorpusMetadata.kind, 'eras'));
    const restored = await runImportTask({ root, params: { force: true } });
    expect((restored.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 1, updated: 0, deleted: 0, unchanged: 5 });
    expect((await readMetadataMap()).get('eras')?.data).toEqual(erasFixture());
    const allAfterRestore = await allChanges();
    expect(allAfterRestore).toHaveLength(4);
    const insertedChange = allAfterRestore.find(row => row.changeType === 'inserted');
    expect(insertedChange).toMatchObject({
      sourceKey:  { kind: 'eras' },
      beforeHash: null,
      afterHash:  hashJson(erasFixture()),
    });
  });

  test.skipIf(!testDatabase)('records declared count mismatches as bounded warnings while using actual rows', async () => {
    const files = metadataFiles();
    files['v1/eras.json'].eraCount = 2;
    const { root } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root });
    expect((run.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('completed');
    const row = (await database!.select().from(CardCorpusImport))[0]!;
    expect(row.diagnostics).toEqual([{
      type:    'count_mismatch',
      total:   1,
      samples: [{
        file:     'v1/eras.json',
        recordId: 'eraCount',
        reason:   '声明 2 个时代，实际 1 个。',
      }],
    }]);
    expect((await readMetadataMap()).size).toBe(6);
  });

  test.skipIf(!testDatabase)('fails on parse errors, keeps formal data and history, and stops without resuming', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root });
    const before = await readMetadataMap();

    const brokenCommit = await commitMetadata(repo, { 'v1/vocabulary.json': '{broken' });
    const failedTaskRunId = crypto.randomUUID();
    await expect(runImportTask({ root, taskRunId: failedTaskRunId })).rejects.toThrow('v1/vocabulary.json');

    const failedImport = (await allImports()).find(row => row.taskRunId === failedTaskRunId)!;
    expect(failedImport).toMatchObject({
      commit:         brokenCommit,
      status:         'failed',
      insertedCount:  0,
      updatedCount:   0,
      deletedCount:   0,
      unchangedCount: 0,
    });
    expect(failedImport.error).toContain('v1/vocabulary.json');
    const afterFailure = await readMetadataMap();
    expect(afterFailure.size).toBe(before.size);
    for (const [kind, row] of before) {
      expect(afterFailure.get(kind)?.hash).toBe(row.hash);
    }
    expect(await allChanges()).toHaveLength(0);

    // The next invocation starts from scratch and completes against a fixed new commit.
    const changedVocabulary = vocabularyFixture();
    changedVocabulary.role.standard!.label = 'Standard copy revised';
    const fixedCommit = await commitMetadata(repo, { 'v1/vocabulary.json': changedVocabulary });
    const rerun = await runImportTask({ root });
    expect((rerun.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    expect((await readMetadataMap()).get('vocabulary')?.data).toEqual(changedVocabulary);
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      sourceKey:  { kind: 'vocabulary' },
      changeType: 'updated',
      beforeHash: hashJson(vocabularyFixture()),
      afterHash:  hashJson(changedVocabulary),
    });
    expect((await allImports()).some(row => row.taskRunId === failedTaskRunId && row.status === 'failed')).toBe(true);
    expect((await database!.select().from(CardCorpusImport)).some(row => row.commit === fixedCommit && row.status === 'completed')).toBe(true);
  });

  test.skipIf(!testDatabase)('cancels during staging before merging, keeps earlier rows, and a rerun completes normally', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root });
    const baseline = await readMetadataMap();

    const changedFormats = formatsFixture();
    changedFormats.asOf = '2026-03-03';
    const commit2 = await commitMetadata(repo, { 'v1/formats.json': changedFormats });

    const canceledTaskRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      taskRunId: canceledTaskRunId,
      onCheckpoint(token) {
        if (token.phase === 'stage') {
          throw new TaskBoundarySignal('cancel');
        }
      },
    })).rejects.toThrow(TaskBoundarySignal);

    const canceledImport = (await allImports()).find(row => row.taskRunId === canceledTaskRunId)!;
    expect(canceledImport).toMatchObject({
      commit: commit2,
      status: 'not_run',
      error:  null,
    });
    expect(canceledImport.finishedAt).toBeNull();
    const afterCancel = await readMetadataMap();
    for (const [kind, row] of baseline) {
      expect(afterCancel.get(kind)?.hash).toBe(row.hash);
    }
    expect(await allChanges()).toHaveLength(0);

    // Cancellation is not resumed; a fresh task reads the commit again and completes.
    const rerun = await runImportTask({ root });
    expect((rerun.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    expect((await readMetadataMap()).get('formats')?.data).toEqual(changedFormats);
    expect(await allChanges()).toHaveLength(1);
  });

  test.skipIf(!testDatabase)('waits for the merge transaction to commit before settling cancellation', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root });

    const changedFormats = formatsFixture();
    changedFormats.asOf = '2026-04-04';
    const commit2 = await commitMetadata(repo, { 'v1/formats.json': changedFormats });

    const canceledTaskRunId = crypto.randomUUID();
    let observedAfterMerge = false;
    await expect(runImportTask({
      root,
      taskRunId: canceledTaskRunId,
      onCheckpoint(token) {
        if (token.phase === 'merged') {
          observedAfterMerge = true;
          throw new TaskBoundarySignal('cancel');
        }
      },
    })).rejects.toThrow(TaskBoundarySignal);
    expect(observedAfterMerge).toBe(true);

    const completedImport = (await allImports()).find(row => row.taskRunId === canceledTaskRunId)!;
    expect(completedImport).toMatchObject({
      commit:         commit2,
      status:         'completed',
      updatedCount:   1,
      unchangedCount: 5,
    });
    expect(completedImport.finishedAt).toBeInstanceOf(Date);
    expect((await readMetadataMap()).get('formats')?.data).toEqual(changedFormats);
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      importId:   completedImport.id,
      changeType: 'updated',
      sourceKey:  { kind: 'formats' },
    });
  });

  test('diagnostics retain totals while capping samples at 20', () => {
    const collector = new DiagnosticCollector();
    for (let index = 0; index < 25; index++) {
      collector.add('broken_reference', {
        file:     `v1/file-${index}.json`,
        recordId: `record-${index}`,
        reason:   'missing target',
      });
    }
    const groups = collector.list();
    expect(groups).toHaveLength(1);
    expect(groups[0]?.total).toBe(25);
    expect(groups[0]?.samples).toHaveLength(20);
    expect(groups[0]?.samples[0]?.recordId).toBe('record-0');
    expect(groups[0]?.samples[19]?.recordId).toBe('record-19');
  });
});
