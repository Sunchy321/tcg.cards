<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-clipboard-check" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">卡图待确认</h1>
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
          label="文件管理"
          icon="i-lucide-hard-drive"
          color="neutral"
          variant="ghost"
          to="/pokemon/card-image/files"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        处理来源更新、来源撤图后保留的图片，以及需要确认归属的卡图。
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

    <div class="flex items-center gap-2">
      <UButton
        label="刷新"
        icon="i-lucide-refresh-cw"
        color="neutral"
        variant="ghost"
        :loading="loading"
        @click="load"
      />
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />

    <div v-if="loading && !workspace" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-muted" />
    </div>

    <template v-else-if="workspace">
      <p v-if="workspace.reviews.length === 0" class="py-10 text-center text-sm text-muted">
        当前没有需要确认的卡图。
      </p>

      <template v-else>
        <p class="text-xs text-muted">
          共 {{ workspace.reviews.length }} 项待确认，请对比图片后选择要保留的内容。
        </p>
        <div class="space-y-4">
          <UCard v-for="review in workspace.reviews" :key="review.id">
            <template #header>
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span class="font-medium">{{ targetTitle(review) }}</span>
                <span v-if="targetMeta(review)" class="text-sm text-muted">{{ targetMeta(review) }}</span>
                <UBadge
                  v-if="review.printLang"
                  :label="review.printLang.toUpperCase()"
                  color="neutral"
                  variant="soft"
                  size="xs"
                />
                <span class="text-xs text-muted">{{ slotLabel(review) }}</span>
                <UBadge
                  class="ml-auto"
                  :label="reviewTitle(review)"
                  :color="review.kind === 'source_withdrawn' ? 'warning' : 'info'"
                  variant="soft"
                  size="xs"
                />
              </div>
            </template>

            <div class="space-y-4">
              <div class="grid gap-4" :class="review.kind === 'source_update_conflict' ? 'md:grid-cols-2' : ''">
                <div class="rounded-lg border border-default p-3">
                  <p class="text-sm font-medium">当前图片</p>
                  <div class="mt-2 flex h-56 items-center justify-center overflow-hidden rounded-md bg-elevated">
                    <img
                      v-if="review.currentPreviewDataUrl"
                      :src="review.currentPreviewDataUrl"
                      :alt="`${targetTitle(review)} 当前图片`"
                      class="h-full w-full object-contain"
                    >
                    <div v-else class="flex flex-col items-center gap-1 px-3 text-center text-xs text-muted">
                      <UIcon name="i-lucide-image-off" class="size-5" />
                      <span>{{ review.currentReady ? '当前图片无法预览' : '当前图片文件尚未就绪' }}</span>
                    </div>
                  </div>
                </div>

                <div v-if="review.kind === 'source_update_conflict'" class="rounded-lg border border-default p-3">
                  <p class="text-sm font-medium">新的来源图片</p>
                  <div class="mt-2 flex h-56 items-center justify-center overflow-hidden rounded-md bg-elevated">
                    <img
                      v-if="review.candidatePreviewDataUrl"
                      :src="review.candidatePreviewDataUrl"
                      :alt="`${targetTitle(review)} 新的来源图片`"
                      class="h-full w-full object-contain"
                    >
                    <div v-else class="flex flex-col items-center gap-1 px-3 text-center text-xs text-muted">
                      <UIcon name="i-lucide-image" class="size-5" />
                      <span>{{ review.candidateReady ? '新的来源图片无法预览' : '新的来源图片尚未下载' }}</span>
                    </div>
                  </div>
                  <div
                    v-if="!review.candidateReady && review.candidateSourcePictureId"
                    class="mt-3 flex justify-end"
                  >
                    <UButton
                      size="sm"
                      label="下载来源图片"
                      icon="i-lucide-download"
                      :loading="busyReviewId === review.id && busyAction === 'download'"
                      :disabled="busyReviewId != null"
                      @click="downloadCandidate(review)"
                    />
                  </div>
                </div>
              </div>

              <p class="text-xs text-muted">{{ reviewDescription(review) }}</p>

              <div
                v-if="review.kind === 'association_ambiguous'"
                class="space-y-2 rounded-lg border border-default p-3"
              >
                <p class="text-sm font-medium">选择图片所属的印刷位置</p>
                <p v-if="review.candidates.length === 0" class="text-xs text-muted">
                  当前没有可选择的印刷位置。
                </p>
                <div v-else class="grid gap-2 md:grid-cols-2">
                  <UButton
                    v-for="(candidate, index) in review.candidates"
                    :key="candidate.targetId ?? `${review.id}-${index}`"
                    :label="candidateLabel(candidate)"
                    icon="i-lucide-check"
                    color="neutral"
                    variant="outline"
                    block
                    :loading="busyReviewId === review.id && busyAction === 'assign_target'"
                    :disabled="busyReviewId != null || candidate.targetId == null"
                    @click="assign(review, candidate)"
                  />
                </div>
              </div>

              <div class="flex flex-wrap items-center justify-end gap-2">
                <template v-if="review.kind === 'source_update_conflict'">
                  <UButton
                    label="保留人工图片"
                    icon="i-lucide-image"
                    color="neutral"
                    variant="outline"
                    :loading="busyReviewId === review.id && busyAction === 'keep_manual'"
                    :disabled="!review.candidateReady || busyReviewId != null"
                    @click="resolve(review, 'keep_manual')"
                  />
                  <UButton
                    label="采用来源图片"
                    icon="i-lucide-check"
                    :loading="busyReviewId === review.id && busyAction === 'use_source'"
                    :disabled="!review.candidateReady || busyReviewId != null"
                    @click="resolve(review, 'use_source')"
                  />
                </template>
                <UButton
                  v-else-if="review.kind === 'source_withdrawn'"
                  label="保留当前图片"
                  icon="i-lucide-check"
                  :loading="busyReviewId === review.id && busyAction === 'keep_current'"
                  :disabled="busyReviewId != null"
                  @click="resolve(review, 'keep_current')"
                />
              </div>

              <p
                v-if="review.kind === 'source_update_conflict' && !review.candidateReady"
                class="text-right text-xs text-warning"
              >
                来源图片下载完成后即可对比并选择。
              </p>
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
  ReviewCandidate,
  ReviewItem,
  ReviewWorkspace,
} from '@tcg-cards/model/pokemon/card-image';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '卡图待确认' });

/** Resolution action accepted by the pending card-image page. */
type ReviewAction = 'download' | 'keep_manual' | 'use_source' | 'keep_current' | 'assign_target';

const toast = useToast();
const workspace = ref<ReviewWorkspace | null>(null);
const loading = ref(false);
const error = ref('');
const busyReviewId = ref<string | null>(null);
const busyAction = ref<ReviewAction | null>(null);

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

/** Labels the image slot of one pending review in product language. */
function slotLabel(review: ReviewItem): string {
  if (review.slotKind === 'default') {
    return '默认卡图';
  }
  if (review.slotKind === 'finish') {
    return `工艺卡图：${finishLabel(review.finish)}`;
  }
  return '来源卡图';
}

/** Shows the card name or print locator as the review heading. */
function targetTitle(review: ReviewItem): string {
  return review.cardName ?? review.printCardId ?? '未关联印刷的卡图';
}

/** Joins the available set and card number parts for one review heading. */
function targetMeta(review: ReviewItem): string {
  const parts: string[] = [];
  if (review.printSet) {
    parts.push(review.printSet);
  }
  if (review.printNumber) {
    parts.push(review.printNumber);
  }
  return parts.join(' · ');
}

/** Labels one candidate print position for manual ownership confirmation. */
function candidateLabel(candidate: ReviewCandidate): string {
  const parts: string[] = [];
  if (candidate.printLang) {
    parts.push(candidate.printLang.toUpperCase());
  }
  if (candidate.printSet) {
    parts.push(candidate.printSet);
  }
  if (candidate.printNumber) {
    parts.push(candidate.printNumber);
  }
  if (candidate.slotKind === 'default') {
    parts.push('默认卡图');
  } else if (candidate.slotKind === 'finish') {
    parts.push(`工艺卡图：${finishLabel(candidate.finish)}`);
  } else {
    parts.push('来源卡图');
  }
  return parts.join(' · ');
}

/** Labels the situation described by one pending review in product language. */
function reviewTitle(review: ReviewItem): string {
  if (review.kind === 'source_update_conflict') {
    return '来源图片有更新';
  }
  if (review.kind === 'source_withdrawn') {
    return '来源图片已撤下';
  }
  return '图片归属待确认';
}

/** Explains what the maintainer needs to decide for one pending review. */
function reviewDescription(review: ReviewItem): string {
  if (review.kind === 'source_update_conflict') {
    return '来源提供了新的正面图。当前展示的是人工图片，请对比两张图片后选择要保留的内容。';
  }
  if (review.kind === 'source_withdrawn') {
    return '来源已不再提供这张正面图，当前图片会继续保留。确认后可将此项标记为已处理。';
  }
  return '资料更新后，这张图片可能对应多个印刷位置。请确认它属于哪一版卡牌，确认后图片会归到所选印刷。';
}

/** Extracts a maintainer-readable message from one review-operation failure. */
function reviewErrorMessage(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : '';
  return message && /[\u3400-\u9fff]/.test(message) ? message : fallback;
}

/** Loads pending reviews and their comparison previews from the desktop runtime. */
async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    workspace.value = await orpc.pokemon.getCardImageReviews() as ReviewWorkspace;
  } catch {
    error.value = '无法读取待确认的卡图，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Downloads the candidate source image for one pending update conflict. */
async function downloadCandidate(review: ReviewItem): Promise<void> {
  if (busyReviewId.value != null) {
    return;
  }
  busyReviewId.value = review.id;
  busyAction.value = 'download';
  try {
    const result = await orpc.pokemon.downloadCardImageTarget({ targetId: review.targetId });
    toast.add({
      title: result.status === 'skipped' ? '来源图片已就绪' : '来源图片已下载',
      color: 'success',
    });
    await load();
  } catch (cause) {
    toast.add({
      title:       '下载失败',
      description: reviewErrorMessage(cause, '请检查网络和图片设置后重试。'),
      color:       'error',
    });
  } finally {
    busyReviewId.value = null;
    busyAction.value = null;
  }
}

/** Assigns one ambiguous image to its chosen print position and refreshes the list. */
async function assign(review: ReviewItem, candidate: ReviewCandidate): Promise<void> {
  if (busyReviewId.value != null || candidate.targetId == null) {
    return;
  }
  busyReviewId.value = review.id;
  busyAction.value = 'assign_target';
  try {
    await orpc.pokemon.resolveCardImageReview({
      reviewId:          review.id,
      resolution:        'assign_target',
      candidateTargetId: candidate.targetId,
    });
    toast.add({ title: '已将图片归到所选印刷', color: 'success' });
    await load();
  } catch (cause) {
    toast.add({
      title:       '处理失败',
      description: reviewErrorMessage(cause, '请刷新后重试。'),
      color:       'error',
    });
    await load();
  } finally {
    busyReviewId.value = null;
    busyAction.value = null;
  }
}

/** Records one maintainer decision for a pending review and refreshes the list. */
async function resolve(
  review: ReviewItem,
  resolution: 'keep_manual' | 'use_source' | 'keep_current',
): Promise<void> {
  if (busyReviewId.value != null) {
    return;
  }
  busyReviewId.value = review.id;
  busyAction.value = resolution;
  try {
    await orpc.pokemon.resolveCardImageReview({
      reviewId: review.id,
      resolution,
    });
    const title = resolution === 'keep_manual'
      ? '已保留人工图片'
      : resolution === 'use_source'
        ? '已采用来源图片'
        : '已保留当前图片';
    toast.add({ title, color: 'success' });
    await load();
  } catch (cause) {
    toast.add({
      title:       '处理失败',
      description: reviewErrorMessage(cause, '请刷新后重试。'),
      color:       'error',
    });
    await load();
  } finally {
    busyReviewId.value = null;
    busyAction.value = null;
  }
}

onMounted(load);
</script>
