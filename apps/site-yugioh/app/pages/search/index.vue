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
          @click="openAdvanced"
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

    <Transition name="filter-panel">
      <div
        v-if="isAdvancedOpen"
        class="filter-panel-container pb-6"
      >
        <div class="sticky top-0 z-10 mb-4 flex min-h-12 items-center gap-2 border-b border-[rgba(200,150,90,0.2)] bg-[rgba(30,20,18,0.97)] px-4">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-yugioh-100/70">
            {{ dslExplained || t('yugioh.search.advanced.emptyQuery') }}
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
              {{ t('yugioh.search.advanced.reset') }}
            </UButton>
            <UButton
              icon="lucide:search"
              size="sm"
              color="primary"
              variant="solid"
              :disabled="dsl === ''"
              @click="commitAdvancedSearch"
            >
              {{ t('yugioh.search.advanced.search') }}
            </UButton>
            <UButton
              icon="lucide:x"
              variant="ghost"
              size="sm"
              :aria-label="t('yugioh.search.advanced.close')"
              @click="closeAdvancedSearch"
            />
          </div>
        </div>

        <div class="mx-auto max-w-5xl px-4 xl:mx-0 xl:max-w-none">
          <div
            v-if="preserved.length > 0"
            class="mb-4 rounded-lg border border-yugioh-200/20 bg-yugioh-500/10 px-4 py-2 text-xs text-yugioh-100/80"
          >
            {{ t('yugioh.search.advanced.preservedHint') }}
          </div>

          <div class="columns-1 gap-x-4 lg:columns-2 xl:columns-3">
            <!-- Keyword and search scope -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:text" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.keyword') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('yugioh.search.advanced.scope')" icon="lucide:list-filter">
                  <USelect
                    :model-value="state.scope"
                    :items="scopeItems"
                    size="sm"
                    class="w-full"
                    @update:model-value="value => state.scope = value as KeywordScope"
                  />
                </FieldRow>
                <FieldRow :label="t('yugioh.search.advanced.keyword')" icon="lucide:search">
                  <UInput
                    v-model="state.keyword"
                    size="sm"
                    class="w-full"
                    :inputmode="isNumericKeywordScope ? 'numeric' : 'text'"
                    :placeholder="t('yugioh.search.advanced.keywordPlaceholder')"
                    @input="validateKeywordInput"
                  />
                </FieldRow>
                <FieldRow :label="t('yugioh.search.advanced.language')" icon="lucide:languages">
                  <USelect
                    :model-value="state.lang"
                    :items="languageItems"
                    size="sm"
                    class="w-full"
                    @update:model-value="value => state.lang = String(value ?? ALL_LANGUAGES)"
                  />
                </FieldRow>
              </div>
            </section>

            <!-- Card kind and subtypes -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:tags" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.cardType') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-4 px-5 pb-5">
                <div>
                  <p class="mb-2 text-xs text-gray-500 dark:text-white/50">
                    {{ t('yugioh.search.advanced.cardKind') }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <button
                      v-for="item in kindItems"
                      :key="item.value"
                      type="button"
                      class="chip-btn"
                      :class="{ active: state.kinds.includes(item.value) }"
                      :aria-pressed="state.kinds.includes(item.value)"
                      @click="toggleValue(state.kinds, item.value)"
                    >
                      {{ item.label }}
                    </button>
                  </div>
                </div>
                <div>
                  <p class="mb-2 text-xs text-gray-500 dark:text-white/50">
                    {{ t('yugioh.search.advanced.subtype') }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <button
                      v-for="item in subtypeItems"
                      :key="item.value"
                      type="button"
                      class="chip-btn"
                      :class="{ active: state.subtypes.includes(item.value) }"
                      :aria-pressed="state.subtypes.includes(item.value)"
                      @click="toggleValue(state.subtypes, item.value)"
                    >
                      {{ item.label }}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <!-- Attribute -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:sparkles" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.attribute') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="flex flex-wrap gap-2 px-5 pb-5">
                <button
                  v-for="item in attributeItems"
                  :key="item.value"
                  type="button"
                  class="chip-btn"
                  :class="{ active: state.attributes.includes(item.value) }"
                  :aria-pressed="state.attributes.includes(item.value)"
                  @click="toggleValue(state.attributes, item.value)"
                >
                  <img :src="item.icon" alt="" class="chip-icon">
                  <span>{{ item.label }}</span>
                </button>
              </div>
            </section>

            <!-- Race -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:paw-print" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.race') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="flex flex-wrap gap-2 px-5 pb-5">
                <button
                  v-for="item in raceItems"
                  :key="item.value"
                  type="button"
                  class="chip-btn"
                  :class="{ active: state.races.includes(item.value) }"
                  :aria-pressed="state.races.includes(item.value)"
                  @click="toggleValue(state.races, item.value)"
                >
                  {{ item.label }}
                </button>
              </div>
            </section>

            <!-- Numeric stats -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:bar-chart-3" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.stats') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow
                  v-for="field in numericFields"
                  :key="field.key"
                  :label="t(field.labelKey)"
                >
                  <div class="flex items-center gap-2">
                    <USelect
                      :model-value="state[field.key].operator"
                      :items="numericOperatorItems"
                      size="sm"
                      class="w-20"
                      @update:model-value="value => setNumericOperator(field.key, String(value))"
                    />
                    <UInput
                      :model-value="state[field.key].value"
                      size="sm"
                      class="w-28"
                      inputmode="numeric"
                      :placeholder="t(field.labelKey)"
                      @update:model-value="value => setNumericValue(field.key, String(value))"
                      @input="validateNumericInput"
                    />
                  </div>
                </FieldRow>
              </div>
            </section>

            <!-- Link arrows -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:move-diagonal" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.linkArrows') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="px-5 pb-5">
                <div class="grid w-fit grid-cols-3 gap-1">
                  <template
                    v-for="(digit, index) in linkArrowGrid"
                    :key="digit === '' ? `center-${index}` : digit"
                  >
                    <button
                      v-if="digit === ''"
                      type="button"
                      disabled
                      class="flex size-10 items-center justify-center rounded-md border border-dashed border-yugioh-200/20 text-xs text-yugioh-100/30"
                    >
                      5
                    </button>
                    <button
                      v-else
                      type="button"
                      class="flex size-10 flex-col items-center justify-center gap-0.5 rounded-md border text-sm leading-none transition"
                      :class="state.arrows.includes(digit)
                        ? 'border-yugioh-300/80 bg-yugioh-600/90 text-white shadow-[0_0_12px_rgba(240,160,80,0.35)]'
                        : 'border-yugioh-200/25 bg-black/20 text-yugioh-50 hover:border-yugioh-200/50 hover:bg-yugioh-200/10'"
                      :aria-label="t(`yugioh.search.parameter.link-arrow.${digit}`)"
                      :aria-pressed="state.arrows.includes(digit)"
                      @click="toggleValue(state.arrows, digit)"
                    >
                      <span class="text-[10px] leading-none opacity-70">{{ digit }}</span>
                      <span class="text-sm leading-none">{{ linkArrowGlyphs[digit] }}</span>
                    </button>
                  </template>
                </div>
                <p class="mt-3 text-xs text-gray-500 dark:text-white/50">
                  {{ t('yugioh.search.advanced.linkArrowsHint') }}
                </p>
              </div>
            </section>

            <!-- Attack and defense -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:swords" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.attackDefense') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('yugioh.search.command.attack')" icon="lucide:sword">
                  <div class="flex items-center gap-2">
                    <USelect
                      :model-value="state.attack.operator"
                      :items="numericOperatorItems"
                      size="sm"
                      class="w-20"
                      :disabled="state.attack.unknown"
                      @update:model-value="value => state.attack.operator = value as NumericOperator"
                    />
                    <UInput
                      v-model="state.attack.value"
                      size="sm"
                      class="w-28"
                      inputmode="numeric"
                      :disabled="state.attack.unknown"
                      :placeholder="t('yugioh.search.command.attack')"
                      @input="validateNumericInput"
                    />
                    <UButton
                      :color="state.attack.unknown ? 'primary' : 'neutral'"
                      :variant="state.attack.unknown ? 'soft' : 'outline'"
                      size="sm"
                      class="w-9 justify-center"
                      :aria-pressed="state.attack.unknown"
                      :title="t('yugioh.search.advanced.unknownValue')"
                      :aria-label="t('yugioh.search.advanced.unknownValue')"
                      @click="state.attack.unknown = !state.attack.unknown"
                    >
                      ?
                    </UButton>
                  </div>
                </FieldRow>
                <FieldRow :label="t('yugioh.search.command.defense')" icon="lucide:shield">
                  <div class="flex items-center gap-2">
                    <USelect
                      :model-value="state.defense.operator"
                      :items="numericOperatorItems"
                      size="sm"
                      class="w-20"
                      :disabled="state.defense.unknown"
                      @update:model-value="value => state.defense.operator = value as NumericOperator"
                    />
                    <UInput
                      v-model="state.defense.value"
                      size="sm"
                      class="w-28"
                      inputmode="numeric"
                      :disabled="state.defense.unknown"
                      :placeholder="t('yugioh.search.command.defense')"
                      @input="validateNumericInput"
                    />
                    <UButton
                      :color="state.defense.unknown ? 'primary' : 'neutral'"
                      :variant="state.defense.unknown ? 'soft' : 'outline'"
                      size="sm"
                      class="w-9 justify-center"
                      :aria-pressed="state.defense.unknown"
                      :title="t('yugioh.search.advanced.unknownValue')"
                      :aria-label="t('yugioh.search.advanced.unknownValue')"
                      @click="state.defense.unknown = !state.defense.unknown"
                    >
                      ?
                    </UButton>
                  </div>
                </FieldRow>
              </div>
            </section>

            <!-- Format legality -->
            <section :class="advancedSectionClass">
              <div class="px-5 pt-4">
                <div class="mb-3 flex items-center gap-2 text-base font-semibold text-yugioh-100">
                  <UIcon name="lucide:trophy" class="size-5" />
                  <span>{{ t('yugioh.search.advanced.formatLegality') }}</span>
                </div>
                <div class="panel-divider" />
              </div>
              <div class="space-y-3 px-5 pb-5">
                <FieldRow :label="t('yugioh.search.advanced.format')" icon="lucide:trophy">
                  <div class="flex items-center gap-2">
                    <USelect
                      :model-value="state.format.format || undefined"
                      :items="formatItems"
                      size="sm"
                      class="min-w-0 flex-1"
                      :placeholder="t('yugioh.search.advanced.any')"
                      @update:model-value="value => state.format.format = String(value ?? '')"
                    />
                    <UButton
                      v-if="state.format.format !== ''"
                      icon="lucide:x"
                      variant="ghost"
                      color="neutral"
                      size="sm"
                      :aria-label="t('yugioh.search.advanced.any')"
                      @click="state.format.format = ''"
                    />
                  </div>
                </FieldRow>
                <template v-if="state.format.format !== ''">
                  <FieldRow :label="t('yugioh.search.advanced.condition')" icon="lucide:filter">
                    <USelect
                      :model-value="state.format.mode"
                      :items="formatModeItems"
                      size="sm"
                      class="w-full"
                      @update:model-value="value => state.format.mode = value as FormatMode"
                    />
                  </FieldRow>
                  <FieldRow
                    v-if="state.format.mode === 'status'"
                    :label="t('yugioh.search.advanced.status')"
                    icon="lucide:badge-check"
                  >
                    <USelect
                      :model-value="state.format.status"
                      :items="formatStatusItems"
                      size="sm"
                      class="w-full"
                      @update:model-value="value => state.format.status = String(value ?? '')"
                    />
                  </FieldRow>
                  <FieldRow
                    v-if="state.format.mode === 'points'"
                    :label="t('yugioh.search.advanced.points')"
                    icon="lucide:hash"
                  >
                    <div class="flex items-center gap-2">
                      <USelect
                        :model-value="state.format.operator"
                        :items="pointsOperatorItems"
                        size="sm"
                        class="w-20"
                        @update:model-value="value => state.format.operator = value as PointsOperator"
                      />
                      <UInput
                        v-model="state.format.value"
                        size="sm"
                        class="min-w-0 flex-1"
                        inputmode="decimal"
                        @input="validateDecimalInput"
                      />
                    </div>
                  </FieldRow>
                </template>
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

import { cardTypeSubTokens, yugiohFormatIds, yugiohFormatStatuses } from '@tcg-cards/model/yugioh/search/tokens';

import FieldRow from '~/components/search/FieldRow.vue';
import TextPreviewPopover from '~/components/search/TextPreviewPopover.vue';
import { useAdvancedSearch } from '~/composables/advanced-search';
import type {
  FormatMode,
  NumericOperator,
  PointsOperator,
} from '~/utils/advanced-search';
import { explain } from '~/search';
import { createSearchExplainI18n } from '~/search/explain';
import {
  ALL_LANGUAGES,
  attributeFilterTokens,
  keywordScopes,
  linkArrowGlyphs,
  linkArrowGrid,
  numericOperators,
  pointsOperators,
  raceFilterTokens,
} from '~/utils/advanced-search';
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

// ── Advanced filters ──────────────────────────────────────────────────────────

const {
  state: advancedState,
  dsl,
  preserved,
  reset: resetAdvancedState,
  load: loadAdvancedState,
} = useAdvancedSearch();
const state = advancedState;

const isAdvancedOpen = computed(() => route.query.advanced !== undefined);

const dslExplained = computed(() => {
  const value = dsl.value.trim();
  if (value === '') {
    return '';
  }

  return explain.explain(value, explainI18n).text;
});

type NumericFieldKey = 'level' | 'rank' | 'link' | 'scale';

const numericFields: Array<{ key: NumericFieldKey; labelKey: string }> = [
  { key: 'level', labelKey: 'yugioh.search.command.level' },
  { key: 'rank',  labelKey: 'yugioh.search.command.rank' },
  { key: 'link',  labelKey: 'yugioh.search.command.link' },
  { key: 'scale', labelKey: 'yugioh.search.command.scale' },
];

const scopeItems = computed(() => keywordScopes.map(value => ({
  value,
  label: t(`yugioh.search.command.${value}`),
})));

const languageItems = computed(() => [
  { value: ALL_LANGUAGES, label: t('yugioh.search.advanced.anyLanguage') },
  ...yugiohLocale.options.map(value => ({
    value,
    label: t(`yugioh.search.parameter.lang.${value}`),
  })),
]);

const kindItems = computed(() => ['monster', 'spell', 'trap'].map(value => ({
  value,
  label: t(`yugioh.search.parameter.type.${value}`),
})));

const subtypeItems = computed(() => cardTypeSubTokens.map(value => ({
  value,
  label: t(`yugioh.search.parameter.type.${value}`),
})));

const attributeItems = computed(() => attributeFilterTokens.map(value => ({
  value,
  label: t(`yugioh.search.parameter.attribute.${value}`),
  icon:  `/yugioh-icons/attribute-${value}-jp.png`,
})));

const raceItems = computed(() => raceFilterTokens.map(value => ({
  value,
  label: t(`yugioh.search.parameter.race.${value}`),
})));

const formatItems = computed(() => yugiohFormatIds.map(value => ({
  value,
  label: t(`yugioh.search.parameter.format.${value}`),
})));

const formatStatusItems = computed<Array<{ value: string; label: string }>>(() => yugiohFormatStatuses.map(value => ({
  value,
  label: t(`yugioh.search.parameter.format-status.${value}`),
})));

const numericOperatorItems = numericOperators.map(value => ({ value, label: value }));
const pointsOperatorItems = pointsOperators.map(value => ({ value, label: value }));

const formatModeItems = computed(() => [
  { value: 'available', label: t('yugioh.search.advanced.formatAvailable') },
  { value: 'status',    label: t('yugioh.search.advanced.formatStatus') },
  { value: 'points',    label: t('yugioh.search.advanced.formatPoints') },
]);

const isNumericKeywordScope = computed(() =>
  state.value.scope === 'code' || state.value.scope === 'password' || state.value.scope === 'cid');

const advancedSectionClass = 'mb-4 break-inside-avoid overflow-hidden rounded-2xl border border-yugioh-200/25 bg-[rgba(42,26,18,0.82)] shadow-[0_4px_16px_rgba(0,0,0,0.3)] backdrop-blur-sm';

/** Adds or removes one token from a selected-values array. */
function toggleValue(values: string[], value: string) {
  const index = values.indexOf(value);
  if (index >= 0) {
    values.splice(index, 1);
  } else {
    values.push(value);
  }
}

/** Updates one numeric comparison operator from a select control. */
function setNumericOperator(key: NumericFieldKey, value: string) {
  state.value[key].operator = value as NumericOperator;
}

/** Updates one numeric comparison value from an input control. */
function setNumericValue(key: NumericFieldKey, value: string) {
  state.value[key].value = value;
}

/** Strips non-digit characters from a numeric filter input. */
function validateNumericInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const cleaned = input.value.replace(/[^0-9]/g, '');
  if (cleaned !== input.value) {
    input.value = cleaned;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/** Keeps numeric keyword scopes digits-only and limits passwords to eight digits. */
function validateKeywordInput(event: Event) {
  if (!isNumericKeywordScope.value) {
    return;
  }

  const input = event.target as HTMLInputElement;
  const max = state.value.scope === 'password' ? 8 : undefined;
  let cleaned = input.value.replace(/[^0-9]/g, '');
  if (max != null) {
    cleaned = cleaned.slice(0, max);
  }

  if (cleaned !== input.value) {
    input.value = cleaned;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/** Allows digits and at most one decimal point in a points input. */
function validateDecimalInput(event: Event) {
  const input = event.target as HTMLInputElement;
  let cleaned = input.value.replace(/[^0-9.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot >= 0) {
    cleaned = `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, '')}`;
  }

  if (cleaned !== input.value) {
    input.value = cleaned;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/** Opens the advanced filter overlay and loads the current query into its controls. */
function openAdvanced() {
  if (isAdvancedOpen.value) {
    return;
  }

  resetAdvancedState();
  loadAdvancedState(q.value);
  void router.replace({ query: { ...route.query, advanced: null } });
}

/** Closes the advanced filter overlay without changing the current results. */
function closeAdvancedSearch() {
  const query = { ...route.query };
  delete query.advanced;
  void router.replace({ query });
}

/** Clears all advanced filter controls while keeping the overlay open. */
function resetAdvancedSearch() {
  resetAdvancedState();
}

/** Submits the generated DSL query and closes the advanced overlay. */
function commitAdvancedSearch() {
  if (dsl.value.trim() === '') {
    return;
  }

  void router.replace({ path: '/search', query: { q: dsl.value } });
}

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

<style lang="scss" scoped>
.filter-panel-container {
  position: fixed;
  top: var(--ui-header-height, 64px);
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 50;
  background: rgba(30, 20, 18, 0.97);
  overflow-y: auto;
}

.filter-panel-enter-active {
  transition: transform 0.2s ease, opacity 0.2s ease;
}

.filter-panel-leave-active {
  transition: transform 0.15s ease, opacity 0.15s ease;
}

.filter-panel-enter-from {
  transform: translateY(-10px);
  opacity: 0;
}

.filter-panel-leave-to {
  transform: translateY(-10px);
  opacity: 0;
}

.panel-divider {
  height: 1px;
  background: linear-gradient(90deg, transparent 0%, rgba(220, 160, 100, 0.4) 50%, transparent 100%);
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
  border: 1px solid rgba(220, 160, 100, 0.45);
  background: rgba(45, 25, 8, 0.85);
  color: #f5eee0;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  transition: all 0.2s ease;
  white-space: nowrap;

  &:hover {
    border-color: rgba(235, 185, 120, 0.7);
    background: rgba(55, 32, 10, 0.9);
  }

  &.active {
    background: linear-gradient(135deg, rgba(200, 120, 30, 0.85) 0%, rgba(180, 90, 20, 0.95) 100%);
    border-color: rgba(240, 180, 100, 0.7);
    color: #ffffff;
    box-shadow: 0 0 12px rgba(240, 160, 80, 0.4);
  }
}

.chip-icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.55));
}
</style>
