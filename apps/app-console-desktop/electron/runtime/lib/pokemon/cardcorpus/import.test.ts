import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createDb } from '@tcg-cards/db';
import { eq } from 'drizzle-orm';
import {
  CardCorpusCard,
  CardCorpusChange,
  CardCorpusImport,
  CardCorpusMetadata,
  CardCorpusSet,
  CardCorpusText,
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

/** Minimal valid card fixture with leading-zero identifiers and a full variant array. */
function cardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:          'card',
    set:            'english/base-set',
    id:             '007',
    name:           'Squirtle',
    englishName:    'Squirtle',
    number:         { printed: '007/102', short: '007' },
    rarity:         'Common',
    cardType:       'pokemon',
    language:       'en',
    released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00007' },
    credit:         'Ken Sugimori',
    artists:        [{ $kind: 'artist', id: 'ken-sugimori', name: 'Ken Sugimori' }],
    picture:        { front: { image: 'c'.repeat(32) } },
    defaultVariant: 'plain',
    variants:       [
      { id: 'plain', name: 'Plain', role: 'standard', finish: 'non_holo' },
      { id: 'reverse', name: 'Reverse holo', role: 'parallel', finish: 'reverse_holo' },
    ],
    extraCardField: 'kept',
    ...overrides,
  };
}

/** Second card fixture with one variant. */
function secondCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:          'card',
    set:            'english/base-set',
    id:             '012',
    name:           'Blastoise',
    englishName:    'Blastoise',
    number:         { printed: '012/102', short: '012' },
    rarity:         'Holo Rare',
    cardType:       'pokemon',
    language:       'en',
    released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00012' },
    defaultVariant: 'holo',
    variants:       [{ id: 'holo', name: 'Holo', role: 'standard', finish: 'holo' }],
    ...overrides,
  };
}

/** Minimal valid set listing fixture for one catalog. */
function setListingFixture(overrides: Record<string, unknown> = {}) {
  return {
    catalog:  'english',
    setCount: 1,
    sets:     [{
      id:           'english/base-set',
      catalog:      'english',
      name:         'Base Set',
      englishName:  'Base Set',
      era:          { $kind: 'era', id: 'english/original-series', name: 'Original Series' },
      type:         'expansion',
      language:     'en',
      printedTotal: 2,
      actualTotal:  2,
      cardCount:    2,
      released:     { date: '1999-01-09' },
      code:         'BS',
      logo:         'a'.repeat(32),
      symbol:       'b'.repeat(32),
      linkCount:    0,
      extraSummary: 'kept',
    }],
    ...overrides,
  };
}

/** Minimal valid full set fixture with two cards and unknown fields retained. */
function setFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:            'english/base-set',
    catalog:       'english',
    name:          'Base Set',
    englishName:   'Base Set',
    era:           { $kind: 'era', id: 'english/original-series', name: 'Original Series' },
    type:          'expansion',
    language:      'en',
    printedTotal:  102,
    actualTotal:   102,
    cardCount:     2,
    released:      { date: '1999-01-09' },
    code:          'BS',
    links:         [],
    cards:         [cardFixture(), secondCardFixture()],
    extraSetField: 'kept',
    ...overrides,
  };
}

/** Full source file set for one set/card test commit, sharing the metadata manifest. */
function cardFiles(overrides: Record<string, unknown> = {}) {
  const manifest = manifestFixture();
  manifest.catalogs = [{ ...manifest.catalogs[0], setCount: 1, cardCount: 2, variantCount: 3 }];
  (manifest as { counts: Record<string, number> }).counts = { setCount: 1, cardCount: 2, variantCount: 3 };
  return {
    ...metadataFiles(),
    'v1/index.json':                 manifest,
    'v1/sets/english.json':          setListingFixture(),
    'v1/sets/english/base-set.json': setFixture(),
    ...overrides,
  };
}

/** Minimal valid catalog card list fixture matching the base set cards. */
function cardListFixture(overrides: Record<string, unknown> = {}) {
  return {
    catalog:   'english',
    cardCount: 2,
    cards:     [
      {
        $kind:       'card',
        set:         'english/base-set',
        id:          '007',
        name:        'Squirtle',
        englishName: 'Squirtle',
        language:    'en',
      },
      {
        $kind:       'card',
        set:         'english/base-set',
        id:          '012',
        name:        'Blastoise',
        englishName: 'Blastoise',
        language:    'en',
      },
    ],
    ...overrides,
  };
}

/** Minimal printed text card fixture with unknown fields and a populated printed text object. */
function textCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:  'card',
    set:    'english/base-set',
    id:     '007',
    name:   'Squirtle',
    number: { printed: '007/102', short: '007' },
    text:   {
      name:        'Squirtle',
      level:       null,
      kind:        'pokemon',
      subtype:     null,
      stage:       'Basic',
      evolvesFrom: null,
      hp:          60,
      types:       ['Water'],
      markers:     [],
      abilities:   [],
      attacks:     [{ label: null, cost: ['Water'], name: 'Water Gun', damage: '10', text: 'Attack text.' }],
      effect:      [],
      rules:       [],
      weakness:    [],
      resistance:  [],
      retreat:     1,
      flavor:      null,
    },
    checked:        'agreed',
    extraCardField: 'kept',
    ...overrides,
  };
}

/** Printed text fixture with optional fields omitted to verify absent keys stay absent. */
function secondTextCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:   'card',
    set:     'english/base-set',
    id:      '012',
    name:    'Blastoise',
    text:    { name: 'Blastoise', kind: 'pokemon', hp: 100 },
    checked: 'judged',
    ...overrides,
  };
}

/** Printed text file fixture for the base set. */
function textFileFixture(overrides: Record<string, unknown> = {}) {
  return {
    set:            { $kind: 'set', id: 'english/base-set' },
    cardCount:      2,
    cards:          [textCardFixture(), secondTextCardFixture()],
    extraRootField: 'kept',
    ...overrides,
  };
}

/** Source file set with sets, cards, catalog card list and one printed text file. */
function textFiles(overrides: Record<string, unknown> = {}) {
  return {
    ...cardFiles(),
    'v1/cards/english.json':         cardListFixture(),
    'v1/text/english/base-set.json': textFileFixture(),
    ...overrides,
  };
}

/** Recursively rewrites an object with reversed key insertion order while preserving values. */
function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => reverseKeys(item));
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).reverse()) {
      result[key] = reverseKeys((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return value;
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

/** Reads all current set rows from the isolated test database. */
async function readSetRows() {
  return database!.select().from(CardCorpusSet);
}

/** Reads all current card rows from the isolated test database. */
async function readCardRows() {
  return database!.select().from(CardCorpusCard);
}

/** Reads all current printed text rows from the isolated test database. */
async function readTextRows() {
  return database!.select().from(CardCorpusText);
}

const metadataParams = { tables: ['metadata'] };

interface TableSummary {
  table:       string;
  label:       string;
  status:      string;
  counts:      { inserted: number, updated: number, deleted: number, unchanged: number };
  diagnostics: Array<{ type: string, total: number, samples: Array<{ file: string, recordId: string, reason: string }> }>;
  error:       string | null;
  timings: {
    fileCount: number;
    byteCount: number;
    parseMs:   number;
    stageMs:   number;
    mergeMs:   number;
    totalMs:   number;
  };
}

/** Extracts typed per-table summaries from a saved task result. */
function resultTables(result: Record<string, unknown> | null): TableSummary[] {
  return ((result ?? {}) as { tables?: TableSummary[] }).tables ?? [];
}

beforeEach(async () => {
  if (!database) return;
  await database.$client`
    TRUNCATE pokemon_data.cardcorpus_changes,
      pokemon_data.cardcorpus_imports,
      pokemon_data.cardcorpus_metadata,
      pokemon_data.cardcorpus_sets,
      pokemon_data.cardcorpus_cards,
      pokemon_data.cardcorpus_texts
  `;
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

    const run = await runImportTask({ root, params: metadataParams });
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
    const skipped = await runImportTask({ root, params: metadataParams });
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

    const first = await runImportTask({ root, params: metadataParams });
    expect((first.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('completed');

    const second = await runImportTask({ root, params: metadataParams });
    expect((second.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('skipped');

    // Upgrade the importer version on the latest successful row and rerun: it must reread.
    await database!.update(CardCorpusImport).set({ importerVersion: 'old-importer:v0' });
    const upgraded = await runImportTask({ root, params: metadataParams });
    expect((upgraded.result as { tables: Array<{ status: string, counts: Record<string, number> }> }).tables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 6 },
    });

    const forced = await runImportTask({ root, params: { ...metadataParams, force: true } });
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

    const previewFirst = await runImportTask({ root, params: { ...metadataParams, dryRun: true } });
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
    const baseline = await runImportTask({ root, params: metadataParams });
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

    const sameVersionPreview = await runImportTask({ root, params: { ...metadataParams, dryRun: true } });
    expect((sameVersionPreview.result as {
      tables: Array<{ counts: Record<string, number> }>;
    }).tables[0]?.counts).toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    // Preview reports the predicted change but leaves the local row untouched.
    expect((await readMetadataMap()).get('formats')?.hash).toBe(staleHash);
    expect(await allChanges()).toHaveLength(0);
    expect((await allImports()).filter(row => row.status === 'completed' && !row.dryRun)).toHaveLength(1);

    // A normal import now sees the same version and skips; forced import repairs the row and records the change.
    const skipped = await runImportTask({ root, params: metadataParams });
    expect((skipped.result as { tables: Array<{ status: string }> }).tables[0]?.status).toBe('skipped');
    const repaired = await runImportTask({ root, params: { ...metadataParams, force: true } });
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

    await runImportTask({ root, params: metadataParams });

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
    const afterKeyOrder = await runImportTask({ root, params: metadataParams });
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
    const changed = await runImportTask({ root, params: metadataParams });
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
    const restored = await runImportTask({ root, params: { ...metadataParams, force: true } });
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

    const run = await runImportTask({ root, params: metadataParams });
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
    await runImportTask({ root, params: metadataParams });
    const before = await readMetadataMap();

    const brokenCommit = await commitMetadata(repo, { 'v1/vocabulary.json': '{broken' });
    const failedTaskRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    metadataParams,
      taskRunId: failedTaskRunId,
    })).rejects.toThrow('v1/vocabulary.json');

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
    const rerun = await runImportTask({ root, params: metadataParams });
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
    await runImportTask({ root, params: metadataParams });
    const baseline = await readMetadataMap();

    const changedFormats = formatsFixture();
    changedFormats.asOf = '2026-03-03';
    const commit2 = await commitMetadata(repo, { 'v1/formats.json': changedFormats });

    const canceledTaskRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    metadataParams,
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
    const rerun = await runImportTask({ root, params: metadataParams });
    expect((rerun.result as { tables: Array<{ counts: Record<string, number> }> }).tables[0]?.counts)
      .toEqual({ inserted: 0, updated: 1, deleted: 0, unchanged: 5 });
    expect((await readMetadataMap()).get('formats')?.data).toEqual(changedFormats);
    expect(await allChanges()).toHaveLength(1);
  });

  test.skipIf(!testDatabase)('waits for the merge transaction to commit before settling cancellation', async () => {
    const { root, repo } = createRepository();
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: metadataParams });

    const changedFormats = formatsFixture();
    changedFormats.asOf = '2026-04-04';
    const commit2 = await commitMetadata(repo, { 'v1/formats.json': changedFormats });

    const canceledTaskRunId = crypto.randomUUID();
    let observedAfterMerge = false;
    await expect(runImportTask({
      root,
      params:    metadataParams,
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

  test.skipIf(!testDatabase)('imports sets and cards from one shared parse with extracted fields and raw objects', async () => {
    const files = cardFiles();
    const { root } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const tables = resultTables(run.result);
    expect(tables.map(table => table.table)).toEqual(['sets', 'cards']);
    const setsResult = tables[0]!;
    const cardsResult = tables[1]!;
    expect(setsResult).toMatchObject({
      label:  '系列',
      status: 'completed',
      counts: { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(cardsResult).toMatchObject({
      label:  '卡牌',
      status: 'completed',
      counts: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
    });

    // Shared reading/parsing is measured once across the group.
    const listingBytes = Buffer.byteLength(JSON.stringify(files['v1/sets/english.json'], null, 2));
    const setBytes = Buffer.byteLength(JSON.stringify(files['v1/sets/english/base-set.json'], null, 2));
    expect(setsResult.timings.fileCount).toBe(2);
    expect(setsResult.timings.byteCount).toBe(listingBytes + setBytes);
    expect(cardsResult.timings.fileCount).toBe(0);
    expect(cardsResult.timings.byteCount).toBe(0);
    expect(cardsResult.timings.parseMs).toBe(0);
    expect(cardsResult.timings.stageMs).toBeGreaterThanOrEqual(0);
    expect(cardsResult.timings.mergeMs).toBeGreaterThanOrEqual(0);

    const expectedSet = setFixture();
    const { cards: _cards, ...expectedSetData } = expectedSet;
    const sets = await readSetRows();
    expect(sets).toHaveLength(1);
    const setRow = sets[0]!;
    expect(setRow).toMatchObject({
      setId:       'english/base-set',
      catalog:     'english',
      language:    'en',
      name:        'Base Set',
      englishName: 'Base Set',
      code:        'BS',
      eraId:       'english/original-series',
    });
    expect(setRow.data).toEqual(expectedSetData);
    expect(setRow.data).not.toHaveProperty('cards');
    expect(setRow.hash).toBe(hashJson(expectedSetData));

    const cards = new Map((await readCardRows()).map(row => [row.cardId, row]));
    expect(cards.size).toBe(2);
    const squirtle = cards.get('007')!;
    expect(squirtle).toMatchObject({
      setId:       'english/base-set',
      cardId:      '007',
      language:    'en',
      name:        'Squirtle',
      englishName: 'Squirtle',
      cardType:    'pokemon',
      number:      '007',
      playId:      null,
      paintingId:  null,
    });
    expect(squirtle.data).toEqual(cardFixture());
    expect((squirtle.data.variants as unknown[]).length).toBe(2);
    expect(squirtle.hash).toBe(hashJson(cardFixture()));
    expect(cards.get('012')?.number).toBe('012');

    const imports = await allImports();
    expect(imports).toHaveLength(2);
    expect(imports.every(row => row.status === 'completed')).toBe(true);
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('selects sets and cards independently and leaves unselected tables untouched', async () => {
    const { root } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const setsOnly = await runImportTask({ root, params: { tables: ['sets'] } });
    expect(resultTables(setsOnly.result).map(table => table.table)).toEqual(['sets']);
    expect(resultTables(setsOnly.result)[0]?.timings.fileCount).toBe(2);
    expect(await readSetRows()).toHaveLength(1);
    expect(await readCardRows()).toHaveLength(0);
    expect((await allImports()).map(row => row.tableName)).toEqual(['sets']);

    const setsBefore = await readSetRows();
    const cardsOnly = await runImportTask({ root, params: { tables: ['cards'] } });
    expect(resultTables(cardsOnly.result).map(table => table.table)).toEqual(['cards']);
    expect(resultTables(cardsOnly.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(resultTables(cardsOnly.result)[0]?.timings.fileCount).toBe(2);
    expect(await readCardRows()).toHaveLength(2);
    expect(await readSetRows()).toEqual(setsBefore);
    const imports = await allImports();
    expect(imports.filter(row => row.tableName === 'sets')).toHaveLength(1);
    expect(imports.filter(row => row.tableName === 'cards')).toHaveLength(1);

    // Re-running only one selected table does not modify the unselected table.
    const setsRerun = await runImportTask({ root, params: { tables: ['sets'], force: true } });
    expect(resultTables(setsRerun.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
    });
    expect(await readCardRows()).toHaveLength(2);
    expect((await allImports()).filter(row => row.tableName === 'cards')).toHaveLength(1);
  });

  test.skipIf(!testDatabase)('blocks a shared parse failure without writing either table', async () => {
    const { root, repo } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const baselineSets = await readSetRows();
    const baselineCards = await readCardRows();

    const brokenCommit = await commitMetadata(repo, { 'v1/sets/english/base-set.json': '{broken' });
    const failedTaskRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['sets', 'cards'] },
      taskRunId: failedTaskRunId,
    })).rejects.toThrow('v1/sets/english/base-set.json');

    expect(await readSetRows()).toEqual(baselineSets);
    expect(await readCardRows()).toEqual(baselineCards);
    expect(await allChanges()).toHaveLength(0);
    const imports = (await allImports()).filter(row => row.taskRunId === failedTaskRunId);
    expect(imports.find(row => row.tableName === 'sets')).toMatchObject({
      commit: brokenCommit,
      status: 'failed',
    });
    expect(imports.find(row => row.tableName === 'sets')?.error).toContain('v1/sets/english/base-set.json');
    expect(imports.find(row => row.tableName === 'cards')).toMatchObject({
      commit: brokenCommit,
      status: 'not_run',
    });
  });

  test.skipIf(!testDatabase)('keeps committed sets when card validation fails and preserves previous cards', async () => {
    const { root, repo } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const baselineCards = await readCardRows();
    const baselineSet = (await readSetRows())[0]!;

    const revisedSet = setFixture({
      name:        'Base Set Revised',
      englishName: 'Base Set Revised',
      cards:       [cardFixture(), cardFixture()],
    });
    const revisedCommit = await commitMetadata(repo, {
      'v1/sets/english/base-set.json': revisedSet,
    });

    const failedTaskRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['sets', 'cards'] },
      taskRunId: failedTaskRunId,
    })).rejects.toThrow('主键重复');

    const sets = await readSetRows();
    expect(sets).toHaveLength(1);
    expect(sets[0]?.name).toBe('Base Set Revised');
    expect(sets[0]?.hash).toBe(hashJson((({ cards: _cards, ...data }) => data)(revisedSet)));
    expect(await readCardRows()).toEqual(baselineCards);

    const imports = (await allImports()).filter(row => row.taskRunId === failedTaskRunId);
    expect(imports.find(row => row.tableName === 'sets')).toMatchObject({
      commit:         revisedCommit,
      status:         'completed',
      updatedCount:   1,
      insertedCount:  0,
      unchangedCount: 0,
    });
    expect(imports.find(row => row.tableName === 'cards')).toMatchObject({
      commit: revisedCommit,
      status: 'failed',
    });
    expect(imports.find(row => row.tableName === 'cards')?.error).toContain('007');
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'sets',
      changeType: 'updated',
      sourceKey:  { setId: 'english/base-set' },
      beforeHash: baselineSet.hash,
    });
  });

  test.skipIf(!testDatabase)('blocks cards when explicitly referenced play or painting files are missing', async () => {
    const referencedCard = cardFixture({
      play:     { $kind: 'play', id: 'squirtle-1234' },
      painting: { $kind: 'painting', id: 'squirtle-abcd' },
    });
    const files = cardFiles({
      'v1/sets/english/base-set.json':   setFixture({ cards: [referencedCard, secondCardFixture()] }),
      'v1/plays/squirtle-1234.json':     { $kind: 'play', id: 'squirtle-1234' },
      'v1/paintings/squirtle-abcd.json': { $kind: 'painting', id: 'squirtle-abcd' },
    });
    const { root, repo } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    await runImportTask({ root, params: { tables: ['cards'] } });
    const imported = new Map((await readCardRows()).map(row => [row.cardId, row]));
    expect(imported.get('007')).toMatchObject({
      playId:     'squirtle-1234',
      paintingId: 'squirtle-abcd',
    });
    const baselineCards = await readCardRows();

    rmSync(join(repo, 'v1/plays/squirtle-1234.json'));
    const missingPlayCommit = commitMetadata(repo, {});
    const missingPlayRun = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['cards'] },
      taskRunId: missingPlayRun,
    })).rejects.toThrow('v1/plays/squirtle-1234.json');
    expect(await readCardRows()).toEqual(baselineCards);
    expect((await allImports()).find(row => row.taskRunId === missingPlayRun)).toMatchObject({
      commit: missingPlayCommit,
      status: 'failed',
    });

    writeFile(repo, 'v1/plays/squirtle-1234.json', JSON.stringify({ $kind: 'play', id: 'squirtle-1234' }, null, 2));
    rmSync(join(repo, 'v1/paintings/squirtle-abcd.json'));
    const missingPaintingCommit = commitMetadata(repo, {});
    const missingPaintingRun = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['cards'] },
      taskRunId: missingPaintingRun,
    })).rejects.toThrow('v1/paintings/squirtle-abcd.json');
    expect(await readCardRows()).toEqual(baselineCards);
    expect((await allImports()).find(row => row.taskRunId === missingPaintingRun)).toMatchObject({
      commit: missingPaintingCommit,
      status: 'failed',
    });
  });

  test.skipIf(!testDatabase)('ignores object key order and applies card-only diffs without set changes', async () => {
    const { root, repo } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const baselineSet = (await readSetRows())[0]!;

    await commitMetadata(repo, {
      'v1/sets/english/base-set.json': reverseKeys(setFixture()),
    });
    const reordered = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    expect(resultTables(reordered.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
    });
    expect(resultTables(reordered.result)[1]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 2 },
    });
    expect(await allChanges()).toHaveLength(0);

    const revisedCard = cardFixture({ name: 'Squirtle Revised' });
    await commitMetadata(repo, {
      'v1/sets/english/base-set.json': setFixture({ cards: [revisedCard, secondCardFixture()] }),
    });
    const changed = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    expect(resultTables(changed.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
    });
    expect(resultTables(changed.result)[1]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 1 },
    });
    const setsAfter = await readSetRows();
    expect(setsAfter[0]?.hash).toBe(baselineSet.hash);
    expect(setsAfter[0]?.data).toEqual(baselineSet.data);
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'cards',
      changeType: 'updated',
      sourceKey:  { setId: 'english/base-set', cardId: '007' },
      beforeHash: hashJson(cardFixture()),
      afterHash:  hashJson(revisedCard),
    });
  });

  test.skipIf(!testDatabase)('records source renumbering as deletion and insertion without identity inference', async () => {
    const { root, repo } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['sets', 'cards'] } });

    const renumbered = cardFixture({
      id:     '009',
      number: { printed: '009/102', short: '009' },
    });
    await commitMetadata(repo, {
      'v1/sets/english/base-set.json': setFixture({ cards: [renumbered, secondCardFixture()] }),
    });
    const changed = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    expect(resultTables(changed.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 1 },
    });
    expect(resultTables(changed.result)[1]).toMatchObject({
      status: 'completed',
      counts: { inserted: 1, updated: 0, deleted: 1, unchanged: 1 },
    });

    const changes = await allChanges();
    expect(changes).toHaveLength(2);
    expect(changes.find(row => row.changeType === 'deleted')).toMatchObject({
      tableName:  'cards',
      sourceKey:  { setId: 'english/base-set', cardId: '007' },
      beforeHash: hashJson(cardFixture()),
      afterHash:  null,
    });
    expect(changes.find(row => row.changeType === 'inserted')).toMatchObject({
      tableName:  'cards',
      sourceKey:  { setId: 'english/base-set', cardId: '009' },
      beforeHash: null,
      afterHash:  hashJson(renumbered),
    });
    const cards = new Map((await readCardRows()).map(row => [row.cardId, row]));
    expect(cards.has('007')).toBe(false);
    expect(cards.get('009')?.number).toBe('009');
  });

  test.skipIf(!testDatabase)('blocks missing declared set files and duplicate set primary keys', async () => {
    const listing = setListingFixture();
    const baseSummary = listing.sets[0]!;
    const missingFiles = cardFiles({
      'v1/sets/english.json': setListingFixture({
        setCount: 2,
        sets:     [baseSummary, { ...baseSummary, id: 'english/missing-set', name: 'Missing Set' }],
      }),
    });
    const missingRepo = createRepository(missingFiles);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', missingRepo.root);
    const missingRunId = crypto.randomUUID();
    await expect(runImportTask({
      root:      missingRepo.root,
      params:    { tables: ['sets', 'cards'] },
      taskRunId: missingRunId,
    })).rejects.toThrow('v1/sets/english/missing-set.json');
    expect(await readSetRows()).toHaveLength(0);
    expect(await readCardRows()).toHaveLength(0);
    expect((await allImports()).find(row => row.taskRunId === missingRunId && row.tableName === 'sets')?.status).toBe('failed');
    expect((await allImports()).find(row => row.taskRunId === missingRunId && row.tableName === 'cards')?.status).toBe('not_run');

    const duplicateFiles = cardFiles({
      'v1/sets/english.json': setListingFixture({
        setCount: 2,
        sets:     [
          baseSummary,
          { ...baseSummary, id: 'english/copy-set', name: 'Copy Set' },
        ],
      }),
      'v1/sets/english/copy-set.json': setFixture(),
    });
    const duplicateRepo = createRepository(duplicateFiles);
    setPathOverride('pokemon.data', duplicateRepo.root);
    const duplicateRunId = crypto.randomUUID();
    await expect(runImportTask({
      root:      duplicateRepo.root,
      params:    { tables: ['sets', 'cards'] },
      taskRunId: duplicateRunId,
    })).rejects.toThrow('主键重复');
    expect(await readSetRows()).toHaveLength(0);
    expect(await readCardRows()).toHaveLength(0);
    expect((await allImports()).find(row => row.taskRunId === duplicateRunId && row.tableName === 'sets')?.status).toBe('failed');

    const missingListing = cardFiles();
    delete (missingListing as Record<string, unknown>)['v1/sets/english.json'];
    const missingListingRepo = createRepository(missingListing);
    setPathOverride('pokemon.data', missingListingRepo.root);
    await expect(runImportTask({
      root:   missingListingRepo.root,
      params: { tables: ['sets'] },
    })).rejects.toThrow('v1/sets/english.json');
  });

  test.skipIf(!testDatabase)('reports source count mismatches as warnings while importing actual rows', async () => {
    const manifest = manifestFixture();
    manifest.catalogs = [{ ...manifest.catalogs[0], setCount: 2, cardCount: 3, variantCount: 5 }];
    (manifest as { counts: Record<string, number> }).counts = { setCount: 2, cardCount: 3, variantCount: 5 };
    const { root } = createRepository(cardFiles({
      'v1/index.json':                 manifest,
      'v1/sets/english.json':          setListingFixture({ setCount: 2 }),
      'v1/sets/english/base-set.json': setFixture({ cardCount: 5 }),
    }));
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const tables = resultTables(run.result);
    expect(tables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(tables[1]).toMatchObject({
      status: 'completed',
      counts: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(await readSetRows()).toHaveLength(1);
    expect(await readCardRows()).toHaveLength(2);

    const setsDiagnostics = tables[0]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(setsDiagnostics.total).toBe(2);
    expect(setsDiagnostics.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: 'v1/sets/english.json', recordId: 'setCount' }),
      expect.objectContaining({ file: 'v1/index.json', recordId: 'setCount' }),
    ]));
    const cardsDiagnostics = tables[1]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(cardsDiagnostics.total).toBe(3);
    expect(cardsDiagnostics.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: 'v1/sets/english/base-set.json', recordId: 'cardCount' }),
      expect.objectContaining({ file: 'v1/index.json', recordId: 'cardCount' }),
      expect.objectContaining({ file: 'v1/index.json', recordId: 'variantCount' }),
    ]));
    expect(cardsDiagnostics.samples.find(sample => sample.recordId === 'variantCount')?.reason)
      .toBe('声明 5 个变体，实际 3 个。');
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('preview reports set and card changes without writing formal data or baselines', async () => {
    const { root } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const preview = await runImportTask({ root, params: { tables: ['sets', 'cards'], dryRun: true } });
    const previewTables = resultTables(preview.result);
    expect(previewTables[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(previewTables[1]).toMatchObject({
      status: 'completed',
      counts: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
    });
    expect(await readSetRows()).toHaveLength(0);
    expect(await readCardRows()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);
    expect((await allImports()).every(row => row.dryRun && row.status === 'completed')).toBe(true);

    const baseline = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    expect(resultTables(baseline.result)[0]?.counts).toEqual({ inserted: 1, updated: 0, deleted: 0, unchanged: 0 });
    expect(resultTables(baseline.result)[1]?.counts).toEqual({ inserted: 2, updated: 0, deleted: 0, unchanged: 0 });
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('imports printed texts keyed by set and card with checked and complete raw objects', async () => {
    const files = textFiles();
    const filesRecord = files as Record<string, unknown>;
    const { root, commit } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root, params: { tables: ['texts'] } });
    const tables = resultTables(run.result);
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({
      table:       'texts',
      label:       '印刷文本',
      status:      'completed',
      counts:      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect(tables[0]!.timings.fileCount).toBe(3);
    const expectedBytes = [
      'v1/text/english/base-set.json',
      'v1/sets/english.json',
      'v1/cards/english.json',
    ]
      .map(path => Buffer.byteLength(JSON.stringify(filesRecord[path], null, 2)))
      .reduce((sum, size) => sum + size, 0);
    expect(tables[0]!.timings.byteCount).toBe(expectedBytes);

    const rawTextFile = filesRecord['v1/text/english/base-set.json'] as { cards: Array<Record<string, unknown>> };
    const rows = await readTextRows();
    expect(rows).toHaveLength(2);
    const byKey = new Map(rows.map(row => [`${row.setId}/${row.cardId}`, row]));
    const squirtle = byKey.get('english/base-set/007')!;
    expect(squirtle.checked).toBe('agreed');
    expect(squirtle.data).toEqual(rawTextFile.cards[0]);
    expect(squirtle.hash).toBe(hashJson(rawTextFile.cards[0]));
    const blastoise = byKey.get('english/base-set/012')!;
    expect(blastoise.checked).toBe('judged');
    expect(blastoise.data).toEqual(rawTextFile.cards[1]);
    expect(blastoise.hash).toBe(hashJson(rawTextFile.cards[1]));
    expect(blastoise.data).not.toHaveProperty('number');
    expect(blastoise.data).not.toHaveProperty('extraCardField');
    expect(blastoise.data.text as Record<string, unknown>).not.toHaveProperty('attacks');

    // A standalone text import does not create or rewrite local set and card rows.
    expect(await readSetRows()).toHaveLength(0);
    expect(await readCardRows()).toHaveLength(0);
    const imports = await allImports();
    expect(imports).toHaveLength(1);
    expect(imports[0]).toMatchObject({
      taskRunId:      run.taskRunId,
      tableName:      'texts',
      commit,
      status:         'completed',
      insertedCount:  2,
      updatedCount:   0,
      deletedCount:   0,
      unchangedCount: 0,
      fileCount:      3,
      byteCount:      expectedBytes,
      diagnostics:    [],
      error:          null,
    });
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('allows missing text files and cards without text', async () => {
    const files = textFiles();
    delete (files as Record<string, unknown>)['v1/text/english/base-set.json'];
    const { root, repo } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const emptyRun = await runImportTask({ root, params: { tables: ['texts'] } });
    expect(resultTables(emptyRun.result)[0]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 0, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect(resultTables(emptyRun.result)[0]!.timings.fileCount).toBe(0);
    expect(await readTextRows()).toHaveLength(0);

    await commitMetadata(repo, {
      'v1/text/english/base-set.json': textFileFixture({ cardCount: 1, cards: [textCardFixture()] }),
    });
    const partialRun = await runImportTask({ root, params: { tables: ['texts'] } });
    expect(resultTables(partialRun.result)[0]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    const rows = await readTextRows();
    expect(rows.map(row => row.cardId)).toEqual(['007']);
  });

  test.skipIf(!testDatabase)('keeps rows with invalid references and records bounded warnings', async () => {
    const text = textFileFixture({
      set:       { $kind: 'set', id: 'english/unknown-set' },
      cardCount: 2,
      cards:     [textCardFixture(), textCardFixture({ id: '999', name: 'Missingno' })],
    });
    const files = textFiles({ 'v1/text/english/base-set.json': text });
    const { root } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root, params: { tables: ['texts'] } });
    const table = resultTables(run.result)[0]!;
    expect(table).toMatchObject({
      status: 'completed',
      counts: { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
    });
    const broken = table.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(broken.total).toBe(2);
    expect(broken.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({
        file:     'v1/text/english/base-set.json',
        recordId: 'english/unknown-set',
        reason:   '引用的系列 english/unknown-set 不在系列目录中。',
      }),
      expect.objectContaining({
        file:     'v1/text/english/base-set.json',
        recordId: 'english/base-set/999',
        reason:   '引用的卡牌 999 不在系列 english/base-set 中。',
      }),
    ]));

    const rawText = (files as Record<string, unknown>)['v1/text/english/base-set.json'] as {
      cards: Array<Record<string, unknown>>;
    };
    const rows = await readTextRows();
    const missing = rows.find(row => row.cardId === '999')!;
    expect(missing.data).toEqual(rawText.cards[1]);
    expect(missing.hash).toBe(hashJson(rawText.cards[1]));
  });

  test.skipIf(!testDatabase)('keeps previous texts when keys duplicate or a text file cannot be parsed', async () => {
    const files = textFiles();
    const filesRecord = files as Record<string, unknown>;
    const originalRaw = filesRecord['v1/text/english/base-set.json'] as { cards: Array<Record<string, unknown>> };
    const { root, repo } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    await runImportTask({ root, params: { tables: ['texts'] } });
    const snapshot = async () => (await readTextRows())
      .map(row => ({ setId: row.setId, cardId: row.cardId, checked: row.checked, data: row.data, hash: row.hash }))
      .sort((left, right) => `${left.setId}/${left.cardId}`.localeCompare(`${right.setId}/${right.cardId}`));
    const baseline = await snapshot();

    await commitMetadata(repo, {
      'v1/text/english/base-set.json': textFileFixture({
        cardCount: 2,
        cards:     [textCardFixture(), textCardFixture({ checked: 'judged' })],
      }),
    });
    const duplicateRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['texts'] },
      taskRunId: duplicateRunId,
    })).rejects.toThrow('主键重复');
    expect(await snapshot()).toEqual(baseline);
    const duplicateImport = (await allImports()).find(row => row.taskRunId === duplicateRunId)!;
    expect(duplicateImport.status).toBe('failed');
    expect(duplicateImport.error).toContain('english/base-set/007');
    expect(await allChanges()).toHaveLength(0);

    await commitMetadata(repo, { 'v1/text/english/base-set.json': '{broken' });
    const brokenRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['texts'] },
      taskRunId: brokenRunId,
    })).rejects.toThrow('v1/text/english/base-set.json');
    expect(await snapshot()).toEqual(baseline);
    const brokenImport = (await allImports()).find(row => row.taskRunId === brokenRunId)!;
    expect(brokenImport.status).toBe('failed');
    expect(brokenImport.error).toContain('v1/text/english/base-set.json');
    expect(await allChanges()).toHaveLength(0);

    const revisedCard = textCardFixture({
      checked: 'judged',
      text:    { name: 'Squirtle', kind: 'pokemon', hp: 70 },
    });
    await commitMetadata(repo, {
      'v1/text/english/base-set.json': textFileFixture({
        cards: [revisedCard, secondTextCardFixture()],
      }),
    });
    const revisedRun = await runImportTask({ root, params: { tables: ['texts'] } });
    expect(resultTables(revisedRun.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 1 },
    });
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      sourceKey:  { setId: 'english/base-set', cardId: '007' },
      changeType: 'updated',
      beforeHash: hashJson(originalRaw.cards[0]),
      afterHash:  hashJson(revisedCard),
    });
  });

  test.skipIf(!testDatabase)('validates standalone text references against the same commit without reading local cards', async () => {
    const files = textFiles();
    const { root, repo } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const cardsBefore = await readCardRows();
    expect(cardsBefore).toHaveLength(2);
    const importsBefore = (await allImports()).length;

    const addedCard = cardFixture({
      id:     '025',
      name:   'Pikachu',
      number: { printed: '025/102', short: '025' },
    });
    const commit2 = await commitMetadata(repo, {
      'v1/sets/english/base-set.json': setFixture({
        cardCount: 3,
        cards:     [cardFixture(), secondCardFixture(), addedCard],
      }),
      'v1/cards/english.json': cardListFixture({
        cardCount: 3,
        cards:     [
          ...cardListFixture().cards,
          { $kind: 'card', set: 'english/base-set', id: '025', name: 'Pikachu', language: 'en' },
        ],
      }),
      'v1/text/english/base-set.json': textFileFixture({
        cardCount: 3,
        cards:     [
          textCardFixture(),
          secondTextCardFixture(),
          textCardFixture({
            id:      '025',
            name:    'Pikachu',
            number:  { printed: '025/102', short: '025' },
            text:    { name: 'Pikachu', kind: 'pokemon', hp: 50 },
            checked: 'agreed',
          }),
        ],
      }),
    });

    // Card 025 exists only in the new source commit, not in the local cards table or the old commit.
    const addedRun = await runImportTask({ root, params: { tables: ['texts'] } });
    expect(resultTables(addedRun.result)[0]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect((await allImports()).find(row => row.taskRunId === addedRun.taskRunId)?.commit).toBe(commit2);
    expect((await allImports()).slice(importsBefore).map(row => row.tableName)).toEqual(['texts']);
    expect(await readCardRows()).toEqual(cardsBefore);

    // Card 012 is still in the local cards table but removed from the new source commit.
    const commit3 = await commitMetadata(repo, {
      'v1/sets/english/base-set.json': setFixture({
        cardCount: 2,
        cards:     [cardFixture(), addedCard],
      }),
      'v1/cards/english.json': cardListFixture({
        cardCount: 2,
        cards:     [
          cardListFixture().cards[0]!,
          { $kind: 'card', set: 'english/base-set', id: '025', name: 'Pikachu', language: 'en' },
        ],
      }),
    });
    const recheckRun = await runImportTask({ root, params: { tables: ['texts'] } });
    const recheck = resultTables(recheckRun.result)[0]!;
    expect(recheck).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 3 },
    });
    const broken = recheck.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(broken.total).toBe(1);
    expect(broken.samples[0]).toMatchObject({
      file:     'v1/text/english/base-set.json',
      recordId: 'english/base-set/012',
      reason:   '引用的卡牌 012 不在系列 english/base-set 中。',
    });
    expect((await allImports()).find(row => row.taskRunId === recheckRun.taskRunId)?.commit).toBe(commit3);
    expect(await readCardRows()).toEqual(cardsBefore);
    expect((await allImports()).slice(importsBefore).map(row => row.tableName)).toEqual(['texts', 'texts']);
  });

  test.skipIf(!testDatabase)('preview and actual text imports report identical insert, update and delete counts', async () => {
    const files = textFiles();
    const { root, repo } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    await runImportTask({ root, params: { tables: ['texts'] } });
    const beforePreview = await readTextRows();

    const updatedCard = textCardFixture({
      checked: 'judged',
      text:    { name: 'Squirtle', kind: 'pokemon', hp: 70 },
    });
    const insertedCard = textCardFixture({
      id:      '025',
      name:    'Pikachu',
      number:  { printed: '025/102', short: '025' },
      text:    { name: 'Pikachu', kind: 'pokemon', hp: 50 },
      checked: 'agreed',
    });
    await commitMetadata(repo, {
      'v1/cards/english.json': cardListFixture({
        cardCount: 3,
        cards:     [
          ...cardListFixture().cards,
          { $kind: 'card', set: 'english/base-set', id: '025', name: 'Pikachu', language: 'en' },
        ],
      }),
      'v1/text/english/base-set.json': textFileFixture({
        cardCount: 2,
        cards:     [updatedCard, insertedCard],
      }),
    });

    const preview = await runImportTask({ root, params: { tables: ['texts'], dryRun: true } });
    const previewTable = resultTables(preview.result)[0]!;
    expect(previewTable).toMatchObject({
      status: 'completed',
      counts: { inserted: 1, updated: 1, deleted: 1, unchanged: 0 },
    });
    expect(await readTextRows()).toEqual(beforePreview);
    expect(await allChanges()).toHaveLength(0);

    const actual = await runImportTask({ root, params: { tables: ['texts'] } });
    const actualTable = resultTables(actual.result)[0]!;
    expect(actualTable.counts).toEqual(previewTable.counts);
    expect(actualTable.diagnostics).toEqual(previewTable.diagnostics);
    const rows = await readTextRows();
    expect(rows.map(row => row.cardId).sort()).toEqual(['007', '025']);
    const changes = await allChanges();
    expect(changes.map(change => change.changeType).sort()).toEqual(['deleted', 'inserted', 'updated']);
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
