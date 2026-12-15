<template>
  <div class="mx-auto max-w-7xl">
    <div v-if="q.trim() === ''" class="flex flex-col items-center justify-center gap-3 py-24 text-center text-muted">
      <UIcon name="lucide:search" class="size-12" />
      <p class="text-lg font-medium">{{ t('yugioh.search.emptyQuery') }}</p>
      <p class="text-sm">{{ t('yugioh.search.hint') }}</p>
    </div>

    <template v-else>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <UIcon
          v-show="searching"
          name="lucide:refresh-cw"
          class="size-4 shrink-0 animate-spin text-muted"
        />

        <SearchAmbitLanding
          v-if="data?.result != null"
          :ambit="landingAmbit"
          :widened="widened"
        />

        <span class="min-w-0 flex-1 truncate text-sm text-muted">
          {{ explained.text }}
        </span>

        <span v-if="data?.result != null" class="shrink-0 font-mono text-sm text-muted">
          {{ t('yugioh.search.resultCount', { count: total }) }}
        </span>

        <UPagination
          v-if="totalPage > 1"
          :page="page"
          :total="total"
          :items-per-page="pageSize"
          size="sm"
          @update:page="changePage"
        />
      </div>

      <UAlert
        v-if="errorText"
        color="error"
        variant="soft"
        icon="lucide:circle-alert"
        :title="t('yugioh.search.failed')"
        :description="errorText"
        class="mb-6"
      />

      <div
        v-else-if="data != null && cards.length === 0"
        class="flex flex-col items-center justify-center gap-3 py-24 text-center text-muted"
      >
        <UIcon name="lucide:search-x" class="size-12" />
        <p class="text-lg font-medium">{{ t('yugioh.search.noResult') }}</p>
        <p class="break-all text-sm">{{ q }}</p>
      </div>

      <div
        v-else-if="cards.length > 0"
        class="grid grid-cols-[repeat(auto-fill,200px)] gap-3"
      >
        <NuxtLink
          v-for="card in cards"
          :key="card.cardId"
          :to="`/card/${encodeURIComponent(card.cardId)}`"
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
          <p v-if="card.name != null" class="mt-1 truncate text-center text-xs text-muted">
            {{ card.name }}
          </p>
        </NuxtLink>
      </div>

      <div
        v-else-if="searching"
        class="flex items-center justify-center gap-2 py-24 text-muted"
      >
        <UIcon name="lucide:refresh-cw" class="size-5 animate-spin" />
        <span>{{ t('yugioh.search.loading') }}</span>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { YugiohConfig } from '@tcg-cards/model/user-config';
import { yugiohLocale } from '@tcg-cards/model/user-config';

import type { EssentialCardSearchItem, EssentialSearchResult } from '#model/yugioh/schema/search';
import { AMBITS, detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';

import { explain } from '~/search';
import { createSearchExplainI18n } from '~/search/explain';

definePageMeta({ layout: 'main', title: '卡牌搜索', titleType: 'input' });

const route = useRoute();
const router = useRouter();
const { $orpc } = useNuxtApp();
const i18n = useI18n();
const { t, te } = i18n;
const locale = useGameLocale();
const searchLang = computed(() => yugiohLocale.safeParse(locale.value).data ?? 'ja');
const { config } = useUserConfig<YugiohConfig>();
const { public: { assetBaseUrl } } = useRuntimeConfig();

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

const data = ref<EssentialSearchResult | null>(null);
const searching = ref(false);
const fetchError = ref<string | null>(null);
let requestSequence = 0;

const explainI18n = createSearchExplainI18n(
  (key, named) => named != null ? t(key, named) : t(key),
  key => te(key),
);

const explained = computed(() => explain.explain(q.value, explainI18n));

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

/** Builds the versioned primary image URL for one card result. */
function imageUrl(card: EssentialCardSearchItem) {
  if (card.imageKey == null) {
    return null;
  }

  const base = assetBaseUrl.replace(/\/+$/, '');
  const version = card.imageSha256 != null ? `?v=${card.imageSha256}` : '';
  return `${base}/${card.imageKey}${version}`;
}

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

/** Runs the current query and keeps only the latest response. */
async function doSearch() {
  const sequence = ++requestSequence;

  if (q.value.trim() === '') {
    data.value = null;
    fetchError.value = null;
    searching.value = false;
    return;
  }

  searching.value = true;
  fetchError.value = null;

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
      data.value = result;
    }
  } catch {
    if (sequence === requestSequence) {
      data.value = null;
      fetchError.value = t('yugioh.search.failed');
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
</script>
