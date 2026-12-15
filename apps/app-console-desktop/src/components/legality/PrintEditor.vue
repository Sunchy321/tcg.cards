<template>
  <div class="desktop-page min-h-full space-y-6 p-5">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-xl font-semibold text-highlighted">万智牌印张规则</h1>
        <p class="mt-1 text-sm text-muted">整体规则影响所有赛制；赛制规则只影响所选赛制的资格判断。</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton label="返回卡牌规则" icon="i-lucide-arrow-left" color="neutral" variant="soft" to="/magic/legality" />
        <UButton label="单卡试算" icon="i-lucide-flask-conical" color="neutral" variant="soft" :disabled="loading" @click="trialOpen = true" />
        <UButton label="保存" icon="i-lucide-save" :loading="saving" :disabled="loading || !dirty" @click="save" />
      </div>
    </header>

    <UAlert v-if="error" color="error" variant="soft" title="操作未完成" :description="error" />
    <div v-if="loading" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-muted" />
    </div>

    <UCard v-else>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-semibold">印张规则</h2>
            <p class="mt-1 text-xs text-muted">整体规则优先；各范围内按顺序判断。</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton label="添加整体规则" icon="i-lucide-plus" color="warning" size="sm" @click="addOverallRule" />
            <UButton label="添加赛制规则" icon="i-lucide-plus" color="info" size="sm" @click="addFormatRule" />
          </div>
        </div>
      </template>

      <div class="space-y-2">
        <VueDraggable v-model="orderedRules" handle=".drag-handle" :animation="150" class="space-y-2" @move="canMoveRule">
          <div v-for="(rule, index) in orderedRules" :key="rule.id" :data-rule-mode="rule.mode" class="rounded-lg border border-info/30 bg-info/5 p-2.5">
            <div class="flex items-start gap-2">
              <button type="button" class="drag-handle mt-1 cursor-grab text-muted" :aria-label="`拖动第 ${index + 1} 条规则`">
                <UIcon name="i-lucide-grip-vertical" class="size-4" />
              </button>
              <UBadge :label="rule.mode === 'overall' ? '整体' : '赛制'" :color="rule.mode === 'overall' ? 'warning' : 'info'" variant="soft" size="sm" class="mt-0.5 shrink-0" />
              <div class="min-w-0 flex-1 space-y-3">
                <div class="flex flex-wrap items-center gap-2">
                  <UFormField class="w-52 shrink-0">
                    <UInput v-model="rule.slug" aria-label="规则标识" placeholder="rule-name" size="sm" class="w-full" />
                  </UFormField>
                  <USelect
                    v-if="rule.mode === 'format'"
                    v-model="rule.format"
                    :items="formatOptions"
                    value-key="value"
                    aria-label="适用赛制"
                    size="sm"
                    class="w-48 shrink-0"
                  />
                  <UButton
                    :label="editing.has(rule.id) ? '折叠编辑' : '编辑条件'"
                    :icon="editing.has(rule.id) ? 'i-lucide-chevron-up' : 'i-lucide-pencil'"
                    color="neutral"
                    variant="link"
                    size="xs"
                    @click="toggleCondition(rule.id)"
                  />
                </div>
                <div v-if="editing.has(rule.id)" class="space-y-2 border-t border-default/70 pt-3">
                  <p class="text-sm text-highlighted">{{ conditionDescription(rule.payload.condition) }}</p>
                  <div class="flex justify-end">
                    <UButton
                      v-if="!rule.payload.condition"
                      label="添加条件"
                      icon="i-lucide-plus"
                      color="neutral"
                      variant="soft"
                      size="xs"
                      @click="rule.payload.condition = emptyCondition()"
                    />
                    <UButton v-else label="移除条件" color="neutral" variant="ghost" size="xs" @click="delete rule.payload.condition" />
                  </div>
                  <ConditionEditor
                    v-if="rule.payload.condition"
                    :model-value="rule.payload.condition"
                    :fields="printFields"
                    scope="print"
                    :format-allowed="false"
                    :search="search"
                    :resolve="resolve"
                    @update:model-value="rule.payload.condition = $event"
                  />
                </div>
              </div>
              <UButton icon="i-lucide-trash-2" :aria-label="`删除第 ${index + 1} 条规则`" color="error" variant="ghost" size="xs" class="shrink-0" @click="removeRule(rule.id)" />
            </div>
          </div>
        </VueDraggable>
        <p v-if="form.rules.length === 0" class="py-8 text-center text-sm text-muted">还没有印张规则。</p>
      </div>
    </UCard>

    <UModal v-model:open="trialOpen" title="单卡试算" class="sm:max-w-2xl">
      <template #body>
        <div class="space-y-4">
          <UFormField label="选择卡牌">
            <CardSearchSelect v-model="cardId" placeholder="搜索卡牌" :search="search" :resolve="resolve" />
          </UFormField>
          <p v-if="previewing" role="status" class="text-sm text-muted">正在试算…</p>
          <UAlert v-if="previewError" color="error" variant="soft" title="试算未完成" :description="previewError" />
          <div v-if="result" class="space-y-2">
            <div class="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              <span>卡牌状态</span>
              <UBadge v-if="typeof result.legalities === 'string'" :label="`整体 · ${statusName(result.legalities)}`" :color="statusColor(result.legalities)" variant="soft" />
              <span v-else class="text-muted">按赛制计算</span>
            </div>
            <div class="space-y-1.5 border-t border-default pt-3">
              <h3 class="text-sm font-medium">印张状态</h3>
              <div v-if="result.prints.length" class="space-y-1.5">
                <div v-for="print in result.prints" :key="`${print.set}:${print.number}:${print.lang}:${print.source}`" class="flex items-start justify-between gap-3 rounded-lg border border-default px-3 py-2 text-sm">
                  <span class="min-w-0 truncate">{{ print.set }} #{{ print.number }} · {{ print.lang }}</span>
                  <div class="flex flex-wrap justify-end gap-1.5">
                    <UBadge v-if="typeof print.legalities === 'string'" :label="`整体 · ${statusName(print.legalities)}`" :color="statusColor(print.legalities)" variant="soft" />
                    <template v-else-if="Object.keys(print.legalities).length">
                      <UBadge v-for="(status, formatId) in print.legalities" :key="formatId" :label="`${formatName(formatId)} · ${statusName(status)}`" :color="statusColor(status)" variant="soft" />
                    </template>
                    <UBadge v-else-if="savedCardConfig?.formats.length === 0" label="未选择赛制" color="neutral" variant="soft" />
                    <UBadge v-else label="正常" color="success" variant="soft" />
                  </div>
                </div>
              </div>
              <p v-else class="text-sm text-muted">这张牌没有印张记录。</p>
            </div>
            <div v-if="typeof result.legalities !== 'string'" class="space-y-1.5">
              <div v-for="(status, formatId) in result.legalities" :key="formatId" class="flex items-center justify-between gap-2 rounded-lg border border-default px-3 py-2 text-sm">
                <span>{{ formatName(formatId) }}</span>
                <span class="flex items-center gap-2">
                  <UBadge :label="statusName(status)" :color="statusColor(status)" variant="soft" />
                  <UIcon v-if="result.fallbackFormats.includes(String(formatId))" name="i-lucide-triangle-alert" class="text-amber-600" title="没有规则命中" />
                </span>
              </div>
              <p v-if="Object.keys(result.legalities).length === 0" class="text-sm text-muted">请先选择参与计算的赛制。</p>
            </div>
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

import type { Config, PrintRule } from '@tcg-cards/model/legality/config';
import type { Condition, Field } from '@tcg-cards/model/legality/condition';
import { assertUniqueRuleSlugs, uniqueRuleSlug } from '@tcg-cards/shared/legality/slug';

import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import ConditionEditor from '~/components/legality/ConditionEditor.vue';
import { orpc } from '~/lib/orpc';

/** One print result returned by the single-card calculation. */
type PreviewPrint = { set: string, number: string, lang: string, source: string, legalities: string | Record<string, string> };

/** Card-level and print-level results displayed together in the trial. */
type PreviewResult = {
  legalities:      string | Record<string, string>;
  fallbackFormats: string[];
  prints:          PreviewPrint[];
};

const form = reactive<{ rules: PrintRule[] }>({ rules: [] });
const saved = ref('');
const fields = ref<Field[]>([]);
const formats = ref<{ formatId: string, name: string }[]>([]);
const savedCardConfig = ref<Config | null>(null);
const otherRuleSlugs = ref<string[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const editing = ref(new Set<string>());
const trialOpen = ref(false);
const cardId = ref('');
const previewing = ref(false);
const previewError = ref('');
const result = ref<PreviewResult | null>(null);
let previewVersion = 0;

const api = orpc.magic.legality;
const dirty = computed(() => JSON.stringify(form.rules) !== saved.value);
const printFields = computed(() => fields.value.filter(field => field.scope === 'print'));
const formatOptions = computed(() => formats.value.map(format => ({ label: format.name, value: format.formatId })));
const orderedRules = computed<PrintRule[]>({
  get: () => [
    ...form.rules.filter(rule => rule.mode === 'overall'),
    ...form.rules.filter(rule => rule.mode === 'format'),
  ],
  set: rules => {
    form.rules = rules;
  },
});

const labels: Record<string, string> = {
  'legal':               '可用', 'banned':              '禁用', 'unavailable':         '不可用', 'restricted':          '限制', 'suspended':           '暂停',
  'banned-as-commander': '指挥官禁用', 'banned-as-companion': '行侣禁用', 'banned-in-bo1':       '单局禁用',
  'game-changer':        '主宰牌', 'score':               '计分', 'banned-in-card-pool': '牌池禁用', 'banned-in-deck':      '牌组禁用', 'minor':               '次要',
};

/** Searches local Magic cards for the trial. */
const search = (query: string, format: string) => orpc.magic.announcement.searchCards({ q: query, format: format || undefined });

/** Resolves selected Magic card names for the trial. */
const resolve = (ids: string[]) => orpc.magic.announcement.resolveCardNames({ cardIds: ids });

/** Returns a condition that starts from a print-level field. */
function emptyCondition(): Condition {
  const field = printFields.value[0];
  return { kind: 'compare', field: field?.id ?? 'print.set', operator: 'eq', value: '' };
}

/** Describes a condition using the labels shown in the editor. */
function conditionDescription(node: Condition | undefined): string {
  if (!node) {
    return '所有印张';
  }
  if (node.kind === 'and' || node.kind === 'or') {
    const joiner = node.kind === 'and' ? '，并且' : '，或者';
    return `（${node.children.map(conditionDescription).join(joiner)}）`;
  }
  if (node.kind === 'not') {
    return `排除${conditionDescription(node.child)}`;
  }
  if (node.kind === 'anyPrint' || node.kind === 'allPrint') {
    return conditionDescription(node.child);
  }
  if (node.kind === 'formatStatus') {
    return `${node.format} 状态为 ${node.status}`;
  }
  if (node.kind === 'pennyList') {
    return 'Penny 名单内';
  }
  if (node.kind === 'poolMember') {
    return '名单不存在';
  }
  if (node.kind === 'mechanicEnabled') {
    return '战棋机制已开启';
  }
  if (node.kind === 'derivable') {
    return '此条件不适用于印张';
  }

  const field = printFields.value.find(item => item.id === node.field)?.label ?? '印张';
  const comparison: Record<string, string> = {
    eq:              '等于', ne:              '不等于', in:              '属于', notIn:           '不属于', contains:        '包含', notContains:     '不包含',
    lt:              '早于', lte:             '不晚于', gt:              '晚于', gte:             '不早于', lteToday:        '已发行', gtToday:         '尚未发行',
    inFormatSets:    '属于当前赛制', notInFormatSets: '不属于当前赛制',
  };
  const operator = comparison[node.operator] ?? '等于';
  if (['lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets'].includes(node.operator)) {
    return `${field}${operator}`;
  }
  const value = Array.isArray(node.value) ? node.value.join('、') : node.value;
  return `${field}${operator}${value || '待填写'}`;
}

/** Adds a rule that affects every format. */
function addOverallRule() {
  const id = crypto.randomUUID();
  form.rules.push({ id, slug: uniqueRuleSlug(id, configuredRuleSlugs()), mode: 'overall', payload: { condition: emptyCondition() } });
}

/** Adds a rule that affects one available format. */
function addFormatRule() {
  const format = savedCardConfig.value?.formats[0] ?? formats.value[0]?.formatId;
  if (!format) {
    return;
  }
  const id = crypto.randomUUID();
  form.rules.push({ id, slug: uniqueRuleSlug(id, configuredRuleSlugs()), mode: 'format', format, payload: { condition: emptyCondition() } });
}

/** Keeps overall rules above format rules and reorders only within each scope. */
function canMoveRule(event: MoveEvent) {
  const draggedMode = event.dragged.dataset.ruleMode;
  const related = event.related.closest<HTMLElement>('[data-rule-mode]');
  const relatedMode = related?.dataset.ruleMode;
  if (!relatedMode || draggedMode === relatedMode) {
    return true;
  }
  if (draggedMode === 'overall' && relatedMode === 'format') {
    return event.willInsertAfter === false;
  }
  if (draggedMode === 'format' && relatedMode === 'overall') {
    return event.willInsertAfter === true;
  }
  return false;
}

/** Removes a rule from the unsaved list. */
function removeRule(id: string) {
  form.rules = form.rules.filter(rule => rule.id !== id);
  const next = new Set(editing.value);
  next.delete(id);
  editing.value = next;
}

/** Expands or collapses one rule's condition editor. */
function toggleCondition(id: string) {
  const next = new Set(editing.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  editing.value = next;
}

/** Returns the localized label for one state. */
function statusName(status: string) {
  return labels[status] ?? status;
}

/** Chooses a status color for the trial result. */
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

/** Returns slugs already used by card and comparison rules. */
function configuredRuleSlugs(): string[] {
  const config = savedCardConfig.value;
  return [
    ...(config?.overallRules.map(rule => rule.slug) ?? []),
    ...(config?.rules.map(rule => rule.slug) ?? []),
    ...otherRuleSlugs.value,
    ...form.rules.map(rule => rule.slug),
  ];
}

/** Loads saved print rules and card rules used by the independent trial. */
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [data, rules, exceptions] = await Promise.all([
      api.load(),
      api.loadPrintRules(),
      api.loadComparisonExceptions(),
    ]);
    fields.value = data.fields;
    formats.value = data.formats;
    savedCardConfig.value = data.config;
    otherRuleSlugs.value = exceptions.map(exception => exception.slug);
    form.rules = rules;
    saved.value = JSON.stringify(rules);
  } catch {
    error.value = '无法读取印张规则，请稍后重试。';
  } finally {
    loading.value = false;
  }
}

/** Saves only the independent print rule list. */
async function save() {
  saving.value = true;
  error.value = '';
  try {
    assertUniqueRuleSlugs(configuredRuleSlugs());
    const rules = await api.savePrintRules(form.rules);
    form.rules = rules;
    saved.value = JSON.stringify(rules);
  } catch {
    error.value = '无法保存印张规则，请检查条件后重试。';
  } finally {
    saving.value = false;
  }
}

/** Recalculates the selected card with saved card rules and unsaved print rules. */
async function preview() {
  const version = ++previewVersion;
  result.value = null;
  previewError.value = '';
  if (!cardId.value || !savedCardConfig.value) {
    previewing.value = false;
    return;
  }
  previewing.value = true;
  try {
    const value = await api.preview({ cardId: cardId.value, config: savedCardConfig.value, printRules: form.rules });
    if (version === previewVersion) {
      result.value = value;
    }
  } catch {
    if (version === previewVersion) {
      previewError.value = '无法完成试算，请检查规则后重试。';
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
