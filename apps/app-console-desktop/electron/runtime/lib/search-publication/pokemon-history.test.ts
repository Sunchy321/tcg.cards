import { describe, expect, test } from 'bun:test';

import { buildPokemonSearchPublishHistory } from './pokemon-history';

/** Builds one persisted report fixture with three units. */
function report(overrides: Record<string, unknown> = {}) {
  return {
    game:        'pokemon',
    target:      'production',
    directory:   '/tmp/export/run-1',
    releaseHash: 'a'.repeat(64),
    units:       [
      {
        key:        'postgres',
        label:      'PostgreSQL 搜索投影',
        status:     'completed',
        result:     { releaseHash: 'a'.repeat(64) },
        error:      null,
        durationMs: 10,
      },
      {
        key:        'd1',
        label:      'D1 快照',
        status:     'failed',
        result:     {},
        error:      '远程搜索快照更新失败，请检查登录、权限和网络后重试。',
        durationMs: 12,
      },
    ],
    completed:  ['postgres'],
    failed:     ['d1'],
    durationMs: 22,
    finishedAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  };
}

describe('Pokémon search publication history', () => {
  test('keeps saved unit reports for failed and completed publish runs', () => {
    const entries = buildPokemonSearchPublishHistory([
      {
        id:           'run-1',
        taskType:     'pokemon_search_d1_publish',
        status:       'failed',
        params:       { target: 'production', directory: '/tmp/export' },
        result:       report(),
        errorMessage: '部分存储更新失败：D1 快照。请查看各存储状态后重试。',
        createdAt:    new Date('2026-12-23T00:00:00.000Z'),
        startedAt:    new Date('2026-12-23T00:00:01.000Z'),
        finishedAt:   new Date('2026-12-23T00:00:02.000Z'),
      },
      {
        id:           'run-2',
        taskType:     'pokemon_search_d1_publish',
        status:       'completed',
        params:       { target: 'production', directory: '/tmp/export' },
        result:       report({ failed: [], completed: ['postgres', 'd1'], finishedAt: '2026-12-24T00:00:00.000Z' }),
        errorMessage: null,
        createdAt:    new Date('2026-12-24T00:00:00.000Z'),
        startedAt:    null,
        finishedAt:   new Date('2026-12-24T00:00:05.000Z'),
      },
    ]);

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      taskRunId:    'run-1',
      taskType:     'pokemon_search_d1_publish',
      status:       'failed',
      target:       'production',
      directory:    '/tmp/export/run-1',
      createdAt:    '2026-12-23T00:00:00.000Z',
      startedAt:    '2026-12-23T00:00:01.000Z',
      finishedAt:   '2026-12-23T00:00:02.000Z',
      errorMessage: '部分存储更新失败：D1 快照。请查看各存储状态后重试。',
    });
    expect(entries[0]!.report?.units.map(unit => [unit.key, unit.status])).toEqual([
      ['postgres', 'completed'],
      ['d1', 'failed'],
    ]);
    expect(entries[1]!.report?.failed).toEqual([]);
  });

  test('lists export runs with their output directory and ignores malformed rows', () => {
    const entries = buildPokemonSearchPublishHistory([
      {
        id:           'export-1',
        taskType:     'pokemon_search_sqlite_export',
        status:       'completed',
        params:       { game: 'pokemon', directory: '/tmp/export', target: 'local' },
        result:       { directory: '/tmp/export/export-1' },
        errorMessage: null,
        createdAt:    '2026-12-23T00:00:00.000Z',
        startedAt:    null,
        finishedAt:   '2026-12-23T00:00:01.000Z',
      },
      {
        id:           'bad-type',
        taskType:     'pokemon_publish',
        status:       'completed',
        params:       {},
        result:       {},
        errorMessage: null,
        createdAt:    new Date(0),
        startedAt:    null,
        finishedAt:   null,
      },
    ]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      taskRunId: 'export-1',
      taskType:  'pokemon_search_sqlite_export',
      status:    'completed',
      target:    'local',
      directory: '/tmp/export/export-1',
      report:    null,
    });
  });
});
