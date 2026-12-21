<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-image" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">卡图浏览</h1>
        <UButton
          class="ml-auto"
          label="卡图下载"
          icon="i-lucide-image-down"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image/download"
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
        按印刷和工艺查看本地正面图，切换列表或网格并筛选缺图位置。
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
    <UAlert
      v-else-if="workspace && !workspace.sourceTemplateAvailable"
      color="warning"
      variant="soft"
      icon="i-lucide-database"
      title="尚未找到来源图片地址"
      description="请先完成 CardCorpus 数据导入。"
    />

    <UCard>
      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="语言" class="w-36">
          <USelect v-model="form.lang" :items="langItems" class="w-full" />
        </UFormField>
        <UFormField label="系列" class="w-52">
          <UInput v-model="form.set" placeholder="系列标识" autocomplete="off" spellcheck="false" />
        </UFormField>
        <UFormField label="编号" class="w-40">
          <UInput v-model="form.number" placeholder="如 025/165" autocomplete="off" spellcheck="false" />
        </UFormField>
        <UFormField label="工艺" class="w-44">
          <USelect v-model="form.finish" :items="finishItems" class="w-full" />
        </UFormField>
        <UCheckbox v-model="form.missingOnly" label="仅看缺图位置" class="pb-2" />
        <UButton
          label="查询"
          icon="i-lucide-search"
          :loading="loading"
          @click="load"
        />
        <UButton
          label="刷新"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          :loading="loading"
          @click="load"
        />
        <UFieldGroup class="ml-auto">
          <UButton
            label="网格"
            icon="i-lucide-layout-grid"
            size="sm"
            :color="viewMode === 'grid' ? 'primary' : 'neutral'"
            :variant="viewMode === 'grid' ? 'solid' : 'outline'"
            @click="viewMode = 'grid'"
          />
          <UButton
            label="列表"
            icon="i-lucide-list"
            size="sm"
            :color="viewMode === 'list' ? 'primary' : 'neutral'"
            :variant="viewMode === 'list' ? 'solid' : 'outline'"
            @click="viewMode = 'list'"
          />
        </UFieldGroup>
      </div>
    </UCard>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <div v-if="loading && !workspace" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-muted" />
    </div>

    <template v-else-if="workspace">
      <p v-if="workspace.prints.length === 0" class="py-10 text-center text-sm text-muted">
        没有找到符合条件的印刷版本。可先完成 CardCorpus 导入与卡牌数据投影，或调整筛选条件。
      </p>
      <template v-else>
        <p class="text-xs text-muted">
          最多显示 {{ workspace.prints.length }} 个印刷版本，可通过系列、编号或工艺筛选缩小范围。
        </p>
        <div class="space-y-4">
          <UCard v-for="print in workspace.prints" :key="printKey(print)">
            <template #header>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span class="font-medium">{{ print.cardName ?? print.cardId }}</span>
                <span class="text-sm text-muted">{{ print.set }} · {{ print.number }}</span>
                <UBadge :label="print.lang.toUpperCase()" color="neutral" variant="soft" size="xs" />
                <span v-if="print.rarity" class="text-xs text-muted">{{ print.rarity }}</span>
                <span v-if="print.releaseDate" class="text-xs text-muted">{{ print.releaseDate }}</span>
                <span v-if="!loadedHasSlotFilter" class="ml-auto text-xs text-muted">
                  缺图 {{ missingTargetCount(print) }} / {{ print.targets.length }}
                </span>
              </div>
            </template>

            <div v-if="print.targets.length === 0" class="text-sm text-muted">
              该印刷没有可用的卡图位置。
            </div>

            <div v-else-if="viewMode === 'grid'" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div
                v-for="target in print.targets"
                :key="target.targetId"
                class="flex flex-col gap-3 rounded-lg border border-default p-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-medium">{{ targetLabel(target) }}</span>
                  <div class="flex items-center gap-1">
                    <UBadge
                      v-if="target.fallback"
                      label="回退默认图"
                      color="warning"
                      variant="soft"
                      size="xs"
                    />
                    <UBadge
                      v-if="target.hasManual"
                      label="人工图"
                      color="info"
                      variant="soft"
                      size="xs"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  class="flex h-44 w-full items-center justify-center overflow-hidden rounded-md bg-elevated"
                  :class="target.previewDataUrl ? 'cursor-zoom-in' : 'cursor-default'"
                  :disabled="!target.previewDataUrl"
                  :title="target.previewDataUrl ? '查看大图' : undefined"
                  @click="openPreview(print, target)"
                >
                  <img
                    v-if="target.previewDataUrl"
                    :src="target.previewDataUrl"
                    :alt="`${print.cardName ?? print.cardId} ${targetLabel(target)}`"
                    class="h-full w-full object-contain"
                  >
                  <div v-else class="flex flex-col items-center gap-1 px-3 text-center text-xs text-muted">
                    <UIcon name="i-lucide-image-off" class="size-5" />
                    <span>{{ targetPlaceholder(target) }}</span>
                  </div>
                </button>
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs text-muted">{{ targetStatus(target) }}</span>
                  <div class="flex items-center gap-1">
                    <UButton
                      v-if="target.previewDataUrl"
                      size="xs"
                      label="查看"
                      icon="i-lucide-eye"
                      color="neutral"
                      variant="ghost"
                      @click="openPreview(print, target)"
                    />
                    <UButton
                      v-if="target.sourcePictureId"
                      size="xs"
                      label="下载正面图"
                      icon="i-lucide-download"
                      :loading="downloadingTargetId === target.targetId"
                      :disabled="!canDownload || (downloadingTargetId != null && downloadingTargetId !== target.targetId)"
                      @click="download(target)"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div v-else class="space-y-2">
              <div
                v-for="target in print.targets"
                :key="target.targetId"
                class="flex items-center gap-3 rounded-lg border border-default p-2"
              >
                <button
                  type="button"
                  class="flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-elevated"
                  :class="target.previewDataUrl ? 'cursor-zoom-in' : 'cursor-default'"
                  :disabled="!target.previewDataUrl"
                  :title="target.previewDataUrl ? '查看大图' : undefined"
                  @click="openPreview(print, target)"
                >
                  <img
                    v-if="target.previewDataUrl"
                    :src="target.previewDataUrl"
                    :alt="`${print.cardName ?? print.cardId} ${targetLabel(target)}`"
                    class="h-full w-full object-contain"
                  >
                  <UIcon v-else name="i-lucide-image-off" class="size-4 text-muted" />
                </button>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-medium">{{ targetLabel(target) }}</span>
                    <UBadge
                      v-if="target.fallback"
                      label="回退默认图"
                      color="warning"
                      variant="soft"
                      size="xs"
                    />
                    <UBadge
                      v-if="target.hasManual"
                      label="人工图"
                      color="info"
                      variant="soft"
                      size="xs"
                    />
                  </div>
                  <p class="mt-0.5 text-xs text-muted">{{ targetStatus(target) }}</p>
                </div>
                <div class="flex items-center gap-1">
                  <UButton
                    v-if="target.previewDataUrl"
                    size="xs"
                    label="查看"
                    icon="i-lucide-eye"
                    color="neutral"
                    variant="ghost"
                    @click="openPreview(print, target)"
                  />
                  <UButton
                    v-if="target.sourcePictureId"
                    size="xs"
                    label="下载正面图"
                    icon="i-lucide-download"
                    :loading="downloadingTargetId === target.targetId"
                    :disabled="!canDownload || (downloadingTargetId != null && downloadingTargetId !== target.targetId)"
                    @click="download(target)"
                  />
                </div>
              </div>
            </div>
          </UCard>
        </div>
      </template>
    </template>

    <UModal
      v-model:open="previewOpen"
      :title="previewImage?.title ?? '查看卡图'"
      :ui="{ content: 'max-w-3xl' }"
    >
      <template #body>
        <div class="flex max-h-[75vh] items-center justify-center overflow-auto rounded-lg bg-elevated p-2">
          <img
            v-if="previewImage"
            :src="previewImage.src"
            :alt="previewImage.title"
            class="max-h-full w-auto object-contain"
          >
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { useToast } from '@nuxt/ui/composables';
import type {
  Workspace,
  WorkspacePrint,
  WorkspaceTarget,
} from '@tcg-cards/model/pokemon/card-image';
import { mainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡图浏览' });

/** Layout mode for the print result list. */
type BrowseView = 'grid' | 'list';

const toast = useToast();
const workspace = ref<Workspace | null>(null);
const loading = ref(false);
const error = ref('');
const downloadingTargetId = ref<string | null>(null);
const viewMode = ref<BrowseView>('grid');
const previewOpen = ref(false);
const previewImage = ref<{ title: string, src: string } | null>(null);
const allFilterValue = 'all';
const form = reactive({
  lang:        allFilterValue,
  set:         '',
  number:      '',
  finish:      allFilterValue,
  missingOnly: false,
});

const langItems = [
  { label: '全部语言', value: allFilterValue },
  ...mainLocale.options.map(code => ({ label: code.toUpperCase(), value: code })),
];

const finishItems = computed(() => [
  { label: '全部卡图位置', value: allFilterValue },
  { label: '默认卡图', value: 'default' },
  ...(workspace.value?.availableFinishes ?? []).map(code => ({
    label: `工艺卡图：${finishLabel(code)}`,
    value: code,
  })),
]);

const canDownload = computed(() => Boolean(
  workspace.value?.imageRootConfigured
  && workspace.value?.sourceTemplateAvailable,
));

const loadedHasSlotFilter = ref(false);

/** Builds the stable row key for one print view. */
function printKey(print: WorkspacePrint): string {
  return `${print.cardId}:${print.set}:${print.number}:${print.lang}`;
}

/** Counts targets without a locally displayable image. */
function missingTargetCount(print: WorkspacePrint): number {
  return print.targets.filter(target => !target.ready).length;
}

/** Labels one image slot in product language. */
function targetLabel(target: WorkspaceTarget): string {
  if (target.slotKind === 'default') {
    return '默认卡图';
  }
  if (target.slotKind === 'finish') {
    return `工艺卡图：${finishLabel(target.finish)}`;
  }
  return '来源卡图';
}

/** Maps known CardCorpus finish codes to readable names. */
function finishLabel(finish: string | null): string {
  switch (finish) {
  case 'non_holo': return '普通';
  case 'holo': return '闪卡';
  case 'reverse_holo': return '逆闪';
  case 'reverse_cosmos_holo': return '特殊逆闪';
  case 'poke_ball': return '精灵球闪';
  case 'master_ball': return '大师球闪';
  case 'unknown': return '未知工艺';
  default: return finish ?? '未指定';
  }
}

/** Explains why one target has no preview image. */
function targetPlaceholder(target: WorkspaceTarget): string {
  return target.sourcePictureId ? '尚未下载' : '来源没有正面图';
}

/** Summarizes the local availability of one target image. */
function targetStatus(target: WorkspaceTarget): string {
  if (!target.sourcePictureId && !target.hasManual) {
    return '来源无图';
  }
  if (target.fallback) {
    return '回退显示默认卡图';
  }
  if (target.ready && target.sourceReady) {
    return '卡图已就绪';
  }
  if (target.ready) {
    return '已有本地卡图';
  }
  if (target.sourceReady) {
    return '本地已有来源卡图';
  }
  return '尚未下载';
}

/** Opens the enlarged preview dialog for one target image. */
function openPreview(print: WorkspacePrint, target: WorkspaceTarget): void {
  if (!target.previewDataUrl) {
    return;
  }
  previewImage.value = {
    title: `${print.cardName ?? print.cardId} · ${targetLabel(target)}`,
    src:   target.previewDataUrl,
  };
  previewOpen.value = true;
}

/** Loads prints and targets matching the current filter. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  const finish = form.finish !== allFilterValue ? form.finish : undefined;
  const lang = form.lang !== allFilterValue ? form.lang : undefined;
  const missingOnly = form.missingOnly ? true : undefined;
  try {
    workspace.value = await orpc.pokemon.getCardImageWorkspace({
      lang,
      set:    form.set.trim() || undefined,
      number: form.number.trim() || undefined,
      finish,
      missingOnly,
      limit:  20,
    }) as Workspace;
    loadedHasSlotFilter.value = finish != null || missingOnly === true;
  } catch {
    error.value = '无法读取卡图信息，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Downloads one target's current source image and refreshes its preview. */
async function download(target: WorkspaceTarget): Promise<void> {
  if (downloadingTargetId.value != null) {
    return;
  }
  downloadingTargetId.value = target.targetId;
  try {
    const result = await orpc.pokemon.downloadCardImageTarget({ targetId: target.targetId });
    toast.add({
      title: result.status === 'skipped' ? '卡图已就绪，已跳过下载' : '卡图已下载',
      color: 'success',
    });
    await load();
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : '';
    toast.add({
      title:       '下载失败',
      description: message && /[\u3400-\u9fff]/.test(message) ? message : '请检查网络和图片设置后重试。',
      color:       'error',
    });
  } finally {
    downloadingTargetId.value = null;
  }
}

onMounted(load);
</script>
