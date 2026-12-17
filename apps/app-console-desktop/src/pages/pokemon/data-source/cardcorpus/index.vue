<template>
  <SourceImportPage
    title="CardCorpus 导入"
    icon="i-lucide-download"
    description="从本地 CardCorpus 仓库读取实体宝可梦卡牌资料。"
    task-title="CardCorpus 导入"
    :operation="operation"
    settings-to="/settings/games/pokemon"
    :load-data-state="getPokemonDataState"
    @task-snapshot="onTaskSnapshot"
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
      <div class="space-y-4 pt-4">
        <div class="space-y-3 rounded-lg border border-default p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-sm font-medium">导入范围</span>
            <UCheckbox
              :model-value="allSelectedValue"
              label="全选"
              :disabled="disabled"
              @update:model-value="toggleAll"
            />
          </div>
          <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <div
              v-for="group in cardCorpusImportGroups"
              :key="group.key"
              class="rounded-md border border-default p-3"
            >
              <UCheckbox
                :model-value="groupModelValue(group)"
                :label="group.label"
                :disabled="disabled"
                @update:model-value="toggleGroup(group)"
              />
              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-2 pl-6">
                <UCheckbox
                  v-for="item in group.items"
                  :key="item.table"
                  v-model="selection[item.table]"
                  :label="item.label"
                  :disabled="disabled"
                />
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-6">
          <UCheckbox v-model="dryRun" label="仅预览" :disabled="disabled" />
          <UCheckbox v-model="force" label="强制重新导入" :disabled="disabled" />
          <span v-if="selectionCount === 0" class="text-sm text-error">请至少选择一项资料。</span>
        </div>
      </div>
    </template>

    <template #result>
      <UCard v-if="currentResultTask">
        <template #header>
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{{ currentResultTask.dryRun ? '预览结果' : '导入结果' }}</span>
            <UBadge v-if="currentResultTask.dryRun" label="预计变化" color="info" variant="soft" />
            <UBadge
              :label="cardCorpusTaskStatusLabel(currentResultTask.status)"
              :color="cardCorpusTaskStatusColor(currentResultTask.status)"
              variant="soft"
            />
            <span v-if="currentResultTask.dryRun" class="text-xs text-muted">以下为预计变化，尚未写入本地数据。</span>
            <span class="ml-auto text-xs text-muted tabular-nums">总耗时 {{ formatDuration(currentResultTask.totalMs) }}</span>
          </div>
        </template>
        <CardCorpusImportReport :task="currentResultTask" />
      </UCard>
    </template>

    <template #history>
      <CardCorpusImportHistory
        :tasks="historyTasks"
        :loading="historyLoading"
        :error="historyError"
        @refresh="refreshHistory"
      />
    </template>
  </SourceImportPage>
</template>

<script setup lang="ts">
import type { CardCorpusImportHistoryTask } from '@tcg-cards/model/pokemon/cardcorpus-import';
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import CardCorpusImportHistory from '~/components/pokemon/CardCorpusImportHistory.vue';
import CardCorpusImportReport from '~/components/pokemon/CardCorpusImportReport.vue';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { getPokemonDataState } from '~/composables/usePokemonData';
import { orpc, startDesktopTask } from '~/lib/orpc';
import {
  cardCorpusGroupModelValue,
  cardCorpusImportGroups,
  cardCorpusSelectionModelValue,
  cardCorpusTaskStatusColor,
  cardCorpusTaskStatusLabel,
  defaultCardCorpusSelection,
  formatDuration,
  formatImportTime,
  resetCardCorpusSelection,
  selectedCardCorpusTableNames,
  toggleAllCardCorpusTables,
  toggleCardCorpusGroup,
  type CardCorpusSelection,
} from '~/utils/cardcorpus-import';

definePageMeta({ layout: 'admin', title: 'CardCorpus 导入' });

const selection = reactive<CardCorpusSelection>(defaultCardCorpusSelection());
const dryRun = ref(false);
const force = ref(false);

const selectionCount = computed(() => selectedCardCorpusTableNames(selection).length);
const allSelectedValue = computed(() => cardCorpusSelectionModelValue(selection));

/** Returns the checkbox state for one selectable import group. */
function groupModelValue(group: typeof cardCorpusImportGroups[number]) {
  return cardCorpusGroupModelValue(group, selection);
}

/** Selects or clears one import group while preserving the other groups. */
function toggleGroup(group: typeof cardCorpusImportGroups[number]) {
  toggleCardCorpusGroup(selection, group, cardCorpusGroupModelValue(group, selection) !== true);
}

/** Selects or clears every selectable import item. */
function toggleAll() {
  toggleAllCardCorpusTables(selection, cardCorpusSelectionModelValue(selection) !== true);
}

const operation = computed<TaskOperation>(() => ({
  key:      'cardcorpus',
  taskType: 'pokemon_cardcorpus_import',
  label:    dryRun.value ? '预览差异' : '开始导入',
  icon:     dryRun.value ? 'i-lucide-eye' : 'i-lucide-play',
  disabled: selectionCount.value === 0,
  create:   () => startDesktopTask('pokemon_cardcorpus_import', {
    tables: selectedCardCorpusTableNames(selection),
    dryRun: dryRun.value,
    force:  force.value,
  }),
}));

const historyTasks = ref<CardCorpusImportHistoryTask[]>([]);
const historyLoading = ref(false);
const historyError = ref('');
const currentTaskRunId = ref<string | null>(null);
let historySequence = 0;
let lastSnapshotKey = '';

/** Loads grouped import history and ignores responses from superseded refreshes. */
async function refreshHistory(): Promise<void> {
  const sequence = ++historySequence;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const tasks = await orpc.pokemon.listImportHistory() as CardCorpusImportHistoryTask[];
    if (sequence === historySequence) {
      historyTasks.value = tasks;
    }
  } catch {
    if (sequence === historySequence) {
      historyError.value = '无法读取导入记录，请检查本地数据库连接后重试。';
    }
  } finally {
    if (sequence === historySequence) {
      historyLoading.value = false;
    }
  }
}

/** Restores the default range and switches for the next task. */
function resetTaskOptions(): void {
  dryRun.value = false;
  force.value = false;
  resetCardCorpusSelection(selection);
}

const currentResultTask = computed(() => (
  historyTasks.value.find(task => task.taskRunId === currentTaskRunId.value) ?? null
));

const terminalTaskStatuses = new Set(['completed', 'failed', 'canceled', 'abandoned']);

/** Tracks the active task and refreshes persisted results when it reaches a terminal state. */
function onTaskSnapshot(snapshot: TaskPageSnapshot): void {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached') return;
  const key = `${task.taskRunId}:${task.status}`;
  if (key === lastSnapshotKey) return;
  lastSnapshotKey = key;
  currentTaskRunId.value = task.taskRunId;
  if (terminalTaskStatuses.has(task.status)) {
    resetTaskOptions();
    void refreshHistory();
  }
}

onMounted(() => {
  void refreshHistory();
});
</script>
