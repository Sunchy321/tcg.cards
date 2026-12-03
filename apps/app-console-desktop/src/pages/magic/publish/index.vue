<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <UCard>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-upload" class="size-5 text-primary" />
          <h1 class="text-xl font-semibold">万智牌发布</h1>
        </div>
        <PublishTargetPicker
          game-label="万智牌"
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
      title="万智牌发布"
      :operations="operations"
      @completed="onCompleted"
      @failed="onFailed"
      @create-error="onCreateError"
      @status-change="onStatusChange"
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
          <UCheckbox v-model="dryRun" label="仅预览，不执行修改" :disabled="disabled" />
          <UCheckbox v-if="publishType === 'data'" v-model="force" label="忽略远端版本检查" :disabled="disabled" />
        </div>
      </template>
    </TaskController>

    <UAlert v-if="publishError" color="error" title="操作失败" :description="publishError" />
    <TaskResultCard v-if="taskResult" :title="isPurgeResult ? '清理报告' : '发布报告'" :result="displayResult" :labels="RESULT_LABELS" />

    <UModal
      v-model:open="purgeOpen"
      title="确认清理"
      description="将永久清理本地已标记删除的万智牌数据。勾选“仅预览”时只统计记录，不会执行清理。此操作不可撤销。"
      @update:open="onPurgeOpenChange"
    >
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="cancelPurge" />
          <UButton label="确认清理" color="error" @click="executePurge" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type { TaskPageSnapshot, TaskRunStatus } from '@tcg-cards/model/task';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import PublishTargetPicker from '~/components/PublishTargetPicker.vue';
import { usePublishTargetSelection } from '~/composables/usePublishTargetSelection';
import { getDesktopTaskSnapshot, startDesktopTask } from '~/lib/orpc';

definePageMeta({
  layout: 'admin',
  title:  '万智牌发布',
});

const { targets, selected, select, reload: reloadTargets, error: targetError } = usePublishTargetSelection('magic');
const dryRun = ref(false);
const force = ref(false);
const taskResult = ref<Record<string, unknown> | null>(null);
const targetLocked = ref(false);
const publishError = ref('');

/** Product labels for publish and cleanup reports. */
const RESULT_LABELS: Record<string, string> = {
  formatCount:                 '赛制',
  setCount:                    '系列',
  localizationCount:           '系列译名',
  boosterCount:                '补充包类型',
  sheetCount:                  '卡池',
  sheetCardCount:              '卡池中的卡牌',
  packCount:                   '配包组合',
  packContentCount:            '配包内容',
  totalRowCount:               '数据总数',
  changedRowCount:             '本次发布数量',
  dryRun:                      '仅预览',
  target:                      '发布目标',
  force:                       '忽略版本检查',
  announcementCount:           '公告',
  itemCount:                   '公告条目',
  documents:                   '文章',
  translations:                '译文',
  revisions:                   '保存版本',
  nodes:                       '文档条目',
  releases:                    '正式版本',
  deletedRowCount:             '清理行数',
  cards:                       '卡牌',
  cardLocalizations:           '卡牌译文',
  cardParts:                   '卡牌分面',
  cardPartLocalizations:       '分面译文',
  prints:                      '印刷版本',
  printParts:                  '印刷分面',
  searchCards:                 '搜索卡牌资料',
  searchCardParts:             '搜索分面资料',
  searchCardPartLocalizations: '搜索分面译文',
  searchCosts:                 '法术力费用资料',
  scryfallCards:               'Scryfall 卡牌资料',
  scryfallSets:                'Scryfall 系列资料',
  scryfallRulings:             'Scryfall 裁定',
  mtgchScryfallCards:          'MTGCH 卡牌关联',
  mtgchZhsCards:               'MTGCH 卡牌译文',
  mtgchZhsOracles:             'MTGCH 卡牌说明',
  mtgchZhsFlavors:             'MTGCH 风味文字',
  mtgchZhsRulings:             'MTGCH 裁定译文',
  mtgchZhsSets:                'MTGCH 系列译名',
  mtgchZhsTypes:               'MTGCH 牌张类别',
  mtgjsonSets:                 'MTGJSON 系列资料',
  nameRubies:                  '卡名注音',
  localizationAuthorities:     '卡牌本地化资料',
};
const displayResult = computed(() => {
  const result = taskResult.value;
  if (!result) return null;
  return Object.fromEntries(Object.entries(result)
    .filter(([key]) => key in RESULT_LABELS || key === 'counts')
    .map(([key, value]) => [key, key === 'dryRun' || key === 'force' ? (value ? '是' : '否') : value]));
});
const isPurgeResult = computed(() => taskResult.value?.resultKind === 'purge');

const controller = ref<{ attach(snapshot: TaskPageSnapshot): void, currentTaskRunId: string | null }>();

const hasPublishTarget = computed(() => selected.value?.configured === true);

const publishTypes = [
  { label: '赛制、系列与补充包', value: 'reference' },
  { label: '卡牌数据', value: 'data' },
  { label: '公告发布', value: 'announcement' },
  { label: '静态文档发布', value: 'document' },
];
const PUBLISH_PAGE_STATE_KEY = 'console-desktop-magic-publish-page';
const PUBLISH_TYPE_VALUES = ['data', 'reference', 'announcement', 'document'];
const publishType = ref('data');
let persistedTaskRunId: string | null = null;
const route = useRoute();
const purgeOpen = ref(false);
let resolvePurgeCreate: ((value: TaskPageSnapshot | null) => void) | null = null;
let rejectPurgeCreate: ((reason: Error) => void) | null = null;

/** Restores the selected publication category and the task shown on this page. */
function restorePublishType() {
  if (route.query.type === 'document') {
    publishType.value = 'document';
    return;
  }
  try {
    const saved = window.localStorage.getItem(PUBLISH_PAGE_STATE_KEY);
    if (!saved) return;
    const state = JSON.parse(saved) as { publishType?: string, dryRun?: boolean, force?: boolean, taskRunId?: string };
    if (state.publishType && PUBLISH_TYPE_VALUES.includes(state.publishType)) publishType.value = state.publishType;
    if (typeof state.dryRun === 'boolean') dryRun.value = state.dryRun;
    if (typeof state.force === 'boolean') force.value = state.force;
    persistedTaskRunId = typeof state.taskRunId === 'string' ? state.taskRunId : null;
  } catch {
    window.localStorage.removeItem(PUBLISH_PAGE_STATE_KEY);
  }
}

function persistPublishPageState() {
  try {
    window.localStorage.setItem(PUBLISH_PAGE_STATE_KEY, JSON.stringify({
      publishType: publishType.value,
      dryRun:      dryRun.value,
      force:       force.value,
      taskRunId:   persistedTaskRunId,
    }));
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
}

watch([publishType, dryRun, force], persistPublishPageState);

const operations: TaskOperation[] = [
  {
    key:    'publish',
    label:  '发布',
    icon:   'i-lucide-upload',
    create: async () => {
      taskResult.value = null;
      publishError.value = '';
      const target = selected.value;
      if (!target || !target.configured) throw new Error('未配置发布目标');
      targetLocked.value = true;
      if (publishType.value === 'announcement') {
        return startDesktopTask('magic_announcement_publish', {
          game:     'magic',
          targetId: target.id,
          dryRun:   dryRun.value,
        });
      }
      if (publishType.value === 'document') {
        return startDesktopTask('magic_document_publish', {
          game:     'magic',
          targetId: target.id,
          dryRun:   dryRun.value,
        });
      }
      if (publishType.value === 'reference') {
        return startDesktopTask('magic_reference_publish', {
          game:     'magic',
          targetId: target.id,
          dryRun:   dryRun.value,
        });
      }
      return startDesktopTask('magic_publish', {
        game:     'magic',
        targetId: target.id,
        dryRun:   dryRun.value,
        force:    force.value,
      });
    },
  },
  {
    key:    'purge',
    label:  '清理已删除行',
    icon:   'i-lucide-trash-2',
    color:  'error',
    create: async () => {
      taskResult.value = null;
      publishError.value = '';
      return new Promise<TaskPageSnapshot | null>((resolve, reject) => {
        resolvePurgeCreate = resolve;
        rejectPurgeCreate = reject;
        purgeOpen.value = true;
      });
    },
  },
];

/** Starts the confirmed Magic soft-delete cleanup task. */
async function executePurge() {
  purgeOpen.value = false;
  const resolve = resolvePurgeCreate;
  const reject = rejectPurgeCreate;
  resolvePurgeCreate = null;
  rejectPurgeCreate = null;
  if (!resolve) return;

  try {
    resolve(await startDesktopTask('magic_purge', { dryRun: dryRun.value }));
  } catch (error) {
    reject?.(error instanceof Error ? error : new Error(String(error)));
  }
}

/** Closes the cleanup confirmation without creating a task. */
function cancelPurge() {
  purgeOpen.value = false;
  resolvePurgeCreate?.(null);
  resolvePurgeCreate = null;
  rejectPurgeCreate = null;
}

/** Treats closing the confirmation dialog as a canceled cleanup. */
function onPurgeOpenChange(open: boolean) {
  if (open) {
    purgeOpen.value = true;
    return;
  }
  cancelPurge();
}

/** Shows the completed publication report and allows another destination selection. */
function onCompleted(snap: TaskPageSnapshot) {
  taskResult.value = (snap.result as Record<string, unknown> | undefined) ?? null;
  publishError.value = '';
  targetLocked.value = false;
}
/** Shows task failures without discarding the task's retry controls. */
function onFailed(_taskRunId: string, _code: string | null, message: string | null) {
  publishError.value = message ?? '发布失败，请重试。';
  targetLocked.value = false;
}
/** Shows failures that occurred before a publication task was created. */
function onCreateError(_key: string, message: string) {
  publishError.value = message;
  targetLocked.value = false;
}
/** Keeps the visible destination fixed while a task can still write or resume. */
function onStatusChange(status: TaskRunStatus) {
  targetLocked.value = !['completed', 'failed', 'canceled', 'abandoned'].includes(status);
}

/** Restores a saved publication or cleanup task on this page. */
function onSnapshot(snapshot: TaskPageSnapshot) {
  if (snapshot.pageTask.kind !== 'attached') return;
  if (snapshot.pageTask.taskType === 'magic_purge') {
    persistedTaskRunId = snapshot.pageTask.taskRunId;
    persistPublishPageState();
    onStatusChange(snapshot.pageTask.status);
    if (targetLocked.value) {
      publishError.value = '';
      taskResult.value = null;
    }
    return;
  }
  const typeByTask: Record<string, string> = {
    magic_publish:              'data',
    magic_reference_publish:    'reference',
    magic_announcement_publish: 'announcement',
    magic_document_publish:     'document',
  };
  const restoredType = typeByTask[snapshot.pageTask.taskType];
  if (!restoredType) return;
  persistedTaskRunId = snapshot.pageTask.taskRunId;
  publishType.value = restoredType;
  const restoredName = snapshot.pageTask.taskScopeSnapshot?.target;
  if (typeof restoredName === 'string') {
    const restoredTarget = targets.value.find(target => target.name === restoredName);
    if (restoredTarget) void select(restoredTarget.id);
  }
  persistPublishPageState();
  onStatusChange(snapshot.pageTask.status);
  if (targetLocked.value) {
    publishError.value = '';
    taskResult.value = null;
  }
}

onMounted(async () => {
  restorePublishType();
  await reloadTargets();
  if (persistedTaskRunId) {
    try {
      const snapshot = await getDesktopTaskSnapshot(persistedTaskRunId);
      if (snapshot?.pageTask.kind === 'attached') {
        controller.value?.attach(snapshot);
        onSnapshot(snapshot);
        if (snapshot.pageTask.status === 'completed') onCompleted(snapshot);
        else if (snapshot.pageTask.status === 'failed') onFailed(snapshot.pageTask.taskRunId, snapshot.pageTask.errorCode, snapshot.pageTask.errorMessage);
      }
    } catch {
      persistedTaskRunId = null;
      persistPublishPageState();
    }
  }
});
</script>
