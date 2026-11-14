<template>
  <div class="desktop-page min-h-full space-y-6 p-5">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-xl font-semibold text-highlighted">{{ title }}可用性</h1>
        <p class="mt-1 text-sm text-muted">选择要展示的赛制，按顺序设置卡牌状态，并试算结果。</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          label="赛制配置"
          icon="i-lucide-list-filter"
          color="neutral"
          variant="soft"
          :disabled="loading"
          @click="openFormats"
        />
        <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" :disabled="loading" @click="trialOpen = true" />
        <UButton label="保存" icon="i-lucide-save" :loading="saving" :disabled="loading || !dirty" @click="save" />
      </div>
    </header>

    <UAlert v-if="error" color="error" variant="soft" title="操作未完成" :description="error" />
    <div v-if="loading" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
    </div>

    <template v-else>
      <div class="space-y-5">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-48">
                <h2 class="font-semibold">状态规则</h2>
                <p class="mt-1 text-xs text-muted">整体规则优先；各组内按顺序判断。</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton label="添加整体规则" icon="i-lucide-plus" color="warning" size="sm" @click="addOverallRule" />
                <UButton label="添加赛制规则" icon="i-lucide-plus" color="info" size="sm" @click="addRule" />
              </div>
            </div>
          </template>
          <div class="space-y-3">
            <VueDraggable v-model="orderedRules" handle=".drag-handle" :animation="150" class="space-y-2" @move="canMoveRule">
              <div
                v-for="item in orderedRules"
                :key="`${item.kind}:${item.rule.id}`"
                :data-rule-kind="item.kind"
                class="flex items-start gap-2 rounded-lg border p-2.5"
                :class="item.kind === 'overall' ? 'border-warning/40 bg-warning/5' : 'border-info/30 bg-info/5'"
              >
                <div class="flex shrink-0 flex-col items-center gap-1">
                  <button type="button" class="drag-handle cursor-grab text-muted" :aria-label="item.kind === 'overall' ? '拖动整体规则' : '拖动赛制规则'">
                    <UIcon name="i-lucide-grip-vertical" class="size-4" />
                  </button>
                  <UButton
                    icon="i-lucide-trash-2"
                    :aria-label="item.kind === 'overall' ? '删除整体规则' : '删除赛制规则'"
                    color="error"
                    variant="ghost"
                    size="xs"
                    @click="requestDelete(item)"
                  />
                </div>

                <UBadge class="mt-0.5 shrink-0" :label="item.kind === 'overall' ? '整体' : '赛制'" :color="item.kind === 'overall' ? 'warning' : 'info'" variant="soft" size="sm" />

                <div class="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_9rem]">
                  <div class="min-w-0 space-y-2">
                    <UFormField label="适用卡牌">
                      <CardSearchSelect
                        :model-value="item.rule.cardIds.join(', ')"
                        multiple
                        placeholder="所有卡牌；搜索以限定卡牌"
                        :search="search"
                        :resolve="resolve"
                        @update:model-value="item.rule.cardIds = splitIds($event)"
                      />
                    </UFormField>
                    <div v-if="item.kind === 'format'" class="border-t border-default/70 pt-2">
                      <p class="mb-1 text-xs font-medium">适用赛制 <span class="font-normal text-muted">（未勾选时适用所有赛制）</span></p>
                      <div class="flex flex-wrap gap-x-3 gap-y-1">
                        <label v-for="format in formats" :key="format.formatId" class="flex items-center gap-1 text-xs">
                          <input type="checkbox" :checked="item.rule.formats.includes(format.formatId)" @change="toggleRuleFormat(item.rule, format.formatId)" >
                          {{ format.name }}
                        </label>
                      </div>
                    </div>
                  </div>

                  <UFormField :label="item.kind === 'overall' ? '整体状态' : '结果状态'" class="w-36 sm:justify-self-end">
                    <USelect v-model="item.rule.status" :items="statusOptions" value-key="value" size="sm" class="w-full" />
                  </UFormField>
                </div>
              </div>
            </VueDraggable>

            <div class="flex items-center gap-2 rounded-lg border border-default bg-default p-2.5">
              <UIcon name="i-lucide-grip-vertical" class="size-4 shrink-0 text-dimmed" aria-hidden="true" />
              <UBadge label="未命中" color="neutral" variant="soft" size="sm" />
              <UFormField label="结果状态" class="w-36">
                <USelect model-value="unavailable" :items="statusOptions" value-key="value" size="sm" class="w-full" disabled />
              </UFormField>
              <p class="pt-4 text-xs text-muted">固定结果；没有规则命中时使用。</p>
            </div>
          </div>
        </UCard>
      </div>
    </template>

    <UModal v-model:open="deleteConfirmOpen" title="确认删除规则" class="sm:max-w-sm">
      <template #body>
        <p>{{ deleteTarget?.kind === 'overall' ? '确定删除这条整体规则吗？' : '确定删除这条赛制规则吗？' }}删除后点击“保存”生效。</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="ghost" @click="cancelDelete" />
          <UButton label="删除" color="error" @click="confirmDelete" />
        </div>
      </template>
    </UModal>

    <UModal
      :open="formatsOpen"
      title="赛制配置"
      class="sm:max-w-2xl"
      :dismissible="!formatsSaving"
      @update:open="handleFormatsOpenUpdate"
    >
      <template #body>
        <div class="space-y-4">
          <p class="text-sm text-muted">选择要展示并参与试算的赛制。</p>
          <div class="flex justify-end gap-2">
            <UButton label="全选" color="neutral" variant="soft" size="sm" :disabled="!formats.length || formatsSaving" @click="selectAllFormats" />
            <UButton label="全不选" color="neutral" variant="soft" size="sm" :disabled="!formats.length || formatsSaving" @click="clearFormats" />
          </div>
          <div v-if="formats.length" class="grid gap-2 sm:grid-cols-2">
            <label v-for="format in formats" :key="format.formatId" class="flex items-center gap-2 rounded-lg border border-default px-3 py-2 text-sm">
              <input type="checkbox" :checked="form.formats.includes(format.formatId)" :disabled="formatsSaving" @change="toggleFormat(format.formatId)" >
              {{ format.name }}
            </label>
          </div>
          <p v-else class="text-sm text-muted">当前没有可选赛制。</p>
          <p class="text-xs text-muted">已选择 {{ form.formats.length }} 项</p>
          <UAlert v-if="formatsError" color="error" variant="soft" title="赛制配置未能保存" :description="formatsError" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="保存并关闭" :loading="formatsSaving" :disabled="formatsSaving" @click="closeFormats" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="trialOpen" title="单卡试算" class="sm:max-w-2xl">
      <template #body>
        <div class="space-y-4">
          <UFormField label="选择卡牌">
            <CardSearchSelect v-model="cardId" placeholder="搜索卡牌" :search="search" :resolve="resolve" />
          </UFormField>
          <p v-if="previewing" role="status" class="text-sm text-muted">正在试算…</p>
          <UAlert v-if="previewError" color="error" variant="soft" title="试算未完成" :description="previewError" />
          <div v-if="result" class="space-y-2">
            <div v-if="result.overallStatus" class="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              <span>整体状态</span>
              <UBadge :label="statusName(result.overallStatus)" :color="statusColor(result.overallStatus)" variant="soft" />
            </div>
            <div v-for="(status, formatId) in result.legalities" :key="formatId" class="flex items-center justify-between gap-2 rounded-lg border border-default px-3 py-2 text-sm">
              <span>{{ formatName(formatId) }}</span>
              <span class="flex items-center gap-2">
                <UBadge :label="statusName(status)" :color="status === 'legal' ? 'success' : status === 'unavailable' ? 'neutral' : 'warning'" variant="soft" />
                <UIcon v-if="result.fallbackFormats.includes(String(formatId))" name="i-lucide-triangle-alert" class="text-amber-600" title="没有规则命中" />
              </span>
            </div>
            <p v-if="Object.keys(result.legalities).length === 0" class="text-sm text-muted">请先选择参与计算的赛制。</p>
          </div>
          <p v-else-if="!previewing && !previewError" class="text-sm text-muted">选择卡牌后查看当前规则的计算结果。</p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton label="关闭" color="neutral" variant="soft" @click="trialOpen = false" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { VueDraggable, type MoveEvent } from 'vue-draggable-plus';

import type { Config, Game, OverallRule, Rule } from '@tcg-cards/model/legality/config';

import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import { orpc } from '~/lib/orpc';

/** One card returned by the existing local search. */
type CardSearchResult = {
  cardId: string;
  nameEn: string | null;
  nameZh: string | null;
  set:    string | null;
  type:   string | null;
};

/** The readable name of an already selected card. */
type ResolvedCardName = Pick<CardSearchResult, 'cardId' | 'nameEn' | 'nameZh'>;

type OrderedRule
  = | { kind: 'overall', rule: OverallRule }
    | { kind: 'format', rule: Rule };
type DeleteTarget = { kind: 'overall', id: string } | { kind: 'format', id: string };

const props = defineProps<{
  game:    Game;
  title:   string;
  search:  (query: string, format: string) => Promise<CardSearchResult[]>;
  resolve: (ids: string[]) => Promise<ResolvedCardName[]>;
}>();

const api = computed(() => props.game === 'magic' ? orpc.magic.legality : orpc.hearthstone.legality);
const form = reactive<Config>({ formats: [], overallRules: [], rules: [] });
const orderedRules = computed<OrderedRule[]>({
  get: () => [
    ...form.overallRules.map(rule => ({ kind: 'overall' as const, rule })),
    ...form.rules.map(rule => ({ kind: 'format' as const, rule })),
  ],
  set: items => {
    form.overallRules = items.filter((item): item is Extract<OrderedRule, { kind: 'overall' }> => item.kind === 'overall').map(item => item.rule);
    form.rules = items.filter((item): item is Extract<OrderedRule, { kind: 'format' }> => item.kind === 'format').map(item => item.rule);
  },
});
const formats = ref<{ formatId: string, name: string }[]>([]);
const statuses = ref<string[]>([]);
const saved = ref('');
const savedFormats = ref<string[]>([]);
const loading = ref(true);
const saving = ref(false);
const formatsSaving = ref(false);
const formatsOpen = ref(false);
const trialOpen = ref(false);
const deleteConfirmOpen = ref(false);
const deleteTarget = ref<DeleteTarget | null>(null);
const error = ref('');
const formatsError = ref('');
const cardId = ref('');
const previewing = ref(false);
const previewError = ref('');
const result = ref<{ overallStatus: string | null, legalities: Record<string, string>, fallbackFormats: string[] } | null>(null);
let previewVersion = 0;

const labels: Record<string, string> = {
  legal:               '合法', banned:              '禁用', unavailable:         '不可用', restricted:          '限制', suspended:           '暂停',
  banned_as_commander: '指挥官禁用', banned_as_companion: '行侣禁用', banned_in_bo1:       '单局禁用',
  game_changer:        '主宰牌', score:               '计分', banned_in_card_pool: '牌池禁用', banned_in_deck:      '牌组禁用', minor:               '次要',
};

const dirty = computed(() => JSON.stringify(form) !== saved.value);
const formatSelectionDirty = computed(() => JSON.stringify(form.formats) !== JSON.stringify(savedFormats.value));
const statusOptions = computed(() => statuses.value.map(status => ({ label: statusName(status), value: status })));

/** Returns the product label for one status. */
function statusName(status: string) {
  return labels[status] ?? status;
}

/** Chooses a status color for the single-card result. */
function statusColor(status: string) {
  if (status === 'legal') {
    return 'success';
  }
  if (status === 'unavailable') {
    return 'neutral';
  }
  return 'warning';
}

/** Returns the localized name of one format. */
function formatName(id: string | number) {
  return formats.value.find(format => format.formatId === id)?.name ?? String(id);
}

/** Splits selected card identities into distinct IDs. */
function splitIds(value: string) {
  return [...new Set(value.split(',').map(id => id.trim()).filter(Boolean))];
}

/** Toggles a format in the overall result. */
function toggleFormat(id: string) {
  form.formats = form.formats.includes(id) ? form.formats.filter(value => value !== id) : [...form.formats, id];
}

/** Selects every format available to this game. */
function selectAllFormats() {
  form.formats = formats.value.map(format => format.formatId);
}

/** Clears the selected format scope. */
function clearFormats() {
  form.formats = [];
}

/** Opens the format dialog and clears any previous save error. */
function openFormats() {
  formatsError.value = '';
  formatsOpen.value = true;
}

/** Intercepts every dialog close path so format changes are saved first. */
function handleFormatsOpenUpdate(open: boolean) {
  if (open) {
    formatsOpen.value = true;
    return;
  }

  void closeFormats();
}

/** Saves only the selected formats, then closes the dialog on success. */
async function closeFormats() {
  if (formatsSaving.value) {
    return;
  }

  formatsError.value = '';
  if (!formatSelectionDirty.value) {
    formatsOpen.value = false;
    return;
  }

  formatsSaving.value = true;
  try {
    const value = await api.value.saveFormats({ formats: form.formats });
    savedFormats.value = [...value.formats];

    const savedConfig = JSON.parse(saved.value) as Config;
    savedConfig.formats = [...value.formats];
    saved.value = JSON.stringify(savedConfig);
    formatsOpen.value = false;
  } catch {
    formatsError.value = '请重试；当前选择仍保留在窗口中。';
  } finally {
    formatsSaving.value = false;
  }
}

/** Toggles one rule's format restriction. */
function toggleRuleFormat(rule: Rule, id: string) {
  rule.formats = rule.formats.includes(id) ? rule.formats.filter(value => value !== id) : [...rule.formats, id];
}

/** Keeps overall rules above format rules while allowing each group to reorder internally. */
function canMoveRule(event: MoveEvent) {
  const draggedKind = event.dragged.dataset.ruleKind;
  if (draggedKind !== 'overall' && draggedKind !== 'format') {
    return false;
  }

  const related = event.related.closest<HTMLElement>('[data-rule-kind]');
  const relatedKind = related?.dataset.ruleKind;
  if (relatedKind === draggedKind) {
    return true;
  }
  if (draggedKind === 'overall' && relatedKind === 'format') {
    return event.willInsertAfter === false;
  }
  if (draggedKind === 'format' && relatedKind === 'overall') {
    return event.willInsertAfter === true;
  }
  if (!related && event.related === event.to) {
    return draggedKind === 'format' || form.rules.length === 0;
  }

  return false;
}

/** Adds a rule applying to all cards and formats. */
function addRule() {
  form.rules.push({ id: crypto.randomUUID(), formats: [], cardIds: [], status: 'legal', payload: {} });
}

/** Adds an overall state rule that takes precedence over format rules. */
function addOverallRule() {
  form.overallRules.push({ id: crypto.randomUUID(), cardIds: [], status: 'unavailable', payload: {} });
}

/** Removes one rule without affecting the fixed fallback. */
function removeRule(id: string) {
  form.rules = form.rules.filter(rule => rule.id !== id);
}

/** Removes one overall state rule. */
function removeOverallRule(id: string) {
  form.overallRules = form.overallRules.filter(rule => rule.id !== id);
}

/** Opens a confirmation dialog for one rule. */
function requestDelete(item: OrderedRule) {
  deleteTarget.value = { kind: item.kind, id: item.rule.id };
  deleteConfirmOpen.value = true;
}

/** Removes the confirmed rule from the unsaved configuration. */
function confirmDelete() {
  const target = deleteTarget.value;
  if (target?.kind === 'overall') {
    removeOverallRule(target.id);
  } else if (target) {
    removeRule(target.id);
  }
  cancelDelete();
}

/** Closes the confirmation dialog without deleting. */
function cancelDelete() {
  deleteConfirmOpen.value = false;
  deleteTarget.value = null;
}

/** Loads selectable values and the game's saved rules. */
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const data = await api.value.load();
    formats.value = data.formats;
    statuses.value = data.statuses;
    form.formats = data.config.formats;
    savedFormats.value = [...data.config.formats];
    form.overallRules = data.config.overallRules;
    form.rules = data.config.rules;
    saved.value = JSON.stringify(form);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法读取配置';
  } finally {
    loading.value = false;
  }
}

/** Saves the current ordered rules after server validation. */
async function save() {
  saving.value = true;
  error.value = '';
  try {
    const value = await api.value.save({ formats: form.formats, overallRules: form.overallRules, rules: form.rules });
    saved.value = JSON.stringify(value);
    savedFormats.value = [...value.formats];
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '无法保存配置';
  } finally {
    saving.value = false;
  }
}

/** Recalculates with the unsaved form and discards older network replies. */
async function preview() {
  const version = ++previewVersion;
  result.value = null;
  previewError.value = '';
  if (!cardId.value) {
    previewing.value = false;
    return;
  }
  previewing.value = true;
  try {
    const value = await api.value.preview({ cardId: cardId.value, config: { formats: form.formats, overallRules: form.overallRules, rules: form.rules } });
    if (version === previewVersion) {
      result.value = value;
    }
  } catch (cause) {
    if (version === previewVersion) {
      previewError.value = cause instanceof Error ? cause.message : '无法试算';
    }
  } finally {
    if (version === previewVersion) {
      previewing.value = false;
    }
  }
}

watch([form, cardId], () => {
  void preview();
}, { deep: true });
onMounted(() => {
  void load();
});
</script>
