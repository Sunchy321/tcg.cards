import {
  cardCorpusImportTableNames,
  type CardCorpusImportCatalogGroup,
  type CardCorpusImportTaskStatus,
  type CardCorpusImportTableStatus,
} from '@tcg-cards/model/pokemon/cardcorpus-import';

export {
  cardCorpusDiagnosticLabel,
  cardCorpusImportCatalog,
  cardCorpusImportCatalogEntry,
  cardCorpusImportGroups,
  cardCorpusImportTableNames,
} from '@tcg-cards/model/pokemon/cardcorpus-import';

/** Selected state of every selectable CardCorpus import item. */
export type CardCorpusSelection = Record<string, boolean>;

/** Creates the default selection with every import item enabled. */
export function defaultCardCorpusSelection(): CardCorpusSelection {
  return Object.fromEntries(cardCorpusImportTableNames.map(table => [table, true]));
}

/** Resets all import items to selected, matching a fresh task's default range. */
export function resetCardCorpusSelection(selection: CardCorpusSelection): void {
  for (const table of cardCorpusImportTableNames) {
    selection[table] = true;
  }
}

/** Lists selected table identifiers in the catalog's stable display order. */
export function selectedCardCorpusTableNames(selection: CardCorpusSelection): string[] {
  return cardCorpusImportTableNames.filter(table => selection[table] === true);
}

/** Reports how many items in one group are selected. */
export function selectedCardCorpusGroupCount(group: CardCorpusImportCatalogGroup, selection: CardCorpusSelection): number {
  return group.items.filter(item => selection[item.table] === true).length;
}

/** Reports whether a group checkbox is fully selected, partially selected or empty. */
export function cardCorpusGroupSelectionState(
  group: CardCorpusImportCatalogGroup,
  selection: CardCorpusSelection,
): 'all' | 'some' | 'none' {
  const count = selectedCardCorpusGroupCount(group, selection);
  if (count === group.items.length) return 'all';
  if (count > 0) return 'some';
  return 'none';
}

/** Binds a group checkbox to a boolean or indeterminate state. */
export function cardCorpusGroupModelValue(
  group: CardCorpusImportCatalogGroup,
  selection: CardCorpusSelection,
): boolean | 'indeterminate' {
  const state = cardCorpusGroupSelectionState(group, selection);
  if (state === 'all') return true;
  if (state === 'some') return 'indeterminate';
  return false;
}

/** Selects or clears every item in one group. */
export function toggleCardCorpusGroup(
  selection: CardCorpusSelection,
  group: CardCorpusImportCatalogGroup,
  selected: boolean,
): void {
  for (const item of group.items) {
    selection[item.table] = selected;
  }
}

/** Reports whether the whole selectable range is fully selected, partial or empty. */
export function cardCorpusSelectionState(selection: CardCorpusSelection): 'all' | 'some' | 'none' {
  const count = selectedCardCorpusTableNames(selection).length;
  if (count === cardCorpusImportTableNames.length) return 'all';
  if (count > 0) return 'some';
  return 'none';
}

/** Binds the select-all checkbox to a boolean or indeterminate state. */
export function cardCorpusSelectionModelValue(selection: CardCorpusSelection): boolean | 'indeterminate' {
  const state = cardCorpusSelectionState(selection);
  if (state === 'all') return true;
  if (state === 'some') return 'indeterminate';
  return false;
}

/** Selects or clears every import item. */
export function toggleAllCardCorpusTables(selection: CardCorpusSelection, selected: boolean): void {
  for (const table of cardCorpusImportTableNames) {
    selection[table] = selected;
  }
}

/** Sorts result rows into the catalog display order used by the page and history. */
export function sortCardCorpusImportTables<T extends { table: string }>(tables: readonly T[]): T[] {
  const order = new Map(cardCorpusImportTableNames.map((table, index) => [table, index]));
  return [...tables].sort((left, right) => {
    const leftIndex = order.get(left.table) ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = order.get(right.table) ?? Number.MAX_SAFE_INTEGER;
    return leftIndex - rightIndex || left.table.localeCompare(right.table);
  });
}

/** Maps one per-item import status to maintainer-facing copy. */
export function cardCorpusResultStatusLabel(status: CardCorpusImportTableStatus): string {
  if (status === 'completed') return '已完成';
  if (status === 'skipped') return '已跳过';
  if (status === 'failed') return '失败';
  return '未执行';
}

/** Maps one per-item import status to its badge color. */
export function cardCorpusResultStatusColor(status: CardCorpusImportTableStatus): 'success' | 'neutral' | 'error' | 'warning' {
  if (status === 'completed') return 'success';
  if (status === 'skipped') return 'neutral';
  if (status === 'failed') return 'error';
  return 'warning';
}

/** Maps one task-level history status to maintainer-facing copy. */
export function cardCorpusTaskStatusLabel(status: CardCorpusImportTaskStatus): string {
  if (status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  return '部分完成';
}

/** Maps one task-level history status to its badge color. */
export function cardCorpusTaskStatusColor(status: CardCorpusImportTaskStatus): 'success' | 'error' | 'warning' {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'error';
  return 'warning';
}

/** Formats an import timestamp, or its empty-state copy when no local time exists. */
export function formatImportTime(value: string | null | undefined, empty = '尚未导入'): string {
  if (!value) return empty;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}

/** Formats elapsed milliseconds as compact Chinese duration copy. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 秒';
  if (ms < 1000) return `${Math.round(ms)} 毫秒`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 2 : 1)} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} 分 ${rest} 秒`;
}

/** Formats a byte count with binary units for the timing breakdown. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** Formats a commit for compact task headers while retaining the full value in details. */
export function shortCommit(commit: string): string {
  return commit.length > 12 ? commit.slice(0, 12) : commit;
}
