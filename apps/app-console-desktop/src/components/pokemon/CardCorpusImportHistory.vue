<template>
  <UCard>
    <template #header>
      <div class="flex items-center justify-between">
        <span class="font-medium">导入历史</span>
        <UButton
          label="刷新"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          :loading="props.loading"
          @click="emit('refresh')"
        />
      </div>
    </template>

    <UAlert
      v-if="props.error"
      color="error"
      variant="soft"
      icon="i-lucide-circle-alert"
      :description="props.error"
    />

    <div v-if="props.loading && props.tasks.length === 0" class="flex justify-center py-8">
      <UIcon name="i-lucide-loader-2" class="size-5 animate-spin text-muted" />
    </div>
    <div v-else-if="props.tasks.length === 0" class="py-8 text-center text-sm text-muted">
      暂无导入记录
    </div>
    <div v-else class="space-y-3">
      <div
        v-for="task in props.tasks"
        :key="task.taskRunId"
        class="rounded-lg border border-default"
      >
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span class="text-sm font-medium">{{ formatImportTime(task.finishedAt ?? task.startedAt, '时间未知') }}</span>
            <UBadge v-if="task.dryRun" label="预览" color="info" variant="soft" size="xs" />
            <UBadge
              :label="cardCorpusTaskStatusLabel(task.status)"
              :color="cardCorpusTaskStatusColor(task.status)"
              variant="soft"
              size="xs"
            />
            <span class="text-xs text-muted">
              数据版本
              <code class="font-mono text-xs" :title="task.commit">{{ shortCommit(task.commit) }}</code>
            </span>
            <span class="text-xs text-muted">结构版本 {{ task.schemaVersion }}</span>
          </div>
          <div class="ml-auto flex items-center gap-3">
            <span class="text-xs text-muted tabular-nums">总耗时 {{ formatDuration(task.totalMs) }}</span>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              :label="isExpanded(task.taskRunId) ? '收起' : '查看统计'"
              :icon="isExpanded(task.taskRunId) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
              @click="toggle(task.taskRunId)"
            />
          </div>
        </div>

        <div v-if="isExpanded(task.taskRunId)" class="space-y-4 border-t border-default p-3">
          <div class="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            <span>文件 {{ task.timings.fileCount }} 个</span>
            <span>数据量 {{ formatBytes(task.timings.byteCount) }}</span>
            <span>解析 {{ formatDuration(task.timings.parseMs) }}</span>
            <span>暂存 {{ formatDuration(task.timings.stageMs) }}</span>
            <span>合并 {{ formatDuration(task.timings.mergeMs) }}</span>
            <span>总耗时 {{ formatDuration(task.totalMs) }}</span>
          </div>
          <div class="text-xs text-muted">
            数据版本
            <code class="break-all font-mono text-xs">{{ task.commit }}</code>
          </div>
          <CardCorpusImportReport :task="task" />
        </div>
      </div>
    </div>
  </UCard>
</template>

<script setup lang="ts">
import type { CardCorpusImportHistoryTask } from '@tcg-cards/model/pokemon/cardcorpus-import';
import CardCorpusImportReport from '~/components/pokemon/CardCorpusImportReport.vue';
import {
  cardCorpusTaskStatusColor,
  cardCorpusTaskStatusLabel,
  formatBytes,
  formatDuration,
  formatImportTime,
  shortCommit,
} from '~/utils/cardcorpus-import';

const props = defineProps<{
  tasks:   CardCorpusImportHistoryTask[];
  loading: boolean;
  error:   string;
}>();

const emit = defineEmits<{
  refresh: [];
}>();

const expandedIds = ref<string[]>([]);

/** Reports whether one history task's per-item report is open. */
function isExpanded(taskRunId: string): boolean {
  return expandedIds.value.includes(taskRunId);
}

/** Opens or closes one history task's statistics. */
function toggle(taskRunId: string): void {
  expandedIds.value = isExpanded(taskRunId)
    ? expandedIds.value.filter(id => id !== taskRunId)
    : [...expandedIds.value, taskRunId];
}
</script>
