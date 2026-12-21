<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-hard-drive" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">卡图文件管理</h1>
        <UButton
          class="ml-auto"
          label="卡图下载"
          icon="i-lucide-image-down"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image/download"
        />
        <UButton
          label="卡图浏览"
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
      </div>
      <p class="mt-1 text-sm text-muted">
        查看本地卡图实际占用，检查缺失或损坏的文件，并在确认无引用后清理。
      </p>
    </div>

    <UAlert
      v-if="workspace && !workspace.imageRootConfigured"
      color="warning"
      variant="soft"
      icon="i-lucide-folder-warning"
      title="请先配置图片根目录"
      description="在宝可梦设置的图片目录中选择本地保存位置。"
    />

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <div class="flex flex-wrap items-center gap-2">
      <UButton
        label="快速检查"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="ghost"
        :loading="loading"
        :disabled="!workspace?.imageRootConfigured"
        @click="load"
      />
      <UButton
        label="完整检查"
        icon="i-lucide-shield-check"
        color="neutral"
        variant="soft"
        :loading="fullChecking"
        :disabled="!workspace?.imageRootConfigured"
        @click="runFullCheck"
      />
      <span class="text-xs text-muted">
        快速检查确认文件是否存在及大小一致；完整检查还会核对文件摘要并解码验证，文件较多时需要时间。
      </span>
    </div>

    <div v-if="loading && !workspace" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-muted" />
    </div>

    <template v-else-if="workspace">
      <dl class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <div v-for="item in summaryStats" :key="item.label" class="rounded-lg border border-default p-3">
          <dt class="text-xs text-muted">{{ item.label }}</dt>
          <dd class="mt-1 text-lg font-semibold tabular-nums">{{ item.value }}</dd>
        </div>
      </dl>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center gap-2">
            <UIcon name="i-lucide-file-search" class="size-4 text-primary" />
            <span class="font-medium">检查结果</span>
            <span class="ml-auto text-xs text-muted">检查时间：{{ formatTime(workspace.checkedAt) }}</span>
          </div>
        </template>

        <p v-if="workspace.issues.length === 0" class="py-4 text-center text-sm text-muted">
          所有本地卡图文件检查正常。
        </p>

        <div v-else class="space-y-3">
          <p class="text-xs text-muted">
            共发现 {{ workspace.issues.length }} 个异常文件。
          </p>
          <div
            v-for="issue in workspace.issues"
            :key="issue.key"
            class="rounded-lg border border-default p-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="healthLabel(issue.health)"
                :color="issue.health === 'missing' ? 'warning' : 'error'"
                variant="soft"
                size="xs"
              />
              <UBadge
                :label="sourceLabel(issue)"
                color="neutral"
                variant="soft"
                size="xs"
              />
              <UBadge
                v-if="!issue.tracked"
                label="未登记"
                color="warning"
                variant="soft"
                size="xs"
              />
              <span class="font-mono text-xs text-muted break-all">{{ issue.key }}</span>
            </div>

            <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span>实际大小：{{ issue.actualByteSize == null ? '文件不存在' : formatBytes(issue.actualByteSize) }}</span>
              <span>记录大小：{{ formatBytes(issue.byteSize) }}</span>
              <span>上次完整检查：{{ issue.verifiedAt ? formatTime(issue.verifiedAt) : '尚未检查' }}</span>
            </div>

            <div
              v-if="issue.sourcePictureIds.length > 0"
              class="mt-3 flex flex-wrap items-center gap-2"
            >
              <UButton
                v-for="sourceId in issue.sourcePictureIds"
                :key="sourceId"
                size="xs"
                label="重新下载来源图"
                icon="i-lucide-download"
                :loading="redownloadingKey === `${issue.key}:${sourceId}`"
                :disabled="redownloadingKey != null"
                @click="redownload(issue, sourceId)"
              />
              <span class="text-xs text-muted">
                来源图可重新下载修复（{{ issue.sourcePictureIds.length }} 张来源图引用此文件）。
              </span>
            </div>

            <div v-else-if="issue.source === 'manual'" class="mt-3 flex flex-wrap items-center gap-2">
              <span class="text-xs text-warning">人工图片异常，请到卡图浏览页重新提供图片。</span>
              <UButton
                size="xs"
                label="前往卡图浏览"
                icon="i-lucide-image"
                color="neutral"
                variant="outline"
                to="/pokemon/card-image"
              />
            </div>

            <p v-else-if="!issue.tracked" class="mt-3 text-xs text-muted">
              这是未登记的本地文件，可在下方扫描后清理。
            </p>
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center gap-2">
            <UIcon name="i-lucide-trash-2" class="size-4 text-primary" />
            <span class="font-medium">无引用文件</span>
            <UButton
              class="ml-auto"
              label="扫描无引用文件"
              icon="i-lucide-scan-search"
              color="neutral"
              variant="soft"
              :loading="scanning"
              :disabled="!workspace.imageRootConfigured"
              @click="scanFiles"
            />
          </div>
        </template>

        <p v-if="scanError" class="mb-3 text-sm text-error">{{ scanError }}</p>

        <p v-if="!scan" class="text-sm text-muted">
          扫描后会列出未被任何卡图位置或待确认事项使用的本地文件。
        </p>

        <template v-else>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span class="text-sm">
              共 {{ scan.candidates.length }} 个无引用文件，可释放 {{ formatBytes(scan.reclaimableBytes) }}。
            </span>
            <span class="text-xs text-muted">扫描时间：{{ formatTime(scan.scannedAt) }}</span>
          </div>

          <p v-if="scan.candidates.length === 0" class="mt-4 text-sm text-muted">
            没有需要清理的无引用文件。
          </p>

          <template v-else>
            <div class="mt-4 space-y-2">
              <UCheckbox
                label="全选"
                :model-value="allSelected"
                @update:model-value="toggleAll"
              />
              <div
                v-for="candidate in scan.candidates"
                :key="candidate.key"
                class="flex flex-wrap items-center gap-2 rounded-lg border border-default p-3"
              >
                <UCheckbox
                  :model-value="selectedKeys.includes(candidate.key)"
                  @update:model-value="value => toggleCandidate(candidate.key, value)"
                />
                <UBadge
                  :label="candidate.source === 'manual' ? '人工图' : candidate.source === 'cardcorpus' ? '来源图' : '未登记'"
                  color="neutral"
                  variant="soft"
                  size="xs"
                />
                <span class="font-mono text-xs text-muted break-all">{{ candidate.key }}</span>
                <span class="ml-auto text-xs text-muted">
                  {{ formatBytes(candidate.actualByteSize ?? candidate.byteSize) }}
                </span>
              </div>
            </div>

            <div class="mt-4 flex justify-end">
              <UButton
                label="清理所选"
                icon="i-lucide-trash-2"
                color="error"
                :disabled="selectedKeys.length === 0 || cleaning"
                @click="cleanupOpen = true"
              />
            </div>
          </template>
        </template>
      </UCard>

      <UCard>
        <template #header>
          <span class="font-medium">清理记录</span>
        </template>

        <p v-if="workspace.cleanupHistory.length === 0" class="text-sm text-muted">
          暂无清理记录。
        </p>

        <div v-else class="space-y-2">
          <div
            v-for="entry in workspace.cleanupHistory"
            :key="entry.id"
            class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-default p-3 text-xs"
          >
            <span class="text-muted">{{ formatTime(entry.cleanedAt) }}</span>
            <UBadge :label="entry.format.toUpperCase()" color="neutral" variant="soft" size="xs" />
            <span class="font-mono text-muted break-all">{{ entry.assetKey }}</span>
            <span class="ml-auto text-muted">{{ formatBytes(entry.byteSize) }}</span>
          </div>
        </div>
      </UCard>
    </template>

    <UModal v-model:open="cleanupOpen" title="清理无引用文件">
      <template #body>
        <p class="text-sm">
          将删除所选的 {{ selectedKeys.length }} 个文件，释放 {{ formatBytes(selectedBytes) }}。此操作无法撤销，清理记录会保留文件信息。
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" :disabled="cleaning" @click="cleanupOpen = false" />
          <UButton label="确认清理" color="error" :loading="cleaning" @click="confirmCleanup" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables';
import type {
  CleanupResult,
  CleanupScan,
  FileEntry,
  FileWorkspace,
  SourceRedownloadResult,
} from '@tcg-cards/model/pokemon/card-image';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡图文件管理' });

const toast = useToast();
const workspace = ref<FileWorkspace | null>(null);
const loading = ref(false);
const fullChecking = ref(false);
const error = ref('');
const scan = ref<CleanupScan | null>(null);
const scanning = ref(false);
const scanError = ref('');
const selectedKeys = ref<string[]>([]);
const cleanupOpen = ref(false);
const cleaning = ref(false);
const redownloadingKey = ref<string | null>(null);

const summaryStats = computed(() => {
  const summary = workspace.value?.summary;
  if (!summary) {
    return [];
  }
  return [
    { label: '本地占用', value: formatBytes(summary.totalBytes) },
    { label: '文件总数', value: summary.totalFiles },
    { label: '已登记', value: summary.trackedFiles },
    { label: '未登记', value: summary.untrackedFiles },
    { label: '检查异常', value: workspace.value?.issues.length ?? 0 },
  ];
});

const allSelected = computed(() => (
  (scan.value?.candidates.length ?? 0) > 0
  && selectedKeys.value.length === scan.value?.candidates.length
));

const selectedBytes = computed(() => {
  const candidates = scan.value?.candidates ?? [];
  return candidates
    .filter(candidate => selectedKeys.value.includes(candidate.key))
    .reduce((sum, candidate) => sum + (candidate.actualByteSize ?? 0), 0);
});

/** Formats a byte count in binary units. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

/** Formats one stored ISO timestamp for the file management page. */
function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** Labels one detected file problem in product language. */
function healthLabel(health: FileEntry['health']): string {
  switch (health) {
  case 'ok': return '正常';
  case 'missing': return '文件缺失';
  case 'size_mismatch': return '文件大小异常';
  case 'hash_mismatch': return '文件内容损坏';
  case 'decode_failed': return '图片无法解码';
  }
}

/** Labels where one stored file came from. */
function sourceLabel(entry: FileEntry): string {
  if (entry.source === 'manual') return '人工图';
  if (entry.source === 'cardcorpus') return '来源图';
  return '未登记文件';
}

/** Extracts a maintainer-readable message from one operation failure. */
function operationErrorMessage(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : '';
  return message && /[\u3400-\u9fff]/.test(message) ? message : fallback;
}

/** Loads the fast file check workspace. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    workspace.value = await orpc.pokemon.getCardImageFileWorkspace() as FileWorkspace;
  } catch {
    error.value = '无法读取本地卡图文件，请检查图片根目录和本地数据库后重试。';
  } finally {
    loading.value = false;
  }
}

/** Runs the manual full SHA-256 and decode check over all local files. */
async function runFullCheck(): Promise<void> {
  if (fullChecking.value) {
    return;
  }
  fullChecking.value = true;
  error.value = '';
  try {
    workspace.value = await orpc.pokemon.runCardImageFileCheck() as FileWorkspace;
    toast.add({ title: '完整检查完成', color: 'success' });
  } catch (cause) {
    toast.add({
      title:       '完整检查失败',
      description: operationErrorMessage(cause, '请检查图片根目录后重试。'),
      color:       'error',
    });
  } finally {
    fullChecking.value = false;
  }
}

/** Redownloads one corrupted or missing source image and refreshes check results. */
async function redownload(issue: FileEntry, sourceId: string): Promise<void> {
  if (redownloadingKey.value != null) {
    return;
  }
  redownloadingKey.value = `${issue.key}:${sourceId}`;
  try {
    await orpc.pokemon.redownloadCardImageSource({ sourcePictureId: sourceId }) as SourceRedownloadResult;
    toast.add({ title: '来源图已重新下载', color: 'success' });
    await load();
    if (scan.value) {
      await scanFiles();
    }
  } catch (cause) {
    toast.add({
      title:       '重新下载失败',
      description: operationErrorMessage(cause, '请检查网络和图片设置后重试。'),
      color:       'error',
    });
  } finally {
    redownloadingKey.value = null;
  }
}

/** Scans the local image root for unreferenced files available for cleanup. */
async function scanFiles(): Promise<void> {
  scanning.value = true;
  scanError.value = '';
  try {
    scan.value = await orpc.pokemon.scanCardImageCleanup() as CleanupScan;
    const available = new Set(scan.value.candidates.map(candidate => candidate.key));
    selectedKeys.value = selectedKeys.value.filter(key => available.has(key));
  } catch (cause) {
    scanError.value = operationErrorMessage(cause, '无法扫描无引用文件，请检查图片根目录后重试。');
  } finally {
    scanning.value = false;
  }
}

/** Toggles one cleanup candidate selection. */
function toggleCandidate(key: string, value: boolean | 'indeterminate'): void {
  if (value === true) {
    if (!selectedKeys.value.includes(key)) {
      selectedKeys.value = [...selectedKeys.value, key];
    }
  } else {
    selectedKeys.value = selectedKeys.value.filter(item => item !== key);
  }
}

/** Selects or clears every cleanup candidate. */
function toggleAll(value: boolean | 'indeterminate'): void {
  selectedKeys.value = value === true
    ? (scan.value?.candidates ?? []).map(candidate => candidate.key)
    : [];
}

/** Removes the selected unreferenced files after confirmation and refreshes the page. */
async function confirmCleanup(): Promise<void> {
  if (cleaning.value || selectedKeys.value.length === 0) {
    return;
  }
  cleaning.value = true;
  try {
    const result = await orpc.pokemon.cleanupCardImageFiles({
      keys: [...selectedKeys.value],
    }) as CleanupResult;
    cleanupOpen.value = false;
    if (result.skippedCount > 0) {
      toast.add({
        title:       `已清理 ${result.cleanedCount} 个文件`,
        description: `释放 ${formatBytes(result.cleanedBytes)}；另有 ${result.skippedCount} 个文件已有引用，未清理。`,
        color:       result.cleanedCount > 0 ? 'success' : 'warning',
      });
    } else {
      toast.add({
        title:       `已清理 ${result.cleanedCount} 个文件`,
        description: `释放 ${formatBytes(result.cleanedBytes)}`,
        color:       'success',
      });
    }
    selectedKeys.value = [];
    await load();
    await scanFiles();
  } catch (cause) {
    toast.add({
      title:       '清理失败',
      description: operationErrorMessage(cause, '请稍后重试。'),
      color:       'error',
    });
  } finally {
    cleaning.value = false;
  }
}

onMounted(load);
</script>
