import { z } from 'zod';

/** One selectable CardCorpus import item with its maintainer-facing label. */
export interface CardCorpusImportCatalogItem {
  table: string;
  label: string;
}

/** One named group of selectable CardCorpus import items. */
export interface CardCorpusImportCatalogGroup {
  key:   string;
  label: string;
  items: readonly CardCorpusImportCatalogItem[];
}

/** Selectable CardCorpus import items in the order shown on the desktop page. */
export const cardCorpusImportGroups: readonly CardCorpusImportCatalogGroup[] = [
  {
    key:   'cards',
    label: '卡牌资料',
    items: [
      { table: 'sets', label: '系列' },
      { table: 'cards', label: '卡牌' },
      { table: 'texts', label: '印刷文本' },
    ],
  },
  {
    key:   'relations',
    label: '卡牌关系',
    items: [
      { table: 'plays', label: '重印分组' },
      { table: 'play_members', label: '重印成员' },
      { table: 'paintings', label: '插画' },
      { table: 'painting_members', label: '插画成员' },
      { table: 'counterparts', label: '跨语言对应' },
    ],
  },
  {
    key:   'pokemon',
    label: '宝可梦与人物',
    items: [
      { table: 'species', label: '物种' },
      { table: 'families', label: '进化家族' },
      { table: 'artists', label: '画师' },
      { table: 'characters', label: '人物' },
    ],
  },
  {
    key:   'releases',
    label: '发行资料',
    items: [
      { table: 'distributions', label: '发行渠道' },
      { table: 'distribution_series', label: '发行渠道系列' },
    ],
  },
  {
    key:   'external',
    label: '外部关联',
    items: [
      { table: 'external_ids', label: '外部编号' },
      { table: 'marketplaces', label: '交易平台' },
      { table: 'moved', label: '地址变更' },
    ],
  },
  {
    key:   'base',
    label: '基础资料',
    items: [
      { table: 'metadata', label: '数据集信息' },
    ],
  },
];

/** Flattened catalog entry including its owning group for result and history labels. */
export interface CardCorpusImportCatalogEntry extends CardCorpusImportCatalogItem {
  group:      string;
  groupLabel: string;
}

/** All 18 selectable import entries in page order. */
export const cardCorpusImportCatalog: readonly CardCorpusImportCatalogEntry[] = cardCorpusImportGroups.flatMap(group =>
  group.items.map(item => ({
    ...item,
    group:      group.key,
    groupLabel: group.label,
  })),
);

/** All selectable table identifiers in page order. */
export const cardCorpusImportTableNames: readonly string[] = cardCorpusImportCatalog.map(item => item.table);

/** Resolves one catalog entry by its source table identifier. */
export function cardCorpusImportCatalogEntry(table: string): CardCorpusImportCatalogEntry | undefined {
  return cardCorpusImportCatalog.find(item => item.table === table);
}

/** Maps a diagnostic type to its maintainer-facing business label. */
export function cardCorpusDiagnosticLabel(type: string): string {
  if (type === 'broken_reference') return '引用无效';
  if (type === 'count_mismatch') return '数量不一致';
  return '其他提示';
}

/** Counters shown for one imported source item. */
export const cardCorpusImportCounts = z.strictObject({
  inserted:  z.int().nonnegative(),
  updated:   z.int().nonnegative(),
  deleted:   z.int().nonnegative(),
  unchanged: z.int().nonnegative(),
});

/** Per-item timing breakdown shared by task results and import history. */
export const cardCorpusImportTimings = z.strictObject({
  fileCount: z.int().nonnegative(),
  byteCount: z.int().nonnegative(),
  parseMs:   z.int().nonnegative(),
  stageMs:   z.int().nonnegative(),
  mergeMs:   z.int().nonnegative(),
  totalMs:   z.int().nonnegative(),
});

/** One bounded diagnostic sample with its source file, record identity and reason. */
export const cardCorpusImportDiagnosticSample = z.strictObject({
  file:     z.string(),
  recordId: z.string(),
  reason:   z.string(),
});

/** One diagnostic type with its total count and retained samples. */
export const cardCorpusImportDiagnosticGroup = z.strictObject({
  type:    z.string(),
  total:   z.int().nonnegative(),
  samples: z.array(cardCorpusImportDiagnosticSample),
});

/** One source item's persisted state inside a CardCorpus import task. */
export const cardCorpusImportHistoryTable = z.strictObject({
  table:       z.string(),
  label:       z.string(),
  group:       z.string(),
  groupLabel:  z.string(),
  status:      z.enum(['completed', 'failed', 'skipped', 'not_run']),
  counts:      cardCorpusImportCounts,
  diagnostics: z.array(cardCorpusImportDiagnosticGroup),
  error:       z.string().nullable(),
  timings:     cardCorpusImportTimings,
});

/** One import task grouped from its per-item records for history browsing. */
export const cardCorpusImportHistoryTask = z.strictObject({
  taskRunId:       z.string(),
  commit:          z.string(),
  schemaVersion:   z.string(),
  importerVersion: z.string(),
  dryRun:          z.boolean(),
  status:          z.enum(['completed', 'failed', 'incomplete']),
  startedAt:       z.string().nullable(),
  finishedAt:      z.string().nullable(),
  totalMs:         z.int().nonnegative(),
  timings:         cardCorpusImportTimings,
  tables:          z.array(cardCorpusImportHistoryTable),
});

export type CardCorpusImportCounts = z.infer<typeof cardCorpusImportCounts>;
export type CardCorpusImportTimings = z.infer<typeof cardCorpusImportTimings>;
export type CardCorpusImportDiagnosticSample = z.infer<typeof cardCorpusImportDiagnosticSample>;
export type CardCorpusImportDiagnosticGroup = z.infer<typeof cardCorpusImportDiagnosticGroup>;
export type CardCorpusImportHistoryTable = z.infer<typeof cardCorpusImportHistoryTable>;
export type CardCorpusImportHistoryTask = z.infer<typeof cardCorpusImportHistoryTask>;
export type CardCorpusImportTableStatus = CardCorpusImportHistoryTable['status'];
export type CardCorpusImportTaskStatus = CardCorpusImportHistoryTask['status'];
