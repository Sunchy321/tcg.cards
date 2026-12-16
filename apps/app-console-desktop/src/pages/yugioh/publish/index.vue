<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <UCard>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-upload" class="size-5 text-primary" />
          <h1 class="text-xl font-semibold">游戏王发布</h1>
        </div>
        <PublishTargetPicker
          game-label="游戏王"
          :targets="targets"
          :selected="selected"
          :disabled="targetLocked"
          @select="select"
          @reload="reloadTargets"
        />
      </div>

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

    <TaskController
      ref="controller"
      title="游戏王发布"
      :operations="operations"
      @snapshot="onSnapshot"
    >
      <template #params="{ disabled }">
        <div class="flex items-center gap-6">
          <UFormField label="发布类型" orientation="horizontal">
            <USelect
              v-model="publishType"
              :items="publishTypes"
              :disabled="disabled"
              option-attribute="label"
              class="w-64"
            />
          </UFormField>
          <UCheckbox v-if="publishType === 'announcement'" v-model="dryRun" label="仅预览，不执行修改" :disabled="disabled" />
        </div>
      </template>
    </TaskController>

    <UAlert v-if="publishError" color="error" title="操作失败" :description="publishError" />
    <TaskResultCard v-if="taskResult" title="发布报告" :result="taskResult" :labels="RESULT_LABELS" />
  </div>
</template>

<script setup lang="ts">
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import PublishTargetPicker from '~/components/PublishTargetPicker.vue';
import { usePublishTargetSelection } from '~/composables/usePublishTargetSelection';
import { getDesktopTaskSnapshot, startDesktopTask } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '游戏王发布' });

const { targets, selected, select, reload: reloadTargets, error: targetError } = usePublishTargetSelection('yugioh');
const hasPublishTarget = computed(() => selected.value?.configured === true);
const targetLocked = ref(false);
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void }>();
const publishError = ref('');
const taskResult = ref<Record<string, unknown> | null>(null);
const dryRun = ref(false);
const publishType = ref('announcement');
const publishTypes = [
  { label: '卡牌数据', value: 'data', task: 'yugioh_publish' },
  { label: '信息表', value: 'info', task: 'yugioh_info_publish' },
  { label: '公告发布', value: 'announcement', task: 'yugioh_announcement_publish' },
];
const storageKey = 'console-desktop-yugioh-publish-task';
const RESULT_LABELS: Record<string, string> = {
  formatCount:       '赛制',
  announcementCount: '公告',
  itemCount:         '公告条目',
  dryRun:            '仅预览',
  target:            '发布目标',
  totalRowCount:     '卡牌总数',
  insertedRowCount:  '新增',
  updatedRowCount:   '更新',
  unchangedRowCount: '未变化',
};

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
    taskResult.value = null;
    publishError.value = '';
    targetLocked.value = true;
    const params = { game: 'yugioh', targetId: target.id };
    try {
      const type = publishTypes.find(item => item.value === publishType.value);
      if (!type) {
        throw new Error('请选择发布类型');
      }
      return await startDesktopTask(type.task, type.value === 'announcement' ? { ...params, dryRun: dryRun.value } : params);
    } finally {
      targetLocked.value = false;
    }
  },
}]);

/** Tracks the confirmed destination and shows only labeled publication results. */
function onSnapshot(snapshot: TaskPageSnapshot) {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached') {
    return;
  }
  targetLocked.value = !['completed', 'failed', 'canceled', 'abandoned'].includes(task.status);
  publishType.value = publishTypes.find(item => item.task === task.taskType)?.value ?? publishType.value;
  dryRun.value = task.dryRun ?? false;
  const target = targets.value.find(item => item.name === task.taskScopeSnapshot?.target);
  if (target && target.id !== selected.value?.id) {
    void select(target.id);
  }
  publishError.value = task.status === 'failed' ? task.errorMessage ?? '发布失败，请重试。' : '';
  taskResult.value = task.status === 'completed' && snapshot.result
    ? Object.fromEntries(Object.entries(snapshot.result)
      .filter(([key]) => Object.hasOwn(RESULT_LABELS, key))
      .map(([key, value]) => [key, key === 'dryRun' ? (value ? '是' : '否') : value]))
    : null;
  window.localStorage.setItem(storageKey, task.taskRunId);
}

onMounted(async () => {
  const id = window.localStorage.getItem(storageKey);
  if (!id) {
    return;
  }
  await reloadTargets();
  const snapshot = await getDesktopTaskSnapshot(id).catch(() => null);
  const task = snapshot?.pageTask;
  if (snapshot && task?.kind === 'attached' && publishTypes.some(item => item.task === task.taskType)) {
    controller.value?.attach(snapshot);
  }
});
</script>
