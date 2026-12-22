<template>
  <div>
    <Teleport to="#subheader-portal" defer>
      <div class="controller flex h-12 items-center gap-3 px-4 shadow-md">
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
          :aria-expanded="isAdvancedOpen"
          @click="openAdvanced"
        >
          {{ t('pokemon.search.advanced.$self') }}
        </UButton>

        <span
          v-if="data?.result != null"
          class="shrink-0 font-mono text-sm text-white/70"
        >
          {{ t('pokemon.search.resultCount', { count: total }) }}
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

    <Transition name="filter-panel">
      <div v-if="isAdvancedOpen" class="advanced-panel">
        <div class="sticky top-0 z-10 mb-4 flex min-h-12 items-center gap-2 border-b border-white/15 bg-[#0b1b3a] px-4">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-white/70">
            {{ dsl || t('pokemon.search.advanced.emptyQuery') }}
          </code>
          <div class="flex items-center gap-2">
            <UButton
              icon="lucide:rotate-ccw"
              variant="outline"
              color="primary"
              size="sm"
              class="text-white! ring-white!"
              @click="resetAdvancedSearch"
            >
              {{ t('pokemon.search.advanced.reset') }}
            </UButton>
            <UButton
              icon="lucide:search"
              size="sm"
              color="primary"
              variant="solid"
              :disabled="dsl.trim() === ''"
              @click="commitAdvancedSearch"
            >
              {{ t('pokemon.search.advanced.search') }}
            </UButton>
            <UButton
              icon="lucide:x"
              variant="ghost"
              color="neutral"
              size="sm"
              class="text-white hover:bg-white/15"
              :aria-label="t('pokemon.search.advanced.close')"
              @click="closeAdvancedSearch"
            />
          </div>
        </div>

        <UCard class="mx-auto max-w-2xl">
          <div
            v-if="preserved.length > 0"
            class="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <p>{{ t('pokemon.search.advanced.preservedHint') }}</p>
            <div class="mt-1.5 flex flex-wrap gap-1.5">
              <code
                v-for="fragment in preserved"
                :key="fragment"
                class="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-amber-500/20"
              >
                {{ fragment }}
              </code>
            </div>
          </div>

          <div class="grid gap-4">
            <label class="grid gap-1.5 text-sm">
              <span class="text-muted">{{ t('pokemon.search.advanced.keyword') }}</span>
              <UInput
                v-model="state.keyword"
                size="sm"
                :placeholder="t('pokemon.search.advanced.keywordPlaceholder')"
              />
            </label>

            <div class="grid gap-4 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.name') }}</span>
                <UInput v-model="state.name" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.text') }}</span>
                <UInput v-model="state.text" size="sm" />
              </label>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.ruby') }}</span>
                <UInput v-model="state.ruby" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.attack') }}</span>
                <UInput v-model="state.attack" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.ability') }}</span>
                <UInput v-model="state.ability" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.rule') }}</span>
                <UInput v-model="state.rule" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.evolvesFrom') }}</span>
                <UInput v-model="state.evolvesFrom" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.type') }}</span>
                <UInput v-model="state.type" size="sm" />
              </label>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.kind') }}</span>
                <USelect
                  :model-value="state.kind"
                  :items="kindItems"
                  size="sm"
                  class="w-full"
                  @update:model-value="value => state.kind = String(value ?? '') as PokemonAdvancedSearchState['kind']"
                />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.subtype') }}</span>
                <UInput v-model="state.subtype" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.marker') }}</span>
                <UInput v-model="state.marker" size="sm" />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.stage') }}</span>
                <UInput v-model="state.stage" size="sm" />
              </label>
            </div>

            <div class="grid gap-4 sm:grid-cols-3">
              <div
                v-for="field in numericFields"
                :key="field.key"
                class="grid gap-1.5 text-sm"
              >
                <span class="text-muted">{{ field.label }}</span>
                <div class="flex items-center gap-2">
                  <USelect
                    :model-value="state[field.key].operator"
                    :items="numericOperatorItems"
                    size="sm"
                    class="w-20"
                    @update:model-value="value => state[field.key].operator = String(value ?? ':') as PokemonNumericOperator"
                  />
                  <UInput
                    v-model="state[field.key].value"
                    size="sm"
                    class="flex-1"
                    inputmode="numeric"
                  />
                  <UButton
                    :variant="state[field.key].negative ? 'solid' : 'outline'"
                    :color="state[field.key].negative ? 'error' : 'neutral'"
                    size="sm"
                    @click="state[field.key].negative = !state[field.key].negative"
                  >
                    {{ t('pokemon.search.advanced.negate') }}
                  </UButton>
                </div>
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.scope') }}</span>
                <USelect
                  :model-value="state.scope"
                  :items="scopeItems"
                  size="sm"
                  class="w-full"
                  @update:model-value="value => state.scope = String(value ?? '') as PokemonSearchScope"
                />
              </label>
              <label class="grid gap-1.5 text-sm">
                <span class="text-muted">{{ t('pokemon.search.advanced.language') }}</span>
                <USelect
                  :model-value="state.lang"
                  :items="languageItems"
                  size="sm"
                  class="w-full"
                  @update:model-value="value => state.lang = String(value ?? '')"
                />
              </label>
            </div>
          </div>
        </UCard>
      </div>
    </Transition>

    <div
      v-if="q.trim() === ''"
      class="mx-auto flex max-w-6xl flex-col items-center justify-center gap-3 py-24 text-center text-muted"
    >
      <UIcon name="lucide:search" class="size-12" />
      <p class="text-lg font-medium">
        {{ t('pokemon.search.emptyQuery') }}
      </p>
      <p class="text-sm">
        {{ t('pokemon.search.hint') }}
      </p>
    </div>

    <template v-else>
      <div v-if="errorText != null" class="mx-auto mb-6 mt-16 max-w-6xl px-4">
        <UAlert
          color="error"
          variant="soft"
          icon="lucide:circle-alert"
          :title="t('pokemon.search.failed')"
          :description="errorText"
        />
      </div>

      <div
        v-else-if="data != null && cards.length === 0"
        class="mx-auto flex max-w-6xl flex-col items-center justify-center gap-3 py-24 text-center text-muted"
      >
        <UIcon name="lucide:search-x" class="size-12" />
        <p class="text-lg font-medium">
          {{ t('pokemon.search.noResult') }}
        </p>
        <p class="break-all text-sm">
          {{ q }}
        </p>
      </div>

      <div
        v-else-if="searching && cards.length === 0"
        class="mx-auto flex max-w-6xl items-center justify-center gap-2 py-24 text-muted"
      >
        <UIcon name="lucide:refresh-cw" class="size-5 animate-spin" />
        <span>{{ t('pokemon.search.loading') }}</span>
      </div>

      <div v-else-if="cards.length > 0" class="px-4 py-6">
        <div class="grid grid-cols-[repeat(auto-fill,200px)] justify-center gap-3">
          <NuxtLink
            v-for="card in cards"
            :key="card.cardId"
            :to="searchCardDetailLink(card)"
            target="_blank"
            class="block w-50"
          >
            <CardImage
              :resources="searchPrintImageResources(card.print.image)"
              :alt="card.name ?? card.cardId"
              loading="lazy"
            />
            <div
              class="mt-1.5 truncate px-1 text-center text-sm"
              :lang="card.locale ?? undefined"
            >
              <CardText :text="card.name ?? card.cardId" context="name" />
            </div>
          </NuxtLink>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type {
  EssentialCardSearchItem,
  EssentialSearchResult,
} from '@tcg-cards/model/pokemon/schema/search';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';

import { AMBITS, detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';

import { useAdvancedSearch } from '~/composables/advanced-search';
import { explain } from '~/search';
import { createSearchExplainI18n } from '~/search/explain';
import type {
  PokemonAdvancedSearchState,
  PokemonNumericOperator,
  PokemonSearchScope,
} from '~/utils/advanced-search';
import { readSearchRouteQuery } from '~/utils/search-query';
import {
  searchCardDetailLink,
  searchPrintImageResources,
} from '~/utils/search-results';

definePageMeta({
  layout:    'main',
  titleType: 'input',
});

const route = useRoute();
const router = useRouter();
const { $orpc } = useNuxtApp();
const i18n = useI18n();
const { t, te } = i18n;
const locale = useGameLocale();
const ambitLevel = useAmbitParam();

useTitle(() => t('pokemon.search.$self'));

const searchLang = computed(() => pokemonLocale.safeParse(locale.value).data ?? 'en');
const routeQuery = computed(() => readSearchRouteQuery(route.query as Record<string, unknown>));
const q = computed(() => routeQuery.value.q);
const page = computed(() => routeQuery.value.page);
const pageSize = computed(() => routeQuery.value.pageSize);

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
const explainText = computed(() =>
  q.value.trim() === ''
    ? t('pokemon.search.emptyQuery')
    : explained.value.text);

const isAdvancedOpen = computed(() => route.query.advanced !== undefined);

const {
  state,
  dsl,
  preserved,
  reset: resetAdvancedState,
  load: loadAdvancedState,
} = useAdvancedSearch();

const scopeItems = computed(() => [
  { value: '', label: t('pokemon.search.advanced.scopeDefault') },
  { value: 'primary', label: t('pokemon.search.advanced.scopePrimary') },
  { value: 'full', label: t('pokemon.search.advanced.scopeFull') },
]);

const kindItems = computed(() => [
  { value: '', label: t('pokemon.search.advanced.anyKind') },
  { value: 'pokemon', label: t('pokemon.kind.pokemon') },
  { value: 'trainer', label: t('pokemon.kind.trainer') },
  { value: 'energy', label: t('pokemon.kind.energy') },
]);

const numericOperatorItems = [
  { value: ':', label: ':' },
  { value: '=', label: '=' },
  { value: '>', label: '>' },
  { value: '>=', label: '>=' },
  { value: '<', label: '<' },
  { value: '<=', label: '<=' },
];

const numericFields = computed(() => [
  { key: 'level' as const, label: t('pokemon.search.advanced.level') },
  { key: 'hp' as const, label: t('pokemon.search.advanced.hp') },
  { key: 'retreat' as const, label: t('pokemon.search.advanced.retreat') },
]);

const languageItems = computed(() => [
  { value: '', label: t('pokemon.search.advanced.anyLanguage') },
  ...pokemonLocale.options.map(value => ({
    value,
    label: t(`pokemon.lang.${value}`),
  })),
]);

const cards = computed<EssentialCardSearchItem[]>(() => data.value?.result?.result ?? []);
const total = computed(() => data.value?.result?.total ?? 0);
const totalPage = computed(() => data.value?.result?.totalPage ?? 0);

/** The ambit ceiling the query asked for before server-side widening. */
const requestedAmbit = computed<Ambit>(() => {
  const detected = detectAmbit(q.value);
  return detected.pinned ?? (detected.explicit ? 'primary' : ambitLevel.value ?? 'primary');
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

  const firstError = data.value?.errors?.[0] as { type?: unknown, payload?: Record<string, unknown> } | undefined;
  if (firstError == null) {
    return null;
  }

  if (typeof firstError.type === 'string' && te(`search.error.${firstError.type}`)) {
    return t(`search.error.${firstError.type}`, firstError.payload ?? {});
  }

  return t('pokemon.search.failed');
});

/** Resolves a server-measured search phase to localized wording. */
const timingStageLabels: Record<string, string> = {
  'dataset-status-check':     'queryPreparation',
  'query-preparation':        'queryPreparation',
  'legacy-translation':       'queryTranslation',
  'route-selection':          'querySelection',
  'local-route-selection':    'querySelection',
  'query-compilation':        'queryCompilation',
  'database-result-query':    'matchingCards',
  'database-count-query':     'countMatches',
  'database-candidate-query': 'matchingCards',
  'result-shaping':           'prepareResults',
  'essential-result-shaping': 'prepareResults',
};

const timingLabels = computed(() => ({
  open:       t('pokemon.search.timing.open'),
  title:      t('pokemon.search.timing.title'),
  request:    t('pokemon.search.timing.request'),
  server:     t('pokemon.search.timing.server'),
  pageUpdate: t('pokemon.search.timing.pageUpdate'),
  stageLabel: (key: string) => t(`pokemon.search.timing.stages.${timingStageLabels[key] ?? 'other'}`),
}));

/** Opens the advanced filter panel without changing the active query. */
function openAdvanced() {
  if (isAdvancedOpen.value) {
    return;
  }

  loadAdvancedState(q.value);
  void router.replace({ query: { ...route.query, advanced: '1' } });
}

/** Closes the advanced panel while keeping the active query. */
function closeAdvancedSearch() {
  const nextQuery = { ...route.query };
  delete nextQuery.advanced;
  void router.replace({ query: nextQuery });
}

/** Clears all advanced filter controls while keeping the panel open. */
function resetAdvancedSearch() {
  resetAdvancedState();
}

/** Applies the generated DSL query to the URL and runs the search. */
function commitAdvancedSearch() {
  if (dsl.value.trim() === '') {
    return;
  }

  void router.replace({ path: '/search', query: { q: dsl.value } });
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
    const result = await $orpc.pokemon.search.essential({
      q:        q.value,
      page:     page.value,
      pageSize: pageSize.value,
      lang:     searchLang.value,
      ambit:    ambitLevel.value ?? undefined,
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
      fetchError.value = t('pokemon.search.failed');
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
  ] as const,
  () => {
    void doSearch();
  },
  { immediate: true },
);
</script>

<style lang="scss" scoped>
.controller {
  background-color: rgba(37, 99, 235, 0.88);
  backdrop-filter: blur(8px);
}

.advanced-panel {
  position: fixed;
  top: var(--ui-header-height, 64px);
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 50;
  overflow-y: auto;
  background: rgba(11, 27, 58, 0.97);
  padding-bottom: 1.5rem;
}

.filter-panel-enter-active {
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.filter-panel-leave-active {
  transition: transform 0.15s ease, opacity 0.15s ease;
}

.filter-panel-enter-from,
.filter-panel-leave-to {
  transform: translateY(-10px);
  opacity: 0;
}
</style>
