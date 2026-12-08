<template>
  <div class="container mx-auto">
    <div v-if="data" class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <!-- Left column: Card image -->
      <div class="lg:col-span-3">
        <div class="sticky top-24">
          <UCard class="text-(--color-hs-surface-text) overflow-hidden">
            <CardImageWithAttachment
              :card-id="data.cardId"
              :version="minVersion"
              :name="data.localization.name"
              :render-hash="data.renderHash"
              :type="data.type"
              :variant="variant"
              :mechanics="data.mechanics"
              :attachment="heroPowerAttachment"
              loading="eager"
              class="isolate"
            />

            <!-- Keep the controls above the scaled artwork, including when the main card is raised. -->
            <CardImageVariantPicker
              v-if="variantOptions.length > 0"
              v-model="variant"
              :options="variantOptions"
              class="relative z-10 mt-4"
            />

            <p v-if="data.artist" class="mt-3 text-center text-sm text-(--color-hs-surface-subtle)">
              {{ $t('cardArtistCredit', { name: data.artist }) }}
            </p>

            <div class="mt-4 flex gap-2">
              <UButton
                class="min-w-0 flex-1"
                size="sm"
                variant="outline"
                :to="`/api/hearthstone/card?cardId=${data.cardId}&lang=${lang}&version=${version}`"
                target="_blank"
                icon="lucide:braces"
              >
                <span class="min-w-0">Card JSON</span>
              </UButton>
              <UButton
                class="min-w-0 flex-1"
                size="sm"
                variant="outline"
                :to="`/api/hearthstone/render-model?cardId=${data.cardId}&lang=${lang}&version=${version}`"
                target="_blank"
                icon="lucide:braces"
              >
                <span class="min-w-0">Render JSON</span>
              </UButton>
            </div>

            <div class="mt-3 space-y-1 border-t border-default pt-3 text-xs">
              <button
                type="button"
                class="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-muted hover:text-default"
                :title="data.revisionHash"
                @click="copyHash('revisionHash', data.revisionHash)"
              >
                <span class="shrink-0">revision</span>
                <span class="truncate font-mono">{{ data.revisionHash }}</span>
              </button>
              <button
                type="button"
                class="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-muted hover:text-default"
                :title="data.localizationHash"
                @click="copyHash('localizationHash', data.localizationHash)"
              >
                <span class="shrink-0">localization</span>
                <span class="truncate font-mono">{{ data.localizationHash }}</span>
              </button>
              <button
                type="button"
                class="flex w-full cursor-pointer items-center justify-between gap-2 text-left text-muted hover:text-default"
                :title="data.renderHash ?? undefined"
                @click="copyHash('renderHash', data.renderHash ?? '')"
              >
                <span class="shrink-0">render</span>
                <span class="truncate font-mono">{{ data.renderHash ?? '—' }}</span>
              </button>
            </div>
          </UCard>
        </div>
      </div>

      <!-- Middle column: Card details -->
      <div class="lg:col-span-6">
        <UCard class="text-(--color-hs-surface-text) overflow-hidden">
          <!-- Name + Cost -->
          <div class="flex items-center justify-between gap-2 mb-2">
            <h1 class="text-3xl font-bold">{{ data.localization.name }}</h1>
            <ManaCost v-if="data.cost != null" :value="data.cost" />
          </div>

          <!-- Type + Race + Stats -->
          <div class="flex items-center gap-2 py-2 my-4 bg-gray-50 dark:bg-gray-800 px-3 rounded">
            <span class="font-medium flex-1">
              {{ cardTypeLabel(data.type) }}
              <template v-if="data.race && data.race.length > 0">
                ·
                <span v-for="(r, i) in data.race" :key="r">
                  {{ raceLabel(r) }}<span v-if="i < data.race.length - 1">/</span>
                </span>
              </template>
              <template v-if="data.spellSchool && data.type !== 'tavern_spell'">
                / {{ spellSchoolLabel(data.spellSchool) }}
              </template>
            </span>
            <ArmorValue v-if="data.armor != null" :value="data.armor" :size="32" />
            <span v-else-if="stats" class="font-medium shrink-0">{{ stats }}</span>
          </div>

          <!-- Card text -->
          <div v-if="data.localization.displayText" class="hs-surface-panel bg-gray-50! dark:bg-gray-800! border-l-2 border-primary rounded-r-lg p-4 mb-6 leading-relaxed">
            <RichText :key="`${data.cardId}:${gameLocale}:${data.localization.displayText}`" :flatten-line-breaks="true">{{ data.localization.displayText }}</RichText>
          </div>

          <!-- Flavor text -->
          <div v-if="data.localization.flavorText" class="hs-surface-panel bg-gray-50! dark:bg-gray-800! hs-subtle-text border-l-2 border-primary italic rounded-r-lg p-4 mb-6">
            {{ data.localization.flavorText }}
          </div>

          <!-- Mechanics + Referenced tags -->
          <div v-if="mechanics.length > 0 || referencedTags.length > 0" class="flex flex-wrap gap-2 mb-6">
            <UBadge
              v-for="m in mechanics"
              :key="m"
              color="primary"
              variant="subtle"
              class="cursor-pointer"
              @click="copyTag(m)"
            >
              {{ mechanicText(m) }}
            </UBadge>
            <UBadge
              v-for="r in referencedTags"
              :key="r"
              color="neutral"
              variant="subtle"
              class="cursor-pointer"
              @click="copyTag(r)"
            >
              {{ mechanicText(r) }}
            </UBadge>
          </div>

          <!-- Legalities -->
          <div v-if="legalityEntries.length > 0" class="grid grid-cols-2 gap-x-4 gap-y-1 mb-6 text-sm">
            <div
              v-for="[fmt, legalityStatus] in legalityEntries"
              :key="fmt"
              class="flex items-center justify-between gap-2"
            >
              <span class="text-gray-500 dark:text-gray-400 truncate min-w-0">{{ legalityLabel(fmt) }}</span>
              <span
                class="inline-flex items-center gap-1 w-32 flex-row-reverse justify-start text-right scheme-light dark:scheme-dark"
                :style="{ color: statusColors(legalityStatus).ink }"
              >
                <StatusIcon :status="legalityStatus" />
                <span>{{ $te(`hearthstone.legality.${legalityStatus}`) ? $t(`hearthstone.legality.${legalityStatus}`) : $t('hearthstone.legality.unknown') }}</span>
              </span>
            </div>
          </div>
        </UCard>
      </div>

      <!-- Right column: Versions, related cards, and changes -->
      <div class="lg:col-span-3">
        <div class="sticky top-24">
          <UCard
            class="text-default overflow-hidden"
            :ui="{ ...sidebarCardUi, header: 'bg-slate-800 px-3 py-3 text-slate-50 sm:px-4 sm:py-3' }"
          >
            <template v-if="setText" #header>
              <div class="flex items-center gap-2.5">
                <HearthstoneSetIcon v-if="data.set" :set-id="data.set" plain class="[&_img]:invert" />
                <div class="min-w-0 wrap-break-word">
                  <h2 class="text-sm font-semibold leading-snug">{{ setText }}</h2>
                  <p v-if="currentSet?.releaseDate" class="mt-0.5 text-xs text-slate-300">
                    {{ currentSet.releaseDate }}
                  </p>
                </div>
              </div>
            </template>

            <ul v-if="versionInfos.length > 0" id="hearthstone-card-versions" class="divide-y divide-default">
              <li v-for="v in visibleVersionInfos" :key="v.versions[0]">
                <button
                  type="button"
                  class="w-full rounded px-1 py-1.5 text-left text-sm hover:bg-elevated"
                  :class="v.versions.includes(version) ? 'font-semibold text-primary' : undefined"
                  :aria-pressed="v.versions.includes(version)"
                  @click="version = v.versions[0]!"
                >
                  {{ v.startLabel }}
                  <span v-if="v.endLabel !== v.startLabel" class="text-muted">– {{ v.endLabel }}</span>
                </button>
              </li>
            </ul>

            <UButton
              v-if="versionInfos.length > VERSION_LIMIT"
              type="button"
              size="sm"
              color="neutral"
              variant="ghost"
              class="mt-1"
              :aria-expanded="showAllVersions"
              aria-controls="hearthstone-card-versions"
              @click="showAllVersions = !showAllVersions"
            >
              {{ showAllVersions ? $t('hearthstone.card.showFewerVersions') : $t('hearthstone.card.showAllVersions', { n: versionInfos.length }) }}
            </UButton>
          </UCard>

          <UCard v-if="relatedCards.length > 0" class="mt-4 text-default" :ui="sidebarCardUi">
            <h2 class="-mx-3 mb-2 border-b border-default px-3 pb-2 text-base font-semibold sm:-mx-4 sm:px-4">
              {{ $t('hearthstone.card.related') }}
            </h2>

            <ul class="divide-y divide-default">
              <li v-for="rel in relatedCards" :key="rel.cardId">
                <UTooltip :text="rel.relationLabel">
                  <NuxtLink
                    :to="relatedLink(rel)"
                    :aria-label="`${rel.name ?? rel.cardId} · ${rel.relationLabel}`"
                    class="flex min-w-0 items-center gap-2 px-1 py-2 text-sm hover:bg-elevated"
                  >
                    <UIcon :name="relationIcon(rel.relation)" mode="svg" class="size-4 shrink-0 text-muted" aria-hidden="true" />
                    <span class="truncate font-medium text-primary">{{ rel.name ?? rel.cardId }}</span>
                  </NuxtLink>
                </UTooltip>
              </li>
            </ul>
          </UCard>

          <UCard v-if="changeHistoryStatus === 'success'" class="text-(--color-hs-surface-text) mt-4 overflow-hidden" :ui="sidebarCardUi">
            <div class="-mx-3 mb-2 flex items-center justify-between gap-2 border-b border-default px-3 pb-2 sm:-mx-4 sm:px-4">
              <h2 class="flex items-center gap-2 text-base font-semibold">
                <svg
                  class="size-5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M2.5 7h5M5 4.5v5m-2.5 7.5h5M11 7h9m-9 10h6" />
                </svg>
                {{ $t('hearthstone.card.changeHistory') }}
              </h2>
              <UDropdownMenu :items="changeFilterItems" :content="{ align: 'end' }">
                <UButton
                  :icon="changeFilterIcons[changeFilter]"
                  size="xs"
                  :color="changeFilter === 'all' ? 'neutral' : 'primary'"
                  :variant="changeFilter === 'all' ? 'ghost' : 'soft'"
                  :aria-label="changeFilterLabel"
                  :title="changeFilterLabel"
                />
              </UDropdownMenu>
            </div>
            <div v-if="changeGroups.length > 0" class="grid grid-cols-[max-content_fit-content(36%)_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-base/5">
              <section v-for="group in changeGroups" :key="group.id" class="col-span-3 grid grid-cols-subgrid gap-y-1">
                <div v-for="item in group.events" :key="item.id" class="col-span-3 grid grid-cols-subgrid items-center">
                  <AnnouncementItemCell :item="item" layout="history" class="min-w-0 leading-none" />
                  <span
                    v-if="item.format && $te(`hearthstone.format.${item.format}`)"
                    class="col-start-2 min-w-0 wrap-anywhere text-muted"
                  >
                    {{ $t(`hearthstone.format.${item.format}`) }}
                  </span>
                  <div v-if="group.date || group.name" class="col-start-3 min-w-0 wrap-anywhere text-muted tabular-nums">
                    <NuxtLink
                      :to="`/announcement/${group.id}`"
                      target="_blank"
                      rel="noopener"
                      class="underline decoration-current/40 underline-offset-2 hover:text-default"
                    >
                      <time v-if="group.date" :datetime="group.date" class="whitespace-nowrap">{{ group.date }}</time>
                      <span v-if="group.date && group.name"> · </span>
                      <span v-if="group.name">{{ group.name }}</span>
                    </NuxtLink>
                  </div>
                </div>
              </section>
            </div>
            <p v-else class="text-sm text-muted">{{ $t(`hearthstone.card.emptyChangeHistoryFilter.${changeFilter}`) }}</p>
          </UCard>

          <UCard v-if="splitVersionGroups.length > 0" class="text-(--color-hs-surface-text) mt-4 overflow-hidden" :ui="sidebarCardUi">
            <h2 class="-mx-3 mb-4 border-b border-default px-3 pb-2 text-base font-semibold sm:-mx-4 sm:px-4">Diff</h2>
            <div class="flex gap-2 mb-3">
              <USelect
                v-model="diffFrom"
                :items="diffVersionOptions"
                size="xs"
                class="flex-1"
                placeholder="From"
              />
              <USelect
                v-model="diffTo"
                :items="diffVersionOptions"
                size="xs"
                class="flex-1"
                placeholder="To"
              />
            </div>
            <div class="flex gap-2">
              <UModal
                fullscreen
                :title="`${route.params.id} — ${diffFrom} → ${diffTo}`"
              >
                <UButton
                  size="xs"
                  color="neutral"
                  variant="soft"
                  block
                  :loading="diffLoading"
                  :disabled="diffFrom == null || diffTo == null"
                  @click="loadDiff"
                >
                  {{ $t('hearthstone.card.compareEntity') }}
                </UButton>
                <template #body>
                  <div v-if="diffLoading" class="flex items-center justify-center h-64">
                    <UIcon name="lucide:loader" class="animate-spin text-2xl text-gray-400" />
                  </div>
                  <div v-else-if="diffResult" class="overflow-auto" style="height: calc(100vh - 8rem)">
                    <CodeDiff
                      :old-string="diffEntityOld"
                      :new-string="diffEntityNew"
                      output-format="side-by-side"
                      language="json"
                    />
                  </div>
                </template>
              </UModal>
              <UModal
                fullscreen
                :title="`${route.params.id} — ${diffFrom} → ${diffTo}`"
              >
                <UButton
                  size="xs"
                  color="neutral"
                  variant="soft"
                  block
                  :loading="diffLoading"
                  :disabled="diffFrom == null || diffTo == null"
                  @click="loadDiff"
                >
                  {{ $t('hearthstone.card.compareRender') }}
                </UButton>
                <template #body>
                  <div v-if="diffLoading" class="flex items-center justify-center h-64">
                    <UIcon name="lucide:loader" class="animate-spin text-2xl text-gray-400" />
                  </div>
                  <div v-else-if="diffResult" class="overflow-auto" style="height: calc(100vh - 8rem)">
                    <CodeDiff
                      :old-string="diffRenderOld"
                      :new-string="diffRenderNew"
                      output-format="side-by-side"
                      language="json"
                    />
                  </div>
                </template>
              </UModal>
            </div>
          </UCard>
        </div>
      </div>
    </div>

    <!-- Loading state -->
    <div v-else-if="status === 'pending'" class="flex justify-center py-24">
      <UIcon name="lucide:loader" class="animate-spin text-4xl text-gray-400" />
    </div>

    <!-- Error state -->
    <div v-else class="flex flex-col items-center py-24 text-gray-400 gap-4">
      <UIcon name="lucide:frown" class="text-5xl" />
      <p>{{ $t('hearthstone.card.not-found') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { formats, type Locale } from '#model/hearthstone/schema/basic';
import type { CardProfile } from '@tcg-cards/model/hearthstone/schema/card';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import type { Patch } from '#model/hearthstone/schema/patch';
import { TAG_ID } from '#model/hearthstone/constant/tag';
import type { ImageVariant } from '#model/hearthstone/schema/data/image';
import { isCardImageVariantAllowed, type CardImageVariantRow, type ImageVariantMechanicIds } from '#shared/hearthstone/card-image-variant';

import { CodeDiff } from 'v-code-diff';
import { groupCardHistory, type CardHistoryFilter } from '~/utils/card-history';
import { getHearthstoneLabel } from '~/utils/hearthstone-labels';

const { $orpc } = useNuxtApp();
const route = useRoute('card-id');
const router = useRouter();
const { setActions } = useActions();
const actionMeta = getHearthstoneActionMeta();
const actions = useHearthstoneActions();
const { t, te } = useI18n();

const sidebarCardUi = { body: 'p-3 sm:p-4 sm:py-3' };

definePageMeta({
  layout:    'main',
  titleType: 'input',
  actions:   [actionMeta.random],
});

setActions([actions.random]);

// Language

const gameLocale = useGameLocale();
const lang = computed<Locale>(() => gameLocale.value as Locale);

const profile = ref<CardProfile | null>(null);

watchEffect(async () => {
  try {
    profile.value = await $orpc.hearthstone.card.profile(route.params.id as string);
  } catch {
    profile.value = null;
  }
});

// Data fetching

const query = computed(() => ({
  cardId:  route.params.id as string,
  lang:    lang.value,
  version: route.query.version != null
    ? Number.parseInt(route.query.version as string, 10)
    : undefined,
}));

const asyncDataKey = computed(() => [
  'hearthstone-card',
  query.value.cardId,
  query.value.lang,
  query.value.version ?? '',
].join(':'));

const { data, status } = await useAsyncData(
  asyncDataKey,
  () => $orpc.hearthstone.card.full(query.value),
  { watch: [query] },
);

useTitle(() => data.value?.localization.name ?? '');

// Change history

const changeHistoryKey = computed(() => `hearthstone-card-changes:${route.params.id}:${lang.value}`);

const { data: changeItems, status: changeHistoryStatus } = await useAsyncData(
  changeHistoryKey,
  () => $orpc.hearthstone.announcement.cardHistory({ cardId: route.params.id as string, lang: lang.value }),
  { default: () => [] },
);

const changeFilters: CardHistoryFilter[] = ['all', 'availability', 'card'];
const changeFilterIcons: Record<CardHistoryFilter, string> = {
  all:          'lucide:layers',
  availability: 'lucide:badge-check',
  card:         'lucide:file-pen-line',
};
const changeFilter = ref<CardHistoryFilter>('card');
const changeFilterLabel = computed(() => t('hearthstone.card.filterChangeHistory', {
  filter: t(`hearthstone.card.changeHistoryFilter.${changeFilter.value}`),
}));
const changeFilterItems = computed(() => changeFilters.map(filter => ({
  label:    t(`hearthstone.card.changeHistoryFilter.${filter}`),
  icon:     changeFilterIcons[filter],
  type:     'checkbox' as const,
  checked:  changeFilter.value === filter,
  onSelect: () => { changeFilter.value = filter; },
})));
const changeGroups = computed(() => groupCardHistory(changeItems.value, changeFilter.value));

// Version

// Union breakpoints: hero revisions plus hero power revisions. Hero power
// target arrays are intersected with the hero's own builds so the selector
// never offers a build where the hero does not exist.
const versions = computed(() => {
  const base = data.value?.versions ?? [];
  if (data.value?.heroPower == null) return base;

  const heroBuilds = new Set(base.flat());
  const attachmentVersions = data.value.heroPower.targets
    .flatMap(target => target.versions)
    .map(arr => arr.filter(build => heroBuilds.has(build)))
    .filter(arr => arr.length > 0);

  return [...base, ...attachmentVersions];
});

// Resolved hero power card data passed to the card image attachment.
const heroPowerAttachment = computed(() => {
  const current = data.value?.heroPower?.current;
  if (current == null) return null;
  return {
    cardId:     current.cardId,
    renderHash: current.renderHash,
    version:    current.version[0] ?? 0,
    type:       current.type,
    mechanics:  current.mechanics,
    name:       current.localization.name,
  };
});

const version = computed({
  get() {
    const queryVersion = Number.parseInt(route.query.version as string, 10);

    if (!Number.isNaN(queryVersion)) {
      if (data.value == null || splitVersionGroups.value.some(v => v.includes(queryVersion))) {
        return queryVersion;
      }
    }

    if (data.value != null) {
      const lastVersion = Math.max(...data.value.version);
      const lastGroup = splitVersionGroups.value.find(v => v.includes(lastVersion)) ?? [];
      return lastGroup[0] ?? 0;
    }

    return 0;
  },
  set(newValue: number) {
    void router.replace({ query: { ...route.query, version: newValue } });
  },
});

const minVersion = computed(() => Math.min(...(data.value?.version ?? [0])));

// Split version history into chronological segments. Each version array
// represents one card revision. When interleaved arrays exist (e.g. revision A
// in [1,2,3,20,30,40] and revision B in [5,6,7,8]), split at points where the
// active revision changes: [1,2,3], [5,6,7,8], [20,30,40].
function splitByRevision(versionArrays: number[][]): number[][] {
  const allBuilds = [...new Set(versionArrays.flat())].sort((a, b) => a - b);
  if (allBuilds.length === 0) return [];

  const buildToArrays = new Map<number, string>();
  for (const build of allBuilds) {
    const indices = versionArrays
      .map((v, i) => (v.includes(build) ? i : -1))
      .filter(i => i !== -1);
    buildToArrays.set(build, indices.join(','));
  }

  const groups: number[][] = [];
  let current: number[] = [allBuilds[0]!];
  let currentKey = buildToArrays.get(allBuilds[0]!)!;

  for (let i = 1; i < allBuilds.length; i++) {
    const build = allBuilds[i]!;
    const key = buildToArrays.get(build)!;
    if (key !== currentKey) {
      groups.push(current);
      current = [build];
      currentKey = key;
    } else {
      current.push(build);
    }
  }
  groups.push(current);

  return groups.reverse();
}

const splitVersionGroups = computed(() => splitByRevision(versions.value));

// Patch profiles — fetched via useAsyncData so they participate in SSR serialization

const { data: patchProfiles } = await useAsyncData(
  () => `hearthstone-patches:${splitVersionGroups.value.map(g => g[0]!).join(',')}`,
  async () => {
    const builds = [...new Set(splitVersionGroups.value.flatMap(v => [v[0]!, v[v.length - 1]!]))];
    const patches = await $orpc.hearthstone.patch.batch({ buildNumbers: builds });
    const result: Record<number, Patch> = {};
    for (const p of patches) {
      result[p.buildNumber] = p;
    }
    return result;
  },
  { watch: [splitVersionGroups] },
);

const versionInfos = computed(() => splitVersionGroups.value.map(versions => {
  const first = versions[0]!;
  const last = versions.at(-1)!;

  const firstName = patchProfiles.value?.[first]?.shortName;
  const lastName = patchProfiles.value?.[last]?.shortName;

  return {
    versions,
    startLabel: firstName ? firstName : String(first),
    endLabel:   lastName ? lastName : String(last),
    diffLabel:  firstName ? `${firstName} (${first})` : String(first),
  };
}));

const VERSION_LIMIT = 10;
const showAllVersions = ref(false);

const visibleVersionInfos = computed(() =>
  showAllVersions.value ? versionInfos.value : versionInfos.value.slice(0, VERSION_LIMIT),
);

watch(() => route.params.id, () => {
  showAllVersions.value = false;
});

// Stats

const stats = computed(() => {
  const c = data.value;
  if (c == null) return null;
  if (c.attack != null && c.health != null) return `${c.attack}/${c.health}`;
  if (c.attack != null && c.durability != null) return `${c.attack}/${c.durability}`;
  if (c.armor != null) return `[${c.armor}]`;
  if (c.colddown != null) return `#${c.colddown}`;
  return null;
});

// Mechanics and tags

const mechanicEntries = computed(() =>
  Object.entries(data.value?.mechanics ?? {}),
);

const mechanics = computed(() =>
  mechanicEntries.value
    .filter(([key]) => !key.startsWith('?'))
    .map(([key, value]) => value === true ? key : `${key}:${value}`),
);

const referencedTags = computed(() =>
  Object.entries(data.value?.referencedTags ?? {})
    .filter(([key]) => !key.startsWith('?'))
    .map(([key, value]) => value === true ? key : `${key}:${value}`),
);

const hasMechanic = (enumId: string) =>
  mechanicEntries.value.some(([name, value]) =>
    name === enumId && (value === true || (typeof value === 'number' && value !== 0)),
  );

const mechanicText = (m: string) => {
  const slugMap = data.value?.mechanicTags ?? {};
  const resolveKey = (key: string) => slugMap[key] ?? key;

  if (m.includes(':')) {
    const sep = m.indexOf(':');
    const mid = resolveKey(m.slice(0, sep));
    const arg = m.slice(sep + 1);
    const key = `hearthstone.tag.${mid}`;
    return `${te(key) ? t(key) : mid}:${arg}`;
  }
  const slug = resolveKey(m);
  const key = `hearthstone.tag.${slug}`;
  return te(key) ? t(key) : slug;
};

const toast = useToast();

const copyTag = async (tag: string) => {
  const tagName = /^[^:]+(:|$)/.exec(tag)![0]!;
  try {
    await navigator.clipboard.writeText(tagName);
    toast.add({ title: t('hearthstone.card.tag-copied'), color: 'success' });
  } catch {
    // clipboard not available
  }
};

const copyHash = async (label: string, hash: string) => {
  try {
    await navigator.clipboard.writeText(hash);
    toast.add({ title: `${label} copied`, color: 'success' });
  } catch {
    // clipboard not available
  }
};

const { data: endedFormats } = await useAsyncData(
  'hearthstone-ended-formats',
  () => $orpc.hearthstone.format.ended(),
);

/** Keeps declared format order and places unknown IDs afterward in code-point order. */
function compareFormatIds(a: string, b: string) {
  const aIndex = formats.indexOf(a);
  const bIndex = formats.indexOf(b);

  if (aIndex === -1 && bIndex === -1) {
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (aIndex === -1) {
    return 1;
  }
  if (bIndex === -1) {
    return -1;
  }

  return aIndex - bIndex;
}

const legalityEntries = computed(() => {
  const legalities = data.value?.legalities;
  if (typeof legalities === 'string') {
    return [['all-formats', legalities] as const];
  }
  if (legalities == null || endedFormats.value == null) {
    return [];
  }

  const ended = new Set(endedFormats.value);
  return Object.entries(legalities)
    .filter(([format]) => !ended.has(format))
    .sort(([a], [b]) => compareFormatIds(a, b));
});

/** Labels the overall status and individual formats. */
function legalityLabel(format: string) {
  if (format === 'all-formats') {
    return t('hearthstone.legalityDisplay.allFormats');
  }

  const key = `hearthstone.format.${format}`;
  return te(key) ? t(key) : format;
}

// Set

const { data: sets } = await useHearthstoneSets();

const currentSet = computed(() => sets.value.find(set => set.setId === data.value?.set));

const setText = computed(() => {
  const set = currentSet.value;
  return set?.localization[lang.value]?.full
    ?? set?.localization.en?.full
    ?? set?.rawName
    ?? null;
});

// Related cards

const relationOrder = [
  'hero_power',
  'heroic_hero_power',
  'colossal_token',
  'cataclysm',
  'titan_ability',
  'plague_token',
  'fabled_related',
  'herald_token',
  'herald_upgrade',
  'entourage',
  'collection_related',
  'token',
  'source',
];

const relationRanks = new Map(relationOrder.map((relation, index) => [relation, index]));

/** Holds the card and revision linked by a relation. */
type RelatedCard = NonNullable<typeof data.value>['relatedCards'][number];

const relatedCards = computed(() => {
  const cards = [...(data.value?.relatedCards ?? [])].sort((a, b) =>
    (relationRanks.get(a.relation) ?? relationRanks.size) - (relationRanks.get(b.relation) ?? relationRanks.size),
  );
  const rows = new Map<string, { card: RelatedCard, labels: Set<string> }>();

  // Keep the first relation's icon and link, and retain every relation in the tooltip.
  for (const card of cards) {
    const row = rows.get(card.cardId) ?? { card, labels: new Set<string>() };
    row.labels.add(relationText(card.relation));
    rows.set(card.cardId, row);
  }

  return [...rows.values()].map(({ card, labels }) => ({
    ...card,
    relationLabel: [...labels].join(' / '),
  }));
});

/** Labels a card relation for the tooltip and accessible link name. */
const relationText = (relation: string): string => {
  if (relation === 'colossal_token') {
    return lang.value === 'zht' ? '巨型衍生物' : lang.value === 'zhs' ? '巨型衍生物' : 'Colossal tokens';
  }

  if (relation === 'herald_upgrade') {
    return lang.value === 'zht' ? '預兆升級' : lang.value === 'zhs' ? '兆示升级' : 'Herald upgrades';
  }

  const label = getHearthstoneLabel('relation', relation, lang.value);
  if (label !== relation) {
    return label;
  }

  const key = `hearthstone.card.relation.${relation}`;
  return te(key) ? t(key) : t('hearthstone.card.relation.other');
};

const cardTypeLabel = (value: string) => getHearthstoneLabel('type', value, lang.value);
const raceLabel = (value: string) => getHearthstoneLabel('race', value, lang.value);
const spellSchoolLabel = (value: string) => getHearthstoneLabel('spellSchool', value, lang.value);

/** Links to the related card at the applicable revision. */
const relatedLink = (rel: RelatedCard) => ({
  path:  `/card/${rel.cardId}`,
  query: rel.version[0] != null ? { version: rel.version[0] } : undefined,
});

// Variant

const isBgsOnly = computed(() => {
  const d = data.value;
  return d != null && (d.type === 'trinket' || d.type === 'anomaly');
});

const isBattlegrounds = computed(() => {
  const d = data.value;
  return d != null && (d.set === 'bgs' || (d.techLevel != null && !d.collectible) || isBgsOnly.value);
});

const hasBattlegroundsVariant = computed(() => {
  const d = data.value;
  return d != null && (d.set === 'bgs' || d.techLevel != null || isBgsOnly.value);
});

const variant = ref<CardImageOption>(isBattlegrounds.value ? 'battlegrounds' : 'normal');

const variantOptions = computed(() => {
  const d = data.value;
  if (d == null) return [];

  const row: CardImageVariantRow = {
    type:      d.type,
    set:       d.set,
    techLevel: d.techLevel,
    mechanics: d.mechanics ?? {},
  };
  const mechanicIds: ImageVariantMechanicIds = {
    premium:   String(TAG_ID.PREMIUM),
    diamond:   String(TAG_ID.HAS_DIAMOND),
    signature: String(TAG_ID.HAS_SIGNATURE),
  };
  const isPremium = hasMechanic(String(TAG_ID.PREMIUM));

  const candidates: CardImageOption[] = ['normal', 'golden', 'signature', 'diamond', 'battlegrounds'];
  return candidates
    .filter(option => {
      const variant: ImageVariant = option === 'battlegrounds'
        ? { category: 'base', zone: 'hand', template: 'battlegrounds', premium: isPremium ? 'golden' : 'normal' }
        : { category: 'base', zone: 'hand', template: 'normal', premium: option };
      return isCardImageVariantAllowed(row, variant, mechanicIds);
    })
    .map(option => ({
      label: t(`hearthstone.card.variant.${option}`),
      value: option,
    }));
});

watch(isBattlegrounds, v => {
  if (v) variant.value = 'battlegrounds';
}, { immediate: true });

watch(hasBattlegroundsVariant, v => {
  if (!v) variant.value = 'normal';
});

watch(variantOptions, options => {
  if (options.length > 0 && !options.some(option => option.value === variant.value)) {
    variant.value = options[0]!.value;
  }
}, { immediate: true });

/** Selects a symbol for a card relation. */
const relationIcon = (relation: string): string => ({
  'copy-from':                  'lucide:copy',
  'related-card-in-collection': 'lucide:link-2',

  'collection_related': 'lucide:refresh-cw',
  'colossal_token':     'lucide:boxes',
  'cataclysm':          'lucide:flame',
  'emblem':             'lucide:shield',
  'intext':             'lucide:search',
  'meld':               'lucide:git-merge',
  'specialization':     'lucide:git-fork',
  'spellbook':          'lucide:book',
  'source':             'lucide:list-tree',
  'stick_on':           'lucide:layers',
  'token':              'lucide:square',
  'entourage':          'lucide:boxes',
  'fabled_related':     'lucide:sparkles',
  'herald_token':       'lucide:sparkles',
  'herald_upgrade':     'lucide:chevrons-up',
  'hero_power':         'lucide:zap',
  'heroic_hero_power':  'lucide:zap',
  'plague_token':       'lucide:biohazard',
  'titan_ability':      'lucide:zap',
} as Record<string, string>)[relation] ?? 'lucide:link';

// Diff

const diffFrom = ref<number>();
const diffTo = ref<number>();
const diffLoading = ref(false);
const diffResult = ref<{ entityBefore: unknown, entityAfter: unknown, renderBefore: unknown, renderAfter: unknown }>();

watch([version, versionInfos], () => {
  const groups = versionInfos.value;
  if (groups.length === 0) return;
  const idx = groups.findIndex(g => g.versions.includes(version.value));
  if (idx === -1) return;

  if (groups.length === 1) {
    diffFrom.value = groups[0]!.versions[0]!;
    diffTo.value = groups[0]!.versions[0]!;
  } else if (idx === groups.length - 1) {
    // Oldest version: from = this, to = next newer
    diffFrom.value = groups[idx]!.versions[0]!;
    diffTo.value = groups[idx - 1]!.versions[0]!;
  } else {
    // Has an older version: from = previous (older), to = this
    diffFrom.value = groups[idx + 1]!.versions[0]!;
    diffTo.value = groups[idx]!.versions[0]!;
  }
}, { immediate: true });

const diffVersionOptions = computed(() =>
  versionInfos.value.map(v => ({ label: v.diffLabel, value: v.versions[0] })));

const diffEntityOld = computed(() => diffResult.value?.entityBefore ? JSON.stringify(diffResult.value.entityBefore, null, 2) : '');
const diffEntityNew = computed(() => diffResult.value?.entityAfter ? JSON.stringify(diffResult.value.entityAfter, null, 2) : '');
const diffRenderOld = computed(() => diffResult.value?.renderBefore ? JSON.stringify(diffResult.value.renderBefore, null, 2) : '');
const diffRenderNew = computed(() => diffResult.value?.renderAfter ? JSON.stringify(diffResult.value.renderAfter, null, 2) : '');

async function loadDiff() {
  if (diffFrom.value == null || diffTo.value == null) return;
  diffLoading.value = true;
  diffResult.value = undefined;
  try {
    diffResult.value = await $orpc.hearthstone.card.snapshots({
      cardId: route.params.id as string,
      lang:   lang.value,
      from:   diffFrom.value,
      to:     diffTo.value,
    }) as any;
  } finally {
    diffLoading.value = false;
  }
}
</script>
