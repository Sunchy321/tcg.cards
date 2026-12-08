<template>
  <div class="pt-6">
    <div v-if="!pending" class="mb-6 flex justify-end">
      <UButton
        :icon="layout === 'compact' ? 'lucide:layout-list' : 'lucide:layout-grid'"
        :label="layout === 'compact' ? $t('hearthstone.announcement.layoutCompact') : $t('hearthstone.announcement.layoutFull')"
        color="neutral"
        variant="outline"
        size="sm"
        @click="cycleLayout"
      />
    </div>

    <div v-if="pending" class="flex justify-center py-12">
      <UIcon name="lucide:loader" class="text-2xl animate-spin" />
    </div>

    <UCard v-else-if="items.length === 0">
      <div class="py-12 text-center text-gray-500">{{ $t('hearthstone.timeline.empty') }}</div>
    </UCard>

    <template v-else>
      <UCard v-for="ann in announcementGroups" :key="ann.announcementId" class="mb-4">
        <div class="mb-3 flex items-center gap-2">
          <time v-if="ann.date" :datetime="ann.date" class="font-mono text-lg font-semibold">{{ ann.date }}</time>
          <NuxtLink
            :to="`/announcement/${ann.announcementId}`"
            :aria-label="ann.name ?? $t('hearthstone.announcement.$self')"
            :title="ann.name ?? undefined"
            class="inline-flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <UIcon name="lucide:link" class="block size-4" />
          </NuxtLink>
        </div>

        <AnnouncementHeader
          class="mb-3"
          heading="h2"
          :name="ann.name"
          :source="ann.source"
          :date="null"
          :link="ann.link"
        />

        <div v-if="ann.ungrouped.length > 0" :class="gridClass">
          <AnnouncementItemCell
            v-for="(cell, ci) in ann.ungrouped"
            :key="ci"
            :entity="cell.entity"
            :item="cell.item"
            :layout="layout"
          />
        </div>

        <div v-for="g in ann.groups" :key="g.group" class="mt-4">
          <div class="mb-2 flex items-center gap-2">
            <button
              class="flex items-center gap-1.5 text-base font-semibold hover:opacity-70"
              @click="toggleGroup(g.group)"
            >
              {{ g.label }}
              <UIcon
                :name="collapsedGroups.has(g.group) ? 'lucide:chevron-right' : 'lucide:chevron-down'"
                class="text-gray-400 dark:text-gray-500"
              />
            </button>
            <UBadge color="neutral" variant="soft" size="sm">{{ g.cells.length }}</UBadge>
          </div>
          <div v-if="!collapsedGroups.has(g.group)" :class="gridClass">
            <AnnouncementItemCell
              v-for="(cell, ci) in g.cells"
              :key="ci"
              :entity="cell.entity"
              :item="cell.item"
              :layout="layout"
            />
          </div>
        </div>
      </UCard>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { Locale } from '#model/hearthstone/schema/basic';
import { formats } from '#model/hearthstone/schema/basic';
import type { HearthstoneConfig } from '@tcg-cards/model/user-config';
import { buildUpdateCells, type UpdateEntity } from '~/utils/update-entity';

interface TimelineItem {
  id:                string;
  announcementId:    string;
  type:              string;
  format:            string | null;
  group:             string | null;
  status:            string | null;
  score?:            number | null;
  version:           number | null;
  cardId:            string | null;
  setId:             string | null;
  ruleId:            string | null;
  relatedCards:      string[];
  relatedCardNames:  string[];
  relatedCardHashes: (string | null)[];
  images:            Array<{ side: string, hash: string, category: string, template: string }>;
  cardName:          string | null;
  setName:           string | null;
  name:              string | null;
  date:              string | null;
  source:            string | null;
  link:              { url: string, label?: string }[] | null;
}

interface TimelineCell {
  entity: UpdateEntity | null;
  item:   TimelineItem | null;
}

interface TimelineGroup {
  group: string;
  label: string;
  cells: TimelineCell[];
}

interface AnnouncementBlock {
  announcementId: string;
  date:           string | null;
  name:           string | null;
  source:         string | null;
  link:           { url: string, label?: string }[] | null;
  ungrouped:      TimelineCell[];
  groups:         TimelineGroup[];
}

definePageMeta({
  layout:     'main',
  titleParam: 'format',
  params:     [
    { id: 'format', type: 'select' },
    { id: 'view', type: 'switch', icon: 'lucide:chart-gantt' },
  ],
});

const { $orpc } = useNuxtApp();
const route = useRoute('format-format-timeline');
const router = useRouter();
const gameLocale = useGameLocale();
const lang = computed<Locale>(() => gameLocale.value as Locale);
const { t, te } = useI18n();
const { setParams } = useParams();
const { config: gameConfig, setConfig: setGameConfig } = useUserConfig<HearthstoneConfig>();

const formatId = computed(() => route.params.format as string);
const { displayName, formatLabel, ready } = useHearthstoneFormat(formatId);

const { data: items, pending } = useAsyncData(`timeline-${formatId.value}`, () => {
  return $orpc.hearthstone.announcement.timeline({ format: formatId.value, lang: lang.value }) as Promise<TimelineItem[]>;
}, { default: () => [], watch: [formatId, lang] });

// ── Params ────────────────────────────────────────────────────────────────────

const groupLabel = (group: string) => {
  const key = `hearthstone.group.${group}`;
  return te(key) ? t(key) : group;
};

const formatItems = computed(() =>
  formats.map(f => ({ value: f, label: formatLabel(f) })),
);

setParams([
  {
    id:       'format',
    type:     'select',
    items:    formatItems,
    value:    formatId,
    onChange: (val: string) => router.push(`/format/${val}/timeline`),
  },
  {
    id:       'view',
    type:     'switch',
    value:    computed(() => true),
    onChange: (val: boolean) => router.push(val ? `/format/${formatId.value}/timeline` : `/format/${formatId.value}`),
  },
]);

// ── Layout ────────────────────────────────────────────────────────────────────

// Match the server-rendered layout before applying the saved browser preference.
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});

const layout = computed(() => mounted.value
  ? gameConfig.value.announcementLayout ?? 'compact'
  : 'compact');

function cycleLayout() {
  setGameConfig('announcementLayout', layout.value === 'compact' ? 'full' : 'compact');
}

// ── Announcement blocks ───────────────────────────────────────────────────────

function splitGroups(items: TimelineItem[]): { ungrouped: TimelineItem[], groups: TimelineGroup[] } {
  const ungrouped: TimelineItem[] = [];
  const byGroup = new Map<string, TimelineItem[]>();
  for (const item of items) {
    if (item.group == null) {
      ungrouped.push(item);
    } else {
      const list = byGroup.get(item.group) ?? [];
      list.push(item);
      byGroup.set(item.group, list);
    }
  }
  const groups = [...byGroup.entries()].map(([group, list]) => ({
    group,
    label: groupLabel(group),
    cells: buildUpdateCells(list),
  }));
  return { ungrouped, groups };
}

const announcementGroups = computed<AnnouncementBlock[]>(() => {
  const byAnn = new Map<string, TimelineItem[]>();
  for (const item of items.value) {
    const list = byAnn.get(item.announcementId) ?? [];
    list.push(item);
    byAnn.set(item.announcementId, list);
  }
  return [...byAnn.entries()]
    .map(([id, list]) => {
      const { ungrouped, groups } = splitGroups(list);
      return {
        announcementId: id,
        date:           list[0]?.date ?? null,
        name:           list[0]?.name ?? null,
        source:         list[0]?.source ?? null,
        link:           list[0]?.link ?? null,
        ungrouped:      buildUpdateCells(ungrouped),
        groups,
      };
    })
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
});

// Core rotation batches are large; collapse them on first load so the timeline
// stays scannable. Other groups keep their existing expanded default.
const collapsedGroups = ref<Set<string>>(new Set(['core_rotation']));

function toggleGroup(group: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  collapsedGroups.value = next;
}

const gridClass = computed(() => layout.value === 'compact'
  ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3'
  : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,400px),1fr))] gap-3');

await ready;
useTitle(() => displayName.value);
</script>
