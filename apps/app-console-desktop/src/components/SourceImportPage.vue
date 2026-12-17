<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-slate-200 bg-white p-4">
      <div class="flex items-center gap-6">
        <div>
          <div class="flex items-center gap-2">
            <UIcon :name="props.icon" class="size-5 text-primary" />
            <h1 class="text-xl font-semibold">{{ props.title }}</h1>
          </div>
          <p class="mt-1 text-sm text-muted">{{ props.description }}</p>
          <slot name="meta" :data-state="dataState" :loading="loading" />
        </div>
        <div class="ml-auto flex gap-2">
          <UButton label="打开设置" icon="i-lucide-settings" color="neutral" variant="soft" :to="props.settingsTo" />
          <UButton label="刷新" icon="i-lucide-refresh-cw" color="neutral" variant="ghost" :loading="loading" @click="load" />
        </div>
      </div>
    </div>

    <UAlert v-if="dataState && !dataState.dataDir" color="warning" variant="soft" icon="i-lucide-folder-search">
      <template #description>
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <span>尚未选择本地资料文件夹，请在设置页选择后重新刷新。</span>
          <div class="sm:ml-auto">
            <UButton label="打开设置" icon="i-lucide-settings" color="warning" variant="soft" :to="props.settingsTo" />
          </div>
        </div>
      </template>
    </UAlert>

    <UAlert
      v-if="loadError"
      color="error"
      variant="soft"
      icon="i-lucide-circle-alert"
      :description="loadError"
    />

    <slot name="alert" :data-state="dataState" :loading="loading" />

    <div class="grid gap-4">
      <TaskController
        v-if="props.operation"
        ref="controller"
        :title="props.taskTitle ?? props.title"
        :operations="operations"
        @completed="onCompleted"
        @failed="onFailed"
        @create-error="onCreateError"
        @snapshot="onSnapshot"
      >
        <template #params="{ disabled }">
          <slot name="params" :disabled="disabled" :data-state="dataState" />
        </template>
      </TaskController>

      <template v-if="$slots.result || taskResult">
        <slot name="result" :result="taskResult" />
        <TaskResultCard v-if="!$slots.result && taskResult" :result="taskResult" :labels="props.resultLabels" />
      </template>

      <slot name="history" />
    </div>
  </div>
</template>

<script setup lang="ts" generic="TState extends { dataDir: string | null }">
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { getDesktopTaskSnapshot } from '~/lib/orpc';

const props = defineProps<{
  title:         string;
  icon:          string;
  description:   string;
  taskTitle?:    string;
  operation?:    TaskOperation;
  resultLabels?: Record<string, string>;
  settingsTo:    string;
  loadDataState: () => Promise<TState>;
}>();

defineSlots<{
  meta(props: { dataState: TState | null, loading: boolean }): unknown;
  alert(props: { dataState: TState | null, loading: boolean }): unknown;
  params(props: { disabled: boolean, dataState: TState | null }): unknown;
  result(props: { result: Record<string, unknown> | null }): unknown;
  history(): unknown;
}>();

const emit = defineEmits<{
  'task-snapshot': [snapshot: TaskPageSnapshot];
}>();

const dataState = ref<TState | null>(null) as Ref<TState | null>;
const loading = ref(false);
const loadError = ref('');
const taskResult = ref<Record<string, unknown> | null>(null);
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void, reset(): void } | null>(null);
const operations = computed(() => props.operation ? [props.operation] : []);
const taskRunKey = computed(() => `console-desktop-source-task:${props.operation?.taskType ?? props.taskTitle ?? props.title}`);

let loadSequence = 0;
let sourceMounted = false;

/** Loads the current source directory state and ignores responses from superseded refreshes. */
async function load() {
  const sequence = ++loadSequence;
  loading.value = true;
  loadError.value = '';
  try {
    const state = await props.loadDataState();
    if (sequence === loadSequence) {
      dataState.value = state;
    }
  } catch (error) {
    if (sequence === loadSequence) {
      dataState.value = null;
      loadError.value = error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (sequence === loadSequence) {
      loading.value = false;
    }
  }
}

/** Publishes the completed task result and refreshes the source state it changed. */
function onCompleted(snap: TaskPageSnapshot) {
  taskResult.value = (snap.result as Record<string, unknown> | undefined) ?? null;
  void load();
}

/** Clears any earlier result so a failed run never presents it as the current outcome. */
function onFailed() {
  taskResult.value = null;
}

/** Clears any earlier result when launching a new task fails before a run exists. */
function onCreateError() {
  taskResult.value = null;
}

/** Persists the active run for this source and drops stale results when a new run attaches. */
function onSnapshot(snapshot: TaskPageSnapshot) {
  if (snapshot.pageTask.kind !== 'attached') return;
  if (props.operation?.taskType && snapshot.pageTask.taskType !== props.operation.taskType) return;
  if (snapshot.pageTask.status !== 'completed') {
    taskResult.value = null;
  }
  window.localStorage.setItem(taskRunKey.value, snapshot.pageTask.taskRunId);
  emit('task-snapshot', snapshot);
}

/** Reattaches the last run recorded for this source when the page reopens mid-task or after completion. */
async function restoreTask() {
  const taskRunId = window.localStorage.getItem(taskRunKey.value);
  if (!taskRunId) return;
  try {
    const snapshot = await getDesktopTaskSnapshot(taskRunId);
    if (snapshot?.pageTask.kind !== 'attached') return;
    if (props.operation?.taskType && snapshot.pageTask.taskType !== props.operation.taskType) return;
    controller.value?.attach(snapshot);
    onSnapshot(snapshot);
    if (snapshot.pageTask.status === 'completed') {
      onCompleted(snapshot);
    }
  } catch {
    window.localStorage.removeItem(taskRunKey.value);
  }
}

/** Resets all source-scoped state when the prop-driven source identity changes in place. */
function resetSource() {
  loadSequence++;
  controller.value?.reset();
  dataState.value = null;
  loadError.value = '';
  loading.value = false;
  taskResult.value = null;
}

watch(
  () => [props.operation?.taskType, props.taskTitle],
  () => {
    if (!sourceMounted) return;
    resetSource();
    void load();
    void restoreTask();
  },
);

onMounted(() => {
  sourceMounted = true;
  void load();
  void restoreTask();
});
</script>
