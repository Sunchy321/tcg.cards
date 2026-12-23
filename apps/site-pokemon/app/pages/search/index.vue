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
      <div v-if="isAdvancedOpen" class="filter-panel-container pb-6">
        <div class="sticky top-0 z-10 mb-4 flex min-h-12 items-center gap-2 border-b border-white/15 bg-[#0b1b3a] px-4">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-white/70">
            {{ dslExplained || t('pokemon.search.advanced.emptyQuery') }}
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

        <div class="mx-auto max-w-5xl px-4 xl:mx-0 xl:max-w-none">
          <div
            v-if="preserved.length > 0"
            class="mb-4 rounded-lg border border-pokemon-200/20 bg-pokemon-500/10 px-4 py-2 text-xs text-pokemon-100/80"
          >
            <p>{{ t('pokemon.search.advanced.preservedHint') }}</p>
            <div class="mt-1.5 flex flex-wrap gap-1.5">
              <code
                v-for="fragment in preserved"
                :key="fragment"
                class="rounded bg-pokemon-500/20 px-1.5 py-0.5 font-mono text-[11px]"
              >
                {{ fragment }}
              </code>
            </div>
          </div>

          <div class="columns-1 gap-x-4 lg:columns-2 xl:columns-3">
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:list-filter" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionQuery') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('pokemon.search.advanced.scope')" icon="lucide:layers">
                  <USelect
                    :model-value="state.scope || undefined"
                    :items="scopeItems"
                    size="sm"
                    class="w-full"
                    :placeholder="t('pokemon.search.advanced.scopeDefault')"
                    @update:model-value="value => state.scope = String(value ?? '') as PokemonSearchScope"
                  />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.keyword')" icon="lucide:search">
                  <UInput
                    v-model="state.keyword"
                    size="sm"
                    class="w-full"
                    :placeholder="t('pokemon.search.advanced.keywordPlaceholder')"
                  />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.language')" icon="lucide:languages">
                  <USelect
                    :model-value="state.lang || undefined"
                    :items="languageItems"
                    size="sm"
                    class="w-full"
                    :placeholder="t('pokemon.search.advanced.anyLanguage')"
                    @update:model-value="value => state.lang = String(value ?? '')"
                  />
                </FieldRow>
              </div>
            </section>

            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:text" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionText') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('pokemon.search.advanced.name')" icon="lucide:type">
                  <UInput v-model="state.name" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.text')" icon="lucide:align-left">
                  <UInput v-model="state.text" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.ruby')" icon="lucide:book-open-text">
                  <UInput v-model="state.ruby" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.evolvesFrom')" icon="lucide:git-branch">
                  <UInput v-model="state.evolvesFrom" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.attack')" icon="lucide:swords">
                  <UInput v-model="state.attack" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow
                  v-for="field in attackFields"
                  :key="field.key"
                  :label="field.label"
                  :icon="field.icon"
                >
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
                      class="min-w-0 flex-1"
                      :placeholder="field.label"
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
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.ability')" icon="lucide:sparkles">
                  <UInput v-model="state.ability" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.rule')" icon="lucide:scroll-text">
                  <UInput v-model="state.rule" size="sm" class="w-full" />
                </FieldRow>
              </div>
            </section>

            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:tags" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionCard') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-4 px-5 pb-5">
                <div>
                  <p class="mb-2 text-xs text-gray-500 dark:text-white/50">
                    {{ t('pokemon.search.advanced.kind') }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <button
                      v-for="item in kindItems"
                      :key="item.value"
                      type="button"
                      class="chip-btn"
                      :class="{ active: state.kind === item.value }"
                      :aria-pressed="state.kind === item.value"
                      @click="toggleKind(item.value)"
                    >
                      {{ item.label }}
                    </button>
                  </div>
                </div>
                <div>
                  <p class="mb-2 text-xs text-gray-500 dark:text-white/50">
                    {{ t('pokemon.search.advanced.type') }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <button
                      v-for="item in typeItems"
                      :key="item.value"
                      type="button"
                      class="chip-btn"
                      :class="{ active: selectedTypeTokens.has(item.value) }"
                      :aria-pressed="selectedTypeTokens.has(item.value)"
                      @click="toggleType(item.value)"
                    >
                      <EnergySymbol :energy="item.energy" class="chip-icon" />
                      <span class="whitespace-nowrap">{{ item.label }}</span>
                    </button>
                  </div>
                </div>
                <FieldRow :label="t('pokemon.search.advanced.subtype')" icon="lucide:tag">
                  <UInput v-model="state.subtype" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.stage')" icon="lucide:layers">
                  <UInput v-model="state.stage" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.marker')" icon="lucide:badge-check">
                  <UInput v-model="state.marker" size="sm" class="w-full" />
                </FieldRow>
              </div>
            </section>

            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:bar-chart-3" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionStats') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow
                  v-for="field in numericFields"
                  :key="field.key"
                  :label="field.label"
                  :icon="field.icon"
                >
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
                      class="min-w-0 flex-1"
                      :inputmode="field.inputmode"
                      :placeholder="field.label"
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
                </FieldRow>
              </div>
            </section>

            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:layers-2" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionPrint') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('pokemon.search.advanced.set')" icon="lucide:package">
                  <UInput v-model="state.set" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.number')" icon="lucide:hash">
                  <UInput v-model="state.number" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.rarity')" icon="lucide:star">
                  <UInput v-model="state.rarity" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.regulationMark')" icon="lucide:badge-check">
                  <UInput v-model="state.regulationMark" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.stamp')" icon="lucide:stamp">
                  <UInput v-model="state.stamp" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.edition')" icon="lucide:book-marked">
                  <UInput v-model="state.edition" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.artist')" icon="lucide:palette">
                  <UInput v-model="state.artist" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.releaseDate')" icon="lucide:calendar">
                  <div class="flex items-center gap-2">
                    <USelect
                      :model-value="state.releaseDate.operator"
                      :items="numericOperatorItems"
                      size="sm"
                      class="w-20"
                      @update:model-value="value => state.releaseDate.operator = String(value ?? ':') as PokemonNumericOperator"
                    />
                    <UInput
                      v-model="state.releaseDate.value"
                      size="sm"
                      class="min-w-0 flex-1"
                      :placeholder="t('pokemon.search.advanced.releaseDatePlaceholder')"
                    />
                    <UButton
                      :variant="state.releaseDate.negative ? 'solid' : 'outline'"
                      :color="state.releaseDate.negative ? 'error' : 'neutral'"
                      size="sm"
                      @click="state.releaseDate.negative = !state.releaseDate.negative"
                    >
                      {{ t('pokemon.search.advanced.negate') }}
                    </UButton>
                  </div>
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.pieceFormat')" icon="lucide:puzzle">
                  <UInput v-model="state.pieceFormat" size="sm" class="w-full" />
                </FieldRow>
              </div>
            </section>

            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-pokemon-100">
                  <UIcon name="lucide:bug" class="size-5" />
                  <span>{{ t('pokemon.search.advanced.sectionSpecies') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('pokemon.search.advanced.species')" icon="lucide:paw-print">
                  <UInput v-model="state.species" size="sm" class="w-full" />
                </FieldRow>
                <FieldRow :label="t('pokemon.search.advanced.form')" icon="lucide:sparkles">
                  <UInput v-model="state.form" size="sm" class="w-full" />
                </FieldRow>
              </div>
            </section>
          </div>
        </div>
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

      <template v-else-if="cards.length > 0">
        <div v-if="searchLayout === 'grid'" class="px-4 py-6">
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

        <div v-else-if="searchLayout === 'list'" class="mx-auto max-w-6xl px-4 py-6">
          <div class="flex flex-col gap-3">
            <NuxtLink
              v-for="card in cards"
              :key="card.cardId"
              :to="searchCardDetailLink(card)"
              target="_blank"
              class="block"
            >
              <UCard class="transition hover:ring-2 hover:ring-primary/30">
                <div class="flex gap-4">
                  <div class="w-24 shrink-0">
                    <CardImage
                      :resources="searchPrintImageResources(card.print.image)"
                      :alt="card.name ?? card.cardId"
                      loading="lazy"
                    />
                  </div>
                  <div class="min-w-0 flex-1">
                    <h2
                      class="text-lg font-semibold leading-tight wrap-break-word"
                      :lang="card.locale ?? undefined"
                    >
                      <CardText :text="card.name ?? card.cardId" context="name" />
                    </h2>
                    <div class="mt-2 flex flex-wrap gap-1.5 text-sm text-muted">
                      <UBadge color="neutral" variant="subtle">
                        {{ searchTableColumnText(card, 'set', translateType) }}
                      </UBadge>
                      <UBadge color="neutral" variant="subtle" class="font-mono">
                        {{ searchTableColumnText(card, 'number') }}
                      </UBadge>
                      <UBadge v-if="card.print.rarity != null" color="neutral" variant="subtle">
                        {{ searchTableColumnText(card, 'rarity') }}
                      </UBadge>
                      <UBadge v-if="card.hp != null" color="primary" variant="subtle">
                        HP {{ searchTableColumnText(card, 'hp') }}
                      </UBadge>
                    </div>
                    <p v-if="card.types.length > 0" class="mt-2 text-sm text-muted">
                      {{ searchTableColumnText(card, 'type', translateType) }}
                    </p>
                  </div>
                </div>
              </UCard>
            </NuxtLink>
          </div>
        </div>

        <div v-else class="mx-auto max-w-7xl px-4 py-6">
          <UCard class="overflow-hidden">
            <div class="overflow-x-auto">
              <table class="w-full">
                <thead>
                  <tr class="border-b border-gray-200 dark:border-gray-700">
                    <th
                      v-for="column in tableColumns"
                      :key="column.key"
                      class="whitespace-nowrap px-3 py-2 text-left font-medium text-gray-500 dark:text-gray-400"
                    >
                      <label class="inline-flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          :checked="selectedColumns.includes(column.key)"
                          class="size-3 rounded"
                          :aria-label="t('pokemon.search.table.toggleColumn', { column: t(column.labelKey) })"
                          @change="toggleColumn(column.key)"
                        >
                        {{ t(column.labelKey) }}
                      </label>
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
                      v-for="column in visibleColumns"
                      :key="column.key"
                      class="px-3 py-2 text-gray-700 dark:text-gray-300"
                    >
                      <NuxtLink
                        v-if="column.key === 'name'"
                        :to="searchCardDetailLink(card)"
                        target="_blank"
                        class="font-medium text-primary hover:underline"
                      >
                        {{ searchTableColumnText(card, column.key) }}
                      </NuxtLink>
                      <template v-else>
                        {{ searchTableColumnText(card, column.key, translateType) }}
                      </template>
                    </td>
                    <td
                      v-if="visibleColumns.length === 0"
                      class="px-3 py-2 text-muted"
                    >
                      {{ t('pokemon.search.table.noColumns') }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>
        </div>
      </template>
  </template></div>
</template>

<script setup lang="ts">
import type {
  EssentialCardSearchItem,
  EssentialSearchResult,
} from '@tcg-cards/model/pokemon/schema/search';
import type { PokemonConfig } from '@tcg-cards/model/user-config';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  normalizePokemonTypeToken,
  pokemonTypeNames,
} from '@tcg-cards/model/pokemon/search/tokens';

import { AMBITS, detectAmbit } from '#search/ambit';
import type { Ambit } from '#search/ambit';

import { useAdvancedSearch } from '~/composables/advanced-search';
import { explain } from '~/search';
import { createSearchExplainI18n } from '~/search/explain';
import type {
  PokemonNumericOperator,
  PokemonSearchScope,
} from '~/utils/advanced-search';
import { readSearchRouteQuery } from '~/utils/search-query';
import {
  nextSearchLayout,
  SEARCH_TABLE_COLUMNS,
  searchCardDetailLink,
  searchPrintImageResources,
  searchTableColumnText,
  toggleTableColumn,
} from '~/utils/search-results';
import type { SearchLayout, SearchTableColumnKey } from '~/utils/search-results';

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
const { config, setConfig: setGameConfig } = useUserConfig<PokemonConfig>();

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

const dslExplained = computed(() => {
  const value = dsl.value.trim();
  if (value === '') {
    return '';
  }

  return explain.explain(value, explainI18n).text;
});

const scopeItems = computed(() => [
  { value: 'primary', label: t('pokemon.search.advanced.scopePrimary') },
  { value: 'full', label: t('pokemon.search.advanced.scopeFull') },
]);

const kindItems = computed(() => [
  { value: 'pokemon' as const, label: t('pokemon.kind.pokemon') },
  { value: 'trainer' as const, label: t('pokemon.kind.trainer') },
  { value: 'energy' as const, label: t('pokemon.kind.energy') },
]);

const typeItems = computed(() => pokemonTypeNames.map(value => ({
  value,
  energy: `${value.charAt(0).toUpperCase()}${value.slice(1)}`,
  label:  t(`pokemon.energy.${value}`),
})));

const selectedTypeTokens = computed(() => new Set(
  state.value.type
    .split(',')
    .map(part => normalizePokemonTypeToken(part))
    .filter(token => token !== ''),
));

const numericOperatorItems = [
  { value: ':', label: ':' },
  { value: '=', label: '=' },
  { value: '>', label: '>' },
  { value: '>=', label: '>=' },
  { value: '<', label: '<' },
  { value: '<=', label: '<=' },
];

const attackFields = computed(() => [
  { key: 'attackCost' as const, label: t('pokemon.search.advanced.attackCost'), icon: 'lucide:flame' },
  { key: 'attackDamage' as const, label: t('pokemon.search.advanced.attackDamage'), icon: 'lucide:swords' },
]);

const numericFields = computed(() => [
  { key: 'level' as const, label: t('pokemon.search.advanced.level'), icon: 'lucide:trending-up', inputmode: 'numeric' as const },
  { key: 'hp' as const, label: t('pokemon.search.advanced.hp'), icon: 'lucide:heart-pulse', inputmode: 'numeric' as const },
  { key: 'retreat' as const, label: t('pokemon.search.advanced.retreat'), icon: 'lucide:footprints', inputmode: undefined },
  { key: 'weakness' as const, label: t('pokemon.search.advanced.weakness'), icon: 'lucide:shield-alert', inputmode: undefined },
  { key: 'resistance' as const, label: t('pokemon.search.advanced.resistance'), icon: 'lucide:shield', inputmode: undefined },
]);

const advancedSectionClass = 'mb-4 break-inside-avoid overflow-hidden rounded-2xl border border-pokemon-200/25 bg-[rgba(17,36,74,0.82)] shadow-[0_4px_16px_rgba(0,0,0,0.3)] backdrop-blur-sm';

const languageItems = computed<Array<{ value: string, label: string }>>(() => pokemonLocale.options.map(value => ({
  value,
  label: t(`pokemon.lang.${value}`),
})));

const cards = computed<EssentialCardSearchItem[]>(() => data.value?.result?.result ?? []);
const total = computed(() => data.value?.result?.total ?? 0);
const totalPage = computed(() => data.value?.result?.totalPage ?? 0);

const layoutMeta: Record<SearchLayout, { icon: string, labelKey: string }> = {
  grid:  { icon: 'lucide:layout-grid', labelKey: 'pokemon.search.layoutGrid' },
  list:  { icon: 'lucide:layout-list', labelKey: 'pokemon.search.layoutList' },
  table: { icon: 'lucide:table', labelKey: 'pokemon.search.layoutTable' },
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

/** Adds or removes one table column from the visible column set. */
function toggleColumn(key: SearchTableColumnKey) {
  selectedColumns.value = toggleTableColumn(selectedColumns.value, key);
}

/** Translates one canonical energy token for table and list labels. */
function translateType(token: string): string {
  const key = `pokemon.energy.${token}`;
  return te(key) ? t(key) : token;
}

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

/** Toggles one card kind chip on or off. */
function toggleKind(value: 'pokemon' | 'trainer' | 'energy') {
  state.value.kind = state.value.kind === value ? '' : value;
}

/** Toggles one energy type token in the comma-separated type filter. */
function toggleType(value: string) {
  const parts = state.value.type
    .split(',')
    .map(part => part.trim())
    .filter(part => part !== '');
  const index = parts.findIndex(part => normalizePokemonTypeToken(part) === value);

  if (index >= 0) {
    parts.splice(index, 1);
  } else {
    parts.push(value);
  }

  state.value.type = parts.join(',');
}

/** Opens the advanced filter panel without changing the active query. */
function openAdvanced() {
  if (isAdvancedOpen.value) {
    return;
  }

  loadAdvancedState(q.value);
  void router.replace({ query: { ...route.query, advanced: null } });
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

.filter-panel-container {
  position: fixed;
  top: var(--ui-header-height, 64px);
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 50;
  background: rgba(11, 27, 58, 0.97);
  overflow-y: auto;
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

.panel-divider {
  height: 1px;
  background: linear-gradient(90deg, transparent 0%, rgba(110, 165, 255, 0.4) 50%, transparent 100%);
  margin-bottom: 16px;
}

.chip-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid rgba(125, 175, 255, 0.45);
  background: rgba(20, 40, 82, 0.85);
  color: #eef4ff;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;

  &:hover {
    border-color: rgba(160, 200, 255, 0.7);
    background: rgba(28, 52, 100, 0.9);
  }

  &.active {
    background: linear-gradient(135deg, rgba(37, 99, 235, 0.9) 0%, rgba(29, 78, 216, 0.95) 100%);
    border-color: rgba(147, 197, 253, 0.7);
    color: #ffffff;
    box-shadow: 0 0 12px rgba(96, 165, 250, 0.4);
  }
}

.chip-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  font-size: 22px;
  line-height: 1;
}
</style>
