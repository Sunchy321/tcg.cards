<template>
  <div class="space-y-2 rounded-lg border border-default bg-default/70 p-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <select class="rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.kind" @change="changeKind(($event.target as HTMLSelectElement).value)">
        <option value="compare">字段</option>
        <option value="and">并且</option>
        <option value="or">或者</option>
        <option value="not">排除</option>
        <option v-if="scope === 'card' && printAllowed" value="anyPrint">存在符合条件的印张</option>
        <option v-if="scope === 'card' && printAllowed" value="allPrint">每个印张都符合</option>
        <option v-if="scope === 'card' && formatStatusAllowed && formats.length > 0" value="formatStatus">其他赛制状态</option>
        <option v-if="scope === 'card' && (classificationPools.length > 0 || modelValue.kind === 'poolMember')" value="poolMember">卡牌名单</option>
        <option v-if="(scope === 'card' && mechanicAllowed) || modelValue.kind === 'mechanicEnabled'" value="mechanicEnabled">战棋机制已开启</option>
        <option v-if="(scope === 'card' && derivationAllowed) || modelValue.kind === 'derivable'" value="derivable">可在对局中生成</option>
        <option v-if="scope === 'card' && pennyListAllowed" value="pennyList">Penny 名单</option>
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
        <USelectMenu
          v-else-if="modelValue.field === 'card.typeMain' || modelValue.field === 'card.typeSub'"
          :model-value="typeof modelValue.value === 'string' ? modelValue.value : undefined"
          :items="modelValue.field === 'card.typeMain' ? cardTypeMainOptions : cardTypeSubOptions"
          value-key="value"
          :aria-label="selectedField?.label"
          :placeholder="`选择${selectedField?.label ?? '类别'}`"
          size="xs"
          class="min-w-40 flex-1"
          @update:model-value="changeValue($event ?? '')"
        />
        <USelectMenu
          v-else-if="modelValue.field === 'card.banGroup' && Array.isArray(modelValue.value)"
          :model-value="modelValue.value.filter(Boolean)"
          :items="banGroupOptions"
          value-key="value"
          aria-label="禁牌类别"
          placeholder="选择禁牌类别"
          size="xs"
          class="min-w-40 flex-1"
          multiple
          @update:model-value="changeValue($event.join(','))"
        />
        <USelectMenu
          v-else-if="modelValue.field === 'card.banGroup'"
          :model-value="typeof modelValue.value === 'string' ? modelValue.value : undefined"
          :items="banGroupOptions"
          value-key="value"
          aria-label="禁牌类别"
          placeholder="选择禁牌类别"
          size="xs"
          class="min-w-40 flex-1"
          @update:model-value="changeValue($event ?? '')"
        />
        <USelectMenu
          v-else-if="modelValue.field === 'card.type' && Array.isArray(modelValue.value)"
          :model-value="selectedHearthstoneTypes(modelValue.value)"
          :items="hearthstoneTypeOptions"
          value-key="value"
          aria-label="卡牌类型"
          placeholder="选择卡牌类型"
          size="xs"
          class="min-w-40 flex-1"
          multiple
          @update:model-value="changeValue($event.join(','))"
        />
        <USelectMenu
          v-else-if="modelValue.field === 'card.type'"
          :model-value="selectedHearthstoneType(modelValue.value)"
          :items="hearthstoneTypeOptions"
          value-key="value"
          aria-label="卡牌类型"
          placeholder="选择卡牌类型"
          size="xs"
          class="min-w-40 flex-1"
          @update:model-value="changeValue($event ?? '')"
        />
        <select
          v-else-if="selectedField?.type === 'boolean'"
          class="min-w-40 rounded border border-default bg-default px-2 py-1 text-xs"
          :value="typeof modelValue.value === 'string' ? modelValue.value : ''"
          aria-label="比较值"
          @change="changeValue(($event.target as HTMLSelectElement).value)"
        >
          <option value="" disabled>选择</option>
          <option value="true">是</option>
          <option value="false">否</option>
        </select>
        <input
          v-else-if="!['lteToday', 'gtToday', 'inFormatSets', 'notInFormatSets'].includes(modelValue.operator)"
          class="min-w-40 flex-1 rounded border border-default bg-default px-2 py-1 text-xs"
          :type="comparisonInputType"
          :step="comparisonInputType === 'number' ? 'any' : undefined"
          :value="comparisonValueDraft"
          :placeholder="Array.isArray(modelValue.value) ? '输入多个值，用逗号分隔' : '输入值'"
          aria-label="比较值"
          @focus="startComparisonValueEdit"
          @input="changeValue(($event.target as HTMLInputElement).value)"
          @blur="finishComparisonValueEdit"
        >
      </div>
    </template>
    <div v-else-if="modelValue.kind === 'poolMember'" class="flex flex-wrap items-center gap-2">
      <select
        class="min-w-40 rounded border border-default bg-default px-2 py-1 text-xs"
        :value="poolMemberId"
        aria-label="卡牌名单"
        @change="changeClassificationPool(($event.target as HTMLSelectElement).value)"
      >
        <option v-if="poolMemberMissing" :value="poolMemberId">名单不存在</option>
        <option v-for="pool in classificationPools" :key="pool.id" :value="pool.id">{{ pool.name }}</option>
      </select>
      <span v-if="poolMemberMissing" class="text-xs text-muted">请改选有效名单，或先创建名单。</span>
    </div>
    <select
      v-else-if="modelValue.kind === 'mechanicEnabled'"
      class="min-w-40 rounded border border-default bg-default px-2 py-1 text-xs"
      :value="modelValue.mechanic"
      aria-label="战棋机制"
      @change="$emit('update:modelValue', { kind: 'mechanicEnabled', mechanic: ($event.target as HTMLSelectElement).value })"
    >
      <option v-if="!knownMechanic" :value="modelValue.mechanic" disabled>请选择战棋机制</option>
      <option v-for="mechanic in battlegroundsMechanics" :key="mechanic.value" :value="mechanic.value">{{ mechanic.label }}</option>
    </select>
    <template v-else-if="modelValue.kind === 'formatStatus'">
      <div class="flex flex-wrap gap-2">
        <select class="min-w-40 rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.format" aria-label="其他赛制" @change="changeStatusFormat(($event.target as HTMLSelectElement).value)">
          <option v-for="format in formats" :key="format.formatId" :value="format.formatId">{{ format.name }}</option>
        </select>
        <select class="min-w-36 rounded border border-default bg-default px-2 py-1 text-xs" :value="modelValue.status" aria-label="赛制状态" @change="changeStatusValue(($event.target as HTMLSelectElement).value)">
          <option v-for="status in statuses" :key="status.value" :value="status.value">{{ status.label }}</option>
        </select>
      </div>
    </template>
    <p v-else-if="modelValue.kind === 'pennyList'" class="text-xs text-muted">卡牌名称出现在当前 Penny 名单中。</p>
    <template v-else-if="modelValue.kind === 'and' || modelValue.kind === 'or'">
      <ConditionEditor
        v-for="(child, index) in modelValue.children"
        :key="index"
        :model-value="child"
        :fields="fields"
        :scope="scope"
        :format-allowed="formatAllowed"
        :format-status-allowed="formatStatusAllowed"
        :print-allowed="printAllowed"
        :penny-list-allowed="pennyListAllowed"
        :classification-pools="classificationPools"
        :mechanic-allowed="mechanicAllowed"
        :derivation-allowed="derivationAllowed"
        :formats="formats"
        :statuses="statuses"
        :search="search"
        :resolve="resolve"
        removable
        @update:model-value="updateChild(index, $event)"
        @remove="removeChild(index)"
      />
      <UButton label="添加条件" icon="i-lucide-plus" color="neutral" variant="soft" size="xs" @click="addChild" />
    </template>
    <ConditionEditor
      v-else-if="modelValue.kind === 'not' || modelValue.kind === 'anyPrint' || modelValue.kind === 'allPrint'"
      :model-value="modelValue.child"
      :fields="fields"
      :scope="modelValue.kind === 'anyPrint' || modelValue.kind === 'allPrint' ? 'print' : scope"
      :format-allowed="formatAllowed"
      :format-status-allowed="formatStatusAllowed"
      :print-allowed="printAllowed"
      :penny-list-allowed="pennyListAllowed"
      :classification-pools="classificationPools"
      :mechanic-allowed="mechanicAllowed"
      :derivation-allowed="modelValue.kind !== 'not' && derivationAllowed"
      :formats="formats"
      :statuses="statuses"
      :search="search"
      :resolve="resolve"
      @update:model-value="$emit('update:modelValue', { ...modelValue, child: $event })"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { magicBanGroupLabels, type Condition, type Field } from '@tcg-cards/model/legality/condition';
import { battlegroundsMechanics } from '@tcg-cards/model/hearthstone/schema/announcement';
import type { Types as HearthstoneType } from '@tcg-cards/model/hearthstone/schema/basic';
import { cardTypeMainOptions, cardTypeSubOptions } from '@tcg-cards/shared/yugioh/card-type';
import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import { hearthstoneTypeOptions, type ClassificationPoolOption } from './pool-condition';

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
  modelValue:           Condition;
  fields:               Field[];
  scope?:               'card' | 'print';
  formatAllowed?:       boolean;
  formatStatusAllowed?: boolean;
  printAllowed?:        boolean;
  pennyListAllowed?:    boolean;
  classificationPools?: ClassificationPoolOption[];
  mechanicAllowed?:     boolean;
  derivationAllowed?:   boolean;
  formats?:             { formatId: string, name: string }[];
  statuses?:            { value: string, label: string }[];
  removable?:           boolean;
  search:               (query: string, format: string) => Promise<CardSearchResult[]>;
  resolve:              (ids: string[]) => Promise<ResolvedCardName[]>;
}>(), { scope: 'card', formatAllowed: true, formatStatusAllowed: false, printAllowed: true, pennyListAllowed: false, classificationPools: () => [], formats: () => [], statuses: () => [], removable: false });

const emit = defineEmits<{
  'update:modelValue': [value: Condition];
  'remove':            [];
}>();

const availableFields = computed(() => props.fields.filter(field => (field.scope === 'card' || props.scope === 'print')
  && (props.formatAllowed || field.id !== 'card.banGroup')));
const selectedField = computed(() => props.fields.find(field => field.id === (props.modelValue.kind === 'compare' ? props.modelValue.field : '')));
const poolMemberId = computed(() => props.modelValue.kind === 'poolMember' ? props.modelValue.poolId : '');
const poolMemberMissing = computed(() => poolMemberId.value !== ''
  && !props.classificationPools.some(pool => pool.id === poolMemberId.value));
const knownMechanic = computed(() => {
  const node = props.modelValue;
  return node.kind === 'mechanicEnabled' && battlegroundsMechanics.some(option => option.value === node.mechanic);
});
const banGroupOptions = Object.entries(magicBanGroupLabels).map(([value, label]) => ({ value, label }));
const hearthstoneTypeIds = new Set<string>(hearthstoneTypeOptions.map(option => option.value));
const comparisonValueDraft = ref('');
const comparisonValueEditing = ref(false);
const comparisonInputType = computed(() => {
  const type = selectedField.value?.type;
  return type === 'date' || type === 'number' ? type : 'text';
});

/** Keeps unsupported saved values out of the Hearthstone type selector. */
function selectedHearthstoneType(value: string | string[]): HearthstoneType | undefined {
  return typeof value === 'string' && hearthstoneTypeIds.has(value) ? value as HearthstoneType : undefined;
}

/** Narrows multiple saved values to supported Hearthstone entity types. */
function selectedHearthstoneTypes(value: string | string[]): HearthstoneType[] {
  const values = Array.isArray(value) ? value : [value];
  return values.filter((item): item is HearthstoneType => hearthstoneTypeIds.has(item));
}

watch(() => props.modelValue.kind === 'compare' ? props.modelValue.value : undefined, value => {
  if (value !== undefined && !comparisonValueEditing.value) {
    comparisonValueDraft.value = Array.isArray(value) ? value.join(', ') : value;
  }
}, { immediate: true });

const operators = computed(() => {
  if (selectedField.value?.type === 'boolean') {
    return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }];
  }
  if (selectedField.value?.type === 'list') {
    return [{ value: 'contains', label: '包含' }, { value: 'notContains', label: '不包含' }];
  }
  if (selectedField.value?.type === 'date') {
    return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'lt', label: '早于' }, { value: 'lte', label: '不晚于' }, { value: 'gt', label: '晚于' }, { value: 'gte', label: '不早于' }, { value: 'lteToday', label: '已发行' }, { value: 'gtToday', label: '尚未发行' }];
  }
  if (selectedField.value?.type === 'number') {
    return [{ value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'lt', label: '小于' }, { value: 'lte', label: '小于或等于' }, { value: 'gt', label: '大于' }, { value: 'gte', label: '大于或等于' }];
  }
  return [
    { value: 'eq', label: '等于' }, { value: 'ne', label: '不等于' }, { value: 'in', label: '属于' }, { value: 'notIn', label: '不属于' },
    ...(['print.set', 'card.set'].includes(selectedField.value?.id ?? '') && props.formatAllowed
      ? [{ value: 'inFormatSets', label: '属于当前赛制' }, { value: 'notInFormatSets', label: '不属于当前赛制' }]
      : []),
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
  } else if ((kind === 'anyPrint' || kind === 'allPrint') && props.scope === 'card' && props.printAllowed) {
    emit('update:modelValue', { kind, child: starter('print') });
  } else if (kind === 'formatStatus' && props.formatStatusAllowed && props.formats.length > 0 && props.statuses.length > 0) {
    const status = props.statuses.find(item => item.value === 'unavailable') ?? props.statuses[0]!;
    emit('update:modelValue', { kind, format: props.formats[0]!.formatId, status: status.value });
  } else if (kind === 'pennyList' && props.scope === 'card' && props.pennyListAllowed) {
    emit('update:modelValue', { kind });
  } else if (kind === 'poolMember' && props.scope === 'card' && props.classificationPools.length > 0) {
    emit('update:modelValue', { kind, poolId: props.classificationPools[0]!.id });
  } else if (kind === 'mechanicEnabled' && props.scope === 'card' && props.mechanicAllowed) {
    emit('update:modelValue', { kind, mechanic: battlegroundsMechanics[0].value });
  } else if (kind === 'derivable' && props.scope === 'card' && props.derivationAllowed) {
    emit('update:modelValue', { kind });
  }
}

/** Replaces a list condition with a currently available list. */
function changeClassificationPool(poolId: string) {
  if (props.modelValue.kind === 'poolMember' && props.classificationPools.some(pool => pool.id === poolId)) {
    emit('update:modelValue', { ...props.modelValue, poolId });
  }
}

/** Changes the referenced format while keeping the selected status. */
function changeStatusFormat(format: string) {
  if (props.modelValue.kind === 'formatStatus' && props.formats.some(item => item.formatId === format)) {
    emit('update:modelValue', { ...props.modelValue, format });
  }
}

/** Changes the referenced state while keeping the selected format. */
function changeStatusValue(status: string) {
  if (props.modelValue.kind === 'formatStatus' && props.statuses.some(item => item.value === status)) {
    emit('update:modelValue', { ...props.modelValue, status });
  }
}

/** Resets an incompatible operator when the selected field changes. */
function changeField(id: string) {
  const field = props.fields.find(item => item.id === id);
  emit('update:modelValue', {
    kind:     'compare',
    field:    id,
    operator: field?.type === 'list' ? 'contains' : 'eq',
    value:    field?.type === 'boolean' ? 'true' : '',
  });
}

/** Keeps multi-value comparisons as arrays in the saved condition. */
function changeOperator(operator: string) {
  if (props.modelValue.kind !== 'compare') {
    return;
  }
  const multiple = operator === 'in' || operator === 'notIn';
  emit('update:modelValue', {
    ...props.modelValue,
    operator: operator as Extract<Condition, { kind: 'compare' }>['operator'],
    value:    selectedField.value?.type === 'boolean' ? 'true' : multiple ? [''] : '',
  });
}

/** Keeps the exact comma-separated text visible while a list value is being edited. */
function startComparisonValueEdit() {
  comparisonValueEditing.value = true;
}

/** Restores the normalized condition value after editing ends. */
function finishComparisonValueEdit() {
  comparisonValueEditing.value = false;
  if (props.modelValue.kind === 'compare') {
    comparisonValueDraft.value = Array.isArray(props.modelValue.value) ? props.modelValue.value.join(', ') : props.modelValue.value;
  }
}

/** Updates the comparison value from one text or comma-separated list. */
function changeValue(value: string) {
  if (props.modelValue.kind === 'compare') {
    comparisonValueEditing.value = true;
    comparisonValueDraft.value = value;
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
