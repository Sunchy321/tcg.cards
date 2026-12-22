import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { assertDisposableTestDatabase, createDb } from '@tcg-cards/db';
import { eq } from 'drizzle-orm';
import {
  CardCorpusArtist,
  CardCorpusCard,
  CardCorpusChange,
  CardCorpusCharacter,
  CardCorpusCounterpart,
  CardCorpusDistribution,
  CardCorpusDistributionSeries,
  CardCorpusExternalId,
  CardCorpusFamily,
  CardCorpusImport,
  CardCorpusMarketplace,
  CardCorpusMetadata,
  CardCorpusMoved,
  CardCorpusPainting,
  CardCorpusPaintingMember,
  CardCorpusPlay,
  CardCorpusPlayMember,
  CardCorpusSet,
  CardCorpusSpecies,
  CardCorpusText,
} from '@tcg-cards/db/schema/local/pokemon';

import { closeLocalDb } from '../../local-db';
import { setLocalDatabaseUrlOverride, setPathOverride } from '../../../runtime-config';
import { getTask, TaskBoundarySignal } from '../../../../task/registry';
import type { TaskStageContext } from '../../../../task/registry';
import '../../../../task/pokemon.task';
import { canonicalJson, hashJson } from './canonical';
import { cardCorpusImporterVersion, cardCorpusImportTaskType } from './constants';
import { DiagnosticCollector } from './diagnostics';
import { listCardCorpusImportHistory } from './history';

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

/** Minimal manifest fixture declaring the three catalogs used by relation tests. */
function relationManifestFixture() {
  const manifest = manifestFixture();
  manifest.catalogs = [
    { id: 'english', name: 'English', language: 'en', languages: ['en'], setCount: 1, cardCount: 2, variantCount: 2 },
    { id: 'japanese', name: 'Japanese', language: 'ja', languages: ['ja'], setCount: 1, cardCount: 1, variantCount: 1 },
    { id: 'zh-hans', name: 'Simplified Chinese', language: 'zh-Hans', languages: ['zh-Hans'], setCount: 1, cardCount: 1, variantCount: 1 },
  ];
  (manifest as { counts: Record<string, number> }).counts = { setCount: 3, cardCount: 4, variantCount: 4 };
  return manifest;
}

/** Minimal set summary fixture for one relation catalog. */
function relationSetSummaryFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:           'english/scarlet-violet-151',
    catalog:      'english',
    name:         '151',
    englishName:  '151',
    type:         'expansion',
    language:     'en',
    cardCount:    2,
    linkCount:    0,
    extraSummary: 'kept',
    ...overrides,
  };
}

/** Minimal catalog set listing fixture for relation reference checks. */
function relationSetListingFixture(catalog: string, sets: unknown[]) {
  return {
    catalog,
    setCount: sets.length,
    sets,
  };
}

/** Minimal catalog card listing fixture for relation reference checks. */
function relationCardListingFixture(catalog: string, cards: unknown[]) {
  return {
    catalog,
    cardCount: cards.length,
    cards,
  };
}

/** Minimal card listing entry fixture for relation reference checks. */
function relationCardListItemFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:       'card',
    set:         'english/scarlet-violet-151',
    id:          '006',
    name:        'Charizard ex',
    englishName: 'Charizard ex',
    language:    'en',
    ...overrides,
  };
}

/** Minimal play card fixture retaining pointer, painting and reprint basis fields. */
function relationPlayCardFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:       'card',
    set:         'english/scarlet-violet-151',
    id:          '006',
    name:        'Charizard ex',
    englishName: 'Charizard ex',
    number:      { printed: '006/165', short: '006' },
    picture:     { front: { image: 'a'.repeat(32) } },
    painting:    { $kind: 'painting', id: 'charizard-ex-omex' },
    basis:       'identical',
    extraField:  'kept',
    ...overrides,
  };
}

/** Minimal play file fixture with ordered members and open errata values. */
function relationPlayFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:        'charizard-ex-112f',
    name:      'Charizard ex',
    cardCount: 2,
    cards:     [
      relationPlayCardFixture(),
      relationPlayCardFixture({ id: '199', basis: 'wording' }),
    ],
    errata: [
      {
        id:     'charizard-errata',
        scope:  'name',
        name:   'Charizard ex',
        text:   ['Corrected text.'],
        change: 'Wording corrected.',
        listed: '2024-01-01',
      },
      {
        id:    'charizard-printing',
        scope: 'printing',
        name:  'Charizard ex',
        parts: {
          'attack1 text': 'String value.',
          'effect':       ['Array value.'],
        },
        change: 'Printing corrected.',
        listed: '2024-01-02',
      },
    ],
    extraPlayField: 'kept',
    ...overrides,
  };
}

/** Minimal printed card fixture used inside painting files. */
function relationPrintFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:           'card',
    set:             'english/scarlet-violet-151',
    id:              '006',
    name:            'Charizard ex',
    englishName:     'Charizard ex',
    number:          { printed: '006/165', short: '006' },
    cardType:        'pokemon',
    language:        'en',
    released:        { date: '2023-09-22', sort: '2023-09-22.00 english/scarlet-violet-151 00006' },
    defaultVariant:  'holo',
    extraPrintField: 'kept',
    ...overrides,
  };
}

/** Minimal painting fixture with two same-painting card subgroups and directed counterparts. */
function relationPaintingFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:         'charizard-ex-omex',
    firstPrint: { $kind: 'card', set: 'japanese/pokemon-card-151', id: '006' },
    printCount: 4,
    cardCount:  2,
    cards:      [
      [
        { $kind: 'card', set: 'japanese/pokemon-card-151', id: '006' },
        { $kind: 'card', set: 'english/scarlet-violet-151', id: '006' },
        { $kind: 'card', set: 'zh-hans/collect-151', id: '006' },
      ],
      [
        { $kind: 'card', set: 'english/scarlet-violet-151', id: '199' },
      ],
    ],
    prints: {
      'japanese/pokemon-card-151': {
        '006': relationPrintFixture({
          set:      'japanese/pokemon-card-151',
          id:       '006',
          name:     'リザードンex',
          language: 'ja',
          released: { date: '2023-06-16', sort: '2023-06-16.00 japanese/pokemon-card-151 00005' },
          links:    {
            counterparts: {
              'english': {
                $kind:      'card',
                set:        'english/scarlet-violet-151',
                id:         '006',
                printCount: 1,
                via:        'original',
              },
              'zh-hans': {
                $kind:      'card',
                set:        'zh-hans/collect-151',
                id:         '006',
                printCount: 3,
              },
            },
          },
        }),
      },
      'english/scarlet-violet-151': {
        '006': relationPrintFixture({
          links: {
            counterparts: {
              'zh-hans': {
                $kind:      'card',
                set:        'zh-hans/collect-151',
                id:         '006',
                printCount: 3,
              },
            },
          },
        }),
        '199': relationPrintFixture({
          id:     '199',
          number: { printed: '199/165', short: '199' },
        }),
        // Linked print from another painting: present in `prints` but not counted as this painting's print.
        '250': relationPrintFixture({
          id:     '250',
          number: { printed: '250/165', short: '250' },
        }),
      },
      'zh-hans/collect-151': {
        '006': relationPrintFixture({
          set:      'zh-hans/collect-151',
          id:       '006',
          name:     '喷火龙ex',
          language: 'zh-Hans',
          released: { date: '2023-09-22', sort: '2023-09-22.00 zh-hans/collect-151 00006' },
        }),
      },
    },
    extraPaintingField: 'kept',
    ...overrides,
  };
}

/** Relation source file set with catalog listings, one play file and one painting file. */
function relationFiles(overrides: Record<string, unknown> = {}) {
  return {
    ...metadataFiles(),
    'v1/index.json':        relationManifestFixture(),
    'v1/sets/english.json': relationSetListingFixture('english', [
      relationSetSummaryFixture(),
    ]),
    'v1/sets/japanese.json': relationSetListingFixture('japanese', [
      relationSetSummaryFixture({
        id:          'japanese/pokemon-card-151',
        catalog:     'japanese',
        name:        'ポケモンカード151',
        englishName: 'Pokemon Card 151',
        language:    'ja',
        cardCount:   1,
      }),
    ]),
    'v1/sets/zh-hans.json': relationSetListingFixture('zh-hans', [
      relationSetSummaryFixture({
        id:          'zh-hans/collect-151',
        catalog:     'zh-hans',
        name:        '收集啦151',
        englishName: 'Collect 151',
        language:    'zh-Hans',
        cardCount:   1,
      }),
    ]),
    'v1/cards/english.json': relationCardListingFixture('english', [
      relationCardListItemFixture(),
      relationCardListItemFixture({ id: '199' }),
    ]),
    'v1/cards/japanese.json': relationCardListingFixture('japanese', [
      relationCardListItemFixture({
        set:      'japanese/pokemon-card-151',
        id:       '006',
        name:     'リザードンex',
        language: 'ja',
      }),
    ]),
    'v1/cards/zh-hans.json': relationCardListingFixture('zh-hans', [
      relationCardListItemFixture({
        set:      'zh-hans/collect-151',
        id:       '006',
        name:     '喷火龙ex',
        language: 'zh-Hans',
      }),
    ]),
    'v1/plays/charizard-ex-112f.json':     relationPlayFixture(),
    'v1/paintings/charizard-ex-omex.json': relationPaintingFixture(),
    ...overrides,
  };
}

/** Minimal card summary used inside artist, character and species reverse-index fixtures. */
function speciesPersonCardSummaryFixture(overrides: Record<string, unknown> = {}) {
  return {
    $kind:          'card',
    set:            'english/base-set',
    id:             '007',
    name:           'Meowth',
    englishName:    'Meowth',
    language:       'en',
    released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00007' },
    defaultVariant: 'plain',
    ...overrides,
  };
}

/** Minimal species listing fixture with numeric dex values and form identifiers retained. */
function speciesFixture(overrides: Record<string, unknown> = {}) {
  return {
    speciesCount:    2,
    formCount:       3,
    familyCount:     1,
    transitionCount: 1,
    generations:     [{ generation: 1, region: 'Kanto' }],
    regions:         { galar: { label: 'Galar', term: 'galarian' } },
    species:         [{
      dex:        52,
      name:       'Meowth',
      generation: 1,
      category:   'Scratch Cat Pokémon',
      family:     { $kind: 'pokemon-family', id: 'meowth' },
      names:      { en: 'Meowth', ja: 'ニャース' },
      types:      ['normal'],
      tagline:    'Curious.',
      forms:      [
        { id: '52', name: 'Meowth', generation: 1, cardCount: 2 },
        { id: '52:galar', name: 'Galarian Meowth', category: 'regional', generation: 8, cardCount: 1 },
      ],
      cardCount:         2,
      catalogs:          ['english'],
      totalCardCount:    3,
      pictures:          { artwork: 'a'.repeat(32) },
      extraSpeciesField: 'kept',
    }, {
      dex:            53,
      name:           'Persian',
      generation:     1,
      category:       'Classy Cat Pokémon',
      family:         { $kind: 'pokemon-family', id: 'meowth' },
      names:          { en: 'Persian' },
      types:          ['normal'],
      forms:          [{ id: '53', name: 'Persian', generation: 1, cardCount: 1 }],
      cardCount:      1,
      catalogs:       ['english'],
      totalCardCount: 1,
    }],
    extraRootField: 'kept',
    ...overrides,
  };
}

/** Minimal evolution family fixture with form ids, evolution pointers and transitions. */
function familyFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:      'meowth',
    species: [{
      dex:         52,
      name:        'Meowth',
      generation:  1,
      category:    'Scratch Cat Pokémon',
      family:      { $kind: 'pokemon-family', id: 'meowth' },
      names:       { en: 'Meowth' },
      description: { fun: 'Playful.' },
      forms:       [{
        id:          '52',
        name:        'Meowth',
        generation:  1,
        types:       ['normal'],
        evolvesInto: [{ $kind: 'form', species: 53, id: '53' }],
      }, {
        id:         '52:galar',
        name:       'Galarian Meowth',
        category:   'regional',
        region:     'galar',
        generation: 8,
        types:      ['steel'],
      }],
      extraSpeciesField: 'kept',
    }, {
      dex:        53,
      name:       'Persian',
      generation: 1,
      family:     { $kind: 'pokemon-family', id: 'meowth' },
      names:      { en: 'Persian' },
      forms:      [{ id: '53', name: 'Persian', generation: 1, types: ['normal'] }],
    }],
    transitions: [{
      from:   { $kind: 'form', species: 52, id: '52' },
      to:     { $kind: 'form', species: 53, id: '53' },
      change: 'evolves',
      how:    'At level 28.',
    }],
    extraFamilyField: 'kept',
    ...overrides,
  };
}

/** Minimal artist listing fixture preserving credits and catalog declarations. */
function artistsFixture(overrides: Record<string, unknown> = {}) {
  return {
    artistCount: 2,
    artists:     [{
      id:          'ken-sugimori',
      name:        'Ken Sugimori',
      cardCount:   2,
      catalogs:    ['english'],
      credits:     ['K. Sugimori'],
      extraArtist: 'kept',
    }, {
      id:        'mitsuhiro-arita',
      name:      'Mitsuhiro Arita',
      cardCount: 1,
      catalogs:  ['english'],
    }],
    extraRootField: 'kept',
    ...overrides,
  };
}

/** Minimal character listing fixture with catalog declarations and counts. */
function charactersFixture(overrides: Record<string, unknown> = {}) {
  return {
    characterCount: 1,
    characters:     [{
      id:             'misty',
      name:           'Misty',
      cardCount:      2,
      catalogs:       ['english'],
      extraCharacter: 'kept',
    }],
    extraRootField: 'kept',
    ...overrides,
  };
}

/** Source files including summary and reverse-index lists that must not be stored as card rows. */
function speciesPeopleFiles(overrides: Record<string, unknown> = {}) {
  return {
    ...metadataFiles(),
    'v1/pokemon.json':                  speciesFixture(),
    'v1/pokemon-families/meowth.json':  familyFixture(),
    'v1/artists.json':                  artistsFixture(),
    'v1/characters.json':               charactersFixture(),
    'v1/pokemon-cards/english/52.json': {
      dex:     52,
      name:    'Meowth',
      catalog: 'english',
      cards:   [speciesPersonCardSummaryFixture()],
    },
    'v1/artists/english/ken-sugimori.json': {
      id:      'ken-sugimori',
      name:    'Ken Sugimori',
      catalog: 'english',
      cards:   [speciesPersonCardSummaryFixture()],
    },
    'v1/characters/english/misty.json': {
      id:      'misty',
      name:    'Misty',
      catalog: 'english',
      cards:   [speciesPersonCardSummaryFixture({ id: '098', roles: ['subject'] })],
    },
    ...overrides,
  };
}

/** Minimal full distribution file fixture with series pointer, sets and one variant. */
function springTinsFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:       'spring-tins',
    name:     'Spring Tins',
    short:    'Spring',
    category: 'product_promotion',
    series:   {
      $kind:       'distribution-series',
      id:          'collector-s-tins',
      name:        'Collector\'s Tins',
      extraSeries: 'kept',
    },
    description: { text: 'Spring tins.' },
    sets:        [{
      $kind:        'set',
      id:           'english/base-set',
      name:         'Base Set',
      catalog:      'english',
      released:     { date: '1999-01-09' },
      cardCount:    2,
      variantCount: 3,
      image:        'a'.repeat(32),
      as:           'prize',
      region:       'US',
      extraSet:     'kept',
    }],
    variants: [{
      $kind:          'card',
      set:            'english/base-set',
      id:             '007',
      name:           'Squirtle',
      englishName:    'Squirtle',
      language:       'en',
      released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00007' },
      defaultVariant: 'plain',
      variant:        {
        $kind:        'variant',
        set:          'english/base-set',
        card:         '007',
        id:           'plain',
        name:         'Plain',
        picture:      { front: { image: 'd'.repeat(32) } },
        extraVariant: 'kept',
      },
      as:         'staff',
      region:     'CA',
      extraEntry: 'kept',
    }],
    extraDistribution: 'kept',
    ...overrides,
  };
}

/** Second minimal distribution fixture without a series or sets declaration. */
function fallTinsFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:       'fall-tins',
    name:     'Fall Tins',
    category: 'event',
    variants: [{
      $kind:          'card',
      set:            'english/base-set',
      id:             '012',
      name:           'Blastoise',
      englishName:    'Blastoise',
      language:       'en',
      released:       { date: '1999-01-09', sort: '1999-01-09.00 english/base-set 00012' },
      defaultVariant: 'holo',
      variant:        {
        $kind:        'variant',
        set:          'english/base-set',
        card:         '012',
        id:           'holo',
        name:         'Holo',
        extraVariant: 'kept',
      },
      extraEntry: 'kept',
    }],
    extraDistribution: 'kept',
    ...overrides,
  };
}

/** Minimal distributions summary fixture with declared counts and series listing. */
function distributionsSummaryFixture(overrides: Record<string, unknown> = {}) {
  return {
    distributionCount: 2,
    distributions:     [{
      id:           'spring-tins',
      name:         'Spring Tins',
      category:     'product_promotion',
      series:       { $kind: 'distribution-series', id: 'collector-s-tins', name: 'Collector\'s Tins' },
      variantCount: 1,
      setCount:     1,
      catalogs:     ['english'],
      extraSummary: 'kept',
    }, {
      id:           'fall-tins',
      name:         'Fall Tins',
      category:     'event',
      variantCount: 1,
      setCount:     0,
      catalogs:     ['english'],
    }],
    series: [{
      id:            'collector-s-tins',
      name:          'Collector\'s Tins',
      category:      'product_promotion',
      distributions: [
        { $kind: 'distribution', id: 'spring-tins' },
        { $kind: 'distribution', id: 'fall-tins' },
      ],
      variantCount: 2,
      catalogs:     ['english'],
      extraSeries:  'kept',
    }],
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal distribution series file fixture with its ordered distribution summaries. */
function distributionSeriesFixture(overrides: Record<string, unknown> = {}) {
  return {
    id:            'collector-s-tins',
    name:          'Collector\'s Tins',
    category:      'product_promotion',
    description:   { text: 'Collector tins.' },
    distributions: [
      {
        $kind:        'distribution',
        id:           'spring-tins',
        name:         'Spring Tins',
        short:        'Spring',
        variantCount: 1,
        setCount:     1,
        catalogs:     ['english'],
        image:        'e'.repeat(32),
        extraMember:  'kept',
      },
      {
        $kind:        'distribution',
        id:           'fall-tins',
        name:         'Fall Tins',
        short:        'Fall',
        variantCount: 1,
        setCount:     0,
        catalogs:     ['english'],
      },
    ],
    extraSeries: 'kept',
    ...overrides,
  };
}

/** Source file map for all four external id platforms and their unpaired listings. */
function externalIdFiles(overrides: Record<string, unknown> = {}) {
  return {
    'v1/ids/pokemontcg-io.json': {
      cardCount: 2,
      cards:     {
        'base1-7':  { $kind: 'card', set: 'english/base-set', id: '007', extraField: 'kept' },
        'base1-12': { $kind: 'variant', set: 'english/base-set', card: '012', id: 'holo' },
      },
    },
    'v1/ids/pokemontcg-io-unpaired.json': {
      checkedCount: 1,
      notYetCount:  0,
      checked:      { 'bwp-BW77': 'Never released.' },
      notYet:       {},
    },
    'v1/ids/tcgdex.json': {
      cardCount: 2,
      cards:     {
        en: { '2011bw-7': { $kind: 'card', set: 'english/base-set', id: '007' } },
        fr: { '2011bw-7': { $kind: 'card', set: 'english/base-set', id: '012' } },
      },
    },
    'v1/ids/tcgdex-unpaired.json': {
      checkedCount: 1,
      notYetCount:  1,
      checked:      { en: { 'bwp-BW77': 'Never released.' } },
      notYet:       { fr: { 'bwp-BW78': 'Not paired yet.' } },
    },
    'v1/ids/tcgplayer.json': {
      cardCount: 2,
      cards:     {
        42382: { $kind: 'card', set: 'english/base-set', id: '007' },
        42383: { $kind: 'variant', set: 'english/base-set', card: '012', id: 'holo' },
      },
    },
    'v1/ids/tcgplayer-unpaired.json': {
      checkedCount: 0,
      notYetCount:  1,
      checked:      {},
      notYet:       { 84682: 'Not paired yet.' },
    },
    'v1/ids/cardmarket.json': {
      cardCount: 2,
      cards:     {
        42382:  { $kind: 'card', set: 'english/base-set', id: '007' },
        273533: { $kind: 'variant', set: 'english/base-set', card: '012', id: 'holo' },
      },
    },
    'v1/ids/cardmarket-unpaired.json': {
      checkedCount: 1,
      notYetCount:  1,
      checked:      { 605408: 'Sells two prints as one product.' },
      notYet:       { 273703: 'Not paired yet.' },
    },
    ...overrides,
  };
}

/** Minimal marketplace listing index fixture. */
function marketplacesSummaryFixture(overrides: Record<string, unknown> = {}) {
  return {
    sets:      ['english/base-set'],
    hashes:    { 'english/base-set': '0123456789abcdef' },
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Minimal real-shaped marketplace file fixture with card-level and variant-level products. */
function marketplaceSetFixture(overrides: Record<string, unknown> = {}) {
  return {
    set:   'english/base-set',
    cards: {
      '007': {
        tcgplayer:  [477367],
        cardmarket: [871795],
        variants:   {
          plain: {
            tcgplayer:    { product: 477367, subtype: 'normal', extraTcgplayer: 'kept' },
            cardmarket:   { product: 871795, extraCardmarket: 'kept' },
            extraVariant: 'kept',
          },
          reverse: {
            tcgplayer:  { product: 477368, subtype: 'Reverse Holofoil' },
            cardmarket: { product: 871796, reverseHolo: true },
          },
        },
        extraCard: 'kept',
      },
      '012': {
        tcgplayer: [477400],
        variants:  {
          holo: {
            tcgplayer: { product: 477400, subtype: 'normal' },
          },
        },
      },
    },
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Retired address entries covering move, merge, split and removal declarations. */
function movedEntriesFixture() {
  return [
    {
      from:       { $kind: 'card', set: 'english/base-set', id: '099' },
      moved:      { $kind: 'card', set: 'english/base-set', id: '012' },
      extraEntry: 'kept',
    },
    {
      from:   { $kind: 'set', id: 'english/old-set' },
      merged: { $kind: 'set', id: 'english/base-set' },
    },
    {
      from:  { $kind: 'variant', set: 'english/base-set', card: '007', id: 'old-variant' },
      split: [
        { $kind: 'variant', set: 'english/base-set', card: '007', id: 'plain' },
        { $kind: 'variant', set: 'english/base-set', card: '007', id: 'reverse' },
      ],
      extraSplit: 'kept',
    },
    {
      from:    { $kind: 'painting', id: 'old-painting' },
      removed: true,
    },
  ];
}

/** Complete moved source file fixture. */
function movedFileFixture(overrides: Record<string, unknown> = {}) {
  return {
    moved:     movedEntriesFixture(),
    extraRoot: 'kept',
    ...overrides,
  };
}

/** Full source file set for distribution, external id, marketplace and moved tests. */
function ticket08Files(overrides: Record<string, unknown> = {}) {
  const manifest = manifestFixture();
  (manifest as { counts: Record<string, number> }).counts = {
    setCount:                1,
    cardCount:               2,
    variantCount:            3,
    distributionCount:       2,
    distributionSeriesCount: 1,
  };
  return {
    ...metadataFiles(),
    'v1/index.json':                                manifest,
    'v1/sets/english.json':                         setListingFixture(),
    'v1/cards/english.json':                        cardListFixture(),
    'v1/distributions.json':                        distributionsSummaryFixture(),
    'v1/distributions/spring-tins.json':            springTinsFixture(),
    'v1/distributions/fall-tins.json':              fallTinsFixture(),
    'v1/distribution-series/collector-s-tins.json': distributionSeriesFixture(),
    ...externalIdFiles(),
    'v1/marketplaces.json':                         marketplacesSummaryFixture(),
    'v1/marketplaces/english/base-set.json':        marketplaceSetFixture(),
    'v1/moved.json':                                movedFileFixture(),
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

/** Reads all current play group rows from the isolated test database. */
async function readPlayRows() {
  return database!.select().from(CardCorpusPlay);
}

/** Reads all current play member rows from the isolated test database. */
async function readPlayMemberRows() {
  return database!.select().from(CardCorpusPlayMember);
}

/** Reads all current painting rows from the isolated test database. */
async function readPaintingRows() {
  return database!.select().from(CardCorpusPainting);
}

/** Reads all current painting member rows from the isolated test database. */
async function readPaintingMemberRows() {
  return database!.select().from(CardCorpusPaintingMember);
}

/** Reads all current counterpart rows from the isolated test database. */
async function readCounterpartRows() {
  return database!.select().from(CardCorpusCounterpart);
}

/** Reads all current species rows from the isolated test database. */
async function readSpeciesRows() {
  return database!.select().from(CardCorpusSpecies);
}

/** Reads all current evolution family rows from the isolated test database. */
async function readFamilyRows() {
  return database!.select().from(CardCorpusFamily);
}

/** Reads all current artist rows from the isolated test database. */
async function readArtistRows() {
  return database!.select().from(CardCorpusArtist);
}

/** Reads all current character rows from the isolated test database. */
async function readCharacterRows() {
  return database!.select().from(CardCorpusCharacter);
}

/** Reads all current distribution rows from the isolated test database. */
async function readDistributionRows() {
  return database!.select().from(CardCorpusDistribution);
}

/** Reads all current distribution series rows from the isolated test database. */
async function readDistributionSeriesRows() {
  return database!.select().from(CardCorpusDistributionSeries);
}

/** Reads all current external id rows from the isolated test database. */
async function readExternalIdRows() {
  return database!.select().from(CardCorpusExternalId);
}

/** Reads all current marketplace rows from the isolated test database. */
async function readMarketplaceRows() {
  return database!.select().from(CardCorpusMarketplace);
}

/** Reads all current moved address rows from the isolated test database. */
async function readMovedRows() {
  return database!.select().from(CardCorpusMoved);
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
  await assertDisposableTestDatabase(database);
  await database.$client`
    TRUNCATE pokemon_data.cardcorpus_changes,
      pokemon_data.cardcorpus_imports,
      pokemon_data.cardcorpus_metadata,
      pokemon_data.cardcorpus_sets,
      pokemon_data.cardcorpus_cards,
      pokemon_data.cardcorpus_texts,
      pokemon_data.cardcorpus_plays,
      pokemon_data.cardcorpus_play_members,
      pokemon_data.cardcorpus_paintings,
      pokemon_data.cardcorpus_painting_members,
      pokemon_data.cardcorpus_counterparts,
      pokemon_data.cardcorpus_species,
      pokemon_data.cardcorpus_families,
      pokemon_data.cardcorpus_artists,
      pokemon_data.cardcorpus_characters,
      pokemon_data.cardcorpus_distributions,
      pokemon_data.cardcorpus_distribution_series,
      pokemon_data.cardcorpus_external_ids,
      pokemon_data.cardcorpus_marketplaces,
      pokemon_data.cardcorpus_moved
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
    const historyTask = (await listCardCorpusImportHistory(database!))
      .find(task => task.taskRunId === failedTaskRunId)!;
    expect(historyTask).toMatchObject({ status: 'failed', dryRun: false });
    expect(historyTask.tables.map(table => [table.table, table.status])).toEqual([
      ['sets', 'completed'],
      ['cards', 'failed'],
    ]);
    expect(historyTask.tables[0]?.label).toBe('系列');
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

  test.skipIf(!testDatabase)('imports play groups and ordered members from one shared parse with open errata retained', async () => {
    const files = relationFiles();
    const filesRecord = files as Record<string, unknown>;
    const { root, commit } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({ root, params: { tables: ['plays', 'play_members'] } });
    const tables = resultTables(run.result);
    expect(tables.map(table => [table.table, table.label])).toEqual([
      ['plays', '重印分组'],
      ['play_members', '重印成员'],
    ]);
    expect(tables[0]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect(tables[1]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });

    const readPaths = [
      'v1/plays/charizard-ex-112f.json',
      'v1/sets/english.json',
      'v1/cards/english.json',
    ];
    const expectedBytes = readPaths
      .map(path => Buffer.byteLength(JSON.stringify(filesRecord[path], null, 2)))
      .reduce((sum, size) => sum + size, 0);
    expect(tables[0]!.timings.fileCount).toBe(readPaths.length);
    expect(tables[0]!.timings.byteCount).toBe(expectedBytes);
    expect(tables[1]!.timings.fileCount).toBe(0);
    expect(tables[1]!.timings.byteCount).toBe(0);
    expect(tables[1]!.timings.parseMs).toBe(0);
    expect(tables[1]!.timings.stageMs).toBeGreaterThanOrEqual(0);

    const rawPlay = relationPlayFixture();
    const plays = await readPlayRows();
    expect(plays).toHaveLength(1);
    const playRow = plays[0]!;
    expect(playRow).toMatchObject({ playId: 'charizard-ex-112f', name: 'Charizard ex' });
    expect(playRow.data).toEqual(rawPlay);
    expect(playRow.hash).toBe(hashJson(rawPlay));
    const errata = playRow.data.errata as Array<{ parts?: Record<string, unknown> }>;
    expect(errata[1]?.parts).toEqual({
      'attack1 text': 'String value.',
      'effect':       ['Array value.'],
    });

    const members = (await readPlayMemberRows()).sort((left, right) => left.position - right.position);
    expect(members.map(member => ({
      playId:   member.playId,
      setId:    member.setId,
      cardId:   member.cardId,
      position: member.position,
      basis:    member.basis,
    }))).toEqual([
      {
        playId:   'charizard-ex-112f',
        setId:    'english/scarlet-violet-151',
        cardId:   '006',
        position: 0,
        basis:    'identical',
      },
      {
        playId:   'charizard-ex-112f',
        setId:    'english/scarlet-violet-151',
        cardId:   '199',
        position: 1,
        basis:    'wording',
      },
    ]);

    const imports = await allImports();
    expect(imports.every(row => row.status === 'completed' && row.commit === commit)).toBe(true);
    expect(await allChanges()).toHaveLength(0);

    const skipped = await runImportTask({ root, params: { tables: ['plays', 'play_members'] } });
    expect(resultTables(skipped.result).map(table => table.status)).toEqual(['skipped', 'skipped']);
  });

  test.skipIf(!testDatabase)('blocks shared play parse failures and stops after play member validation fails', async () => {
    const { root, repo } = createRepository(relationFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['plays', 'play_members'] } });
    const baselinePlays = await readPlayRows();
    const baselineMembers = await readPlayMemberRows();

    await commitMetadata(repo, { 'v1/plays/charizard-ex-112f.json': '{broken' });
    const brokenRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['plays', 'play_members'] },
      taskRunId: brokenRunId,
    })).rejects.toThrow('v1/plays/charizard-ex-112f.json');
    expect(await readPlayRows()).toEqual(baselinePlays);
    expect(await readPlayMemberRows()).toEqual(baselineMembers);
    expect(await allChanges()).toHaveLength(0);
    const brokenImports = (await allImports()).filter(row => row.taskRunId === brokenRunId);
    expect(brokenImports.find(row => row.tableName === 'plays')).toMatchObject({
      status: 'failed',
    });
    expect(brokenImports.find(row => row.tableName === 'play_members')).toMatchObject({
      status: 'not_run',
    });

    const missingPaintingPlay = relationPlayFixture({
      cards: [
        relationPlayCardFixture({ painting: { $kind: 'painting', id: 'missing-painting' } }),
        relationPlayCardFixture({ id: '199', basis: 'wording', painting: undefined }),
      ],
    });
    await commitMetadata(repo, { 'v1/plays/charizard-ex-112f.json': missingPaintingPlay });
    const missingPaintingRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['plays', 'play_members'] },
      taskRunId: missingPaintingRunId,
    })).rejects.toThrow('v1/paintings/missing-painting.json');
    expect(await readPlayRows()).toEqual(baselinePlays);
    expect(await readPlayMemberRows()).toEqual(baselineMembers);
    expect(await allChanges()).toHaveLength(0);

    const duplicateMembersPlay = relationPlayFixture({
      name:      'Charizard ex Revised',
      cardCount: 3,
      cards:     [
        relationPlayCardFixture(),
        relationPlayCardFixture({ id: '199', basis: 'wording' }),
        relationPlayCardFixture({ id: '006' }),
      ],
    });
    await commitMetadata(repo, { 'v1/plays/charizard-ex-112f.json': duplicateMembersPlay });
    const duplicateRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['plays', 'play_members'] },
      taskRunId: duplicateRunId,
    })).rejects.toThrow('主键重复');

    const playsAfter = await readPlayRows();
    expect(playsAfter).toHaveLength(1);
    expect(playsAfter[0]?.data).toEqual(duplicateMembersPlay);
    expect(playsAfter[0]?.hash).toBe(hashJson(duplicateMembersPlay));
    expect(await readPlayMemberRows()).toEqual(baselineMembers);
    const duplicateImports = (await allImports()).filter(row => row.taskRunId === duplicateRunId);
    expect(duplicateImports.find(row => row.tableName === 'plays')).toMatchObject({
      status:       'completed',
      updatedCount: 1,
    });
    expect(duplicateImports.find(row => row.tableName === 'play_members')).toMatchObject({
      status: 'failed',
    });
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'plays',
      changeType: 'updated',
      sourceKey:  { playId: 'charizard-ex-112f' },
      beforeHash: hashJson(relationPlayFixture()),
      afterHash:  hashJson(duplicateMembersPlay),
    });
  });

  test.skipIf(!testDatabase)('imports painting snapshots, subgroup members and directed counterparts from one parse', async () => {
    const files = relationFiles();
    const filesRecord = files as Record<string, unknown>;
    const { root, commit } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const preview = await runImportTask({
      root,
      params: { tables: ['paintings', 'painting_members', 'counterparts'], dryRun: true },
    });
    const previewTables = resultTables(preview.result);
    expect(previewTables.map(table => table.table)).toEqual(['paintings', 'painting_members', 'counterparts']);
    expect(previewTables.map(table => table.counts)).toEqual([
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
    ]);
    expect(await readPaintingRows()).toHaveLength(0);
    expect(await readPaintingMemberRows()).toHaveLength(0);
    expect(await readCounterpartRows()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);

    const run = await runImportTask({ root, params: { tables: ['paintings', 'painting_members', 'counterparts'] } });
    const tables = resultTables(run.result);
    expect(tables.map(table => [table.table, table.label])).toEqual([
      ['paintings', '插画'],
      ['painting_members', '插画成员'],
      ['counterparts', '跨语言对应'],
    ]);
    expect(tables[0]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect(tables[1]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    expect(tables[2]).toMatchObject({
      status:      'completed',
      counts:      { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });

    const readPaths = [
      'v1/paintings/charizard-ex-omex.json',
      'v1/sets/english.json',
      'v1/sets/japanese.json',
      'v1/sets/zh-hans.json',
      'v1/cards/english.json',
      'v1/cards/japanese.json',
      'v1/cards/zh-hans.json',
    ];
    const expectedBytes = readPaths
      .map(path => Buffer.byteLength(JSON.stringify(filesRecord[path], null, 2)))
      .reduce((sum, size) => sum + size, 0);
    expect(tables[0]!.timings.fileCount).toBe(readPaths.length);
    expect(tables[0]!.timings.byteCount).toBe(expectedBytes);
    expect(tables[1]!.timings.fileCount).toBe(0);
    expect(tables[1]!.timings.byteCount).toBe(0);
    expect(tables[1]!.timings.parseMs).toBe(0);
    expect(tables[2]!.timings.fileCount).toBe(0);
    expect(tables[2]!.timings.byteCount).toBe(0);
    expect(tables[2]!.timings.parseMs).toBe(0);

    const rawPainting = relationPaintingFixture();
    const paintings = await readPaintingRows();
    expect(paintings).toHaveLength(1);
    const paintingRow = paintings[0]!;
    expect(paintingRow).toMatchObject({
      paintingId:       'charizard-ex-omex',
      firstPrintSetId:  'japanese/pokemon-card-151',
      firstPrintCardId: '006',
    });
    expect(paintingRow.data).toEqual(rawPainting);
    expect(paintingRow.hash).toBe(hashJson(rawPainting));

    const members = (await readPaintingMemberRows()).sort((left, right) => (
      left.groupIndex - right.groupIndex || left.position - right.position
    ));
    expect(members.map(member => ({
      paintingId: member.paintingId,
      setId:      member.setId,
      cardId:     member.cardId,
      groupIndex: member.groupIndex,
      position:   member.position,
    }))).toEqual([
      {
        paintingId: 'charizard-ex-omex',
        setId:      'japanese/pokemon-card-151',
        cardId:     '006',
        groupIndex: 0,
        position:   0,
      },
      {
        paintingId: 'charizard-ex-omex',
        setId:      'english/scarlet-violet-151',
        cardId:     '006',
        groupIndex: 0,
        position:   1,
      },
      {
        paintingId: 'charizard-ex-omex',
        setId:      'zh-hans/collect-151',
        cardId:     '006',
        groupIndex: 0,
        position:   2,
      },
      {
        paintingId: 'charizard-ex-omex',
        setId:      'english/scarlet-violet-151',
        cardId:     '199',
        groupIndex: 1,
        position:   0,
      },
    ]);

    const counterparts = await readCounterpartRows();
    expect(counterparts).toHaveLength(3);
    const englishToZhHans = counterparts.find(row => (
      row.setId === 'english/scarlet-violet-151' && row.cardId === '006' && row.targetCatalog === 'zh-hans'
    ));
    expect(englishToZhHans).toMatchObject({
      setId:         'english/scarlet-violet-151',
      cardId:        '006',
      targetCatalog: 'zh-hans',
      targetSetId:   'zh-hans/collect-151',
      targetCardId:  '006',
      printCount:    3,
      via:           null,
    });
    const japaneseToEnglish = counterparts.find(row => (
      row.setId === 'japanese/pokemon-card-151' && row.cardId === '006' && row.targetCatalog === 'english'
    ));
    expect(japaneseToEnglish).toMatchObject({
      targetSetId:  'english/scarlet-violet-151',
      targetCardId: '006',
      printCount:   1,
      via:          'original',
    });
    expect(counterparts.some(row => row.setId === 'zh-hans/collect-151')).toBe(false);

    const imports = await allImports();
    expect(imports.filter(row => !row.dryRun).every(row => row.status === 'completed' && row.commit === commit)).toBe(true);
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('updates relation fields with stats only and leaves unselected tables and versions untouched', async () => {
    const { root, repo } = createRepository(relationFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['paintings', 'painting_members', 'counterparts'] } });
    const baselinePaintings = await readPaintingRows();
    const baselineMembers = await readPaintingMemberRows();

    const updatedPainting = relationPaintingFixture();
    const prints = updatedPainting.prints as Record<string, Record<string, {
      links?: { counterparts?: Record<string, { printCount: number, via?: string }> };
    }>>;
    const englishToZhHans = prints['english/scarlet-violet-151']!['006']!.links!.counterparts!['zh-hans']!;
    englishToZhHans.printCount = 4;
    englishToZhHans.via = 'reprint';

    const commit2 = await commitMetadata(repo, {
      'v1/paintings/charizard-ex-omex.json': updatedPainting,
    });

    const counterpartRun = await runImportTask({ root, params: { tables: ['counterparts'] } });
    const counterpartTable = resultTables(counterpartRun.result)[0]!;
    expect(counterpartTable).toMatchObject({
      table:  'counterparts',
      label:  '跨语言对应',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 2 },
    });
    expect(await readPaintingRows()).toEqual(baselinePaintings);
    expect(await readPaintingMemberRows()).toEqual(baselineMembers);
    const counterpartImports = (await allImports()).filter(row => row.taskRunId === counterpartRun.taskRunId);
    expect(counterpartImports.map(row => row.tableName)).toEqual(['counterparts']);
    expect(counterpartImports[0]).toMatchObject({
      commit:       commit2,
      status:       'completed',
      updatedCount: 1,
    });
    expect((await allImports()).filter(row => row.tableName === 'paintings')).toHaveLength(1);
    expect((await allImports()).filter(row => row.tableName === 'painting_members')).toHaveLength(1);
    const updatedCounterpart = (await readCounterpartRows()).find(row => (
      row.setId === 'english/scarlet-violet-151' && row.cardId === '006' && row.targetCatalog === 'zh-hans'
    ));
    expect(updatedCounterpart).toMatchObject({
      targetSetId:  'zh-hans/collect-151',
      targetCardId: '006',
      printCount:   4,
      via:          'reprint',
    });
    expect(await allChanges()).toHaveLength(0);

    const membersRun = await runImportTask({ root, params: { tables: ['painting_members'], force: true } });
    expect(resultTables(membersRun.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 0, deleted: 0, unchanged: 4 },
    });
    expect(await readPaintingRows()).toEqual(baselinePaintings);
    expect(await allChanges()).toHaveLength(0);

    const paintingsRun = await runImportTask({ root, params: { tables: ['paintings'], force: true } });
    expect(resultTables(paintingsRun.result)[0]).toMatchObject({
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
    });
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'paintings',
      sourceKey:  { paintingId: 'charizard-ex-omex' },
      changeType: 'updated',
      beforeHash: hashJson(relationPaintingFixture()),
      afterHash:  hashJson(updatedPainting),
    });
    expect((await readPaintingRows())[0]?.hash).toBe(hashJson(updatedPainting));
  });

  test.skipIf(!testDatabase)('keeps committed paintings when member validation fails and stops later counterparts', async () => {
    const { root, repo } = createRepository(relationFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['paintings', 'painting_members', 'counterparts'] } });
    const baselinePaintings = await readPaintingRows();
    const baselineMembers = await readPaintingMemberRows();
    const baselineCounterparts = await readCounterpartRows();

    await commitMetadata(repo, { 'v1/paintings/charizard-ex-omex.json': '{broken' });
    const brokenRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['paintings', 'painting_members', 'counterparts'] },
      taskRunId: brokenRunId,
    })).rejects.toThrow('v1/paintings/charizard-ex-omex.json');
    expect(await readPaintingRows()).toEqual(baselinePaintings);
    expect(await readPaintingMemberRows()).toEqual(baselineMembers);
    expect(await readCounterpartRows()).toEqual(baselineCounterparts);
    const brokenImports = (await allImports()).filter(row => row.taskRunId === brokenRunId);
    expect(brokenImports.find(row => row.tableName === 'paintings')).toMatchObject({ status: 'failed' });
    expect(brokenImports.find(row => row.tableName === 'painting_members')).toMatchObject({ status: 'not_run' });
    expect(brokenImports.find(row => row.tableName === 'counterparts')).toMatchObject({ status: 'not_run' });

    const duplicatePainting = relationPaintingFixture();
    duplicatePainting.extraPaintingField = 'changed';
    const duplicateCards = duplicatePainting.cards as unknown as Array<Array<Record<string, unknown>>>;
    duplicateCards[0]!.push({ $kind: 'card', set: 'english/scarlet-violet-151', id: '006' });
    const duplicatePrints = duplicatePainting.prints as Record<string, Record<string, {
      links?: { counterparts?: Record<string, { printCount: number }> };
    }>>;
    duplicatePrints['english/scarlet-violet-151']!['006']!.links!.counterparts!['zh-hans']!.printCount = 9;
    await commitMetadata(repo, { 'v1/paintings/charizard-ex-omex.json': duplicatePainting });

    const duplicateRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['paintings', 'painting_members', 'counterparts'] },
      taskRunId: duplicateRunId,
    })).rejects.toThrow('主键重复');

    const paintingsAfter = await readPaintingRows();
    expect(paintingsAfter).toHaveLength(1);
    expect(paintingsAfter[0]?.data).toEqual(duplicatePainting);
    expect(paintingsAfter[0]?.hash).toBe(hashJson(duplicatePainting));
    expect(await readPaintingMemberRows()).toEqual(baselineMembers);
    expect(await readCounterpartRows()).toEqual(baselineCounterparts);
    const duplicateImports = (await allImports()).filter(row => row.taskRunId === duplicateRunId);
    expect(duplicateImports.find(row => row.tableName === 'paintings')).toMatchObject({
      status:       'completed',
      updatedCount: 1,
    });
    expect(duplicateImports.find(row => row.tableName === 'painting_members')).toMatchObject({
      status: 'failed',
    });
    expect(duplicateImports.find(row => row.tableName === 'counterparts')).toMatchObject({
      status: 'not_run',
    });
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'paintings',
      changeType: 'updated',
      sourceKey:  { paintingId: 'charizard-ex-omex' },
      beforeHash: hashJson(relationPaintingFixture()),
      afterHash:  hashJson(duplicatePainting),
    });
  });

  test.skipIf(!testDatabase)('keeps relation rows with invalid references and declared count mismatches while warning', async () => {
    const play = relationPlayFixture({
      cardCount: 3,
      cards:     [
        relationPlayCardFixture({ id: '999' }),
        relationPlayCardFixture({ id: '199', basis: 'wording' }),
      ],
    });
    const painting = relationPaintingFixture({
      printCount: 5,
      cardCount:  3,
      firstPrint: { $kind: 'card', set: 'japanese/pokemon-card-151', id: '999' },
    });
    const paintingCards = painting.cards as unknown as Array<Array<Record<string, unknown>>>;
    paintingCards[0]![1] = { $kind: 'card', set: 'english/scarlet-violet-151', id: '999' };
    const prints = painting.prints as Record<string, Record<string, {
      links?: { counterparts?: Record<string, { id: string }> };
    }>>;
    prints['english/scarlet-violet-151']!['006']!.links!.counterparts!['zh-hans']!.id = '999';
    const files = relationFiles({
      'v1/plays/charizard-ex-112f.json':     play,
      'v1/paintings/charizard-ex-omex.json': painting,
    });
    const { root } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({
      root,
      params: { tables: ['plays', 'play_members', 'paintings', 'painting_members', 'counterparts'] },
    });
    const tables = resultTables(run.result);
    expect(tables.map(table => table.status)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
    expect(tables.map(table => table.counts)).toEqual([
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 3, updated: 0, deleted: 0, unchanged: 0 },
    ]);

    const playsDiagnostics = tables[0]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(playsDiagnostics.total).toBe(1);
    expect(playsDiagnostics.samples[0]).toMatchObject({
      file:     'v1/plays/charizard-ex-112f.json',
      recordId: 'cardCount',
      reason:   '声明 3 张卡牌，实际 2 张。',
    });

    const playMemberDiagnostics = tables[1]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(playMemberDiagnostics.total).toBe(1);
    expect(playMemberDiagnostics.samples[0]).toMatchObject({
      file:     'v1/plays/charizard-ex-112f.json',
      recordId: 'english/scarlet-violet-151/999',
      reason:   '引用的卡牌 999 不在系列 english/scarlet-violet-151 中。',
    });

    const paintingDiagnostics = tables[2]!.diagnostics;
    const paintingCounts = paintingDiagnostics.find(group => group.type === 'count_mismatch')!;
    expect(paintingCounts.total).toBe(2);
    expect(paintingCounts.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: 'v1/paintings/charizard-ex-omex.json', recordId: 'cardCount' }),
      expect.objectContaining({ file: 'v1/paintings/charizard-ex-omex.json', recordId: 'printCount' }),
    ]));
    const paintingBroken = paintingDiagnostics.find(group => group.type === 'broken_reference')!;
    expect(paintingBroken.total).toBe(1);
    expect(paintingBroken.samples[0]).toMatchObject({
      file:     'v1/paintings/charizard-ex-omex.json',
      recordId: 'japanese/pokemon-card-151/999',
      reason:   '引用的卡牌 999 不在系列 japanese/pokemon-card-151 中。',
    });

    const memberBroken = tables[3]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(memberBroken.total).toBe(1);
    expect(memberBroken.samples[0]).toMatchObject({
      file:     'v1/paintings/charizard-ex-omex.json',
      recordId: 'english/scarlet-violet-151/999',
      reason:   '引用的卡牌 999 不在系列 english/scarlet-violet-151 中。',
    });

    const counterpartBroken = tables[4]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(counterpartBroken.total).toBe(1);
    expect(counterpartBroken.samples[0]).toMatchObject({
      file:     'v1/paintings/charizard-ex-omex.json',
      recordId: 'english/scarlet-violet-151/006',
      reason:   '引用的卡牌 999 不在系列 zh-hans/collect-151 中。',
    });

    const counterpartRows = await readCounterpartRows();
    expect(counterpartRows.some(row => (
      row.setId === 'english/scarlet-violet-151' && row.cardId === '006' && row.targetCardId === '999'
    ))).toBe(true);
    expect((await readPaintingMemberRows()).some(row => row.cardId === '999')).toBe(true);
    expect((await readPaintingRows())[0]?.firstPrintCardId).toBe('999');
  });

  test.skipIf(!testDatabase)('imports species, families, artists and characters independently without storing card summary lists', async () => {
    const files = speciesPeopleFiles();
    const filesRecord = files as Record<string, unknown>;
    const { root, commit } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const preview = await runImportTask({
      root,
      params: { tables: ['species', 'families', 'artists', 'characters'], dryRun: true },
    });
    const previewTables = resultTables(preview.result);
    expect(previewTables.map(table => [table.table, table.label])).toEqual([
      ['species', '物种'],
      ['families', '进化家族'],
      ['artists', '画师'],
      ['characters', '人物'],
    ]);
    expect(previewTables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    ]);
    expect(previewTables.every(table => table.status === 'completed' && table.diagnostics.length === 0)).toBe(true);
    expect(await readSpeciesRows()).toHaveLength(0);
    expect(await readFamilyRows()).toHaveLength(0);
    expect(await readArtistRows()).toHaveLength(0);
    expect(await readCharacterRows()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);
    const previewImports = await allImports();
    expect(previewImports.every(row => row.dryRun && row.status === 'completed' && row.commit === commit)).toBe(true);

    const artistsRun = await runImportTask({ root, params: { tables: ['artists'] } });
    const artistsTable = resultTables(artistsRun.result)[0]!;
    expect(artistsTable).toMatchObject({
      table:       'artists',
      label:       '画师',
      status:      'completed',
      counts:      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      diagnostics: [],
    });
    const expectedArtistsBytes = Buffer.byteLength(JSON.stringify(filesRecord['v1/artists.json'], null, 2));
    expect(artistsTable.timings.fileCount).toBe(1);
    expect(artistsTable.timings.byteCount).toBe(expectedArtistsBytes);
    expect(artistsTable.timings.parseMs).toBeGreaterThanOrEqual(0);
    expect(artistsTable.timings.stageMs).toBeGreaterThanOrEqual(0);
    expect(await readSpeciesRows()).toHaveLength(0);
    expect(await readFamilyRows()).toHaveLength(0);
    expect(await readCharacterRows()).toHaveLength(0);
    expect((await allImports()).filter(row => !row.dryRun).map(row => row.tableName)).toEqual(['artists']);

    const artists = await readArtistRows();
    const artistRow = artists.find(row => row.artistId === 'ken-sugimori')!;
    expect(artistRow).toMatchObject({ artistId: 'ken-sugimori', name: 'Ken Sugimori' });
    expect(artistRow.data).toEqual(artistsFixture().artists[0]);
    expect(artistRow.hash).toBe(hashJson(artistsFixture().artists[0]));
    expect(artistRow.data.credits).toEqual(['K. Sugimori']);
    expect(artistRow.data.extraArtist).toBe('kept');

    const run = await runImportTask({ root, params: { tables: ['species', 'families', 'characters'] } });
    const tables = resultTables(run.result);
    expect(tables.map(table => [table.table, table.label])).toEqual([
      ['species', '物种'],
      ['families', '进化家族'],
      ['characters', '人物'],
    ]);
    expect(tables.map(table => table.status)).toEqual(['completed', 'completed', 'completed']);
    expect(tables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    ]);
    expect(tables.every(table => table.diagnostics.length === 0)).toBe(true);

    const readPaths = ['v1/pokemon.json', 'v1/pokemon-families/meowth.json'];
    const expectedSpeciesBytes = readPaths
      .map(path => Buffer.byteLength(JSON.stringify(filesRecord[path], null, 2)))
      .reduce((sum, size) => sum + size, 0);
    expect(tables[0]!.timings.fileCount).toBe(readPaths.length);
    expect(tables[0]!.timings.byteCount).toBe(expectedSpeciesBytes);
    expect(tables[1]!.timings.fileCount).toBe(0);
    expect(tables[1]!.timings.byteCount).toBe(0);
    expect(tables[1]!.timings.parseMs).toBe(0);
    expect(tables[1]!.timings.stageMs).toBeGreaterThanOrEqual(0);
    const expectedCharactersBytes = Buffer.byteLength(JSON.stringify(filesRecord['v1/characters.json'], null, 2));
    expect(tables[2]!.timings.fileCount).toBe(1);
    expect(tables[2]!.timings.byteCount).toBe(expectedCharactersBytes);

    const speciesRows = (await readSpeciesRows()).sort((left, right) => left.dex - right.dex);
    expect(speciesRows.map(row => ({
      dex:        row.dex,
      name:       row.name,
      generation: row.generation,
      familyId:   row.familyId,
    }))).toEqual([
      { dex: 52, name: 'Meowth', generation: 1, familyId: 'meowth' },
      { dex: 53, name: 'Persian', generation: 1, familyId: 'meowth' },
    ]);
    const rawSpecies = speciesFixture().species as Array<Record<string, unknown>>;
    const firstSpecies = speciesRows[0]!;
    expect(firstSpecies.data).toEqual(rawSpecies[0]);
    expect(firstSpecies.hash).toBe(hashJson(rawSpecies[0]));
    expect((firstSpecies.data.forms as Array<{ id: string }>).map(form => form.id)).toEqual(['52', '52:galar']);
    expect(firstSpecies.data.extraSpeciesField).toBe('kept');

    const families = await readFamilyRows();
    expect(families).toHaveLength(1);
    expect(families[0]).toMatchObject({ familyId: 'meowth' });
    expect(families[0]?.data).toEqual(familyFixture());
    expect(families[0]?.hash).toBe(hashJson(familyFixture()));
    expect((families[0]?.data.transitions as Array<{ change: string }>)[0]?.change).toBe('evolves');

    const characters = await readCharacterRows();
    expect(characters).toHaveLength(1);
    expect(characters[0]).toMatchObject({ characterId: 'misty', name: 'Misty' });
    expect(characters[0]?.data).toEqual(charactersFixture().characters[0]);
    expect(characters[0]?.hash).toBe(hashJson(charactersFixture().characters[0]));
    expect(characters[0]?.data.extraCharacter).toBe('kept');

    expect(await readArtistRows()).toHaveLength(2);
    expect(await readCardRows()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);

    const skipped = await runImportTask({
      root,
      params: { tables: ['species', 'families', 'artists', 'characters'] },
    });
    expect(resultTables(skipped.result).map(table => table.status)).toEqual([
      'skipped',
      'skipped',
      'skipped',
      'skipped',
    ]);
  });

  test.skipIf(!testDatabase)('updates and deletes one table while leaving other tables and their versions untouched', async () => {
    const { root, repo } = createRepository(speciesPeopleFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({
      root,
      params: { tables: ['species', 'families', 'artists', 'characters'] },
    });
    const baselineFamilies = await readFamilyRows();
    const baselineArtists = await readArtistRows();
    const baselineCharacters = await readCharacterRows();

    const revisedSpecies = speciesFixture({
      speciesCount: 1,
      formCount:    2,
      species:      [{
        ...speciesFixture().species[0],
        name: 'Meowth Revised',
      }],
    });
    await commitMetadata(repo, { 'v1/pokemon.json': revisedSpecies });
    const speciesRun = await runImportTask({ root, params: { tables: ['species'] } });
    expect(resultTables(speciesRun.result)[0]).toMatchObject({
      table:  'species',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 1, unchanged: 0 },
    });
    const speciesAfter = await readSpeciesRows();
    expect(speciesAfter).toHaveLength(1);
    expect(speciesAfter[0]).toMatchObject({ dex: 52, name: 'Meowth Revised' });
    expect(speciesAfter[0]?.hash).toBe(hashJson((revisedSpecies.species as Array<Record<string, unknown>>)[0]));
    expect(await readFamilyRows()).toEqual(baselineFamilies);
    expect(await readArtistRows()).toEqual(baselineArtists);
    expect(await readCharacterRows()).toEqual(baselineCharacters);

    const speciesChanges = await allChanges();
    expect(speciesChanges).toHaveLength(2);
    expect(speciesChanges.find(change => change.changeType === 'updated')).toMatchObject({
      tableName:  'species',
      sourceKey:  { dex: 52 },
      beforeHash: hashJson(speciesFixture().species[0]),
      afterHash:  hashJson((revisedSpecies.species as Array<Record<string, unknown>>)[0]),
    });
    expect(speciesChanges.find(change => change.changeType === 'deleted')).toMatchObject({
      tableName:  'species',
      sourceKey:  { dex: 53 },
      beforeHash: hashJson(speciesFixture().species[1]),
      afterHash:  null,
    });
    for (const tableName of ['families', 'artists', 'characters']) {
      expect((await allImports()).filter(row => row.tableName === tableName && !row.dryRun)).toHaveLength(1);
    }

    const revisedArtists = artistsFixture({
      artistCount: 1,
      artists:     [{
        ...artistsFixture().artists[0],
        name:    'Ken Sugimori Revised',
        credits: ['Kei Hoshiba'],
      }],
    });
    await commitMetadata(repo, { 'v1/artists.json': revisedArtists });
    const artistsRun = await runImportTask({ root, params: { tables: ['artists'] } });
    expect(resultTables(artistsRun.result)[0]).toMatchObject({
      table:  'artists',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 1, unchanged: 0 },
    });
    const artistsAfter = await readArtistRows();
    expect(artistsAfter).toHaveLength(1);
    expect(artistsAfter[0]).toMatchObject({ artistId: 'ken-sugimori', name: 'Ken Sugimori Revised' });
    expect(artistsAfter[0]?.data.credits).toEqual(['Kei Hoshiba']);
    expect(await readSpeciesRows()).toEqual(speciesAfter);
    expect(await readFamilyRows()).toEqual(baselineFamilies);
    expect(await readCharacterRows()).toEqual(baselineCharacters);
    expect(await allChanges()).toHaveLength(4);
  });

  test.skipIf(!testDatabase)('keeps species and people rows with broken references and declared count mismatches while warning', async () => {
    const brokenFamily = familyFixture({
      species: [{
        ...familyFixture().species[1],
        family: { $kind: 'pokemon-family', id: 'wrong' },
      }, {
        dex:        999,
        name:       'Missingno',
        generation: 1,
        family:     { $kind: 'pokemon-family', id: 'meowth' },
        forms:      [{ id: '999', name: 'Missingno', generation: 1, types: ['normal'] }],
      }],
      transitions: [{
        from:   { $kind: 'form', species: 52, id: '52' },
        to:     { $kind: 'form', species: 53, id: '53:missing' },
        change: 'evolves',
      }],
    });
    const files = speciesPeopleFiles({
      'v1/pokemon.json': speciesFixture({
        speciesCount:    9,
        familyCount:     2,
        transitionCount: 2,
        species:         [{
          ...speciesFixture().species[0],
          catalogs: ['english', 'japanese'],
        }, speciesFixture().species[1]],
      }),
      'v1/pokemon-families/meowth.json': brokenFamily,
      'v1/artists.json':                 artistsFixture({
        artistCount: 3,
        artists:     [{
          ...artistsFixture().artists[0],
          catalogs: ['english', 'japanese'],
        }, artistsFixture().artists[1]],
      }),
      'v1/characters.json': charactersFixture({
        characterCount: 2,
        characters:     [{
          ...charactersFixture().characters[0],
          catalogs: ['english', 'japanese'],
        }],
      }),
    });
    const { root } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({
      root,
      params: { tables: ['species', 'families', 'artists', 'characters'] },
    });
    const tables = resultTables(run.result);
    expect(tables.map(table => table.status)).toEqual(['completed', 'completed', 'completed', 'completed']);
    expect(tables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
    ]);

    const speciesCounts = tables[0]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(speciesCounts.total).toBe(1);
    expect(speciesCounts.samples[0]).toMatchObject({
      file:     'v1/pokemon.json',
      recordId: 'speciesCount',
      reason:   '声明 9 个物种，实际 2 个。',
    });
    const speciesBroken = tables[0]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(speciesBroken.total).toBe(2);
    expect(speciesBroken.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({
        file:     'v1/pokemon.json',
        recordId: '52',
        reason:   '引用的进化家族 meowth 不包含物种 52。',
      }),
      expect.objectContaining({
        file:     'v1/pokemon.json',
        recordId: '52',
        reason:   '引用的系列目录 japanese 不在清单中。',
      }),
    ]));

    const familiesCounts = tables[1]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(familiesCounts.total).toBe(2);
    expect(familiesCounts.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({
        file:     'v1/pokemon.json',
        recordId: 'familyCount',
        reason:   '声明 2 个进化家族，实际 1 个。',
      }),
      expect.objectContaining({
        file:     'v1/pokemon.json',
        recordId: 'transitionCount',
        reason:   '声明 2 条形态转换，实际 1 条。',
      }),
    ]));
    const familiesBroken = tables[1]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(familiesBroken.total).toBe(3);
    expect(familiesBroken.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({
        file:     'v1/pokemon-families/meowth.json',
        recordId: 'meowth/999',
        reason:   '引用的物种 999 不在物种资料中。',
      }),
      expect.objectContaining({
        file:     'v1/pokemon-families/meowth.json',
        recordId: 'meowth/53',
        reason:   '引用的进化家族 wrong 与当前家族 meowth 不一致。',
      }),
      expect.objectContaining({
        file:     'v1/pokemon-families/meowth.json',
        recordId: 'meowth/transitions/0',
        reason:   '引用的形态 53:missing 不在物种 53 的形态中。',
      }),
    ]));

    const artistCounts = tables[2]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(artistCounts.total).toBe(1);
    expect(artistCounts.samples[0]).toMatchObject({
      file:     'v1/artists.json',
      recordId: 'artistCount',
      reason:   '声明 3 位画师，实际 2 位。',
    });
    const artistBroken = tables[2]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(artistBroken.total).toBe(1);
    expect(artistBroken.samples[0]).toMatchObject({
      file:     'v1/artists.json',
      recordId: 'ken-sugimori',
      reason:   '引用的系列目录 japanese 不在清单中。',
    });

    const characterCounts = tables[3]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(characterCounts.total).toBe(1);
    expect(characterCounts.samples[0]).toMatchObject({
      file:     'v1/characters.json',
      recordId: 'characterCount',
      reason:   '声明 2 位人物，实际 1 位。',
    });
    const characterBroken = tables[3]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(characterBroken.total).toBe(1);
    expect(characterBroken.samples[0]).toMatchObject({
      file:     'v1/characters.json',
      recordId: 'misty',
      reason:   '引用的系列目录 japanese 不在清单中。',
    });

    expect(await readSpeciesRows()).toHaveLength(2);
    expect(await readFamilyRows()).toHaveLength(1);
    expect(await readArtistRows()).toHaveLength(2);
    expect(await readCharacterRows()).toHaveLength(1);
    expect(await allChanges()).toHaveLength(0);
  });

  test.skipIf(!testDatabase)('blocks shared family parse failures and keeps the committed species when family validation fails', async () => {
    const { root, repo } = createRepository(speciesPeopleFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    await runImportTask({ root, params: { tables: ['species', 'families'] } });
    const baselineSpecies = await readSpeciesRows();
    const baselineFamilies = await readFamilyRows();

    await commitMetadata(repo, { 'v1/pokemon-families/meowth.json': '{broken' });
    const brokenRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['species', 'families'] },
      taskRunId: brokenRunId,
    })).rejects.toThrow('v1/pokemon-families/meowth.json');
    expect(await readSpeciesRows()).toEqual(baselineSpecies);
    expect(await readFamilyRows()).toEqual(baselineFamilies);
    expect(await allChanges()).toHaveLength(0);
    const brokenImports = (await allImports()).filter(row => row.taskRunId === brokenRunId);
    expect(brokenImports.find(row => row.tableName === 'species')).toMatchObject({ status: 'failed' });
    expect(brokenImports.find(row => row.tableName === 'families')).toMatchObject({ status: 'not_run' });

    const revisedSpecies = speciesFixture({
      species: [{
        ...speciesFixture().species[0],
        name: 'Meowth Updated',
      }, speciesFixture().species[1]],
    });
    await commitMetadata(repo, {
      'v1/pokemon-families/meowth.json':    familyFixture(),
      'v1/pokemon-families/duplicate.json': familyFixture(),
      'v1/pokemon.json':                    revisedSpecies,
    });
    const duplicateRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['species', 'families'] },
      taskRunId: duplicateRunId,
    })).rejects.toThrow('主键重复');
    const speciesAfter = await readSpeciesRows();
    expect(speciesAfter).toHaveLength(2);
    expect(speciesAfter.find(row => row.dex === 52)?.name).toBe('Meowth Updated');
    expect(await readFamilyRows()).toEqual(baselineFamilies);
    const duplicateImports = (await allImports()).filter(row => row.taskRunId === duplicateRunId);
    expect(duplicateImports.find(row => row.tableName === 'species')).toMatchObject({
      status:       'completed',
      updatedCount: 1,
    });
    expect(duplicateImports.find(row => row.tableName === 'families')).toMatchObject({ status: 'failed' });
    const changes = await allChanges();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      tableName:  'species',
      sourceKey:  { dex: 52 },
      changeType: 'updated',
    });

    rmSync(join(repo, 'v1/pokemon-families/meowth.json'));
    rmSync(join(repo, 'v1/pokemon-families/duplicate.json'));
    commitAll(repo, 'remove family');
    const missingRunId = crypto.randomUUID();
    await expect(runImportTask({
      root,
      params:    { tables: ['species'] },
      taskRunId: missingRunId,
    })).rejects.toThrow('CardCorpus 仓库缺少进化家族文件 v1/pokemon-families/meowth.json。');
    expect(await readSpeciesRows()).toEqual(speciesAfter);
    expect(await readFamilyRows()).toEqual(baselineFamilies);
  });

  test.skipIf(!testDatabase)('previews and imports distributions, external ids, marketplaces and moved addresses without touching formal data on preview', async () => {
    const files = ticket08Files();
    const { root, commit } = createRepository(files);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    const params = { tables: ['distributions', 'distribution_series', 'external_ids', 'marketplaces', 'moved'] };

    const preview = await runImportTask({ root, params: { ...params, dryRun: true } });
    const previewTables = resultTables(preview.result);
    expect(previewTables.map(table => [table.table, table.label])).toEqual([
      ['distributions', '发行渠道'],
      ['distribution_series', '发行渠道系列'],
      ['external_ids', '外部编号'],
      ['marketplaces', '交易平台'],
      ['moved', '地址变更'],
    ]);
    expect(previewTables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 14, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 5, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
    ]);
    expect(previewTables.every(table => table.status === 'completed' && table.diagnostics.length === 0)).toBe(true);
    expect(await readDistributionRows()).toHaveLength(0);
    expect(await readDistributionSeriesRows()).toHaveLength(0);
    expect(await readExternalIdRows()).toHaveLength(0);
    expect(await readMarketplaceRows()).toHaveLength(0);
    expect(await readMovedRows()).toHaveLength(0);
    expect(await allChanges()).toHaveLength(0);
    const previewImports = await allImports();
    expect(previewImports).toHaveLength(5);
    expect(previewImports.every(row => row.dryRun && row.status === 'completed' && row.commit === commit)).toBe(true);

    const run = await runImportTask({ root, params });
    const tables = resultTables(run.result);
    expect(tables.map(table => table.status)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
    expect(tables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 14, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 5, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
    ]);
    expect(tables.every(table => table.diagnostics.length === 0)).toBe(true);

    const filesRecord = files as Record<string, unknown>;
    const sharedPaths = [
      'v1/distributions.json',
      'v1/distributions/spring-tins.json',
      'v1/distributions/fall-tins.json',
      'v1/distribution-series/collector-s-tins.json',
    ];
    const sharedBytes = sharedPaths
      .map(path => Buffer.byteLength(JSON.stringify(filesRecord[path], null, 2)))
      .reduce((sum, size) => sum + size, 0);
    expect(tables[0]!.timings.fileCount).toBe(sharedPaths.length);
    expect(tables[0]!.timings.byteCount).toBe(sharedBytes);
    expect(tables[1]!.timings).toMatchObject({ fileCount: 0, byteCount: 0, parseMs: 0 });
    expect(tables[2]!.timings.fileCount).toBeGreaterThanOrEqual(8);
    expect(tables[3]!.timings.fileCount).toBeGreaterThanOrEqual(2);
    expect(tables[4]!.timings.fileCount).toBeGreaterThanOrEqual(1);

    const rawSpring = springTinsFixture();
    const rawFall = fallTinsFixture();
    const rawSeries = distributionSeriesFixture();
    const distributionRows = await readDistributionRows();
    expect(distributionRows).toHaveLength(2);
    const springRow = distributionRows.find(row => row.distributionId === 'spring-tins')!;
    expect(springRow).toMatchObject({
      name:     'Spring Tins',
      category: 'product_promotion',
      seriesId: 'collector-s-tins',
    });
    expect(springRow.data).toEqual(rawSpring);
    expect(springRow.hash).toBe(hashJson(rawSpring));
    const fallRow = distributionRows.find(row => row.distributionId === 'fall-tins')!;
    expect(fallRow).toMatchObject({ name: 'Fall Tins', category: 'event', seriesId: null });
    expect(fallRow.data).toEqual(rawFall);
    expect(fallRow.hash).toBe(hashJson(rawFall));

    const seriesRows = await readDistributionSeriesRows();
    expect(seriesRows).toHaveLength(1);
    expect(seriesRows[0]).toMatchObject({
      seriesId: 'collector-s-tins',
      name:     'Collector\'s Tins',
      category: 'product_promotion',
    });
    expect(seriesRows[0]?.data).toEqual(rawSeries);
    expect(seriesRows[0]?.hash).toBe(hashJson(rawSeries));

    const externalRows = await readExternalIdRows();
    expect(externalRows).toHaveLength(14);
    const externalByKey = new Map(externalRows.map(row => [
      `${row.platform}|${row.languageScope}|${row.externalId}`,
      row,
    ]));
    expect(externalByKey.get('tcgdex|en|2011bw-7')).toMatchObject({
      status:          'paired',
      targetKind:      'card',
      targetSetId:     'english/base-set',
      targetCardId:    '007',
      targetVariantId: null,
    });
    expect(externalByKey.get('tcgdex|fr|2011bw-7')).toMatchObject({
      status:       'paired',
      targetKind:   'card',
      targetCardId: '012',
    });
    expect(externalByKey.get('tcgplayer||42382')).toMatchObject({
      status:       'paired',
      targetKind:   'card',
      targetCardId: '007',
    });
    expect(externalByKey.get('cardmarket||42382')).toMatchObject({
      status:       'paired',
      targetKind:   'card',
      targetCardId: '007',
    });
    expect(externalRows.filter(row => row.externalId === '42382').map(row => row.platform).sort())
      .toEqual(['cardmarket', 'tcgplayer']);
    const variantExternal = externalByKey.get('pokemontcg-io||base1-12')!;
    expect(variantExternal).toMatchObject({
      status:          'paired',
      targetKind:      'variant',
      targetSetId:     'english/base-set',
      targetCardId:    '012',
      targetVariantId: 'holo',
      reason:          null,
    });
    expect(variantExternal.data).toEqual({
      $kind: 'variant',
      set:   'english/base-set',
      card:  '012',
      id:    'holo',
    });
    expect(variantExternal.hash).toBe(hashJson(variantExternal.data));
    const checkedExternal = externalByKey.get('pokemontcg-io||bwp-BW77')!;
    expect(checkedExternal).toMatchObject({
      status:          'checked',
      targetKind:      null,
      targetSetId:     null,
      targetCardId:    null,
      targetVariantId: null,
      reason:          'Never released.',
      data:            'Never released.',
    });
    expect(checkedExternal.hash).toBe(hashJson('Never released.'));
    expect(externalByKey.get('tcgdex|fr|bwp-BW78')).toMatchObject({
      status: 'not_yet',
      reason: 'Not paired yet.',
    });

    const marketplaceRows = await readMarketplaceRows();
    expect(marketplaceRows).toHaveLength(5);
    const marketplaceByKey = new Map(marketplaceRows.map(row => [
      `${row.setId}/${row.cardId}/${row.targetKind}/${row.variantId}`,
      row,
    ]));
    const rawMarketplace = marketplaceSetFixture();
    const rawMarketplaceCard = rawMarketplace.cards['007']!;
    const { variants: _rawVariants, ...rawCardLevel } = rawMarketplaceCard;
    const cardMarketplace = marketplaceByKey.get('english/base-set/007/card/')!;
    expect(cardMarketplace).toMatchObject({
      targetKind:            'card',
      variantId:             '',
      tcgplayerProductIds:   [477367],
      cardmarketProductIds:  [871795],
      tcgplayerProductId:    null,
      tcgplayerSubtype:      null,
      cardmarketProductId:   null,
      cardmarketReverseHolo: null,
    });
    expect(cardMarketplace.data).toEqual(rawCardLevel);
    expect(cardMarketplace.hash).toBe(hashJson(rawCardLevel));
    const plainMarketplace = marketplaceByKey.get('english/base-set/007/variant/plain')!;
    expect(plainMarketplace).toMatchObject({
      targetKind:            'variant',
      variantId:             'plain',
      tcgplayerProductIds:   null,
      cardmarketProductIds:  null,
      tcgplayerProductId:    477367,
      tcgplayerSubtype:      'normal',
      cardmarketProductId:   871795,
      cardmarketReverseHolo: null,
    });
    expect(plainMarketplace.data).toEqual(rawMarketplaceCard.variants.plain);
    expect(plainMarketplace.hash).toBe(hashJson(rawMarketplaceCard.variants.plain));
    const reverseMarketplace = marketplaceByKey.get('english/base-set/007/variant/reverse')!;
    expect(reverseMarketplace).toMatchObject({
      targetKind:            'variant',
      tcgplayerProductId:    477368,
      tcgplayerSubtype:      'Reverse Holofoil',
      cardmarketProductId:   871796,
      cardmarketReverseHolo: true,
    });
    expect(marketplaceByKey.has('english/base-set/012/card/')).toBe(true);
    expect(marketplaceByKey.has('english/base-set/012/variant/holo')).toBe(true);

    const movedRows = await readMovedRows();
    expect(movedRows).toHaveLength(4);
    const movedByKey = new Map(movedRows.map(row => [`${row.kind}|${row.addressId}`, row]));
    const rawMovedEntries = movedEntriesFixture();
    const movedRow = movedByKey.get('card|099')!;
    expect(movedRow).toMatchObject({
      kind:            'card',
      setId:           'english/base-set',
      cardId:          null,
      addressId:       '099',
      declaration:     'moved',
      targetKind:      'card',
      targetSetId:     'english/base-set',
      targetCardId:    null,
      targetAddressId: '012',
      targets:         [{ $kind: 'card', set: 'english/base-set', id: '012' }],
    });
    expect(movedRow.data).toEqual(rawMovedEntries[0]);
    expect(movedRow.hash).toBe(hashJson(rawMovedEntries[0]));
    const mergedRow = movedByKey.get('set|english/old-set')!;
    expect(mergedRow).toMatchObject({
      declaration:     'merged',
      targetKind:      'set',
      targetSetId:     null,
      targetCardId:    null,
      targetAddressId: 'english/base-set',
    });
    expect(mergedRow.data).toEqual(rawMovedEntries[1]);
    const splitRow = movedByKey.get('variant|old-variant')!;
    expect(splitRow).toMatchObject({
      kind:            'variant',
      setId:           'english/base-set',
      cardId:          '007',
      addressId:       'old-variant',
      declaration:     'split',
      targetKind:      null,
      targetSetId:     null,
      targetCardId:    null,
      targetAddressId: null,
    });
    expect(splitRow.targets).toHaveLength(2);
    expect(splitRow.data).toEqual(rawMovedEntries[2]);
    const removedRow = movedByKey.get('painting|old-painting')!;
    expect(removedRow).toMatchObject({
      declaration:     'removed',
      targetKind:      null,
      targetAddressId: null,
      targets:         [],
    });
    expect(removedRow.data).toEqual(rawMovedEntries[3]);

    expect(await allChanges()).toHaveLength(0);
    const imports = await allImports();
    expect(imports).toHaveLength(10);
    expect(imports.filter(row => row.status === 'completed' && !row.dryRun)).toHaveLength(5);
  });

  test.skipIf(!testDatabase)('updates each ticket 08 table independently while validating references against the same commit', async () => {
    const { root, repo } = createRepository(ticket08Files());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);
    const initial = await runImportTask({
      root,
      params: { tables: ['distributions', 'distribution_series', 'external_ids', 'marketplaces', 'moved'] },
    });
    expect(resultTables(initial.result).every(table => table.diagnostics.length === 0)).toBe(true);
    expect(await readCardRows()).toHaveLength(0);
    expect(await readSetRows()).toHaveLength(0);

    const baselineSeries = await readDistributionSeriesRows();
    const baselineExternal = await readExternalIdRows();
    const baselineMarketplaces = await readMarketplaceRows();
    const baselineMoved = await readMovedRows();

    const updatedSpring = springTinsFixture({ name: 'Spring Tins Revised' });
    const updatedSeries = distributionSeriesFixture({ name: 'Collector\'s Tins Revised' });
    const updatedTcgplayer = {
      cardCount: 2,
      cards:     {
        42382: { $kind: 'card', set: 'english/base-set', id: '012' },
        42383: { $kind: 'variant', set: 'english/base-set', card: '012', id: 'holo' },
      },
    };
    const updatedMarketplace = structuredClone(marketplaceSetFixture());
    updatedMarketplace.cards['007'].variants.plain.tcgplayer.subtype = 'holofoil';
    const updatedMovedEntries = structuredClone(movedEntriesFixture());
    updatedMovedEntries[0]!.moved = { $kind: 'card', set: 'english/base-set', id: '007' };
    const commit = await commitMetadata(repo, {
      'v1/distributions/spring-tins.json':            updatedSpring,
      'v1/distribution-series/collector-s-tins.json': updatedSeries,
      'v1/ids/tcgplayer.json':                        updatedTcgplayer,
      'v1/marketplaces/english/base-set.json':        updatedMarketplace,
      'v1/moved.json':                                movedFileFixture({ moved: updatedMovedEntries }),
    });

    const distributionsRun = await runImportTask({ root, params: { tables: ['distributions'] } });
    expect(resultTables(distributionsRun.result)[0]).toMatchObject({
      table:  'distributions',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 1 },
    });
    expect((await readDistributionRows()).find(row => row.distributionId === 'spring-tins')?.data)
      .toEqual(updatedSpring);
    expect(await readDistributionSeriesRows()).toEqual(baselineSeries);
    expect(await readExternalIdRows()).toEqual(baselineExternal);
    expect(await readMarketplaceRows()).toEqual(baselineMarketplaces);
    expect(await readMovedRows()).toEqual(baselineMoved);
    expect((await allImports()).filter(row => row.tableName === 'distribution_series' && !row.dryRun)).toHaveLength(1);

    const seriesRun = await runImportTask({ root, params: { tables: ['distribution_series'] } });
    expect(resultTables(seriesRun.result)[0]).toMatchObject({
      table:  'distribution_series',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 0 },
    });
    expect((await readDistributionSeriesRows())[0]?.name).toBe('Collector\'s Tins Revised');
    expect(await readExternalIdRows()).toEqual(baselineExternal);
    expect(await readMarketplaceRows()).toEqual(baselineMarketplaces);
    expect(await readMovedRows()).toEqual(baselineMoved);

    const externalRun = await runImportTask({ root, params: { tables: ['external_ids'] } });
    expect(resultTables(externalRun.result)[0]).toMatchObject({
      table:  'external_ids',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 13 },
    });
    expect((await readExternalIdRows()).find(row => (
      row.platform === 'tcgplayer' && row.languageScope === '' && row.externalId === '42382'
    ))?.targetCardId).toBe('012');
    expect(await readMarketplaceRows()).toEqual(baselineMarketplaces);
    expect(await readMovedRows()).toEqual(baselineMoved);

    const marketplaceRun = await runImportTask({ root, params: { tables: ['marketplaces'] } });
    expect(resultTables(marketplaceRun.result)[0]).toMatchObject({
      table:  'marketplaces',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 4 },
    });
    expect((await readMarketplaceRows()).find(row => (
      row.setId === 'english/base-set' && row.cardId === '007' && row.variantId === 'plain'
    ))?.tcgplayerSubtype).toBe('holofoil');
    expect(await readMovedRows()).toEqual(baselineMoved);

    const movedRun = await runImportTask({ root, params: { tables: ['moved'] } });
    expect(resultTables(movedRun.result)[0]).toMatchObject({
      table:  'moved',
      status: 'completed',
      counts: { inserted: 0, updated: 1, deleted: 0, unchanged: 3 },
    });
    expect((await readMovedRows()).find(row => row.kind === 'card' && row.addressId === '099')?.targetAddressId)
      .toBe('007');

    const changes = await allChanges();
    expect(changes).toHaveLength(5);
    expect(changes.find(change => change.tableName === 'distributions')).toMatchObject({
      sourceKey:  { distributionId: 'spring-tins' },
      changeType: 'updated',
    });
    expect(changes.find(change => change.tableName === 'distribution_series')).toMatchObject({
      sourceKey:  { seriesId: 'collector-s-tins' },
      changeType: 'updated',
    });
    expect(changes.find(change => change.tableName === 'external_ids')).toMatchObject({
      sourceKey:  { platform: 'tcgplayer', languageScope: '', externalId: '42382' },
      changeType: 'updated',
    });
    expect(changes.find(change => change.tableName === 'marketplaces')).toMatchObject({
      sourceKey:  { setId: 'english/base-set', cardId: '007', targetKind: 'variant', variantId: 'plain' },
      changeType: 'updated',
    });
    expect(changes.find(change => change.tableName === 'moved')).toMatchObject({
      sourceKey:  { addressKey: canonicalJson(['card', 'english/base-set', null, '099']) },
      changeType: 'updated',
    });
    expect(await allImports()).toHaveLength(10);
    const importsAfter = await allImports();
    for (const tableName of ['distributions', 'distribution_series', 'external_ids', 'marketplaces', 'moved']) {
      expect(importsAfter.filter(row => row.tableName === tableName && !row.dryRun)).toHaveLength(2);
      expect(importsAfter.filter(row => row.tableName === tableName && !row.dryRun).map(row => row.commit))
        .toContain(commit);
    }
  });

  test.skipIf(!testDatabase)('keeps ticket 08 rows with broken same-commit references and declared count mismatches while warning', async () => {
    const brokenDistribution = springTinsFixture({
      series: { $kind: 'distribution-series', id: 'ghost-series', name: 'Ghost Series' },
    });
    const brokenSeries = distributionSeriesFixture({
      distributions: [
        ...distributionSeriesFixture().distributions,
        {
          $kind:        'distribution',
          id:           'ghost-distribution',
          name:         'Ghost Distribution',
          short:        'Ghost',
          variantCount: 0,
          setCount:     0,
          catalogs:     ['english'],
        },
      ],
    });
    const manifestFiles = ticket08Files();
    const manifest = manifestFiles['v1/index.json'];
    const manifestCounts = manifest.counts as unknown as Record<string, number>;
    manifestCounts.distributionCount = 7;
    manifestCounts.distributionSeriesCount = 5;
    const brokenTcgplayer = {
      cardCount: 9,
      cards:     {
        ...structuredClone(externalIdFiles()['v1/ids/tcgplayer.json'] as {
          cards: Record<string, unknown>;
        }).cards,
        broken: { $kind: 'card', set: 'english/base-set', id: '999' },
      },
    };
    const brokenMarketplace = structuredClone(marketplaceSetFixture());
    (brokenMarketplace.cards as Record<string, unknown>)['999'] = { tcgplayer: [1] };
    const brokenMovedEntries = structuredClone(movedEntriesFixture());
    brokenMovedEntries[0]!.moved = { $kind: 'card', set: 'english/base-set', id: '999' };

    const brokenFiles = {
      ...manifestFiles,
      'v1/index.json':                                manifest,
      'v1/distributions.json':                        distributionsSummaryFixture({ distributionCount: 9 }),
      'v1/distributions/spring-tins.json':            brokenDistribution,
      'v1/distribution-series/collector-s-tins.json': brokenSeries,
      'v1/ids/tcgplayer.json':                        brokenTcgplayer,
      'v1/marketplaces/english/base-set.json':        brokenMarketplace,
      'v1/moved.json':                                movedFileFixture({ moved: brokenMovedEntries }),
    };
    const { root } = createRepository(brokenFiles);
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const run = await runImportTask({
      root,
      params: { tables: ['distributions', 'distribution_series', 'external_ids', 'marketplaces', 'moved'] },
    });
    const tables = resultTables(run.result);
    expect(tables.map(table => table.status)).toEqual(['completed', 'completed', 'completed', 'completed', 'completed']);
    expect(tables.map(table => table.counts)).toEqual([
      { inserted: 2, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 1, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 15, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 6, updated: 0, deleted: 0, unchanged: 0 },
      { inserted: 4, updated: 0, deleted: 0, unchanged: 0 },
    ]);

    const distributionCounts = tables[0]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(distributionCounts.total).toBe(2);
    expect(distributionCounts.samples).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: 'v1/distributions.json', recordId: 'distributionCount', reason: '声明 9 个发行渠道，实际 2 个。' }),
      expect.objectContaining({ file: 'v1/index.json', recordId: 'distributionCount', reason: '声明 7 个发行渠道，实际 2 个。' }),
    ]));
    const distributionBroken = tables[0]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(distributionBroken.total).toBe(1);
    expect(distributionBroken.samples[0]).toMatchObject({
      file:     'v1/distributions/spring-tins.json',
      recordId: 'spring-tins',
      reason:   '引用的发行系列 ghost-series 不在发行系列资料中。',
    });

    const seriesBroken = tables[1]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(seriesBroken.total).toBe(1);
    expect(seriesBroken.samples[0]).toMatchObject({
      file:     'v1/distribution-series/collector-s-tins.json',
      recordId: 'collector-s-tins/ghost-distribution',
      reason:   '引用的发行渠道 ghost-distribution 不在发行渠道资料中。',
    });
    const seriesCounts = tables[1]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(seriesCounts.total).toBe(1);
    expect(seriesCounts.samples[0]).toMatchObject({
      file:     'v1/index.json',
      recordId: 'distributionSeriesCount',
      reason:   '声明 5 个发行渠道系列，实际 1 个。',
    });

    const externalCounts = tables[2]!.diagnostics.find(group => group.type === 'count_mismatch')!;
    expect(externalCounts.total).toBe(1);
    expect(externalCounts.samples[0]).toMatchObject({
      file:     'v1/ids/tcgplayer.json',
      recordId: 'cardCount',
      reason:   '声明 9 个外部编号，实际 3 个。',
    });
    const externalBroken = tables[2]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(externalBroken.total).toBe(1);
    expect(externalBroken.samples[0]).toMatchObject({
      file:     'v1/ids/tcgplayer.json',
      recordId: 'broken',
      reason:   '引用的卡牌 999 不在系列 english/base-set 中。',
    });

    const marketplaceBroken = tables[3]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(marketplaceBroken.total).toBe(1);
    expect(marketplaceBroken.samples[0]).toMatchObject({
      file:     'v1/marketplaces/english/base-set.json',
      recordId: 'english/base-set/999',
      reason:   '引用的卡牌 999 不在系列 english/base-set 中。',
    });

    const movedBroken = tables[4]!.diagnostics.find(group => group.type === 'broken_reference')!;
    expect(movedBroken.total).toBe(1);
    expect(movedBroken.samples[0]).toMatchObject({
      file:     'v1/moved.json',
      recordId: 'card:english/base-set/099',
      reason:   '引用的卡牌 999 不在系列 english/base-set 中。',
    });

    expect(await readDistributionRows()).toHaveLength(2);
    expect(await readDistributionSeriesRows()).toHaveLength(1);
    expect(await readExternalIdRows()).toHaveLength(15);
    expect(await readMarketplaceRows()).toHaveLength(6);
    expect(await readMovedRows()).toHaveLength(4);
  });

  test.skipIf(!testDatabase)('groups persisted imports into labeled history with timing totals', async () => {
    const { root } = createRepository(cardFiles());
    setLocalDatabaseUrlOverride(testDatabase!);
    setPathOverride('pokemon.data', root);

    const baseline = await runImportTask({ root, params: { tables: ['sets', 'cards'] } });
    const preview = await runImportTask({ root, params: { tables: ['sets', 'cards'], dryRun: true } });
    const history = await listCardCorpusImportHistory(database!);
    expect(history.map(task => task.taskRunId)).toEqual(expect.arrayContaining([baseline.taskRunId, preview.taskRunId]));

    const previewTask = history.find(task => task.taskRunId === preview.taskRunId)!;
    expect(previewTask).toMatchObject({
      dryRun:        true,
      status:        'completed',
      schemaVersion: '2.0.0',
    });
    expect(previewTask.tables.map(table => [table.table, table.label, table.status])).toEqual([
      ['sets', '系列', 'completed'],
      ['cards', '卡牌', 'completed'],
    ]);
    expect(previewTask.tables[1]?.timings).toMatchObject({ fileCount: 0, byteCount: 0, parseMs: 0 });
    expect(previewTask.timings.fileCount).toBeGreaterThan(0);
    expect(previewTask.timings.byteCount).toBeGreaterThan(0);
    expect(previewTask.totalMs).toBeGreaterThanOrEqual(0);

    const baselineTask = history.find(task => task.taskRunId === baseline.taskRunId)!;
    expect(baselineTask).toMatchObject({ status: 'completed', dryRun: false });
    expect(baselineTask.tables.map(table => table.counts.inserted)).toEqual([1, 2]);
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
    expect(groups[0]?.samples[0]).toEqual({
      file:     'v1/file-0.json',
      recordId: 'record-0',
      reason:   'missing target',
    });
    expect(groups[0]?.samples[19]?.recordId).toBe('record-19');
  });
});
