<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <UCard>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-image" class="size-5 text-primary" />
            <h1 class="text-xl font-semibold">卡图导入</h1>
          </div>
          <p class="mt-1 text-sm text-muted">从百鸽下载游戏王卡图，补充缺失图片并更新有变化的图片。</p>
        </div>
        <UButton label="打开设置" icon="i-lucide-settings" color="neutral" variant="soft" to="/settings/games/yugioh" />
      </div>
    </UCard>

    <UAlert v-if="settingsError" color="error" variant="soft" title="无法读取图片设置" :description="settingsError" />
    <UAlert
      v-else-if="!initializing && !hasImageDirectory"
      color="warning"
      variant="soft"
      icon="i-lucide-image-off"
      title="请先设置图片目录"
      description="在游戏王设置的「图片目录」中选择保存位置。"
    />
    <UAlert
      v-else-if="blocked"
      color="warning"
      variant="soft"
      title="请等待当前游戏王任务结束"
    />

    <TaskController
      ref="controller"
      title="主卡图导入"
      :operations="[operation]"
      hide-error-details
      @completed="loadReport"
      @failed="loadReport"
    >
      <template #progress="{ stage, status, timeLabel }">
        <div v-if="imageStage?.total != null && imageStage.total > 0" class="space-y-2 px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <span class="tabular-nums">{{ imageStage.done ?? 0 }} / {{ imageStage.total }} 张</span>
            <span class="text-xs text-muted tabular-nums">{{ timeLabel }}</span>
          </div>
          <UProgress
            :get-value-label="() => '卡图导入进度'"
            :model-value="imageStage.done ?? 0"
            :max="imageStage.total"
            size="sm"
          />
        </div>
        <div v-else-if="imageStage?.total == null && (status === 'pending' || status === 'running' || status === 'resuming')" class="space-y-2 px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted">
            <span>正在确认需要处理的卡图…</span>
            <span class="text-xs tabular-nums">{{ timeLabel }}</span>
          </div>
          <UProgress :get-value-label="() => '卡图导入进度'" size="sm" />
        </div>
        <TaskProgressBar v-else :stage="stage" :status="status" :time-label="timeLabel" />
      </template>
    </TaskController>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-medium">最近导入</h2>
          <UButton label="刷新结果" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" :loading="loadingReport" @click="loadReport" />
        </div>
      </template>

      <UAlert v-if="reportError" color="error" variant="soft" title="无法读取导入结果" description="请刷新后重试。" />
      <div v-else-if="latest" class="space-y-3">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <time :datetime="latest.completedAt ?? latest.startedAt">{{ reportDate }}</time>
          <UBadge :label="statuses[latest.status].label" :color="statuses[latest.status].color" variant="soft" />
        </div>
        <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <div v-for="item in stats" :key="item.label" class="rounded-lg border border-default p-3">
            <dt class="text-xs text-muted">{{ item.label }}</dt>
            <dd class="mt-1 text-xl font-semibold tabular-nums">{{ item.value }}</dd>
          </div>
        </dl>
        <p class="text-sm text-muted">本次下载 {{ formatBytes(latest.downloadedByteCount) }}</p>
      </div>
      <p v-else class="text-sm text-muted">{{ loadingReport ? '正在读取导入结果…' : '尚未执行卡图导入。' }}</p>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import type { TaskPageSnapshot, TaskStage } from '@tcg-cards/model/task';
import { getGameImageDirectory } from '../../../../shared/settings';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { useDesktopSettings } from '~/composables/useDesktopSettings';
import { useTasks } from '~/composables/useTasks';
import { orpc, startDesktopTask } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡图导入' });

/** The latest image import as recorded by the desktop service. */
type ImportReport = NonNullable<Awaited<ReturnType<typeof orpc.yugioh.getImageImportState>>['latest']>;

const taskType = 'yugioh_image_import';
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void, stages: TaskStage[] } | null>(null);
const tasks = useTasks();
const { snapshot: settings, error: settingsError, load: loadSettings } = useDesktopSettings();
const initializing = ref(true);
const latest = ref<ImportReport | null>(null);
const loadingReport = ref(false);
const reportError = ref(false);
let reportRequest = 0;

// Completed runs clear the current stage key, but retain its final counts.
const imageStage = computed(() => controller.value?.stages.find(stage => stage.stageKey === 'images'));
const hasImageDirectory = computed(() => settings.value != null && getGameImageDirectory('yugioh', settings.value.config) != null);
const blocked = computed(() => tasks.active.value.some(task => task.taskType.startsWith('yugioh_') && task.taskType !== taskType));
const operation = computed<TaskOperation>(() => ({
  key:      'image-import',
  taskType,
  label:    '下载并导入卡图',
  icon:     'i-lucide-download',
  disabled: initializing.value || Boolean(settingsError.value) || !hasImageDirectory.value || blocked.value,
  create:   () => startDesktopTask(taskType, {}),
}));

const statuses = {
  running:               { label: '进行中', color: 'neutral' },
  completed:             { label: '已完成', color: 'success' },
  completed_with_errors: { label: '部分失败', color: 'warning' },
  failed:                { label: '失败', color: 'error' },
  interrupted:           { label: '已中断', color: 'warning' },
} as const;

const reportDate = computed(() => {
  const report = latest.value;
  return report ? new Date(report.completedAt ?? report.startedAt).toLocaleString() : '';
});

const stats = computed(() => {
  const report = latest.value;
  if (!report) {
    return [];
  }

  return [
    { label: '新增', value: report.addedCount },
    { label: '更新', value: report.updatedCount },
    { label: '跳过', value: report.skippedCount },
    { label: '失败', value: report.failedCount },
    { label: '无可用图', value: report.missingCount + report.unavailableCardCount },
    { label: '已移除', value: report.softDeletedCount },
  ];
});

/** Formats downloaded data in binary units. */
function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 ** 2) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  if (bytes < 1024 ** 3) {
    return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  }
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

/** Refreshes the saved import report after the task finishes or the operator requests it. */
async function loadReport() {
  const request = ++reportRequest;
  loadingReport.value = true;
  reportError.value = false;
  try {
    const { latest: report } = await orpc.yugioh.getImageImportState();
    if (request === reportRequest) {
      latest.value = report;
    }
  } catch {
    if (request === reportRequest) {
      reportError.value = true;
    }
  } finally {
    if (request === reportRequest) {
      loadingReport.value = false;
    }
  }
}

onMounted(async () => {
  void loadReport();
  await Promise.all([loadSettings(), tasks.refresh([taskType])]);
  const snapshot = tasks.taskOfType(taskType)?.pageSnapshot;
  if (snapshot) {
    controller.value?.attach(snapshot);
  }
  initializing.value = false;
});
</script>
