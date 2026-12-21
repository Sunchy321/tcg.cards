<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-image-down" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">卡图下载</h1>
        <UButton
          class="ml-auto"
          label="浏览"
          icon="i-lucide-image"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image"
        />
        <UButton
          label="待确认"
          icon="i-lucide-clipboard-check"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image/review"
        />
        <UButton
          label="文件管理"
          icon="i-lucide-hard-drive"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image/files"
        />
        <UButton
          label="图片设置"
          icon="i-lucide-settings"
          color="neutral"
          variant="ghost"
          to="/settings/games/pokemon"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        按语言、系列、发行日期和卡图类型选择范围，预览新增占用后再批量下载本地正面图。
      </p>
    </div>

    <UCard>
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-sliders-horizontal" class="size-4 text-primary" />
          <span class="font-medium">下载设置</span>
        </div>
      </template>
      <UAlert v-if="settingsError" color="error" variant="soft" class="mb-4" :description="settingsError" />
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="并发数">
          <UInputNumber
            v-model="settingsForm.concurrency"
            :min="1"
            :max="16"
            :step="1"
            :disabled="!settingsLoaded"
            class="w-full"
          />
        </UFormField>
        <UFormField label="磁盘预留空间 (GiB)">
          <UInputNumber
            v-model="settingsForm.reserveGiB"
            :min="0"
            :step="0.5"
            :disabled="!settingsLoaded"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <p class="text-xs text-muted">
          控制同时下载的请求数量；磁盘剩余空间低于预留值时，下载任务会自动暂停。
        </p>
        <UButton
          class="ml-auto"
          label="保存设置"
          icon="i-lucide-save"
          :loading="savingSettings"
          :disabled="!settingsLoaded || !settingsDirty"
          @click="saveSettings"
        />
      </div>
    </UCard>

    <UAlert v-if="optionsError" color="error" variant="soft" :description="optionsError" />
    <template v-else-if="options">
      <UAlert
        v-if="!options.imageRootConfigured"
        color="warning"
        variant="soft"
        icon="i-lucide-folder-warning"
        title="请先配置图片根目录"
        description="在宝可梦设置的图片目录中选择本地保存位置。"
      />
      <UAlert
        v-else-if="!options.sourceTemplateAvailable"
        color="warning"
        variant="soft"
        icon="i-lucide-database"
        title="尚未找到来源图片地址"
        description="请先完成 CardCorpus 数据导入。"
      />
    </template>

    <TaskController
      ref="controller"
      title="批量下载"
      :operations="operations"
      @snapshot="onSnapshot"
      @completed="onTaskCompleted"
      @failed="onTaskFailed"
      @create-error="onCreateError"
    >
      <template #params="{ disabled }">
        <div class="space-y-4 pt-4">
          <UAlert v-if="error" color="error" variant="soft" :description="error" />

          <div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <UFormField label="语言">
              <UInputMenu
                v-model="form.langs"
                :items="languageItems"
                multiple
                value-key="value"
                label-key="label"
                placeholder="全部语言"
                :disabled="disabled"
                class="w-full"
              />
            </UFormField>
            <UFormField label="系列">
              <UInputMenu
                v-model="form.sets"
                :items="setItems"
                multiple
                value-key="value"
                label-key="label"
                placeholder="全部系列"
                :disabled="disabled"
                class="w-full"
              />
            </UFormField>
            <UFormField label="卡图类型">
              <USelect
                v-model="form.slotScope"
                :items="slotScopeItems"
                value-key="value"
                :disabled="disabled"
                class="w-full"
              />
            </UFormField>
            <UFormField label="发行日期起">
              <UInput v-model="form.releaseDateFrom" type="date" :disabled="disabled" class="w-full" />
            </UFormField>
            <UFormField label="发行日期止">
              <UInput v-model="form.releaseDateTo" type="date" :disabled="disabled" class="w-full" />
            </UFormField>
          </div>

          <div class="flex flex-wrap items-center gap-x-8 gap-y-3">
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span class="text-sm font-medium">状态</span>
              <UCheckbox v-model="form.statuses.missing" label="缺失" :disabled="disabled" />
              <UCheckbox v-model="form.statuses.update" label="更新" :disabled="disabled" />
              <UCheckbox v-model="form.statuses.failed" label="下载失败" :disabled="disabled" />
            </div>
            <UCheckbox
              v-model="form.includeUnprojected"
              label="包含尚未投影的来源卡图"
              :disabled="disabled"
            />
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              label="预览范围"
              icon="i-lucide-calculator"
              color="neutral"
              variant="soft"
              :loading="previewing"
              :disabled="disabled"
              @click="loadPreview"
            />
            <span v-if="previewStale && preview" class="text-xs text-warning">
              筛选条件已变化，请重新预览后再开始下载。
            </span>
            <span v-else-if="preview && preview.targetCount === 0" class="text-xs text-muted">
              当前筛选没有需要处理的目标。
            </span>
            <span v-else-if="preview && preview.sourcedTargetCount === 0" class="text-xs text-muted">
              当前范围内的目标都没有可下载的来源图片。
            </span>
          </div>

          <UAlert v-if="previewError" color="error" variant="soft" :description="previewError" />

          <UAlert
            v-if="previewSpaceInsufficient"
            color="warning"
            variant="soft"
            icon="i-lucide-hard-drive"
            title="目标磁盘剩余空间不足"
            :description="previewSpaceMessage"
          />

          <div v-if="preview" class="space-y-3">
            <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
              <div
                v-for="item in previewStats"
                :key="item.label"
                class="rounded-lg border border-default p-3"
              >
                <dt class="text-xs text-muted">{{ item.label }}</dt>
                <dd class="mt-1 text-lg font-semibold tabular-nums">{{ item.value }}</dd>
              </div>
            </dl>
            <p class="text-xs text-muted">
              无来源 {{ preview.noSourceTargetCount }} 个位置，有来源但尚未下载 {{ preview.notDownloadedTargetCount }} 个位置。
              同来源图只请求并占用一次空间。
            </p>
          </div>

          <div v-if="coverage" class="space-y-3">
            <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span class="text-sm font-medium">图片覆盖率</span>
              <span class="text-xs text-muted">
                默认图、独立工艺图和含回退展示按卡图位置统计，来源图按去重后的来源统计。
              </span>
            </div>
            <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div
                v-for="item in coverageStats"
                :key="item.label"
                class="rounded-lg border border-default p-3"
              >
                <dt class="text-xs text-muted">{{ item.label }}</dt>
                <dd class="mt-1 text-xl font-semibold tabular-nums">{{ item.value }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </template>
    </TaskController>

    <UAlert
      v-if="pausedDiskHint"
      color="warning"
      variant="soft"
      icon="i-lucide-hard-drive"
      :title="pausedDiskTitle"
      :description="pausedDiskDescription"
    />

    <UCard v-if="latestResult">
      <template #header>
        <span class="font-medium">最近一次下载结果</span>
      </template>
      <div class="space-y-3">
        <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div v-for="item in resultStats" :key="item.label" class="rounded-lg border border-default p-3">
            <dt class="text-xs text-muted">{{ item.label }}</dt>
            <dd class="mt-1 text-xl font-semibold tabular-nums">{{ item.value }}</dd>
          </div>
        </dl>
        <p v-if="latestResult.failedSourceCount > 0" class="text-sm text-warning">
          有 {{ latestResult.failedSourceCount }} 个来源图下载失败，可勾选“下载失败”状态后重新预览并重试。
        </p>
      </div>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import type {
  CoverageRatio,
  DownloadCoverage,
  DownloadDiskStatus,
  DownloadOptions,
  DownloadPreflight,
  DownloadPreview,
  DownloadScope,
  DownloadSettings,
  DownloadSlotScope,
  DownloadStatusFilter,
  DownloadTaskResult,
} from '@tcg-cards/model/pokemon/card-image';
import { downloadTaskResult as downloadTaskResultSchema } from '@tcg-cards/model/pokemon/card-image';
import type { TaskPageSnapshot } from '@tcg-cards/model/task';
import type { TaskOperation } from '~/components/task/TaskController.vue';
import { useTasks } from '~/composables/useTasks';
import { orpc, startDesktopTask } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡图下载' });

const taskType = 'pokemon_card_image_download';
const controller = ref<{ attach(snapshot: TaskPageSnapshot): void } | null>(null);
const tasks = useTasks();

const options = ref<DownloadOptions | null>(null);
const optionsError = ref('');
const preview = ref<DownloadPreview | null>(null);
const coverage = ref<DownloadCoverage | null>(null);
const space = ref<{ disk: DownloadDiskStatus, sufficient: boolean | null } | null>(null);
const previewScopeKey = ref('');
const previewing = ref(false);
const previewError = ref('');
const error = ref('');
const latestResult = ref<DownloadTaskResult | null>(null);
const latestResultTaskRunId = ref<string | null>(null);
const taskStatus = ref<string | null>(null);
const taskDisk = ref<DownloadDiskStatus | null>(null);

const settings = ref<DownloadSettings | null>(null);
const settingsLoaded = ref(false);
const settingsForm = reactive({
  concurrency: 6,
  reserveGiB:  5,
});
const savingSettings = ref(false);
const settingsError = ref('');

const form = reactive({
  langs:              [] as NonNullable<DownloadScope['langs']>,
  sets:               [] as string[],
  releaseDateFrom:    '',
  releaseDateTo:      '',
  slotScope:          'all' as DownloadSlotScope,
  includeUnprojected: false,
  statuses:           {
    missing: true,
    update:  true,
    failed:  true,
  },
});

const slotScopeItems = [
  { label: '全部（默认图与工艺图）', value: 'all' },
  { label: '仅默认图', value: 'default' },
  { label: '仅独立工艺图', value: 'finish' },
];

const languageItems = computed(() => (options.value?.languages ?? []).map(code => ({
  label: code.toUpperCase(),
  value: code,
})));

const setItems = computed(() => (options.value?.sets ?? []).map(set => ({
  label: set.name.length > 0 ? `${set.name} (${set.setId})` : set.setId,
  value: set.setId,
})));

const canRun = computed(() => Boolean(
  options.value?.imageRootConfigured
  && options.value?.sourceTemplateAvailable,
));

const previewStale = computed(() => (
  preview.value != null && previewScopeKey.value !== JSON.stringify(currentScope())
));

const previewStats = computed(() => {
  const value = preview.value;
  if (!value) return [];
  return [
    { label: '范围目标', value: value.targetCount },
    { label: '无来源', value: value.noSourceTargetCount },
    { label: '有来源未下载', value: value.notDownloadedTargetCount },
    { label: '去重来源图', value: value.uniqueSourceCount },
    { label: '已存在', value: value.existingSourceCount },
    { label: '预计下载', value: value.downloadSourceCount },
    { label: '预计新增占用', value: formatBytes(value.estimatedBytes) },
  ];
});

const coverageStats = computed(() => {
  const value = coverage.value;
  if (!value) {
    return [];
  }
  return [
    { label: '默认图覆盖率', value: formatRatio(value.defaultImages) },
    { label: '独立工艺图覆盖率', value: formatRatio(value.finishImages) },
    { label: '含回退可展示覆盖率', value: formatRatio(value.displayableImages) },
    { label: '来源图下载完成率', value: formatRatio(value.uniqueSources) },
  ];
});

const settingsDirty = computed(() => {
  const value = settings.value;
  if (!value) return false;
  const reserveBytes = Math.round(settingsForm.reserveGiB * 1024 ** 3);
  return settingsForm.concurrency !== value.concurrency || reserveBytes !== value.reserveBytes;
});

const previewSpaceInsufficient = computed(() => (
  preview.value != null && space.value?.sufficient === false
));

const previewSpaceMessage = computed(() => {
  const disk = space.value?.disk;
  const value = preview.value;
  if (!disk || !value) return '';
  return `可用 ${formatBytes(disk.availableBytes ?? 0)}，预留 ${formatBytes(disk.reserveBytes)}，预计新增 ${formatBytes(value.estimatedBytes)}。仍可继续下载，剩余空间达到预留阈值时任务会自动暂停。`;
});

const isPaused = computed(() => taskStatus.value === 'paused' || taskStatus.value === 'interrupted');

const pausedDiskHint = computed(() => isPaused.value && taskDisk.value != null);

const pausedDiskTitle = computed(() => (
  taskDisk.value?.belowReserve ? '磁盘剩余空间已达预留阈值' : '下载任务已暂停'
));

const pausedDiskDescription = computed(() => {
  const disk = taskDisk.value;
  if (!disk) return '';
  const available = disk.availableBytes == null ? '未知' : formatBytes(disk.availableBytes);
  if (disk.belowReserve) {
    return `当前可用 ${available}，已低于预留 ${formatBytes(disk.reserveBytes)}。释放磁盘空间后点击“继续”即可恢复下载。`;
  }
  return `当前可用 ${available}，预留 ${formatBytes(disk.reserveBytes)}。若因磁盘空间不足自动暂停，请释放空间后点击“继续”恢复下载。`;
});

const resultStats = computed(() => {
  const value = latestResult.value;
  if (!value) return [];
  return [
    { label: '下载', value: value.downloadedSourceCount },
    { label: '跳过已有', value: value.skippedSourceCount },
    { label: '失败', value: value.failedSourceCount },
    { label: '已关联位置', value: value.targetsUpdated },
  ];
});

const operations = computed<TaskOperation[]>(() => [{
  key:      'download',
  taskType,
  label:    '开始下载',
  icon:     'i-lucide-download',
  disabled: !canRun.value
    || preview.value == null
    || previewStale.value
    || preview.value.targetCount === 0
    || preview.value.sourcedTargetCount === 0,
  create: async () => {
    error.value = '';
    return await startDesktopTask(taskType, currentScope());
  },
}]);

/** Builds the download scope shared by preview and task execution. */
function currentScope(): DownloadScope {
  const statuses: DownloadStatusFilter[] = (['missing', 'update', 'failed'] as const)
    .filter(status => form.statuses[status]);
  return {
    langs:              [...form.langs],
    sets:               [...form.sets],
    releaseDateFrom:    form.releaseDateFrom.length > 0 ? form.releaseDateFrom : null,
    releaseDateTo:      form.releaseDateTo.length > 0 ? form.releaseDateTo : null,
    slotScope:          form.slotScope,
    includeUnprojected: form.includeUnprojected,
    statuses,
  };
}

/** Formats one covered-over-total coverage ratio with a rounded percentage. */
function formatRatio(ratio: CoverageRatio): string {
  const percent = ratio.total > 0 ? `（${Math.round((ratio.covered / ratio.total) * 100)}%）` : '';
  return `${ratio.covered}/${ratio.total}${percent}`;
}

/** Formats a byte count in binary units. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

/** Loads selectable language/set filters and download prerequisites. */
async function loadOptions(): Promise<void> {
  optionsError.value = '';
  try {
    options.value = await orpc.pokemon.getCardImageDownloadOptions() as DownloadOptions;
  } catch {
    optionsError.value = '无法读取卡图下载设置，请检查本地数据库连接后重试。';
  }
}

/** Computes preflight counts for the current scope without downloading. */
async function loadPreview(): Promise<void> {
  if (previewing.value) return;
  previewing.value = true;
  previewError.value = '';
  const scope = currentScope();
  try {
    const preflight = await orpc.pokemon.previewCardImageDownload(scope) as DownloadPreflight;
    preview.value = preflight.preview;
    coverage.value = preflight.coverage;
    space.value = { disk: preflight.disk, sufficient: preflight.sufficient };
    previewScopeKey.value = JSON.stringify(scope);
  } catch {
    previewError.value = '无法计算下载范围，请检查数据目录和本地数据库后重试。';
  } finally {
    previewing.value = false;
  }
}

/** Loads the persisted concurrency and disk-reserve preferences. */
async function loadSettings(): Promise<void> {
  settingsError.value = '';
  try {
    const value = await orpc.pokemon.getCardImageDownloadSettings() as DownloadSettings;
    settings.value = value;
    settingsForm.concurrency = value.concurrency;
    settingsForm.reserveGiB = Math.round((value.reserveBytes / 1024 ** 3) * 100) / 100;
    settingsLoaded.value = true;
  } catch {
    settingsError.value = '无法读取下载设置，请检查本地数据库连接后重试。';
  }
}

/** Saves adjusted concurrency and reserve preferences and refreshes space checks. */
async function saveSettings(): Promise<void> {
  if (savingSettings.value) return;
  const concurrency = Number(settingsForm.concurrency);
  const reserveGiB = Number(settingsForm.reserveGiB);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16
    || !Number.isFinite(reserveGiB) || reserveGiB < 0) {
    settingsError.value = '请填写 1–16 的并发数和不小于 0 的预留空间。';
    return;
  }
  savingSettings.value = true;
  settingsError.value = '';
  try {
    const value = await orpc.pokemon.updateCardImageDownloadSettings({
      concurrency,
      reserveBytes: Math.round(reserveGiB * 1024 ** 3),
    }) as DownloadSettings;
    settings.value = value;
    settingsForm.concurrency = value.concurrency;
    settingsForm.reserveGiB = Math.round((value.reserveBytes / 1024 ** 3) * 100) / 100;
    if (preview.value) void loadPreview();
    void loadDiskStatus();
  } catch {
    settingsError.value = '无法保存下载设置，请检查填写内容后重试。';
  } finally {
    savingSettings.value = false;
  }
}

/** Refreshes target-volume free space shown around paused download tasks. */
async function loadDiskStatus(): Promise<void> {
  try {
    taskDisk.value = await orpc.pokemon.getCardImageDownloadDiskStatus() as DownloadDiskStatus;
  } catch { /* The task card still shows its own error state. */ }
}

/** Keeps the latest completed task result and clears it when a new run starts. */
function onSnapshot(snapshot: TaskPageSnapshot): void {
  const task = snapshot.pageTask;
  if (task.kind !== 'attached' || task.taskType !== taskType) return;
  taskStatus.value = task.status;
  if (task.status === 'paused' || task.status === 'interrupted') void loadDiskStatus();
  if (task.taskRunId !== latestResultTaskRunId.value) {
    latestResultTaskRunId.value = task.taskRunId;
    latestResult.value = null;
  }
  if (snapshot.result) {
    const parsed = downloadTaskResultSchema.safeParse(snapshot.result);
    if (parsed.success) latestResult.value = parsed.data;
  }
}

/** Refreshes the preview after a completed batch download. */
function onTaskCompleted(): void {
  void loadPreview();
}

/** Refreshes the preview after a failed task without hiding its error. */
function onTaskFailed(): void {
  void loadPreview();
}

/** Displays the task creation error returned before a run exists. */
function onCreateError(_operation: string, message: string): void {
  error.value = message;
}

onMounted(async () => {
  await Promise.all([loadOptions(), loadSettings(), loadPreview(), loadDiskStatus(), tasks.refresh([taskType])]);
  const latest = tasks.taskOfType(taskType);
  if (latest?.pageSnapshot) {
    onSnapshot(latest.pageSnapshot);
    controller.value?.attach(latest.pageSnapshot);
  }
});
</script>
