import { afterEach, describe, expect, test } from 'bun:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { createDb } from '@tcg-cards/db';

import Parser from '#search/parser';
import { simplify } from '#search/parser/simplify';
import type { QueryRequest } from '#search/logical';
import { resolveQueryRequest } from '#search/server/logical';
import type { CommonServerCommand } from '#search/server/command';
import { AcceleratedSearchFallbackError } from '#search/server/adapter';

import type { EssentialCardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import type { SearchOption } from './action';
import * as commandList from './command-list';
import {
  getPokemonSearchDataset,
  PokemonPgEssentialSearchAdapter,
  PokemonPgSearchAdapter,
  refreshPokemonSearchDataset,
  setPokemonSearchDataset,
} from './accelerated-adapter';

const dialect = new PgDialect();
const adapter = new PokemonPgSearchAdapter();
const pgCommands = Object.values(commandList) as CommonServerCommand[];

/** Resolves a public DSL query into the request supplied to adapters. */
function request(dsl: string): QueryRequest {
  return resolveQueryRequest(simplify(new Parser(dsl).parse()), pgCommands, {
    sort:     [{ kind: 'action-default' }],
    group:    null,
    page:     1,
    pageSize: 20,
    total:    true,
    ambit:    null,
    lang:     'en',
  });
}

/** Builds search options matching the site procedure defaults. */
function options(dsl: string, overrides: Partial<SearchOption> = {}): SearchOption {
  return {
    page:     1,
    pageSize: 20,
    lang:     'en',
    dsl,
    ...overrides,
  };
}

/** Activates a matching metadata identity without requiring a publication row. */
function ready(): void {
  setPokemonSearchDataset({
    dataVersion:   'test-version',
    pgFingerprint: null,
    releaseHash:   null,
    ready:         true,
  });
}

/** Provides one projected essential item used by response-shaping assertions. */
function projectedItem(overrides: Record<string, unknown> = {}) {
  return {
    cardId:   'card-a',
    ambit:    'primary',
    locale:   'en',
    name:     'Alpha',
    rubyName: null,
    kind:     'pokemon',
    subtype:  'Basic',
    markers:  [],
    stage:    'Basic',
    level:    0,
    hp:       60,
    types:    ['Lightning'],
    retreat:  1,
    print:    {
      set:            'english/test-set',
      setCode:        'TST',
      setName:        'Test Set',
      number:         '001/010',
      lang:           'en' as const,
      rarity:         'Common',
      regulationMark: 'G',
      stamp:          null,
      edition:        null,
      releaseDate:    '2024-01-01',
      pieceFormat:    null,
      image:          {
        key:    'aa/image.avif',
        width:  600,
        height: 840,
      },
    },
    ...overrides,
  };
}

/** Builds a fake projection database that records SQL and returns one aggregate row. */
function fakeSearchDatabase(response: {
  row?:       unknown;
  error?:     unknown;
  onExecute?: (query: SQL) => void;
} = {}) {
  return {
    execute: async (query: SQL) => {
      response.onExecute?.(query);
      if (response.error != null) {
        throw response.error;
      }
      return [response.row ?? { publicationReady: true, total: 0, items: [] }];
    },
  } as unknown as ReturnType<typeof createDb>;
}

/** Builds a minimal database mock for metadata refresh tests. */
function fakeMetadataDatabase(rows: unknown[] | (() => Promise<unknown[]>)) {
  const select = () => ({
    from: () => ({
      where: () => (typeof rows === 'function' ? rows() : Promise.resolve(rows)),
    }),
  });
  return { select } as unknown as ReturnType<typeof createDb>;
}

afterEach(() => setPokemonSearchDataset(null));

describe('Pokémon PG accelerated search coverage', () => {
  test('covers card facts, wording, modifiers, costs, language, ambit, and ordering', () => {
    for (const dsl of [
      'alpha',
      'name:Alpha',
      'ruby:Alpha',
      'text:word',
      'attack:"Flame Rush"',
      'atk:"Flame Rush"',
      'attack-cost:RC',
      'ac>{R}',
      'attack-damage:30+',
      'ad<200',
      'attack:"Flame Rush" attack-cost:RC attack-damage:30+',
      'ability:"Overcharge"',
      'ab:"Overcharge"',
      'rule:ruleword',
      'evolves-from:"Alpha"',
      'evolves:"Alpha"',
      'kind:pokemon',
      'k:trainer',
      'type:fire',
      't:R',
      'subtype:stage-1',
      'marker:ace-spec',
      'stage:stage_1',
      'level:null',
      'hp>=60',
      'retreat:0',
      'retreat=CC',
      'weakness=Rx2,W',
      'resistance>F-20',
      'lang:en',
      '!lang:ja',
      'ambit:full',
      '(name:Alpha | text:word) & !kind:energy',
      'name:/Alpha/',
      'name:Alpha order:name-,hp+',
      'order:release-date-',
    ]) {
      ready();
      const resolved = request(dsl);
      expect(adapter.plan(resolved), dsl).toEqual({ type: 'exact' });
      if (resolved.filter != null) {
        expect(() => adapter.compileFilter(resolved), dsl).not.toThrow();
      }
    }
  });

  test('routes every print condition wholly to the original PostgreSQL path', () => {
    for (const dsl of [
      'set:TST',
      'number:001/010',
      'rarity:common',
      'regulation-mark:G',
      'stamp:prerelease',
      'edition:first_edition',
      'artist:someone',
      'release-date:2024-01',
      'piece-format:legend',
      'species:25',
      'form:pikachu',
      'name:Alpha set:TST',
      'name:Alpha | number:001/010',
      '!stamp:prerelease',
    ]) {
      ready();
      expect(adapter.plan(request(dsl)).type, dsl).toBe('original');
    }
  });

  test('routes requests to original SQL when the dataset or sort is unavailable', () => {
    expect(adapter.plan(request('name:Alpha')).type).toBe('original');

    setPokemonSearchDataset({
      dataVersion:   'test-version',
      pgFingerprint: null,
      releaseHash:   null,
      ready:         false,
    });
    expect(adapter.plan(request('name:Alpha')).type).toBe('original');

    setPokemonSearchDataset({
      dataVersion:   '',
      pgFingerprint: null,
      releaseHash:   null,
      ready:         true,
    });
    expect(adapter.plan(request('name:Alpha')).type).toBe('original');

    ready();
    expect(adapter.plan(request('order:unknown')).type).toBe('original');

    const badRequest = {
      ...request('name:Alpha'),
      result: {
        ...request('name:Alpha').result,
        sort: [{ kind: 'request' as const, field: 'order' as const, value: 'hp?' }],
      },
    };
    expect(adapter.plan(badRequest).type).toBe('original');
  });

  test('compiles against projection tables and child aggregates instead of the search view', () => {
    ready();
    const compiled = dialect.sqlToQuery(adapter.compileFilter(request(
      'name:Alpha & text:word & attack:"Flame Rush" & attack-cost:RC & attack-damage:30+ & hp>=60 & weakness=Rx2 & resistance>F-20 & retreat=CC & lang:en',
    )));

    expect(compiled.sql).toContain('search_cards');
    expect(compiled.sql).toContain('search_card_localizations');
    expect(compiled.sql).toContain('search_card_attacks');
    expect(compiled.sql).toContain('search_card_modifiers');
    expect(compiled.sql).toContain('search_card_localization_moves');
    expect(compiled.sql).toContain('search_card_localization_texts');
    expect(compiled.sql).not.toContain('card_search_view');
    expect(compiled.params).toContain('en');
    expect(compiled.params).toContain('%Flame Rush%');
  });
});

describe('Pokémon PG accelerated execution', () => {
  test('shapes essential rows from projected localizations and candidate prints', async () => {
    ready();
    let captured: { sql: string, params: unknown[] } | null = null;
    const full = new PokemonPgSearchAdapter(() => fakeSearchDatabase({
      row:       { publicationReady: true, total: 1, items: [projectedItem()] },
      onExecute: query => {
        captured = dialect.sqlToQuery(query);
      },
    }));
    const essential = new PokemonPgEssentialSearchAdapter(full);

    const dsl = 'name:Alpha order:name+';
    const result = await essential.execute(request(dsl), options(dsl, { page: 1, pageSize: 10 }));

    expect(result.total).toBe(1);
    expect(result.totalPage).toBe(1);
    expect(result.ambit).toBe('primary');
    expect(result.result[0]).toEqual(projectedItem() as unknown as EssentialCardSearchItem);
    expect(captured!.sql).toContain('row_number()');
    expect(captured!.sql).toContain('count(*)::int');
    expect(captured!.sql).toContain('jsonb_agg');
    expect(captured!.sql).toContain('search_card_candidate_prints');
    expect(captured!.sql).toContain('AS "display_row" ON TRUE');
    expect(captured!.sql).toContain('LEFT JOIN LATERAL');
    expect(captured!.params).toContain('en');
  });

  test('returns a valid empty result without falling back and widens ambit across ceilings', async () => {
    ready();
    let calls = 0;
    const empty = new PokemonPgSearchAdapter(() => fakeSearchDatabase({
      row:       { publicationReady: true, total: 0, items: [] },
      onExecute: () => {
        calls += 1;
      },
    }));
    const result = await empty.executeEssential(request('name:Missing'), options('name:Missing'));
    expect(result.total).toBe(0);
    expect(result.ambit).toBe('full');
    expect(calls).toBe(3);

    const explicit = await empty.executeEssential(request('name:Missing ambit:primary'), options('name:Missing ambit:primary'));
    expect(explicit.ambit).toBe('primary');
  });

  test('falls back when publication metadata is stale or projection tables disappear', async () => {
    setPokemonSearchDataset({
      dataVersion:   'test-version',
      pgFingerprint: 'a'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });
    const stale = new PokemonPgSearchAdapter(() => fakeSearchDatabase({
      row: { publicationReady: false, total: 0, items: [] },
    }));
    await expect(stale.executeEssential(request('name:Alpha'), options('name:Alpha')))
      .rejects.toBeInstanceOf(AcceleratedSearchFallbackError);
    expect(getPokemonSearchDataset()).toBeNull();
    expect(stale.plan(request('name:Alpha')).type).toBe('original');

    ready();
    const missing = new PokemonPgSearchAdapter(() => fakeSearchDatabase({
      error: new Error('missing relation', { cause: { code: '42P01' } }),
    }));
    await expect(missing.executeEssential(request('name:Alpha'), options('name:Alpha')))
      .rejects.toBeInstanceOf(AcceleratedSearchFallbackError);
    expect(getPokemonSearchDataset()).toBeNull();
  });

  test('keeps basic result shaping aligned with projected display print references', async () => {
    ready();
    let capturedParams: unknown[] = [];
    const full = new PokemonPgSearchAdapter(() => fakeSearchDatabase({
      row: {
        publicationReady: true,
        total:            1,
        items:            [projectedItem({ print: null })],
      },
      onExecute: query => {
        capturedParams = dialect.sqlToQuery(query).params;
      },
    }));

    // A row without a display candidate is omitted from shaped results while totals stay intact.
    const result = await full.execute(request('name:Alpha'), options('name:Alpha'));
    expect(result.total).toBe(1);
    expect(result.result).toEqual([]);
    expect(capturedParams).toContain('en');
  });
});

describe('Pokémon search dataset metadata', () => {
  test('activates ready metadata and rejects incomplete or malformed rows', async () => {
    await refreshPokemonSearchDataset(fakeMetadataDatabase([{
      game:            'pokemon',
      dataVersion:     'version-1',
      pgFingerprint:   'a'.repeat(64),
      releaseHash:     null,
      schemaVersion:   1,
      ready:           true,
      plannerMetadata: {},
    }]));
    expect(getPokemonSearchDataset()).toEqual({
      dataVersion:   'version-1',
      pgFingerprint: 'a'.repeat(64),
      releaseHash:   null,
      ready:         true,
    });

    for (const row of [
      null,
      { game: 'pokemon', dataVersion: '', pgFingerprint: 'a'.repeat(64), schemaVersion: 1, ready: true },
      { game: 'pokemon', dataVersion: 'v', pgFingerprint: '', schemaVersion: 1, ready: true },
      { game: 'pokemon', dataVersion: 'v', pgFingerprint: 'a'.repeat(64), schemaVersion: 2, ready: true },
      { game: 'pokemon', dataVersion: 'v', pgFingerprint: 'a'.repeat(64), schemaVersion: 1, ready: false },
    ]) {
      await refreshPokemonSearchDataset(fakeMetadataDatabase(row == null ? [] : [row]));
      expect(getPokemonSearchDataset()).toBeNull();
    }
  });

  test('clears the dataset when metadata storage is missing and rethrows other errors', async () => {
    ready();
    await refreshPokemonSearchDataset(fakeMetadataDatabase(() => Promise.reject(
      Object.assign(new Error('missing relation'), { code: '42P01' }),
    )));
    expect(getPokemonSearchDataset()).toBeNull();

    await expect(refreshPokemonSearchDataset(fakeMetadataDatabase(() => Promise.reject(
      new Error('connection failed'),
    )))).rejects.toThrow('connection failed');
  });
});
