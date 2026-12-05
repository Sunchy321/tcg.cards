<template>
  <div class="pt-6">
    <div v-if="pending" class="flex justify-center py-12">
      <UIcon name="lucide:loader" class="text-2xl animate-spin" />
    </div>

    <div v-else-if="!formatData" class="text-center py-12 text-gray-500">
      {{ $t('hearthstone.formatPage.noData') }}
    </div>

    <template v-else>
      <div v-if="birthday || deathdate" class="mb-6 flex flex-wrap gap-2 text-sm">
        <span v-if="birthday" class="rounded-md border border-accented bg-default px-2 py-1 text-default">
          {{ $t('hearthstone.formatPage.birthday') }} · <time :datetime="birthday">{{ birthday }}</time>
        </span>
        <span v-if="deathdate" class="rounded-md border border-accented bg-default px-2 py-1 text-default">
          {{ $t('hearthstone.formatPage.deathdate') }} · <time :datetime="deathdate">{{ deathdate }}</time>
        </span>
      </div>

      <UCard class="mb-4">
        <h2 class="mb-3 text-lg font-semibold">{{ $t('hearthstone.formatPage.inRotation') }}</h2>
        <div v-if="sets.length > 0" class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <NuxtLink
            v-for="setId in sets"
            :key="setId"
            :to="{ path: '/search', query: { q: `set:${setId} order:name+` } }"
            class="flex min-w-0 items-center gap-2 underline"
          >
            <HearthstoneSetIcon :set-id="setId" plain />
            <span>{{ setName(setId) }}</span>
          </NuxtLink>
        </div>
        <p v-else class="text-sm text-gray-500">{{ $t('hearthstone.formatPage.emptySets') }}</p>
      </UCard>

      <UCard class="mb-4">
        <h2 class="mb-4 text-lg font-semibold">{{ $t('hearthstone.formatPage.banlist') }}</h2>
        <div v-if="banlist.length > 0" class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="entry in banlist"
            :key="`${entry.cardId}:${entry.status}`"
            class="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-gray-900 scheme-light dark:text-gray-100 dark:scheme-dark"
            :style="{ backgroundColor: statusColors(entry.status, entry.score).tint }"
          >
            <UTooltip :text="statusLabel(entry.status, entry.score)">
              <StatusIcon :status="entry.status" :score="entry.score" :label="statusLabel(entry.status, entry.score)" />
            </UTooltip>
            <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
              <CardAvatar :card-id="entry.cardId" type="card_change" class="break-all underline" />
              <span v-if="entry.group" class="text-xs text-gray-500 dark:text-gray-400">{{ groupLabel(entry.group) }}</span>
            </div>
            <span v-if="entry.date" class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-400">{{ entry.date }}</span>
          </div>
        </div>
        <p v-else class="text-sm text-gray-500">{{ $t('hearthstone.formatPage.emptyBanlist') }}</p>
      </UCard>

      <UCard v-if="tags.length > 0">
        <h2 class="mb-2 text-lg font-semibold">{{ $t('hearthstone.formatPage.tags') }}</h2>
        <div class="flex flex-wrap gap-2">
          <UBadge v-for="tag in tags" :key="tag" color="neutral" variant="subtle">{{ tag }}</UBadge>
        </div>
      </UCard>
    </template>
  </div>
</template>

<script setup lang="ts">
import { formats } from '#model/hearthstone/schema/basic';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';

definePageMeta({
  layout:     'main',
  titleParam: 'format',
  params:     [
    { id: 'format', type: 'select' },
    { id: 'view', type: 'switch', icon: 'lucide:chart-gantt' },
  ],
});

const route = useRoute('format-format');
const router = useRouter();
const gameLocale = useGameLocale();
const { t, te } = useI18n();
const { setParams } = useParams();
const { data: setCatalog } = useHearthstoneSets();

const formatId = computed(() => route.params.format as string);

const { data: formatData, pending, displayName, formatLabel, ready } = useHearthstoneFormat(formatId);

// ── Params ────────────────────────────────────────────────────────────────────

const formatItems = computed(() =>
  formats.map(f => ({ value: f, label: formatLabel(f) })),
);

setParams([
  {
    id:       'format',
    type:     'select',
    items:    formatItems,
    value:    formatId,
    onChange: (val: string) => router.push(`/format/${val}`),
  },
  {
    id:       'view',
    type:     'switch',
    value:    computed(() => false),
    onChange: (val: boolean) => router.push(val ? `/format/${formatId.value}/timeline` : `/format/${formatId.value}`),
  },
]);

// ── Display helpers ───────────────────────────────────────────────────────────

const birthday = computed(() => formatData.value?.birthday ?? null);
const deathdate = computed(() => formatData.value?.deathdate ?? null);
const sets = computed(() => formatData.value?.sets ?? []);

// Explicit legal overrides affect card availability without appearing in the banlist.
const banlist = computed(() => formatData.value?.banlist.filter(entry => entry.status !== 'legal') ?? []);

const tags = computed(() => formatData.value?.tags ?? []);

const setsById = computed(() => new Map(setCatalog.value?.map(set => [set.setId, set])));

/** Returns the localized series name, falling back to the card search identifier. */
const setName = (setId: string) => {
  const set = setsById.value.get(setId);
  return set?.localization[gameLocale.value]?.full ?? set?.localization.en?.full ?? set?.rawName ?? setId;
};

/** Localizes a banlist group when a label exists. */
const groupLabel = (group: string) => {
  const key = `hearthstone.group.${group}`;
  return te(key) ? t(key) : group;
};

/** Formats the visible banlist status for the current locale. */
const statusLabel = (status: string, score?: number | null) => {
  if (status === 'score' && score != null) {
    return t('hearthstone.legalityDisplay.score', { n: score });
  }
  const key = `hearthstone.legality.${status}`;
  return te(key) ? t(key) : t('hearthstone.legality.unknown');
};

await ready;
useTitle(() => displayName.value);
</script>
