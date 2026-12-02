<template>
  <div class="desktop-page min-h-full space-y-5 p-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold text-highlighted">派生关系</h1>
      <div class="flex flex-wrap gap-2">
        <UButton label="返回可用性" icon="i-lucide-arrow-left" color="neutral" variant="soft" to="/hearthstone/legality" />
        <UButton label="添加关系" icon="i-lucide-plus" :disabled="!loaded || loading || saving" @click="openAdd" />
      </div>
    </header>

    <UAlert v-if="error" title="派生关系操作未完成" :description="error" color="error" variant="soft">
      <template #actions>
        <UButton label="重新读取" color="error" variant="soft" size="xs" :disabled="loading || saving" @click="load" />
      </template>
    </UAlert>

    <UCard :ui="{ body: 'p-0 sm:p-0', header: 'p-4 sm:px-4' }">
      <template #header>
        <div class="flex flex-wrap items-center gap-3">
          <UInput
            v-model="query"
            aria-label="搜索卡名"
            icon="i-lucide-search"
            placeholder="搜索来源或衍生卡名"
            class="min-w-48 max-w-md flex-1"
          />
          <USelect v-model="formatFilter" aria-label="筛选赛制" :items="filterOptions" class="w-40" />
        </div>
      </template>

      <p v-if="loading" role="status" class="px-4 py-10 text-center text-sm text-muted">正在读取派生关系…</p>
      <p v-else-if="loaded && rows.length === 0 && !error" class="px-4 py-10 text-center text-sm text-muted">还没有派生关系。</p>
      <p v-else-if="rows.length && filteredRows.length === 0" role="status" class="px-4 py-10 text-center text-sm text-muted">没有符合条件的派生关系。</p>
      <div v-else-if="filteredRows.length" class="overflow-x-auto">
        <table aria-label="派生关系" class="w-full min-w-[32rem] divide-y divide-default text-left text-sm">
          <thead class="bg-elevated/60 text-muted">
            <tr>
              <th scope="col" class="px-4 py-3 font-medium">来源卡牌</th>
              <th scope="col" class="px-4 py-3 font-medium">衍生卡牌</th>
              <th scope="col" class="w-36 px-4 py-3 font-medium">适用赛制</th>
              <th scope="col" class="w-36 px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-default">
            <tr v-for="row in filteredRows" :key="row.id">
              <td class="px-4 py-3 font-medium text-highlighted">{{ cardName(row.sourceCardId) }}</td>
              <td class="px-4 py-3">
                <span class="flex items-center gap-2">
                  <UIcon name="i-lucide-arrow-right" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                  {{ cardName(row.targetCardId) }}
                </span>
              </td>
              <td class="px-4 py-3"><UBadge :label="formatName(row.formatId)" color="neutral" variant="soft" /></td>
              <td class="px-4 py-2 text-right">
                <div v-if="pendingRemoval === row.id" class="flex justify-end gap-1 whitespace-nowrap">
                  <UButton label="取消" size="xs" color="neutral" variant="ghost" :disabled="saving" @click="pendingRemoval = null" />
                  <UButton label="确认移除" size="xs" color="error" :loading="saving" @click="remove(row.id)" />
                </div>
                <UButton v-else label="移除" size="xs" color="neutral" variant="ghost" :disabled="saving" @click="pendingRemoval = row.id" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <USlideover v-model:open="addOpen" title="添加关系" :dismissible="!saving" :close="!saving" :ui="{ content: 'max-w-sm' }">
      <template #body>
        <form id="add-derivation" class="space-y-4" :inert="saving" @submit.prevent="add">
          <UFormField label="来源卡牌" required>
            <CardSearchSelect v-model="sourceCardId" placeholder="搜索来源卡牌" :search="search" :resolve="resolve" />
          </UFormField>
          <UFormField label="衍生卡牌" required>
            <CardSearchSelect v-model="targetCardId" placeholder="搜索衍生卡牌" :search="search" :resolve="resolve" />
          </UFormField>
          <UFormField label="适用赛制">
            <USelect v-model="scope" :items="formatOptions" class="w-full" />
          </UFormField>
          <UAlert v-if="addError" title="无法添加派生关系" :description="addError" color="error" variant="soft" />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="取消" color="neutral" variant="soft" :disabled="saving" @click="addOpen = false" />
          <UButton label="添加" type="submit" form="add-derivation" :disabled="!sourceCardId || !targetCardId || saving" :loading="saving" />
        </div>
      </template>
    </USlideover>
  </div>
</template>

<script setup lang="ts">
import type { DerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';

import CardSearchSelect from '~/components/hearthstone/CardSearchSelect.vue';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '炉石传说派生关系' });

const formats = ref<{ formatId: string, name: string }[]>([]);
const allFormats = '__all_formats__';
const anyFormat = '__any_format__';
const addOpen = ref(false);
const addError = ref('');
const query = ref('');
const formatFilter = ref(anyFormat);
const sourceCardId = ref('');
const targetCardId = ref('');
const scope = ref(allFormats);
const rows = ref<(DerivationRelation & { id: string })[]>([]);
/** Localized card names returned by the card lookup. */
type CardName = Awaited<ReturnType<typeof resolve>>[number];

const names = shallowRef(new Map<string, CardName>());
const loading = ref(false);
const loaded = ref(false);
const saving = ref(false);
const error = ref('');
const pendingRemoval = ref<string | null>(null);
const formatOptions = computed(() => [
  { value: allFormats, label: '所有赛制' },
  ...formats.value.map(format => ({ value: format.formatId, label: format.name })),
]);

const filterOptions = computed(() => [
  { value: anyFormat, label: '全部赛制' },
  ...formatOptions.value,
]);
const filteredRows = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  return rows.value.filter(row =>
    (formatFilter.value === anyFormat || (row.formatId ?? allFormats) === formatFilter.value)
    && (!keyword || matchesCard(row.sourceCardId, keyword) || matchesCard(row.targetCardId, keyword)));
});

/** Displays the preferred card name and falls back to its identifier. */
function cardName(cardId: string): string {
  const card = names.value.get(cardId);
  return card?.nameZh ?? card?.nameEn ?? cardId;
}

/** Searches both available card names and the identifier shown when no name is available. */
function matchesCard(cardId: string, keyword: string): boolean {
  const card = names.value.get(cardId);
  return [card?.nameZh, card?.nameEn, cardId].some(value => value?.toLowerCase().includes(keyword));
}

/** Opens the form and clears errors from its previous submission. */
function openAdd(): void {
  addError.value = '';
  addOpen.value = true;
}

/** Displays the saved scope even if its format has since been removed. */
function formatName(formatId: string | null): string {
  return formatId == null ? '所有赛制' : formats.value.find(format => format.formatId === formatId)?.name ?? '赛制已不存在';
}

/** Searches local Hearthstone cards for both ends of a relation. */
function search(query: string, format: string) {
  return orpc.hearthstone.announcement.searchCards({ q: query, format: format || undefined });
}

/** Resolves names for selected cards and saved relations. */
function resolve(cardIds: string[]) {
  return orpc.hearthstone.announcement.resolveCardNames({ cardIds });
}

/** Refreshes the saved relations and resolves card names in supported batches. */
async function refresh(): Promise<void> {
  const nextRows = await orpc.hearthstone.legality.listDerivationRelations();
  const ids = [...new Set(nextRows.flatMap(row => [row.sourceCardId, row.targetCardId]))];
  const nextNames = new Map<string, CardName>();
  for (let index = 0; index < ids.length; index += 50) {
    const cards = await resolve(ids.slice(index, index + 50)).catch(() => []);
    for (const card of cards) {
      nextNames.set(card.cardId, card);
    }
  }
  rows.value = nextRows;
  names.value = nextNames;
}

/** Loads the available formats and saved relations when the page opens. */
async function load(): Promise<void> {
  if (loading.value || saving.value) {
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const options = await orpc.hearthstone.legality.load();
    formats.value = options.formats;
    await refresh();
    loaded.value = true;
  } catch {
    error.value = '无法读取派生关系，请重试。';
  } finally {
    loading.value = false;
  }
}

/** Adds the selected relation and refreshes the maintained list. */
async function add(): Promise<void> {
  if (!loaded.value || loading.value || saving.value || !sourceCardId.value || !targetCardId.value) {
    return;
  }
  addError.value = '';
  error.value = '';
  saving.value = true;
  try {
    await orpc.hearthstone.legality.addDerivationRelation({
      sourceCardId: sourceCardId.value,
      targetCardId: targetCardId.value,
      formatId:     scope.value === allFormats ? null : scope.value,
    });
    sourceCardId.value = '';
    targetCardId.value = '';
    addOpen.value = false;
    await refresh();
  } catch {
    if (addOpen.value) {
      addError.value = '请检查所选卡牌和赛制后重试。';
    } else {
      error.value = '已添加关系，但列表未更新。请重新读取。';
    }
  } finally {
    saving.value = false;
  }
}

/** Withdraws one saved relation after confirmation. */
async function remove(id: string): Promise<void> {
  if (loading.value || saving.value) {
    return;
  }
  error.value = '';
  saving.value = true;
  try {
    await orpc.hearthstone.legality.removeDerivationRelation({ id });
    pendingRemoval.value = null;
    await refresh();
  } catch {
    error.value = '无法移除或刷新派生关系，请重试。';
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>
