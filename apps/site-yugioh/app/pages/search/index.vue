<template>
  <div>
    <Teleport v-if="subheaderReady" to="#subheader-portal">
      <div class="flex h-12 items-center gap-3 bg-yugioh-700/90 px-4 shadow-md backdrop-blur-sm">
        <UIcon
          v-show="searching"
          name="lucide:refresh-cw"
          class="size-4 shrink-0 animate-spin text-white/80"
        />

        <SearchAmbitLanding
          v-if="data?.result != null"
          :ambit="landingAmbit"
          :widened="widened"
        />

        <span class="min-w-0 flex-1 truncate text-sm text-white/90">
          {{ explainText }}
        </span>

        <UButton
          icon="lucide:sliders-horizontal"
          variant="outline"
          size="sm"
          color="primary"
          class="text-white! ring-white!"
          to="/search/advanced"
        >
          {{ t('yugioh.search.advanced.$self') }}
        </UButton>

        <UButton
          :icon="layoutIcon"
          variant="outline"
          size="sm"
          color="primary"
          class="text-white! ring-white!"
          @click="cycleLayout"
        >
          {{ layoutLabel }}
        </UButton>

        <span
          v-if="data?.result != null"
          class="shrink-0 font-mono text-sm text-white/70"
        >
          {{ t('yugioh.search.resultCount', { count: total }) }}
        </span>

        <SearchTimingPopover
          :request-elapsed="requestElapsed"
          :timing="serverTiming"
          :render-elapsed="renderElapsed"
          :labels="timingLabels"
        />

        <UPagination
          v-if="totalPage > 1"
          :page="page"
          :total="total"
          :items-per-page="pageSize"
          size="sm"
          @update:page="changePage"
        />
      </div>
    </Teleport>

    <div
      v-if="q.trim() === ''"
      class="mx-auto flex max-w-6xl flex-col items-center justify-center gap-3 py-24 text-center text-muted"
    >
      <UIcon name="lucide:search" class="size-12" />
      <p class="text-lg font-medium">{{ t('yugioh.search.emptyQuery') }}</p>
      <p class="text-sm">{{ t('yugioh.search.hint') }}</p>
    </div>

    <template v-else>
      <div v-if="errorText" class="mx-auto mb-6 max-w-6xl">
        <UAlert
          color="error"
          variant="soft"
          icon="lucide:circle-alert"
          :title="t('yugioh.search.failed')"
          :description="errorText"
        />
      </div>

      <div
        v-else-if="data != null && cards.length === 0"
        class="mx-auto flex max-w-6xl flex-col items-center justify-center gap-3 py-24 text-center text-muted"
      >
        <UIcon name="lucide:search-x" class="size-12" />
        <p class="text-lg font-medium">{{ t('yugioh.search.noResult') }}</p>
        <p class="break-all text-sm">{{ q }}</p>
      </div>

      <div
        v-else-if="searching && cards.length === 0"
        class="mx-auto flex max-w-6xl items-center justify-center gap-2 py-24 text-muted"
      >
        <UIcon name="lucide:refresh-cw" class="size-5 animate-spin" />
        <span>{{ t('yugioh.search.loading') }}</span>
      </div>

      <template v-else-if="cards.length > 0">
        <div v-if="searchLayout === 'grid'" class="px-4 py-6">
          <div class="grid grid-cols-[repeat(auto-fill,200px)] gap-2">
            <NuxtLink
              v-for="card in cards"
              :key="card.cardId"
              :to="cardLink(card)"
              target="_blank"
              class="block w-50"
            >
              <div class="relative aspect-68/94 overflow-hidden rounded-lg">
                <img
                  v-if="imageUrl(card)"
                  :src="imageUrl(card)!"
                  :alt="card.name ?? card.cardId"
                  class="h-full w-full object-contain"
                  loading="lazy"
                >
                <div
                  v-else
                  class="flex h-full w-full flex-col items-center justify-center gap-2 rounded-lg bg-elevated px-3 text-center text-xs text-muted"
                >
                  <UIcon name="lucide:image-off" class="size-6" />
                  <span>{{ card.name ?? card.cardId }}</span>
                </div>
              </div>
            </NuxtLink>
          </div>
        </div>

        <div v-else class="mx-auto max-w-7xl px-4 py-6">
          <div v-if="searchLayout === 'list'" class="flex flex-col gap-4">
            <NuxtLink
              v-for="card in cards"
              :key="card.cardId"
              :to="cardLink(card)"
              target="_blank"
              class="block"
            >
              <UCard class="overflow-visible! transition hover:ring-2 hover:ring-primary/30">
                <div class="flex flex-col gap-4 sm:flex-row">
                  <div class="w-30 shrink-0 self-center sm:self-start">
                    <div class="relative aspect-68/94 overflow-hidden rounded-lg">
                      <img
                        v-if="imageUrl(card)"
                        :src="imageUrl(card)!"
                        :alt="card.name ?? card.cardId"
                        class="h-full w-full object-contain"
                        loading="lazy"
                      >
                      <div
                        v-else
                        class="flex h-full w-full items-center justify-center rounded-lg bg-elevated text-xs text-muted"
                      >
                        {{ t('yugioh.search.noImage') }}
                      </div>
                    </div>
                  </div>

                  <div class="min-w-0 flex-1">
                    <div class="flex flex-col gap-3 md:flex-row md:items-start">
                      <div class="min-w-0 flex-1">
                        <div class="flex items-start gap-2">
                          <h2 class="text-xl font-semibold leading-tight wrap-break-word">
                            {{ card.name ?? card.cardId }}
                          </h2>
                          <img
                            v-if="primaryAttribute(card)"
                            :src="`/yugioh-icons/attribute-${primaryAttribute(card)}-jp.png`"
                            :alt="attributeLabel(card) ?? ''"
                            :title="attributeLabel(card) ?? ''"
                            class="mt-1 size-5 shrink-0 object-contain"
                          >
                        </div>

                        <p v-if="card.typeline" class="mt-1 text-sm text-gray-500 dark:text-gray-400">
                          {{ card.typeline }}
                        </p>

                        <p
                          v-if="previewCardText(card)"
                          class="mt-3 line-clamp-3 text-sm leading-6 text-gray-700 dark:text-gray-300"
                        >
                          {{ previewCardText(card) }}
                        </p>
                      </div>

                      <div class="flex flex-wrap gap-2 md:max-w-52 md:justify-end">
                        <UBadge v-if="rankLabel(card)" color="neutral" variant="subtle">
                          {{ rankLabel(card) }}
                        </UBadge>
                        <UBadge v-if="statsText(card)" color="neutral" variant="subtle">
                          {{ statsText(card) }}
                        </UBadge>
                        <UBadge color="primary" variant="soft" class="font-mono">
                          {{ card.cardId }}
                        </UBadge>
                      </div>
                    </div>
                  </div>
                </div>
              </UCard>
            </NuxtLink>
          </div>

          <div v-else-if="searchLayout === 'table'" class="flex flex-col gap-3">
            <div class="flex items-center justify-end gap-2">
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                icon="lucide:copy"
                @click="copyTableData"
              >
                {{ t('yugioh.search.table.copy') }}
              </UButton>
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                icon="lucide:download"
                @click="exportTableData"
              >
                {{ t('yugioh.search.table.export') }}
              </UButton>
            </div>

            <UCard class="overflow-hidden">
              <div class="overflow-x-auto">
                <table class="w-full">
                  <thead>
                    <tr class="border-b border-gray-200 dark:border-gray-700">
                      <th
                        v-for="col in tableColumns"
                        :key="col.key"
                        class="whitespace-nowrap px-3 py-2 text-left font-medium text-gray-500 dark:text-gray-400"
                        :class="{ 'cursor-pointer select-none hover:text-gray-700 dark:hover:text-white': col.sortField }"
                        @click="col.sortField && toggleSort(col)"
                      >
                        <span class="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            :checked="selectedColumns.includes(col.key)"
                            class="size-3 rounded"
                            :aria-label="t('yugioh.search.table.toggleColumn', { column: t(col.labelKey) })"
                            @click.stop
                            @change="toggleColumn(col.key)"
                          >
                          {{ t(col.labelKey) }}
                          <template v-if="col.sortField && sortState?.field === col.sortField">
                            <UIcon
                              :name="sortState?.direction === 'asc' ? 'lucide:arrow-up' : 'lucide:arrow-down'"
                              class="size-3.5"
                            />
                          </template>
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="card in cards"
                      :key="card.cardId"
                      class="border-b border-gray-100 transition hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-white/5"
                    >
                      <td
                        v-for="col in visibleColumns"
                        :key="col.key"
                        class="px-3 py-2 text-gray-700 dark:text-gray-300"
                      >
                        <template v-if="col.key === 'name'">
                          <CardAvatar :card-id="card.cardId" :name="card.name" />
                        </template>
                        <template v-else-if="col.key === 'typeline'">
                          <div class="flex items-center gap-1.5">
                            <span>{{ cellValue(card, col.key) }}</span>
                            <TextPreviewPopover
                              v-if="fullCardText(card)"
                              :text="fullCardText(card)"
                              :label="t('yugioh.search.table.viewText')"
                            />
                          </div>
                        </template>
                        <template v-else>
                          {{ cellValue(card, col.key) }}
                        </template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </UCard>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { YugiohConfig } from '@tcg-cards/model/user-config';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import type { EssentialCardSearchItem, EssentialSearchResult } from '@tcg-cards/model/yugioh/schema/search';

import { AMBITS, detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';

import TextPreviewPopover from '~/components/search/TextPreviewPopover.vue';
import { explain } from '~/search';
import { createSearchExplainI18n } from '~/search/explain';
import type { SearchLayout, SearchSortState, SearchTableColumnKey } from '~/utils/search-results';
import {
  SEARCH_TABLE_COLUMNS,
  applyOrderToQuery,
  attributeTokens,
  buildCsv,
  buildTsv,
  cardImageUrl,
  cardRankInfo,
  cardStatText,
  fullCardText,
  nextSearchLayout,
  nextSortState,
  orderStateFromQuery,
  previewCardText,
  raceTokens,
  toggleTableColumn,
} from '~/utils/search-results';

definePageMeta({ layout: 'main', titleType: 'input' });

const route = useRoute();
const router = useRouter();
const { $orpc } = useNuxtApp();
const i18n = useI18n();
const { t, te } = i18n;
const toast = useToast();
const locale = useGameLocale();
const searchLang = computed(() => yugiohLocale.safeParse(locale.value).data ?? 'ja');
const { config, setConfig: setGameConfig } = useUserConfig<YugiohConfig>();
const { public: { assetBaseUrl } } = useRuntimeConfig();

useTitle(() => t('yugioh.search.$self'));

const q = computed(() => typeof route.query.q === 'string' ? route.query.q : '');
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isFinite(value) && value >= 1 ? value : 1;
});
const pageSize = computed(() => {
  const value = Number(route.query.pageSize);
  return Number.isFinite(value) && value >= 1 && value <= 100 ? value : 50;
});
const ambitLevel = useAmbitParam();

const subheaderReady = ref(false);
const data = ref<EssentialSearchResult | null>(null);
const searching = ref(false);
const fetchError = ref<string | null>(null);
const requestElapsed = ref<number | null>(null);
const renderElapsed = ref<number | null>(null);
const serverTiming = computed(() => data.value?.timing ?? null);
let requestSequence = 0;

const explainI18n = createSearchExplainI18n(
  (key, named) => named != null ? t(key, named) : t(key),
  key => te(key),
);

const explained = computed(() => explain.explain(q.value, explainI18n));
const explainText = computed(() => {
  if (q.value.trim() === '') {
    return t('yugioh.search.emptyQuery');
  }

  return explained.value.text;
});

const cards = computed<EssentialCardSearchItem[]>(() => data.value?.result?.result ?? []);
const total = computed(() => data.value?.result?.total ?? 0);
const totalPage = computed(() => data.value?.result?.totalPage ?? 0);

/** The ambit ceiling the query asked for before server-side widening. */
const requestedAmbit = computed<Ambit>(() => {
  const dsl = detectAmbit(q.value);
  return dsl.pinned ?? (dsl.explicit ? 'primary' : ambitLevel.value ?? 'primary');
});

/** The ambit level the result actually landed on. */
const landingAmbit = computed<Ambit>(() => data.value?.result?.ambit ?? 'primary');

/** Marks a result that widened past the requested ambit ceiling. */
const widened = computed(() =>
  AMBITS.indexOf(landingAmbit.value) > AMBITS.indexOf(requestedAmbit.value));

/** Resolves the displayed error from the request or query explanation. */
const errorText = computed(() => {
  if (fetchError.value != null) {
    return fetchError.value;
  }

  if (explained.value.type === 'error') {
    return explained.value.text;
  }

  const firstError = data.value?.errors?.[0] as { type?: unknown; payload?: Record<string, unknown> } | undefined;
  if (firstError == null) {
    return null;
  }

  if (typeof firstError.type === 'string' && te(`search.error.${firstError.type}`)) {
    return t(`search.error.${firstError.type}`, firstError.payload ?? {});
  }

  return t('yugioh.search.failed');
});

/** Resolves a server-measured search phase to localized wording. */
const timingStageLabels: Record<string, string> = {
  'dataset-status-check':     'datasetStatus',
  'query-preparation':        'queryPreparation',
  'legacy-translation':       'queryTranslation',
  'route-selection':          'querySelection',
  'local-route-selection':    'querySelection',
  'query-compilation':        'queryPreparation',
  'database-result-query':    'matchingCards',
  'database-count-query':     'countMatches',
  'database-search-query':    'matchingCards',
  'database-candidate-query': 'candidateCards',
  'result-shaping':           'prepareResults',
  'essential-result-shaping': 'prepareResults',
};

const timingLabels = computed(() => ({
  open:       t('yugioh.search.timing.open'),
  title:      t('yugioh.search.timing.title'),
  request:    t('yugioh.search.timing.request'),
  server:     t('yugioh.search.timing.server'),
  pageUpdate: t('yugioh.search.timing.pageUpdate'),
  stageLabel: (key: string) => t(`yugioh.search.timing.stages.${timingStageLabels[key] ?? 'other'}`),
}));

// ── Layout, columns, and sorting ──────────────────────────────────────────────

const layoutMeta: Record<SearchLayout, { icon: string; labelKey: string }> = {
  grid:  { icon: 'lucide:layout-grid', labelKey: 'yugioh.search.layoutGrid' },
  list:  { icon: 'lucide:layout-list', labelKey: 'yugioh.search.layoutList' },
  table: { icon: 'lucide:table', labelKey: 'yugioh.search.layoutTable' },
};

const searchLayout = computed<SearchLayout>(() => config.value.searchLayout);
const layoutLabel = computed(() => t(layoutMeta[searchLayout.value].labelKey));
const layoutIcon = computed(() => layoutMeta[searchLayout.value].icon);

/** Cycles through grid, list, and table result layouts. */
function cycleLayout() {
  setGameConfig('searchLayout', nextSearchLayout(searchLayout.value));
}

const tableColumns = SEARCH_TABLE_COLUMNS;
const selectedColumns = ref<SearchTableColumnKey[]>(
  SEARCH_TABLE_COLUMNS.map(column => column.key),
);
const visibleColumns = computed(() =>
  SEARCH_TABLE_COLUMNS.filter(column => selectedColumns.value.includes(column.key)));
const sortState = computed<SearchSortState | null>(() => orderStateFromQuery(q.value));

/** Adds or removes one table column from the visible column set. */
function toggleColumn(key: SearchTableColumnKey) {
  selectedColumns.value = toggleTableColumn(selectedColumns.value, key);
}

/** Cycles the clicked table column's sort order and writes order to the query. */
function toggleSort(column: (typeof SEARCH_TABLE_COLUMNS)[number]) {
  if (!column.sortField) {
    return;
  }

  const next = nextSortState(sortState.value, column.sortField);
  const nextQuery = applyOrderToQuery(q.value, next);

  void router.replace({
    query: {
      ...route.query,
      q:      nextQuery === '' ? undefined : nextQuery,
      page:   1,
    },
  });
}

// ── Card display helpers ──────────────────────────────────────────────────────

/** Builds the versioned primary image URL for one card result. */
function imageUrl(card: EssentialCardSearchItem) {
  return cardImageUrl(card, assetBaseUrl);
}

/** Builds the card detail link for one result. */
function cardLink(card: EssentialCardSearchItem) {
  return `/card/${encodeURIComponent(card.cardId)}`;
}

/** Returns the first attribute icon token for a card, if any. */
function primaryAttribute(card: EssentialCardSearchItem) {
  return attributeTokens(card.attribute)[0] ?? null;
}

/** Builds the localized attribute label for a card. */
function attributeLabel(card: EssentialCardSearchItem) {
  const labels = attributeTokens(card.attribute)
    .map(token => t(`yugioh.search.parameter.attribute.${token}`));
  return labels.length > 0 ? labels.join(' / ') : null;
}

/** Builds the localized race label for a card. */
function raceLabel(card: EssentialCardSearchItem) {
  const labels = raceTokens(card.race)
    .map(token => t(`yugioh.search.parameter.race.${token}`));
  return labels.length > 0 ? labels.join(' / ') : null;
}

/** Builds the localized level, rank, or link label for a card. */
function rankLabel(card: EssentialCardSearchItem) {
  const info = cardRankInfo(card);
  return info == null ? null : `${t(`yugioh.search.command.${info.kind}`)} ${info.value}`;
}

/** Builds the attack/defense pair for a card when either value exists. */
function statsText(card: EssentialCardSearchItem) {
  if (card.stats.attack == null && card.stats.defense == null) {
    return null;
  }

  return `${cardStatText(card.stats.attack)}/${cardStatText(card.stats.defense)}`;
}

/** Returns plain display text for one table cell. */
function cellValue(card: EssentialCardSearchItem, key: SearchTableColumnKey) {
  switch (key) {
  case 'name':
    return card.name ?? card.cardId;
  case 'typeline':
    return card.typeline ?? '';
  case 'attribute':
    return attributeLabel(card) ?? '—';
  case 'race':
    return raceLabel(card) ?? '—';
  case 'level':
    return rankLabel(card) ?? '—';
  case 'attack':
    return cardStatText(card.stats.attack);
  case 'defense':
    return cardStatText(card.stats.defense);
  case 'code':
    return card.cardId;
  }
}

/** Builds export header labels for the currently visible table columns. */
function exportHeader() {
  return visibleColumns.value.map(column => t(column.labelKey));
}

/** Builds export rows for the currently visible table columns. */
function exportRows() {
  return cards.value.map(card =>
    visibleColumns.value.map(column => cellValue(card, column.key)));
}

// ── Table actions ─────────────────────────────────────────────────────────────

/** Copies the visible table data as TSV. */
async function copyTableData() {
  try {
    await navigator.clipboard.writeText(buildTsv(exportHeader(), exportRows()));
    toast.add({ title: t('yugioh.search.table.copied'), color: 'success' });
  } catch {
    // Clipboard availability is optional; keep the page usable when it is denied.
  }
}

/** Downloads the visible table data as a CSV file. */
function exportTableData() {
  const csv = buildCsv(exportHeader(), exportRows());
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'yugioh-search-results.csv';
  link.click();
  URL.revokeObjectURL(url);
}

// ── Search execution ──────────────────────────────────────────────────────────

/** Updates the page without dropping the active query or other URL params. */
function changePage(nextPage: number) {
  if (nextPage === page.value) {
    return;
  }

  void router.replace({
    query: {
      ...route.query,
      page: nextPage,
    },
  });
}

/** Records the Vue and browser-frame delay after a response is applied. */
async function measureResultUpdate(sequence: number, startedAt: number) {
  await nextTick();
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

  if (sequence === requestSequence) {
    renderElapsed.value = performance.now() - startedAt;
  }
}

/** Runs the current query and keeps only the latest response and timings. */
async function doSearch() {
  const sequence = ++requestSequence;

  if (q.value.trim() === '') {
    data.value = null;
    fetchError.value = null;
    requestElapsed.value = null;
    renderElapsed.value = null;
    searching.value = false;
    return;
  }

  searching.value = true;
  fetchError.value = null;
  requestElapsed.value = null;
  renderElapsed.value = null;
  const requestStartedAt = import.meta.client ? performance.now() : null;

  try {
    const result = await $orpc.yugioh.search.essential({
      q:           q.value,
      page:        page.value,
      pageSize:    pageSize.value,
      lang:        searchLang.value,
      sourceOrder: config.value.sourceOrder,
      ambit:       ambitLevel.value ?? undefined,
    });

    if (sequence === requestSequence) {
      const receivedAt = requestStartedAt == null ? null : performance.now();
      data.value = result;
      if (requestStartedAt != null && receivedAt != null) {
        requestElapsed.value = receivedAt - requestStartedAt;
        void measureResultUpdate(sequence, receivedAt);
      }
    }
  } catch {
    if (sequence === requestSequence) {
      data.value = null;
      fetchError.value = t('yugioh.search.failed');
      if (requestStartedAt != null) {
        requestElapsed.value = performance.now() - requestStartedAt;
      }
    }
  } finally {
    if (sequence === requestSequence) {
      searching.value = false;
    }
  }
}

watch(
  () => [
    q.value,
    page.value,
    pageSize.value,
    searchLang.value,
    ambitLevel.value,
    JSON.stringify(config.value.sourceOrder ?? {}),
  ] as const,
  () => {
    void doSearch();
  },
  { immediate: true },
);

onMounted(() => {
  subheaderReady.value = true;
});
</script>
