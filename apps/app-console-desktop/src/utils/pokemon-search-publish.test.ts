import { describe, expect, test } from 'bun:test';

import type { PokemonSearchPublishReport } from '@tcg-cards/model/pokemon/search-publish';

import {
  pokemonSearchPublishHistorySummary,
  pokemonSearchPublishOperationLabel,
  pokemonSearchPublishOverallColor,
  pokemonSearchPublishOverallLabel,
  pokemonSearchPublishOverallStatus,
  pokemonSearchPublishOverallSummary,
  pokemonSearchPublishTaskStatusColor,
  pokemonSearchPublishTaskStatusLabel,
  pokemonSearchPublishUnitLabel,
  pokemonSearchPublishUnitStatusColor,
  pokemonSearchPublishUnitStatusLabel,
} from './pokemon-search-publish';

/** Builds one report fixture with the requested unit outcomes. */
function makeReport(
  completed: PokemonSearchPublishReport['completed'],
  failed: PokemonSearchPublishReport['failed'],
): PokemonSearchPublishReport {
  return {
    game:        'pokemon',
    target:      'production',
    directory:   '/tmp/export/run-1',
    releaseHash: 'a'.repeat(64),
    units:       [...completed, ...failed].map((key, index) => ({
      key,
      label:      pokemonSearchPublishUnitLabel(key),
      status:     failed.includes(key) ? 'failed' : 'completed',
      result:     {},
      error:      failed.includes(key) ? '更新失败，请重试。' : null,
      durationMs: index + 1,
    })),
    completed,
    failed,
    durationMs: 10,
    finishedAt: '2026-12-23T00:00:00.000Z',
  };
}

describe('Pokémon search publish page copy', () => {
  test('maps unit keys and statuses to maintainer-facing labels and colors', () => {
    expect(pokemonSearchPublishUnitLabel('postgres')).toBe('PostgreSQL 搜索投影');
    expect(pokemonSearchPublishUnitLabel('d1')).toBe('D1 快照');
    expect(pokemonSearchPublishUnitLabel('local')).toBe('本地搜索数据包');
    expect(pokemonSearchPublishUnitStatusLabel('completed')).toBe('已完成');
    expect(pokemonSearchPublishUnitStatusLabel('failed')).toBe('失败');
    expect(pokemonSearchPublishUnitStatusColor('completed')).toBe('success');
    expect(pokemonSearchPublishUnitStatusColor('failed')).toBe('error');
  });

  test('derives overall report results for complete, partial and failed runs', () => {
    const complete = makeReport(['postgres', 'd1', 'local'], []);
    expect(pokemonSearchPublishOverallStatus(complete)).toBe('completed');
    expect(pokemonSearchPublishOverallLabel(complete)).toBe('已全部完成');
    expect(pokemonSearchPublishOverallColor(complete)).toBe('success');
    expect(pokemonSearchPublishOverallSummary(complete)).toBe('成功 3 项，失败 0 项');

    const partial = makeReport(['postgres', 'local'], ['d1']);
    expect(pokemonSearchPublishOverallStatus(partial)).toBe('partial');
    expect(pokemonSearchPublishOverallLabel(partial)).toBe('部分完成');
    expect(pokemonSearchPublishOverallColor(partial)).toBe('warning');
    expect(pokemonSearchPublishOverallSummary(partial)).toBe('成功 2 项，失败 1 项');

    const failed = makeReport([], ['postgres', 'd1', 'local']);
    expect(pokemonSearchPublishOverallStatus(failed)).toBe('failed');
    expect(pokemonSearchPublishOverallLabel(failed)).toBe('发布失败');
    expect(pokemonSearchPublishOverallColor(failed)).toBe('error');
    expect(pokemonSearchPublishOverallSummary(failed)).toBe('成功 0 项，失败 3 项');
  });

  test('maps task statuses and history summaries without internal names', () => {
    expect(pokemonSearchPublishTaskStatusLabel('running')).toBe('正在发布');
    expect(pokemonSearchPublishTaskStatusLabel('completed')).toBe('已完成');
    expect(pokemonSearchPublishTaskStatusLabel('failed')).toBe('失败');
    expect(pokemonSearchPublishTaskStatusLabel('canceled')).toBe('已取消');
    expect(pokemonSearchPublishTaskStatusColor('completed')).toBe('success');
    expect(pokemonSearchPublishTaskStatusColor('failed')).toBe('error');
    expect(pokemonSearchPublishTaskStatusColor('running')).toBe('primary');
    expect(pokemonSearchPublishOperationLabel('pokemon_search_d1_publish')).toBe('发布到远程搜索库');
    expect(pokemonSearchPublishOperationLabel('pokemon_search_sqlite_export')).toBe('导出 SQLite');

    const summary = pokemonSearchPublishHistorySummary({
      taskRunId:    'run-1',
      taskType:     'pokemon_search_d1_publish',
      status:       'failed',
      target:       'production',
      directory:    '/tmp/export/run-1',
      errorMessage: '部分存储更新失败：D1 快照。',
      createdAt:    '2026-12-23T00:00:00.000Z',
      startedAt:    null,
      finishedAt:   null,
      report:       makeReport(['postgres', 'local'], ['d1']),
    });
    expect(summary).toBe('部分完成（成功 2 项，失败 1 项）');
    expect(summary).not.toContain('pokemon_');
    expect(pokemonSearchPublishHistorySummary({
      taskRunId:    'export-1',
      taskType:     'pokemon_search_sqlite_export',
      status:       'completed',
      target:       'local',
      directory:    '/tmp/export/export-1',
      errorMessage: null,
      createdAt:    '2026-12-23T00:00:00.000Z',
      startedAt:    null,
      finishedAt:   '2026-12-23T00:00:01.000Z',
      report:       null,
    })).toBe('已完成');
  });
});
