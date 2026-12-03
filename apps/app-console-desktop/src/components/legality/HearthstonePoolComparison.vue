<template>
  <UCard v-if="report">
    <template #header>
      <h2 class="font-semibold">客户端牌池对照</h2>
    </template>

    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <div v-for="total in totals" :key="total.label" class="rounded-lg border border-default px-3 py-2">
          <div class="text-muted">{{ total.label }}</div>
          <div class="mt-1 text-lg font-semibold tabular-nums">{{ total.count.toLocaleString() }}</div>
        </div>
      </div>

      <div v-if="report.unresolved.length + report.explained.length > 0" class="space-y-3">
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div class="flex gap-2" role="group" aria-label="差异状态">
            <UButton
              v-for="category in categories"
              :key="category.value"
              :label="category.label"
              :aria-pressed="selectedCategory === category.value"
              :variant="selectedCategory === category.value ? 'soft' : 'ghost'"
              color="neutral"
              size="sm"
              @click="selectedCategory = category.value"
            />
          </div>
          <UFormField label="赛制">
            <USelect v-model="format" :items="filterFormats" size="sm" class="min-w-32" />
          </UFormField>
        </div>

        <p v-if="rows.length === 0" class="rounded-lg border border-dashed border-default p-3 text-sm text-muted">
          当前筛选条件下没有差异。
        </p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default">
          <li
            v-for="item in page.rows"
            :key="poolComparisonExceptionKey(item)"
            class="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
          >
            <div class="min-w-0 space-y-1">
              <div class="font-medium text-highlighted">{{ item.cardName }}</div>
              <div class="text-muted">
                {{ item.formatName }} · 本站 {{ statusName(item.computedStatus) }} · 客户端{{ clientStatus(item.clientInPool) }}
              </div>
              <NuxtLink
                v-if="item.announcement"
                :to="{ path: '/hearthstone/announcement', query: { id: item.announcement.id } }"
                class="inline-block break-words text-primary hover:underline"
              >
                {{ item.announcement.name ?? '查看公告' }} · {{ item.announcement.effectiveDate }}生效
              </NuxtLink>
              <div v-else-if="selectedCategory === 'explained'" class="text-muted">人工例外</div>
            </div>
            <UButton
              v-if="selectedCategory === 'unresolved'"
              :label="savedKeys.has(poolComparisonExceptionKey(item)) ? '已添加例外' : '添加例外'"
              size="xs"
              color="neutral"
              variant="soft"
              :disabled="loading || savingKey != null || savedKeys.has(poolComparisonExceptionKey(item))"
              :loading="savingKey === poolComparisonExceptionKey(item)"
              @click="saveException(item)"
            />
          </li>
        </ul>
        <UPagination
          v-if="page.pageCount > 1"
          v-model:page="pageNumber"
          :total="rows.length"
          :items-per-page="reportPageSize"
          size="sm"
        />
      </div>
      <UAlert v-if="saveError && !open" color="error" :title="saveError" />
    </div>
  </UCard>

  <UModal v-model:open="open" title="对照例外">
    <template #body>
      <div class="space-y-3">
        <UAlert v-if="saveError" color="error" :title="saveError" />
        <p v-if="loading" class="text-sm text-muted">正在加载对照例外…</p>
        <p v-else-if="exceptions.length === 0 && !saveError" class="text-sm text-muted">
          没有对照例外。可从待处理差异中添加。
        </p>
        <ul v-else-if="exceptions.length > 0" class="divide-y divide-default">
          <li
            v-for="item in exceptionPage.rows"
            :key="poolComparisonExceptionKey(item)"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <div class="min-w-0">
              <div class="break-words font-medium">{{ names[item.cardId] ?? item.cardId }}</div>
              <div class="text-muted">
                {{ formatName(item.formatId) }} · 本站 {{ statusName(item.computedStatus) }} · 客户端{{ clientStatus(item.clientInPool) }}
              </div>
            </div>
            <UButton
              label="移除"
              size="xs"
              color="error"
              variant="ghost"
              :loading="savingKey === poolComparisonExceptionKey(item)"
              :disabled="loading || savingKey != null"
              @click="removeException(item)"
            />
          </li>
        </ul>
        <UPagination
          v-if="exceptionPage.pageCount > 1"
          v-model:page="exceptionPageNumber"
          :total="exceptions.length"
          :items-per-page="reportPageSize"
          size="sm"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { poolComparisonExceptionKey, type PoolComparisonDifference, type PoolComparisonException, type PoolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';

import { orpc } from '~/lib/orpc';
import { pageSlice, reportPageSize } from './report-pagination';

/** The two lists with details for the latest comparison. */
type Category = 'unresolved' | 'explained';

const props = defineProps<{
  report?:    PoolComparisonReport;
  formats:    { formatId: string, name: string }[];
  names:      Record<string, string>;
  statusName: (status: string) => string;
}>();
const emit = defineEmits<{ resolve: [ids: string[]] }>();
const open = defineModel<boolean>('open', { required: true });
const selectedCategory = ref<Category>('unresolved');
const categories: { label: string, value: Category }[] = [
  { label: '待处理', value: 'unresolved' },
  { label: '已说明', value: 'explained' },
];
const anyFormat = 'all';
const format = ref(anyFormat);
const pageNumber = ref(1);
const exceptionPageNumber = ref(1);
const loading = ref(false);
const savingKey = ref<string | null>(null);
const saveError = ref('');
const exceptions = ref<PoolComparisonException[]>([]);
const api = orpc.hearthstone.legality;

const totals = computed(() => [
  { label: '一致', count: props.report?.same ?? 0 },
  { label: '无对照', count: props.report?.missing ?? 0 },
  { label: '已说明', count: props.report?.explained.length ?? 0 },
  { label: '待处理', count: props.report?.unresolved.length ?? 0 },
]);
const filterFormats = computed(() => [
  { label: '全部赛制', value: anyFormat },
  ...new Map([...(props.report?.unresolved ?? []), ...(props.report?.explained ?? [])]
    .map(row => [row.formatId, { label: row.formatName, value: row.formatId }])).values(),
]);
const rows = computed(() => (props.report?.[selectedCategory.value] ?? [])
  .filter(row => format.value === anyFormat || row.formatId === format.value));
const page = computed(() => pageSlice(rows.value, pageNumber.value));
const exceptionPage = computed(() => pageSlice(exceptions.value, exceptionPageNumber.value));
const savedKeys = computed(() => new Set(exceptions.value.map(poolComparisonExceptionKey)));

watch([selectedCategory, format], () => {
  pageNumber.value = 1;
});
watch(() => props.report, report => {
  selectedCategory.value = report?.unresolved.length ? 'unresolved' : 'explained';
  format.value = anyFormat;
  pageNumber.value = 1;
}, { immediate: true });
watch(open, visible => {
  if (visible) {
    exceptionPageNumber.value = 1;
    saveError.value = '';
  }
});
watch([open, savingKey], async ([visible, pending], _previous, onCleanup) => {
  if (!visible || pending != null) {
    loading.value = false;
    return;
  }

  let current = true;
  onCleanup(() => {
    current = false;
  });
  loading.value = true;
  try {
    const items = await api.listPoolComparisonExceptions();
    if (current) {
      exceptions.value = items;
      emit('resolve', [...new Set(items.map(item => item.cardId))]);
    }
  } catch {
    if (current) {
      saveError.value = '无法加载对照例外。';
    }
  } finally {
    if (current) {
      loading.value = false;
    }
  }
});

/** Displays the client's direct-pool judgment. */
function clientStatus(inPool: boolean): string {
  return inPool ? '入池' : '未入池';
}

/** Displays the localized name of a saved exception's format. */
function formatName(formatId: string): string {
  return props.formats.find(item => item.formatId === formatId)?.name ?? formatId;
}

/** Saves the exact card, format, and states of one difference. */
async function saveException({ cardId, formatId, computedStatus, clientInPool }: PoolComparisonDifference) {
  if (savingKey.value != null || loading.value) {
    return;
  }
  const item = { cardId, formatId, computedStatus, clientInPool };
  const key = poolComparisonExceptionKey(item);
  savingKey.value = key;
  saveError.value = '';
  try {
    await api.addPoolComparisonException(item);
    if (!savedKeys.value.has(key)) {
      exceptions.value.push(item);
    }
  } catch {
    saveError.value = '无法添加对照例外。';
  } finally {
    savingKey.value = null;
  }
}

/** Removes one saved exception, leaving the latest calculation visible. */
async function removeException(item: PoolComparisonException) {
  if (savingKey.value != null || loading.value) {
    return;
  }
  const key = poolComparisonExceptionKey(item);
  savingKey.value = key;
  saveError.value = '';
  try {
    await api.removePoolComparisonException(item);
    exceptions.value = exceptions.value.filter(current => poolComparisonExceptionKey(current) !== key);
    exceptionPageNumber.value = exceptionPage.value.page;
  } catch {
    saveError.value = '无法移除对照例外。';
  } finally {
    savingKey.value = null;
  }
}
</script>
