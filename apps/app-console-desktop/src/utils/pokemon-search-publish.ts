import type {
  PokemonSearchPublishHistoryEntry,
  PokemonSearchPublishReport,
  PokemonSearchPublishUnitKey,
  PokemonSearchPublishUnitStatus,
} from '@tcg-cards/model/pokemon/search-publish';
import type { TaskRunStatus } from '@tcg-cards/model/task';

/** Maintainer-facing label for one search activation store. */
export function pokemonSearchPublishUnitLabel(key: PokemonSearchPublishUnitKey): string {
  switch (key) {
  case 'postgres':
    return 'PostgreSQL 搜索投影';
  case 'd1':
    return 'D1 快照';
  case 'local':
    return '本地搜索数据包';
  }
}

/** Maps one unit outcome status to maintainer-facing copy. */
export function pokemonSearchPublishUnitStatusLabel(status: PokemonSearchPublishUnitStatus): string {
  return status === 'completed' ? '已完成' : '失败';
}

/** Maps one unit outcome status to its badge color. */
export function pokemonSearchPublishUnitStatusColor(status: PokemonSearchPublishUnitStatus): 'success' | 'error' {
  return status === 'completed' ? 'success' : 'error';
}

/** Derives the overall result of one report from its unit outcomes. */
export function pokemonSearchPublishOverallStatus(
  report: PokemonSearchPublishReport,
): 'completed' | 'partial' | 'failed' {
  if (report.failed.length === 0) return 'completed';
  if (report.completed.length === 0) return 'failed';
  return 'partial';
}

/** Maps one report to its overall maintainer-facing label. */
export function pokemonSearchPublishOverallLabel(report: PokemonSearchPublishReport): string {
  const status = pokemonSearchPublishOverallStatus(report);
  if (status === 'completed') return '已全部完成';
  if (status === 'partial') return '部分完成';
  return '发布失败';
}

/** Maps one report to its overall badge color. */
export function pokemonSearchPublishOverallColor(
  report: PokemonSearchPublishReport,
): 'success' | 'warning' | 'error' {
  const status = pokemonSearchPublishOverallStatus(report);
  if (status === 'completed') return 'success';
  if (status === 'partial') return 'warning';
  return 'error';
}

/** Summarizes successful and failed store counts for one report. */
export function pokemonSearchPublishOverallSummary(report: PokemonSearchPublishReport): string {
  return `成功 ${report.completed.length} 项，失败 ${report.failed.length} 项`;
}

/** Maps a persisted task status to maintainer-facing copy. */
export function pokemonSearchPublishTaskStatusLabel(status: TaskRunStatus): string {
  switch (status) {
  case 'pending':
    return '等待开始';
  case 'running':
    return '正在发布';
  case 'pausing':
    return '正在暂停';
  case 'paused':
    return '已暂停';
  case 'resuming':
    return '正在继续';
  case 'canceling':
    return '正在取消';
  case 'canceled':
    return '已取消';
  case 'failed':
    return '失败';
  case 'completed':
    return '已完成';
  case 'abandoned':
    return '已停止';
  case 'interrupted':
    return '已中断';
  }
}

/** Maps a persisted task status to its badge color. */
export function pokemonSearchPublishTaskStatusColor(
  status: TaskRunStatus,
): 'primary' | 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'pending' || status === 'canceled' || status === 'abandoned') return 'neutral';
  if (status === 'running' || status === 'resuming') return 'primary';
  return 'warning';
}

/** Describes the operation behind one history row. */
export function pokemonSearchPublishOperationLabel(taskType: PokemonSearchPublishHistoryEntry['taskType']): string {
  return taskType === 'pokemon_search_sqlite_export' ? '导出 SQLite' : '发布到远程搜索库';
}

/** Summarizes one history row's result without exposing internal fields. */
export function pokemonSearchPublishHistorySummary(entry: PokemonSearchPublishHistoryEntry): string {
  if (entry.report) {
    return `${pokemonSearchPublishOverallLabel(entry.report)}（${pokemonSearchPublishOverallSummary(entry.report)}）`;
  }
  if (entry.status === 'failed') return entry.errorMessage ?? '发布失败';
  if (entry.status === 'completed') return '已完成';
  return pokemonSearchPublishTaskStatusLabel(entry.status);
}
