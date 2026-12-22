<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-boxes" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">宝可梦卡牌数据投影</h1>
        <UButton
          class="ml-auto"
          label="数据目录"
          icon="i-lucide-folder"
          to="/settings/games/pokemon"
          color="neutral"
          variant="ghost"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        从已导入的来源资料生成卡牌身份、卡牌资料、印刷版本、系列、物种和各语言文本。预览只显示结果，不会修改本地数据。
      </p>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <TaskController
      ref="controller"
      title="生成卡牌资料"
      :operations="operations"
      @snapshot="onSnapshot"
      @create-error="onCreateError"
    >
      <template #params="{ disabled }">
        <p class="text-sm text-muted">
          “仅预览”会计算并展示本次变化，但不会写入本地数据；“正式执行”会一次性更新卡牌、印刷版本、系列、物种和语言文本，失败时保留上一版结果。
        </p>
        <span v-if="disabled" class="sr-only">任务执行中，暂时不能发起新的投影。</span>
      </template>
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

    <UCard v-if="selectedTask">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ selectedTask.dryRun ? '预览结果' : '投影结果' }}</span>
          <UBadge
            :label="modeLabel(selectedTask.dryRun)"
            :color="modeColor(selectedTask.dryRun)"
            variant="soft"
          />
          <UBadge
            :label="statusLabel(selectedTask.status)"
            :color="statusColor(selectedTask.status)"
            variant="soft"
          />
          <span class="text-xs text-muted">{{ formatImportTime(selectedTask.finishedAt, '时间未知') }}</span>
          <span class="ml-auto text-xs text-muted tabular-nums">总耗时 {{ formatDuration(selectedTask.totalMs) }}</span>
        </div>
      </template>
      <div class="space-y-3">
        <p v-if="selectedTask.dryRun && selectedTask.status === 'completed'" class="text-xs text-muted">
          以下为预计变化，尚未写入本地数据。
        </p>
        <UAlert
          v-if="selectedTask.status === 'failed'"
          color="error"
          variant="soft"
          icon="i-lucide-circle-alert"
          :description="selectedTask.error ?? '投影失败，请检查来源资料后重试。'"
        />
        <PokemonProjectionReport v-if="selectedTask.result" :result="selectedTask.result" />
      </div>
    </UCard>

    <PokemonProjectionHistory
      :tasks="historyTasks"
      :loading="historyLoading"
      :error="historyError"
      :selected-task-run-id="selectedTaskRunId"
      @refresh="refreshHistory()"
      @select="selectHistoryTask"
    />
  </div>
</template>

<script setup lang="ts">
import type { PokemonProjectionHistoryTask } from '@tcg-cards/model/pokemon/projection';
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import { pokemonProjectionPhases, type PokemonProjectionProgress } from '../../../../shared/pokemon-projection-progress';
import PokemonProjectionHistory from '~/components/pokemon/PokemonProjectionHistory.vue';
import PokemonProjectionReport from '~/components/pokemon/PokemonProjectionReport.vue';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { useTasks } from '~/composables/useTasks';
import { orpc, startDesktopTask } from '~/lib/orpc';
import { formatDuration, formatImportTime } from '~/utils/cardcorpus-import';
import {
  pokemonProjectionModeColor as modeColor,
  pokemonProjectionModeLabel as modeLabel,
  pokemonProjectionStatusColor as statusColor,
  pokemonProjectionStatusLabel as statusLabel,
} from '~/utils/pokemon-projection';

definePageMeta({ layout: 'admin', title: '宝可梦卡牌数据投影' });

const taskType = 'pokemon_projection';
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void } | null>(null);
const tasks = useTasks();

const historyTasks = ref<PokemonProjectionHistoryTask[]>([]);
const historyLoading = ref(false);
const historyError = ref('');
const selectedTaskRunId = ref<string | null>(null);
const error = ref('');
let historySequence = 0;
let lastSnapshotKey = '';

const selectedTask = computed(() => (
  historyTasks.value.find(task => task.taskRunId === selectedTaskRunId.value) ?? null
));

/** Preserves the display order and includes steps whose work has not started. */
function projectionSteps(segments?: PokemonProjectionProgress['segments']) {
  return Object.values(pokemonProjectionPhases).map(name => {
    const segment = segments?.find(segment => segment.name === name);
    return { name, done: segment?.done, total: segment?.total };
  });
}

/** Loads persisted projection history, ignoring superseded responses. */
async function refreshHistory(selectTaskRunId?: string | null): Promise<void> {
  const sequence = ++historySequence;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const tasks = await orpc.pokemon.listProjectionHistory() as PokemonProjectionHistoryTask[];
    if (sequence === historySequence) {
      historyTasks.value = tasks;
      if (selectTaskRunId && tasks.some(task => task.taskRunId === selectTaskRunId)) {
        selectedTaskRunId.value = selectTaskRunId;
      }
    }
  } catch {
    if (sequence === historySequence) {
      historyError.value = '无法读取投影记录，请检查本地数据库连接后重试。';
    }
  } finally {
    if (sequence === historySequence) {
      historyLoading.value = false;
    }
  }
}

/** Shows one history task's saved result. */
function selectHistoryTask(taskRunId: string): void {
  selectedTaskRunId.value = taskRunId;
}

const terminalTaskStatuses = new Set(['completed', 'failed', 'canceled', 'abandoned']);

/** Refreshes history and focuses the finished run when a projection task reaches a terminal state. */
function onSnapshot(snapshot: TaskPageSnapshot): void {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached' || task.taskType !== taskType) return;
  const key = `${task.taskRunId}:${task.status}:${task.runRevision}`;
  if (key === lastSnapshotKey) return;
  lastSnapshotKey = key;
  if (terminalTaskStatuses.has(task.status)) {
    void refreshHistory(task.taskRunId);
  }
}

/** Displays the create-task error returned before a run exists. */
function onCreateError(_operation: string, message: string): void {
  error.value = message;
}

const operations = computed<TaskOperation[]>(() => [
  {
    key:    'preview',
    taskType,
    label:  '仅预览',
    icon:   'i-lucide-eye',
    create: async () => {
      error.value = '';
      return await startDesktopTask(taskType, { dryRun: true });
    },
  },
  {
    key:    'execute',
    taskType,
    label:  '正式执行',
    icon:   'i-lucide-play',
    create: async () => {
      error.value = '';
      return await startDesktopTask(taskType, { dryRun: false });
    },
  },
]);

onMounted(async () => {
  await refreshHistory();
  await tasks.refresh([taskType]);
  const latest = tasks.taskOfType(taskType);
  if (latest?.pageSnapshot) {
    controller.value?.attach(latest.pageSnapshot);
    onSnapshot(latest.pageSnapshot);
  }
  if (!selectedTaskRunId.value && historyTasks.value.length > 0) {
    selectedTaskRunId.value = historyTasks.value[0]!.taskRunId;
  }
});
</script>
