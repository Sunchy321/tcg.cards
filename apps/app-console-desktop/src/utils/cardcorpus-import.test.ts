import { describe, expect, test } from 'bun:test';
import type { CardCorpusImportHistoryTable } from '@tcg-cards/model/pokemon/cardcorpus-import';

import {
  cardCorpusDiagnosticLabel,
  cardCorpusGroupModelValue,
  cardCorpusImportGroups,
  cardCorpusResultStatusColor,
  cardCorpusResultStatusLabel,
  cardCorpusSelectionModelValue,
  cardCorpusTaskStatusColor,
  cardCorpusTaskStatusLabel,
  defaultCardCorpusSelection,
  formatBytes,
  formatDuration,
  formatImportTime,
  resetCardCorpusSelection,
  selectedCardCorpusTableNames,
  shortCommit,
  sortCardCorpusImportTables,
  toggleAllCardCorpusTables,
  toggleCardCorpusGroup,
} from './cardcorpus-import';

/** Builds one mock result row for presentation-helper tests. */
function mockTable(table: string, status: CardCorpusImportHistoryTable['status'], deleted = 0): CardCorpusImportHistoryTable {
  return {
    table,
    label:      table,
    group:      'group',
    groupLabel: '分组',
    status,
    counts:     {
      inserted:  1,
      updated:   2,
      deleted,
      unchanged: 3,
    },
    diagnostics: [],
    error:       null,
    timings:     {
      fileCount: 1,
      byteCount: 10,
      parseMs:   1,
      stageMs:   1,
      mergeMs:   1,
      totalMs:   3,
    },
  };
}

describe('CardCorpus import page selection', () => {
  test('defaults to all 18 items and resets preview and force options for a new task', () => {
    const selection = defaultCardCorpusSelection();
    expect(selectedCardCorpusTableNames(selection)).toHaveLength(18);
    expect(cardCorpusSelectionModelValue(selection)).toBe(true);
    expect(cardCorpusImportGroups).toHaveLength(6);

    toggleAllCardCorpusTables(selection, false);
    expect(selectedCardCorpusTableNames(selection)).toEqual([]);
    expect(cardCorpusSelectionModelValue(selection)).toBe(false);

    resetCardCorpusSelection(selection);
    expect(selectedCardCorpusTableNames(selection)).toHaveLength(18);
  });

  test('supports group and individual selection with indeterminate group states', () => {
    const selection = defaultCardCorpusSelection();
    const relations = cardCorpusImportGroups.find(group => group.key === 'relations')!;
    expect(cardCorpusGroupModelValue(relations, selection)).toBe(true);

    selection.paintings = false;
    expect(cardCorpusGroupModelValue(relations, selection)).toBe('indeterminate');

    toggleCardCorpusGroup(selection, relations, false);
    expect(cardCorpusGroupModelValue(relations, selection)).toBe(false);
    expect(selectedCardCorpusTableNames(selection)).not.toContain('plays');
    expect(selectedCardCorpusTableNames(selection)).toContain('sets');

    toggleCardCorpusGroup(selection, relations, true);
    expect(cardCorpusGroupModelValue(relations, selection)).toBe(true);
    expect(cardCorpusSelectionModelValue(selection)).toBe(true);

    selection.metadata = false;
    selection.moved = false;
    expect(cardCorpusSelectionModelValue(selection)).toBe('indeterminate');
  });
});

describe('CardCorpus import result presentation', () => {
  test('orders mock results by catalog order and maps statuses and removal counts', () => {
    const mock = [
      mockTable('metadata', 'skipped'),
      mockTable('cards', 'failed'),
      mockTable('sets', 'completed', 2),
      mockTable('play_members', 'not_run'),
      mockTable('moved', 'skipped'),
    ];
    expect(sortCardCorpusImportTables(mock).map(table => table.table)).toEqual([
      'sets',
      'cards',
      'play_members',
      'moved',
      'metadata',
    ]);
    const allTables = cardCorpusImportGroups
      .flatMap(group => group.items.map(item => item.table))
      .reverse();
    expect(allTables).toHaveLength(18);
    expect(sortCardCorpusImportTables(allTables.map(table => mockTable(table, 'completed'))).map(table => table.table)).toEqual([
      'sets',
      'cards',
      'texts',
      'plays',
      'play_members',
      'paintings',
      'painting_members',
      'counterparts',
      'species',
      'families',
      'artists',
      'characters',
      'distributions',
      'distribution_series',
      'external_ids',
      'marketplaces',
      'moved',
      'metadata',
    ]);
    expect(mock.map(table => cardCorpusResultStatusLabel(table.status))).toEqual([
      '已跳过',
      '失败',
      '已完成',
      '未执行',
      '已跳过',
    ]);
    expect(mock.map(table => cardCorpusResultStatusColor(table.status))).toEqual([
      'neutral',
      'error',
      'success',
      'warning',
      'neutral',
    ]);
    expect(cardCorpusTaskStatusLabel('failed')).toBe('失败');
    expect(cardCorpusTaskStatusLabel('incomplete')).toBe('部分完成');
    expect(cardCorpusTaskStatusColor('completed')).toBe('success');
    expect(cardCorpusDiagnosticLabel('broken_reference')).toBe('引用无效');
  });

  test('formats timing and source metadata for compact task headers', () => {
    expect(formatDuration(0)).toBe('0 秒');
    expect(formatDuration(250)).toBe('250 毫秒');
    expect(formatDuration(1250)).toBe('1.25 秒');
    expect(formatDuration(65000)).toBe('1 分 5 秒');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(shortCommit('a'.repeat(40))).toBe('aaaaaaaaaaaa');
    expect(formatImportTime(null)).toBe('尚未导入');
    expect(formatImportTime(null, '时间未知')).toBe('时间未知');
  });
});
