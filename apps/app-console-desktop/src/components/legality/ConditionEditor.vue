<template>
  <div class="space-y-2 rounded-lg border border-default bg-default/70 p-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <select class="rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.kind" @change="changeKind(($event.target as HTMLSelectElement).value)">
        <option value="compare">字段</option>
        <option value="and">并且</option>
        <option value="or">或者</option>
        <option value="not">排除</option>
        <option v-if="scope === 'card'" value="anyPrint">存在符合条件的印张</option>
        <option v-if="scope === 'card'" value="allPrint">每个印张都符合</option>
      </select>
      <UButton v-if="removable" icon="i-lucide-x" aria-label="移除条件" color="neutral" variant="ghost" size="xs" @click="$emit('remove')" />
    </div>

    <template v-if="modelValue.kind === 'compare'">
      <div class="flex flex-wrap gap-2">
        <select class="min-w-36 rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.field" aria-label="条件字段" @change="changeField(($event.target as HTMLSelectElement).value)">
          <option v-for="field in availableFields" :key="field.id" :value="field.id">{{ field.label }}</option>
        </select>
        <select class="rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.operator" aria-label="比较方式" @change="changeOperator(($event.target as HTMLSelectElement).value)">
          <option v-for="item in operators" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
        <CardSearchSelect
          v-if="modelValue.field === 'card.id'"
          :model-value="Array.isArray(modelValue.value) ? modelValue.value.join(', ') : modelValue.value"
          :multiple="Array.isArray(modelValue.value)"
          placeholder="搜索卡牌"
          :search="search"
          :resolve="resolve"
          class="min-w-48 flex-1"
          @update:model-value="changeValue($event)"
        />
        <input
          v-else-if="!['lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets'].includes(modelValue.operator)"
          class="min-w-40 flex-1 rounded border border-default bg-default px-2 py-1 text-xs"
          :type="selectedField?.type === 'date' ? 'date' : 'text'"
          :value="Array.isArray(modelValue.value) ? modelValue.value.join(', ') : modelValue.value"
          :placeholder="Array.isArray(modelValue.value) ? '输入多个值，用逗号分隔' : '输入值'"
          aria-label="比较值"
          @input="changeValue(($event.target as HTMLInputElement).value)"
        >
      </div>
    </template>
    <template v-else-if="modelValue.kind === 'and' || modelValue.kind === 'or'">
      <ConditionEditor
        v-for="(child, index) in modelValue.children"
        :key="index"
        :model-value="child"
        :fields="fields"
        :scope="scope"
        :format-allowed="formatAllowed"
        :search="search"
        :resolve="resolve"
        removable
        @update:model-value="updateChild(index, $event)"
        @remove="removeChild(index)"
      />
      <UButton label="添加条件" icon="i-lucide-plus" color="neutral" variant="soft" size="xs" @click="addChild" />
    </template>
    <ConditionEditor
      v-else
      :model-value="modelValue.child"
      :fields="fields"
      :scope="modelValue.kind === 'anyPrint' || modelValue.kind === 'allPrint' ? 'print' : scope"
      :format-allowed="formatAllowed"
      :search="search"
      :resolve="resolve"
      @update:model-value="$emit('update:modelValue', { ...modelValue, child: $event })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import type { Condition, Field } from '@tcg-cards/model/legality/condition';
import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';

/** One card returned by the local card search. */
type CardSearchResult = {
  cardId: string;
  nameEn: string | null;
  nameZh: string | null;
  set:    string | null;
  type:   string | null;
};

/** The readable name of an already selected card. */
type ResolvedCardName = Pick<CardSearchResult, 'cardId' | 'nameEn' | 'nameZh'>;

const props = withDefaults(defineProps<{
  modelValue:     Condition;
  fields:         Field[];
  scope?:         'card' | 'print';
  formatAllowed?: boolean;
  removable?:     boolean;
  search:         (query: string, format: string) => Promise<CardSearchResult[]>;
  resolve:        (ids: string[]) => Promise<ResolvedCardName[]>;
}>(), { scope: 'card', formatAllowed: true, removable: false });

const emit = defineEmits<{
  'update:modelValue': [value: Condition];
  'remove':            [];
}>();

const availableFields = computed(() => props.fields.filter(field => field.scope === 'card' || props.scope === 'print'));
const selectedField = computed(() => props.fields.find(field => field.id === (props.modelValue.kind === 'compare' ? props.modelValue.field : '')));
const operators = computed(() => {
  if (selectedField.value?.type === 'list') {
    return [{ value: 'contains', label: '包含' }, { value: 'notContains', label: '不包含' }];
  }
  if (selectedField.value?.type === 'date') {
    return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'lt', label: '早于' }, { value: 'lte', label: '不晚于' }, { value: 'gt', label: '晚于' }, { value: 'gte', label: '不早于' }, { value: 'lteToday', label: '已发行' }, { value: 'gtToday', label: '尚未发行' }];
  }
  return [
    { value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'in', label: '属于' }, { value: 'notIn', label: '不属于' },
    ...(selectedField.value?.id === 'print.set' && props.formatAllowed ? [{ value: 'inFormatSets', label: '属于当前赛制' }, { value: 'notInFormatSets', label: '不属于当前赛制' }] : []),
  ];
});

/** Creates a valid starter comparison in the current fact scope. */
function starter(scope = props.scope): Condition {
  const field = props.fields.find(item => item.scope === scope) ?? props.fields[0];
  return { kind: 'compare', field: field?.id ?? 'card.id', operator: field?.type === 'list' ? 'contains' : 'eq', value: '' };
}

/** Replaces a node while keeping its children in the correct scope. */
function changeKind(kind: string) {
  if (kind === 'compare') {
    emit('update:modelValue', starter());
  } else if (kind === 'and' || kind === 'or') {
    emit('update:modelValue', { kind, children: [starter()] });
  } else if (kind === 'not') {
    emit('update:modelValue', { kind, child: starter() });
  } else if (kind === 'anyPrint' || kind === 'allPrint') {
    emit('update:modelValue', { kind, child: starter('print') });
  }
}

/** Resets an incompatible operator when the selected field changes. */
function changeField(id: string) {
  const field = props.fields.find(item => item.id === id);
  emit('update:modelValue', { kind: 'compare', field: id, operator: field?.type === 'list' ? 'contains' : 'eq', value: '' });
}

/** Keeps multi-value comparisons as arrays in the saved condition. */
function changeOperator(operator: string) {
  if (props.modelValue.kind !== 'compare') {
    return;
  }
  const multiple = operator === 'in' || operator === 'notIn';
  emit('update:modelValue', { ...props.modelValue, operator: operator as Extract<Condition, { kind: 'compare' }>['operator'], value: multiple ? [''] : '' });
}

/** Updates the comparison value from one text or comma-separated list. */
function changeValue(value: string) {
  if (props.modelValue.kind === 'compare') {
    const values = value.split(',').map(item => item.trim()).filter(Boolean);
    emit('update:modelValue', { ...props.modelValue, value: Array.isArray(props.modelValue.value) ? (values.length > 0 ? values : ['']) : value });
  }
}

/** Adds one nested comparison to a boolean group. */
function addChild() {
  if (props.modelValue.kind === 'and' || props.modelValue.kind === 'or') {
    emit('update:modelValue', { ...props.modelValue, children: [...props.modelValue.children, starter()] });
  }
}

/** Replaces one nested condition without changing its siblings. */
function updateChild(index: number, child: Condition) {
  if (props.modelValue.kind === 'and' || props.modelValue.kind === 'or') {
    emit('update:modelValue', { ...props.modelValue, children: props.modelValue.children.map((item, itemIndex) => itemIndex === index ? child : item) });
  }
}

/** Removes one child while retaining at least one valid condition. */
function removeChild(index: number) {
  if ((props.modelValue.kind === 'and' || props.modelValue.kind === 'or') && props.modelValue.children.length > 1) {
    emit('update:modelValue', { ...props.modelValue, children: props.modelValue.children.filter((_, itemIndex) => itemIndex !== index) });
  }
}
</script>
