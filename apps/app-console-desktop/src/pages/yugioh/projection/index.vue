<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-box" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">游戏王卡牌数据投影</h1>
        <UButton class="ml-auto" label="数据目录" icon="i-lucide-folder" to="/settings/games/yugioh" color="neutral" variant="ghost" />
      </div>
      <p class="mt-1 text-sm text-muted">从本地资料建立卡牌，并补充匹配到的卡名和卡文。</p>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <TaskController
      ref="controller"
      title="整理卡牌资料"
      :operations="[operation]"
      @snapshot="showResult"
      @create-error="showError"
    >
      <template #progress="{ stage, status, timeLabel }">
        <TaskProgressBar v-if="!stage?.segments?.length && status === 'completed'" :stage="stage" :status="status" :time-label="timeLabel" />
        <div v-else class="space-y-3 px-4 py-3">
          <div v-for="step in projectionSteps(stage?.segments)" :key="step.name" class="space-y-1.5">
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span>{{ step.name }}</span>
              <span class="text-xs text-muted tabular-nums">
                {{ step.total === undefined ? '未开始' : step.total === 0 ? '无需处理' : `${step.done} / ${step.total}` }}
              </span>
            </div>
            <UProgress :aria-label="step.name" :model-value="step.done ?? 0" :max="Math.max(step.total ?? 0, 1)" size="sm" />
          </div>
        </div>
      </template>
    </TaskController>

    <UAlert
      v-if="result?.cards === 0"
      color="warning"
      variant="soft"
      title="本地还没有卡牌"
      description="请检查游戏王数据目录，再运行整理。"
    />
    <TaskResultCard title="整理结果" :result="result" :labels="labels" />
  </div>
</template>

<script setup lang="ts">
import type { TaskPageSnapshot } from '@tcg-cards/model/task';

import { yugiohProjectionPhases, type YugiohProjectionProgress } from '../../../../shared/yugioh-projection-progress';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { useTasks } from '~/composables/useTasks';
import { startDesktopTask } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡牌数据投影' });

const taskType = 'yugioh_project';
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void } | null>(null);
const tasks = useTasks();
const result = ref<Record<string, unknown> | null>(null);
const error = ref('');
const labels = {
  cards:     '本地卡牌',
  added:     '新增卡牌',
  updated:   '更新卡牌',
  written:   '已写入的译文',
  unchanged: '无需更新的译文',
  unmatched: '尚未匹配卡牌的官方资料',
  conflicts: '待核对的卡牌关联',
};

/** Preserves the display order and includes steps whose work has not started. */
function projectionSteps(segments?: YugiohProjectionProgress['segments']) {
  return Object.values(yugiohProjectionPhases).map(name => {
    const segment = segments?.find(segment => segment.name === name);
    return { name, done: segment?.done, total: segment?.total };
  });
}

const operation = computed<TaskOperation>(() => ({
  key:      'project',
  taskType,
  label:    '整理卡牌资料',
  icon:     'i-lucide-play',
  disabled: tasks.active.value.some(task => task.taskType.startsWith('yugioh_') && task.taskType !== taskType),
  async create() {
    error.value = '';
    return await startDesktopTask(taskType, {});
  },
}));

/** Displays the saved report when a task completes or the page is reopened. */
function showResult(snapshot: TaskPageSnapshot) {
  if (snapshot.pageTask.kind === 'attached' && snapshot.pageTask.taskType === taskType && snapshot.pageTask.status === 'completed') {
    result.value = snapshot.result ?? null;
  } else {
    result.value = null;
  }
}

/** Shows the message returned when the task cannot start. */
function showError(_operation: string, message: string) {
  error.value = message;
}

onMounted(async () => {
  await tasks.refresh([taskType]);
  const snapshot = tasks.taskOfType(taskType)?.pageSnapshot;
  if (snapshot) {
    controller.value?.attach(snapshot);
  }
});
</script>
