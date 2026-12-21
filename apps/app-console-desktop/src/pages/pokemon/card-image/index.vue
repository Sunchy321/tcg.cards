<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-image" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">单图管理</h1>
        <UButton
          class="ml-auto"
          label="图片设置"
          icon="i-lucide-settings"
          color="neutral"
          variant="ghost"
          to="/settings/games/pokemon"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        查看印刷版本的默认卡图与工艺卡图，并逐张下载本地正面图。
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
        <UFormField label="系列" class="w-56">
          <UInput v-model="form.set" placeholder="系列标识" autocomplete="off" spellcheck="false" />
        </UFormField>
        <UFormField label="编号" class="w-44">
          <UInput v-model="form.number" placeholder="如 025/165" autocomplete="off" spellcheck="false" />
        </UFormField>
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
          仅显示前 {{ workspace.prints.length }} 个结果，可通过系列或编号缩小范围。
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
              </div>
            </template>

            <div v-if="print.targets.length === 0" class="text-sm text-muted">
              该印刷没有可用的卡图位置。
            </div>
            <div v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div
                v-for="target in print.targets"
                :key="target.targetId"
                class="flex flex-col gap-3 rounded-lg border border-default p-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="text-sm font-medium">{{ targetLabel(target) }}</span>
                  <UBadge
                    v-if="target.hasManual"
                    label="人工图"
                    color="info"
                    variant="soft"
                    size="xs"
                  />
                </div>
                <div class="flex h-44 items-center justify-center overflow-hidden rounded-md bg-elevated">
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
                </div>
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs text-muted">{{ targetStatus(target) }}</span>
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

definePageMeta({ layout: 'admin', title: '单图管理' });

const toast = useToast();
const workspace = ref<Workspace | null>(null);
const loading = ref(false);
const error = ref('');
const downloadingTargetId = ref<string | null>(null);
const form = reactive({
  lang:   '',
  set:    '',
  number: '',
});

const langItems = [
  { label: '全部语言', value: '' },
  ...mainLocale.options.map(code => ({ label: code.toUpperCase(), value: code })),
];

const canDownload = computed(() => Boolean(
  workspace.value?.imageRootConfigured
  && workspace.value?.sourceTemplateAvailable,
));

/** Builds the stable row key for one print view. */
function printKey(print: WorkspacePrint): string {
  return `${print.cardId}:${print.set}:${print.number}:${print.lang}`;
}

/** Labels one image slot in product language. */
function targetLabel(target: WorkspaceTarget): string {
  if (target.slotKind === 'default') return '默认卡图';
  if (target.slotKind === 'finish') return `工艺卡图：${finishLabel(target.finish)}`;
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
  if (!target.sourcePictureId) return '来源无图';
  if (target.ready && target.sourceReady) return '卡图已就绪';
  if (target.ready) return '已有本地卡图';
  if (target.sourceReady) return '本地已有来源卡图';
  return '尚未下载';
}

/** Loads prints and targets matching the current filter. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    workspace.value = await orpc.pokemon.getCardImageWorkspace({
      lang:   form.lang || undefined,
      set:    form.set.trim() || undefined,
      number: form.number.trim() || undefined,
      limit:  20,
    }) as Workspace;
  } catch {
    error.value = '无法读取卡图信息，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Downloads one target's current source image and refreshes its preview. */
async function download(target: WorkspaceTarget): Promise<void> {
  if (downloadingTargetId.value != null) return;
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
      title: '下载失败',
      description: message && /[\u3400-\u9fff]/.test(message) ? message : '请检查网络和图片设置后重试。',
      color: 'error',
    });
  } finally {
    downloadingTargetId.value = null;
  }
}

onMounted(load);
</script>
