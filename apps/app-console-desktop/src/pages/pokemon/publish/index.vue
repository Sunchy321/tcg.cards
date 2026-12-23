<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <UCard>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-upload" class="size-5 text-primary" />
          <h1 class="text-xl font-semibold">宝可梦发布</h1>
        </div>
        <PublishTargetPicker
          game-label="宝可梦"
          :targets="targets"
          :selected="selected"
          :disabled="targetLocked"
          @select="select"
          @reload="reloadTargets"
        />
      </div>
      <p class="mt-2 text-sm text-muted">
        把本地整理好的宝可梦卡牌资料发布到所选目标，供网站详情与搜索使用。发布内容仅包含卡牌资料，不包含本地图片文件与整理状态。
      </p>

      <UAlert
        v-if="!hasPublishTarget && targetError.length === 0"
        color="warning"
        variant="soft"
        icon="i-lucide-triangle-alert"
        title="未配置发布目标"
        description="请在 设置 → 发布配置 中添加一个发布目标。"
        class="mt-2"
      />
      <UAlert
        v-if="targetError.length > 0"
        color="error"
        variant="soft"
        icon="i-lucide-circle-alert"
        title="加载发布目标失败"
        :description="targetError"
        class="mt-2"
      />
    </UCard>

    <UAlert
      v-if="incomplete"
      color="warning"
      variant="soft"
      icon="i-lucide-clock-arrow-up"
      title="检测到未完成的发布"
      :description="`上次发布还有 ${incomplete.pendingRowCount ?? 0} 条记录待处理，再次点击发布会从上次中断处继续。`"
    />

    <UCard>
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-folder-tree" class="size-4 text-muted" />
          <span class="font-medium">数据分组</span>
        </div>
      </template>
      <UTabs v-model="activeGroup" :items="groupTabs" :content="false" variant="link" />
      <p class="pt-3 text-sm text-muted">{{ activeGroupDefinition.description }}</p>
    </UCard>

    <TaskController
      :key="activeGroup"
      ref="controller"
      :title="`${activeGroupDefinition.label}发布`"
      :operations="operations"
      @snapshot="onSnapshot"
      @create-error="onCreateError"
    >
      <template #params="{ disabled }">
        <p class="text-sm text-muted">
          发布前会核对所选目标是否与上次记录一致；写入过程中断时可以重试，继续发布尚未完成的记录。
        </p>
        <span v-if="disabled" class="sr-only">任务执行中，暂时不能发起新的发布。</span>
      </template>
    </TaskController>

    <UAlert v-if="publishError" color="error" title="操作失败" :description="publishError" />

    <UCard v-if="taskResult">
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">发布结果</span>
          <UBadge
            :label="pokemonPublishStatusLabel(taskResult.status)"
            :color="pokemonPublishStatusColor(taskResult.status)"
            variant="soft"
          />
          <span v-if="taskResult.completedAt" class="text-xs text-muted">
            {{ formatImportTime(taskResult.completedAt, '时间未知') }}
          </span>
        </div>
      </template>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-lg border border-default p-3">
          <div class="text-xs text-muted">发布目标</div>
          <div class="mt-1 text-sm">{{ taskResult.target }}</div>
        </div>
        <div class="rounded-lg border border-default p-3">
          <div class="text-xs text-muted">数据总数</div>
          <div class="mt-1 text-sm tabular-nums">{{ taskResult.totalRowCount }}</div>
        </div>
        <div class="rounded-lg border border-default p-3">
          <div class="text-xs text-muted">本次更新</div>
          <div class="mt-1 text-sm tabular-nums">{{ taskResult.changedRowCount }}</div>
        </div>
        <div class="rounded-lg border border-default p-3">
          <div class="text-xs text-muted">新增 / 更新 / 未变化</div>
          <div class="mt-1 text-sm tabular-nums">
            {{ taskResult.insertedRowCount }} / {{ taskResult.updatedRowCount }} / {{ taskResult.unchangedRowCount }}
          </div>
        </div>
      </div>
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
            @click="refreshHistory"
          />
        </div>
      </template>
      <UAlert v-if="historyError" color="error" variant="soft" :description="historyError" />
      <p v-else-if="batches.length === 0" class="text-sm text-muted">
        暂无发布记录。选择发布目标并发起发布后，这里会显示每次发布的进度结果与历史。
      </p>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="border-b border-default text-left text-xs text-muted">
              <th class="px-3 py-2 font-normal">时间</th>
              <th class="px-3 py-2 font-normal">状态</th>
              <th class="px-3 py-2 font-normal">发布目标</th>
              <th class="px-3 py-2 font-normal">数据总数</th>
              <th class="px-3 py-2 font-normal">本次更新</th>
              <th class="px-3 py-2 font-normal">新增 / 更新 / 未变化</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="batch in batches" :key="batch.batchId" class="border-b border-default">
              <td class="px-3 py-2 text-xs text-muted">
                {{ formatImportTime(batch.completedAt ?? batch.createdAt, '时间未知') }}
              </td>
              <td class="px-3 py-2">
                <UBadge
                  :label="pokemonPublishStatusLabel(batch.status)"
                  :color="pokemonPublishStatusColor(batch.status)"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="px-3 py-2">{{ batch.target }}</td>
              <td class="px-3 py-2 tabular-nums">{{ batch.totalRowCount }}</td>
              <td class="px-3 py-2 tabular-nums">{{ batch.changedRowCount }}</td>
              <td class="px-3 py-2 tabular-nums">
                {{ batch.insertedRowCount }} / {{ batch.updatedRowCount }} / {{ batch.unchangedRowCount }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import type { PokemonPublishReport } from '@tcg-cards/model/pokemon/publish';

import PublishTargetPicker from '~/components/PublishTargetPicker.vue';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { usePublishTargetSelection } from '~/composables/usePublishTargetSelection';
import { getDesktopTaskSnapshot, orpc, startDesktopTask } from '~/lib/orpc';
import { formatImportTime } from '~/utils/cardcorpus-import';
import {
  pokemonPublishGroups,
  pokemonPublishStatusColor,
  pokemonPublishStatusLabel,
} from '~/utils/pokemon-publish';

definePageMeta({ layout: 'admin', title: '宝可梦发布' });

const { targets, selected, select, reload: reloadTargets, error: targetError } = usePublishTargetSelection('pokemon');
const hasPublishTarget = computed(() => selected.value?.configured === true);
const targetLocked = ref(false);

const activeGroup = ref(pokemonPublishGroups[0]!.key);
const groupTabs = pokemonPublishGroups.map(group => ({
  label: group.label,
  icon:  group.icon,
  value: group.key,
}));
const activeGroupDefinition = computed(() => (
  pokemonPublishGroups.find(group => group.key === activeGroup.value) ?? pokemonPublishGroups[0]!
));

const controller = ref<{ attach(snapshot: TaskPageSnapshot): void }>();
const publishError = ref('');
const taskResult = ref<PokemonPublishReport | null>(null);
const batches = ref<PokemonPublishReport[]>([]);
const incomplete = ref<PokemonPublishReport | null>(null);
const historyLoading = ref(false);
const historyError = ref('');
const storageKey = 'console-desktop-pokemon-publish-task';

let historySequence = 0;
let lastTerminalKey = '';
const terminalStatuses = new Set(['completed', 'failed', 'canceled', 'abandoned']);

/** Loads recent publish batches and any unfinished work for the selected target. */
async function refreshHistory(): Promise<void> {
  const target = selected.value;
  if (!target) {
    batches.value = [];
    incomplete.value = null;
    return;
  }
  const sequence = ++historySequence;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const state = await orpc.pokemon.getPublishState({ target: target.name });
    if (sequence !== historySequence) {
      return;
    }
    batches.value = state.batches;
    incomplete.value = state.incomplete;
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

/** Applies one task snapshot to page state and refreshes history after terminal updates. */
function onSnapshot(snapshot: TaskPageSnapshot): void {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached') {
    return;
  }
  const terminal = terminalStatuses.has(task.status);
  targetLocked.value = !terminal;
  publishError.value = task.status === 'failed' ? task.errorMessage ?? '发布失败，请重试。' : '';
  if (task.status === 'completed' && snapshot.result) {
    taskResult.value = snapshot.result as unknown as PokemonPublishReport;
  }
  const target = targets.value.find(item => item.name === task.taskScopeSnapshot?.target);
  if (target && target.id !== selected.value?.id) {
    void select(target.id);
  }
  window.localStorage.setItem(storageKey, task.taskRunId);
  if (terminal) {
    const key = `${task.taskRunId}:${task.status}:${task.runRevision}`;
    if (key !== lastTerminalKey) {
      lastTerminalKey = key;
      void refreshHistory();
    }
  }
}

/** Displays the create-task error returned before a run exists. */
function onCreateError(_operation: string, message: string): void {
  targetLocked.value = false;
  publishError.value = message;
}

const operations = computed<TaskOperation[]>(() => [{
  key:      'publish',
  label:    '发布',
  icon:     'i-lucide-upload',
  disabled: !hasPublishTarget.value,
  create:   async () => {
    const target = selected.value;
    if (!target?.configured) {
      throw new Error('未配置发布目标');
    }
    publishError.value = '';
    taskResult.value = null;
    targetLocked.value = true;
    try {
      const snapshot = await startDesktopTask(activeGroupDefinition.value.taskType, { targetId: target.id });
      if (!snapshot) {
        targetLocked.value = false;
      }
      return snapshot;
    } catch (error) {
      targetLocked.value = false;
      throw error;
    }
  },
}]);

watch(() => selected.value?.name, () => {
  void refreshHistory();
});

onMounted(async () => {
  await refreshHistory();
  const id = window.localStorage.getItem(storageKey);
  if (!id) {
    return;
  }
  const snapshot = await getDesktopTaskSnapshot(id).catch(() => null);
  const task = snapshot?.pageTask;
  if (snapshot && task?.kind === 'attached' && task.taskType === activeGroupDefinition.value.taskType) {
    controller.value?.attach(snapshot);
  }
});
</script>
