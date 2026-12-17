import { describe, expect, test } from 'bun:test';

import { cardCorpusImportTableNames } from '@tcg-cards/model/pokemon/cardcorpus-import';

import { buildCardCorpusImportHistory, type CardCorpusImportHistoryRow } from './history';

/** Builds one persisted import row with complete default facts for history tests. */
function historyRow(overrides: Partial<CardCorpusImportHistoryRow>): CardCorpusImportHistoryRow {
  return {
    taskRunId:        'task-1',
    tableName:        'metadata',
    commit:           'a'.repeat(40),
    structureVersion: '2.0.0',
    importerVersion:  'importer:v1',
    dryRun:           false,
    status:           'completed',
    insertedCount:    1,
    updatedCount:     0,
    deletedCount:     0,
    unchangedCount:   0,
    diagnostics:      [],
    error:            null,
    fileCount:        1,
    byteCount:        100,
    parseMs:          10,
    stageMs:          5,
    mergeMs:          3,
    totalMs:          20,
    startedAt:        new Date('2026-12-17T00:00:00.000Z'),
    finishedAt:       new Date('2026-12-17T00:00:01.000Z'),
    ...overrides,
  };
}

describe('CardCorpus import history', () => {
  test('groups rows by task, labels items in catalog order and keeps failed partial results', () => {
    const rows = [
      historyRow({
        taskRunId:  'failed-task',
        tableName:  'cards',
        status:     'failed',
        error:      'CardCorpus 卡牌主键重复：english/base-set/007。',
        startedAt:  new Date('2026-12-17T02:00:02.000Z'),
        finishedAt: new Date('2026-12-17T02:00:03.000Z'),
        totalMs:    1000,
      }),
      historyRow({
        taskRunId:  'failed-task',
        tableName:  'not-run-table',
        status:     'not_run',
        startedAt:  null,
        finishedAt: null,
        totalMs:    0,
        fileCount:  0,
        byteCount:  0,
        parseMs:    0,
        stageMs:    0,
        mergeMs:    0,
      }),
      historyRow({
        taskRunId:     'failed-task',
        tableName:     'sets',
        insertedCount: 2,
        startedAt:     new Date('2026-12-17T02:00:00.000Z'),
        finishedAt:    new Date('2026-12-17T02:00:01.000Z'),
        totalMs:       1000,
        fileCount:     4,
        byteCount:     400,
        parseMs:       40,
        stageMs:       20,
        mergeMs:       10,
      }),
      historyRow({
        taskRunId:      'older-task',
        tableName:      'metadata',
        dryRun:         true,
        status:         'skipped',
        insertedCount:  0,
        updatedCount:   0,
        deletedCount:   0,
        unchangedCount: 6,
        startedAt:      new Date('2026-12-17T01:00:00.000Z'),
        finishedAt:     new Date('2026-12-17T01:00:00.100Z'),
        totalMs:        100,
      }),
    ];

    const tasks = buildCardCorpusImportHistory(rows);
    expect(tasks.map(task => task.taskRunId)).toEqual(['failed-task', 'older-task']);

    const failed = tasks[0]!;
    expect(failed).toMatchObject({
      status:          'failed',
      dryRun:          false,
      schemaVersion:   '2.0.0',
      importerVersion: 'importer:v1',
      startedAt:       '2026-12-17T02:00:00.000Z',
      finishedAt:      '2026-12-17T02:00:03.000Z',
      totalMs:         3000,
    });
    expect(failed.tables.map(table => [table.table, table.label, table.status])).toEqual([
      ['sets', '系列', 'completed'],
      ['cards', '卡牌', 'failed'],
      ['not-run-table', '其他资料', 'not_run'],
    ]);
    expect(failed.tables[0]?.counts).toEqual({ inserted: 2, updated: 0, deleted: 0, unchanged: 0 });
    expect(failed.tables[1]?.error).toContain('主键重复');
    expect(failed.timings).toEqual({
      fileCount: 5,
      byteCount: 500,
      parseMs:   50,
      stageMs:   25,
      mergeMs:   13,
      totalMs:   3000,
    });

    const older = tasks[1]!;
    expect(older).toMatchObject({ status: 'completed', dryRun: true });
    expect(older.tables[0]).toMatchObject({ table: 'metadata', label: '数据集信息', status: 'skipped' });
  });

  test('derives incomplete tasks when executed rows remain and bounds diagnostic samples at 20', () => {
    const samples = Array.from({ length: 20 }, (_, index) => ({
      file:     `v1/file-${index}.json`,
      recordId: `record-${index}`,
      reason:   `missing target ${index}`,
    }));
    const task = buildCardCorpusImportHistory([
      historyRow({
        taskRunId:   'partial-task',
        tableName:   'species',
        status:      'completed',
        startedAt:   new Date('2026-12-17T03:00:00.000Z'),
        finishedAt:  new Date('2026-12-17T03:00:01.000Z'),
        diagnostics: [{ type: 'broken_reference', total: 25, samples: [...samples, ...samples.slice(0, 5)] }],
      }),
      historyRow({
        taskRunId:  'partial-task',
        tableName:  'families',
        status:     'not_run',
        startedAt:  null,
        finishedAt: null,
        totalMs:    0,
      }),
    ])[0]!;

    expect(task.status).toBe('incomplete');
    expect(task.tables.map(table => table.table)).toEqual(cardCorpusImportTableNames.filter(name => ['species', 'families'].includes(name)));
    expect(task.tables[0]?.groupLabel).toBe('宝可梦与人物');
    expect(task.tables[0]?.diagnostics).toEqual([{
      type:    'broken_reference',
      total:   25,
      samples: samples,
    }]);
    expect(task.tables[0]?.diagnostics[0]?.samples).toHaveLength(20);
    expect(task.tables[0]?.diagnostics[0]?.samples[0]).toEqual({
      file:     'v1/file-0.json',
      recordId: 'record-0',
      reason:   'missing target 0',
    });
  });

  test('returns no history tasks for an empty row set', () => {
    expect(buildCardCorpusImportHistory([])).toEqual([]);
  });
});
