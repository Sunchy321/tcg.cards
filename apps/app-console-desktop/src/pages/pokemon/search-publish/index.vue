<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <UCard>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-database" class="size-5 text-primary" />
          <h1 class="text-xl font-semibold">远程搜索库发布</h1>
        </div>
        <PublishTargetPicker
          game-label="宝可梦"
          :targets="targets"
          :selected="selected"
          :disabled="targetLocked"
          @select="select"
          @reload="reload"
        />
      </div>
      <p class="mt-2 text-sm text-muted">
        从本地数据库导出搜索数据。选择账户目标时，可以更新远程搜索库，导出的搜索数据包会上传供桌面端下载。
      </p>
    </UCard>

    <UAlert
      v-if="!databaseConfigured"
      color="warning"
      variant="soft"
      icon="i-lucide-database"
      title="未配置本地数据库"
      description="请在 设置 → 数据库 中填写连接字符串。"
    />
    <UAlert
      v-else-if="!direct && !loggedIn"
      color="warning"
      variant="soft"
      icon="i-lucide-log-in"
      title="此操作需要先登录控制台服务"
      description="请在 设置 → 远端登录 中登录后返回本页。"
    />
    <UAlert
      v-else-if="!selected"
      color="warning"
      variant="soft"
      icon="i-lucide-triangle-alert"
      title="未配置发布目标"
      description="请在 设置 → 发布配置 中添加一个发布目标。"
    />
    <UAlert
      v-else-if="exportDirectory === ''"
      color="warning"
      variant="soft"
      icon="i-lucide-folder-x"
      title="未配置搜索数据导出目录"
      description="请在 设置 → 发布配置 的搜索数据存储中先配置导出目录。"
    />

    <TaskController ref="controller" title="搜索数据" :operations="operations" @snapshot="onSnapshot">
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <UCheckbox
          v-if="selected?.kind === 'account'"
          v-model="updateD1"
          :disabled="targetLocked"
          label="更新远程搜索库（D1）"
        />
        <p class="text-sm text-muted">导出目录：{{ exportDirectory === '' ? '未配置' : exportDirectory }}</p>
      </div>
      <p v-if="outputDirectory" class="text-sm text-muted">文件位置：{{ outputDirectory }}</p>
      <UAlert v-if="error" role="alert" color="error" :description="error" class="mt-4" />
    </TaskController>

    <UCard v-if="selectedReport">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">发布结果</span>
          <UBadge
            :label="pokemonSearchPublishOverallLabel(selectedReport)"
            :color="pokemonSearchPublishOverallColor(selectedReport)"
            variant="soft"
          />
          <span class="text-xs text-muted">{{ selectedReport.target }}</span>
          <span v-if="selectedReport.finishedAt" class="text-xs text-muted">
            {{ formatImportTime(selectedReport.finishedAt, '时间未知') }}
          </span>
          <span class="ml-auto text-xs text-muted tabular-nums">总耗时 {{ formatDuration(selectedReport.durationMs) }}</span>
        </div>
      </template>
      <p class="text-sm text-muted">{{ pokemonSearchPublishOverallSummary(selectedReport) }}</p>
      <div class="mt-3 space-y-2">
        <div
          v-for="unit in selectedReport.units"
          :key="unit.key"
          class="rounded-lg border border-default p-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{{ unit.label }}</span>
            <UBadge
              :label="pokemonSearchPublishUnitStatusLabel(unit.status)"
              :color="pokemonSearchPublishUnitStatusColor(unit.status)"
              variant="soft"
              size="xs"
            />
            <span class="ml-auto text-xs text-muted tabular-nums">{{ formatDuration(unit.durationMs) }}</span>
          </div>
          <p v-if="unit.error" class="mt-1 text-sm text-error">{{ unit.error }}</p>
        </div>
      </div>
    </UCard>

    <UCard v-else-if="selectedEntry">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ pokemonSearchPublishOperationLabel(selectedEntry.taskType) }}结果</span>
          <UBadge
            :label="pokemonSearchPublishTaskStatusLabel(selectedEntry.status)"
            :color="pokemonSearchPublishTaskStatusColor(selectedEntry.status)"
            variant="soft"
          />
          <span class="text-xs text-muted">{{ formatImportTime(selectedEntry.finishedAt ?? selectedEntry.createdAt, '时间未知') }}</span>
        </div>
      </template>
      <UAlert
        v-if="selectedEntry.errorMessage"
        color="error"
        variant="soft"
        :description="selectedEntry.errorMessage"
      />
      <p v-else-if="selectedEntry.directory" class="text-sm text-muted">文件位置：{{ selectedEntry.directory }}</p>
      <p v-else class="text-sm text-muted">{{ pokemonSearchPublishHistorySummary(selectedEntry) }}</p>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex items-center justify-between">
          <span class="font-medium">发布历史</span>
          <UButton
            label="刷新"
            icon="i-lucide-refresh-cw"
            color="neutral"
            variant="ghost"
            :loading="historyLoading"
            @click="refreshHistory()"
          />
        </div>
      </template>
      <UAlert v-if="historyError" color="error" variant="soft" :description="historyError" />
      <p v-else-if="historyEntries.length === 0" class="text-sm text-muted">
        暂无发布记录。选择发布目标并发起发布后，这里会显示每次发布的进度结果与历史。
      </p>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-default text-left text-xs text-muted">
              <th class="px-3 py-2 font-normal">时间</th>
              <th class="px-3 py-2 font-normal">操作</th>
              <th class="px-3 py-2 font-normal">目标</th>
              <th class="px-3 py-2 font-normal">状态</th>
              <th class="px-3 py-2 font-normal">结果</th>
              <th class="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in historyEntries"
              :key="entry.taskRunId"
              class="border-b border-default"
              :class="entry.taskRunId === selectedRunId ? 'bg-primary/5' : ''"
            >
              <td class="px-3 py-2 text-xs text-muted">
                {{ formatImportTime(entry.finishedAt ?? entry.createdAt, '时间未知') }}
              </td>
              <td class="px-3 py-2">{{ pokemonSearchPublishOperationLabel(entry.taskType) }}</td>
              <td class="px-3 py-2">{{ entry.target ?? '—' }}</td>
              <td class="px-3 py-2">
                <UBadge
                  :label="pokemonSearchPublishTaskStatusLabel(entry.status)"
                  :color="pokemonSearchPublishTaskStatusColor(entry.status)"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="px-3 py-2 text-xs text-muted">{{ pokemonSearchPublishHistorySummary(entry) }}</td>
              <td class="px-3 py-2 text-right">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :label="entry.taskRunId === selectedRunId ? '当前查看' : '查看'"
                  :disabled="entry.taskRunId === selectedRunId"
                  @click="selectedRunId = entry.taskRunId"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import type {
  PokemonSearchPublishHistoryEntry,
  PokemonSearchPublishReport,
} from '@tcg-cards/model/pokemon/search-publish';
import { pokemonSearchPublishReport as pokemonSearchPublishReportSchema } from '@tcg-cards/model/pokemon/search-publish';
import type { TaskPageSnapshot } from '@tcg-cards/model/task';

import PublishTargetPicker from '~/components/PublishTargetPicker.vue';
import { useSearchD1Publish } from '~/composables/useSearchD1Publish';
import { orpc } from '~/lib/orpc';
import { formatDuration, formatImportTime } from '~/utils/cardcorpus-import';
import {
  pokemonSearchPublishHistorySummary,
  pokemonSearchPublishOperationLabel,
  pokemonSearchPublishOverallColor,
  pokemonSearchPublishOverallLabel,
  pokemonSearchPublishOverallSummary,
  pokemonSearchPublishTaskStatusColor,
  pokemonSearchPublishTaskStatusLabel,
  pokemonSearchPublishUnitStatusColor,
  pokemonSearchPublishUnitStatusLabel,
} from '~/utils/pokemon-search-publish';

definePageMeta({ layout: 'admin', title: '远程搜索库发布' });

const {
  controller,
  error,
  direct,
  databaseConfigured,
  loggedIn,
  exportDirectory,
  outputDirectory,
  operations,
  targets,
  selected,
  select,
  reload,
  targetLocked,
  updateD1,
} = useSearchD1Publish('pokemon');

const historyEntries = ref<PokemonSearchPublishHistoryEntry[]>([]);
const selectedRunId = ref<string | null>(null);
const liveReport = ref<{ taskRunId: string, report: PokemonSearchPublishReport } | null>(null);
const historyLoading = ref(false);
const historyError = ref('');
let historySequence = 0;
let lastTerminalKey = '';

const terminalStatuses = new Set(['completed', 'failed', 'canceled', 'abandoned']);

/** Selected history row, if it is still present in the refreshed list. */
const selectedEntry = computed(() => (
  historyEntries.value.find(entry => entry.taskRunId === selectedRunId.value) ?? null
));

/** Report shown for the selected run, using the live snapshot before history refreshes. */
const selectedReport = computed<PokemonSearchPublishReport | null>(() => {
  if (selectedEntry.value?.report) {
    return selectedEntry.value.report;
  }
  const live = liveReport.value;
  return live && live.taskRunId === selectedRunId.value ? live.report : null;
});

/** Loads recent search publication runs, optionally focusing one task run. */
async function refreshHistory(focusTaskRunId?: string): Promise<void> {
  const sequence = ++historySequence;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const entries = await orpc.pokemon.listSearchPublishHistory() as PokemonSearchPublishHistoryEntry[];
    if (sequence !== historySequence) {
      return;
    }
    historyEntries.value = entries;
    if (focusTaskRunId != null && entries.some(entry => entry.taskRunId === focusTaskRunId)) {
      selectedRunId.value = focusTaskRunId;
    } else if (selectedRunId.value != null && !entries.some(entry => entry.taskRunId === selectedRunId.value)) {
      selectedRunId.value = entries[0]?.taskRunId ?? null;
    } else if (selectedRunId.value == null && entries.length > 0) {
      selectedRunId.value = entries[0]!.taskRunId;
    }
  } catch {
    if (sequence === historySequence) {
      historyError.value = '无法读取发布记录，请检查本地数据库连接后重试。';
    }
  } finally {
    if (sequence === historySequence) {
      historyLoading.value = false;
    }
  }
}

/** Captures completed reports immediately and refreshes history after terminal updates. */
function onSnapshot(snapshot: TaskPageSnapshot): void {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached') {
    return;
  }
  if (snapshot.result) {
    const parsed = pokemonSearchPublishReportSchema.safeParse(snapshot.result);
    if (parsed.success) {
      liveReport.value = { taskRunId: task.taskRunId, report: parsed.data };
      selectedRunId.value = task.taskRunId;
    }
  }
  if (!terminalStatuses.has(task.status)) {
    return;
  }
  const key = `${task.taskRunId}:${task.status}:${task.runRevision}`;
  if (key === lastTerminalKey) {
    return;
  }
  lastTerminalKey = key;
  void refreshHistory(task.taskRunId);
}

onMounted(() => {
  void refreshHistory();
});
</script>
