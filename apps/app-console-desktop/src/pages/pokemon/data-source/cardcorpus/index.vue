<template>
  <SourceImportPage
    title="CardCorpus 导入"
    icon="i-lucide-download"
    description="从本地 CardCorpus 仓库读取实体宝可梦卡牌资料。"
    task-title="CardCorpus 导入"
    :operation="operation"
    settings-to="/settings/games/pokemon"
    :load-data-state="getPokemonDataState"
  >
    <template #meta="{ dataState }">
      <div
        v-if="dataState?.status === 'ready'"
        class="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted"
      >
        <span>
          数据版本
          <code class="ml-1 break-all font-mono text-xs text-default">{{ dataState.commit }}</code>
        </span>
        <span>
          结构版本
          <span class="font-medium text-default">{{ dataState.schemaVersion }}</span>
        </span>
        <span>
          最近导入
          <span class="font-medium text-default">{{ formatImportTime(dataState.lastImportAt) }}</span>
        </span>
      </div>
    </template>

    <template #alert="{ dataState }">
      <UAlert
        v-if="dataState?.status === 'error'"
        color="error"
        variant="soft"
        icon="i-lucide-circle-alert"
        :description="dataState.message ?? '无法读取本地 CardCorpus 资料。'"
      />
    </template>

    <template #params="{ disabled }">
      <div class="flex flex-wrap items-center gap-6 pt-4">
        <UCheckbox v-model="dryRun" label="仅预览" :disabled="disabled" />
        <UCheckbox v-model="force" label="强制重新导入" :disabled="disabled" />
      </div>
    </template>

    <template #result="{ result }">
      <UCard v-if="resultTables(result).length > 0">
        <template #header>
          <div class="flex items-center gap-2">
            <span class="font-medium">{{ resultDryRun(result) ? '预览结果' : '导入结果' }}</span>
            <UBadge
              :label="resultDryRun(result) ? '预计变化' : '已完成'"
              :color="resultDryRun(result) ? 'info' : 'success'"
              variant="soft"
            />
          </div>
        </template>
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div
            v-for="table in resultTables(result)"
            :key="table.table"
            class="rounded-lg border border-default p-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium">{{ table.label }}</span>
              <UBadge :label="statusLabel(table.status)" :color="statusColor(table.status)" variant="soft" />
            </div>
            <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              <span>新增 {{ table.counts.inserted }}</span>
              <span>更新 {{ table.counts.updated }}</span>
              <span :class="table.counts.deleted > 0 ? 'font-medium text-warning' : ''">
                移除 {{ table.counts.deleted }}
              </span>
              <span>未变化 {{ table.counts.unchanged }}</span>
            </div>
          </div>
        </div>
      </UCard>
    </template>
  </SourceImportPage>
</template>

<script setup lang="ts">
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { getPokemonDataState } from '~/composables/usePokemonData';
import { startDesktopTask } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: 'CardCorpus 导入' });

interface ImportCounts {
  inserted:  number;
  updated:   number;
  deleted:   number;
  unchanged: number;
}

interface TableResult {
  table:   string;
  label:   string;
  status:  string;
  counts:  ImportCounts;
  timings: {
    fileCount: number;
    byteCount: number;
    parseMs:   number;
    stageMs:   number;
    mergeMs:   number;
    totalMs:   number;
  };
}

const dryRun = ref(false);
const force = ref(false);

const operation = computed<TaskOperation>(() => ({
  key:      'cardcorpus',
  taskType: 'pokemon_cardcorpus_import',
  label:    dryRun.value ? '预览差异' : '开始导入',
  icon:     dryRun.value ? 'i-lucide-eye' : 'i-lucide-play',
  create:   () => startDesktopTask('pokemon_cardcorpus_import', {
    dryRun: dryRun.value,
    force:  force.value,
  }),
}));

/** Formats an import completion timestamp, or states that no local import history exists yet. */
function formatImportTime(value: string | null) {
  if (!value) return '尚未导入';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}

/** Indicates whether the shown result came from a preview run. */
function resultDryRun(result: Record<string, unknown>): boolean {
  return result.dryRun === true;
}

/** Extracts typed per-table result entries from the persisted task result. */
function resultTables(result: Record<string, unknown>): TableResult[] {
  if (!Array.isArray(result.tables)) return [];
  return result.tables.filter((entry): entry is TableResult => {
    if (!entry || typeof entry !== 'object') return false;
    const candidate = entry as Partial<TableResult>;
    return typeof candidate.table === 'string'
      && typeof candidate.label === 'string'
      && typeof candidate.status === 'string'
      && typeof candidate.counts?.inserted === 'number'
      && typeof candidate.counts?.updated === 'number'
      && typeof candidate.counts?.deleted === 'number'
      && typeof candidate.counts?.unchanged === 'number';
  });
}

/** Maps a table execution status to maintainer-facing copy. */
function statusLabel(status: string): string {
  if (status === 'completed') return '已完成';
  if (status === 'skipped') return '已跳过';
  if (status === 'failed') return '失败';
  return '未执行';
}

/** Maps a table execution status to its badge color. */
function statusColor(status: string): 'success' | 'neutral' | 'error' | 'warning' {
  if (status === 'completed') return 'success';
  if (status === 'skipped') return 'neutral';
  if (status === 'failed') return 'error';
  return 'warning';
}
</script>
