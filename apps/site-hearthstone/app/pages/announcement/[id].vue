<template>
  <div class="container mx-auto px-4 pt-2 pb-6">
    <div v-if="pending" class="flex justify-center py-12">
      <UIcon name="lucide:loader" class="text-2xl animate-spin" />
    </div>

    <div v-else-if="!data" class="text-center py-12 text-gray-500">
      {{ $t('hearthstone.announcement.notFound') }}
    </div>

    <template v-else>
      <UCard>
      <div class="mb-6">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <AnnouncementHeader
            :name="data.name"
            :source="data.source"
            :date="data.date"
            :link="data.link"
          />
          <UButton
            :icon="layout === 'compact' ? 'lucide:layout-list' : 'lucide:layout-grid'"
            :label="layout === 'compact' ? $t('hearthstone.announcement.layoutCompact') : $t('hearthstone.announcement.layoutFull')"
            color="neutral"
            variant="soft"
            size="sm"
            @click="cycleLayout"
          />
        </div>
      </div>

      <div v-if="sections.every(s => s.total === 0)" class="text-center py-8 text-gray-500">
        {{ $t('hearthstone.announcement.noItems') }}
      </div>

      <div v-else class="space-y-4">
        <section
          v-for="section in sections"
          :key="section.format ?? '__none__'"
        >
          <div
            v-if="section.format !== null"
            class="mb-2 mt-6 flex items-center gap-2"
          >
            <button
              class="flex items-center gap-1.5 text-xl font-bold hover:opacity-70"
              @click="toggleFormat(section.format)"
            >
              {{ section.label }}
              <UIcon
                :name="collapsedFormats.has(section.format) ? 'lucide:chevron-right' : 'lucide:chevron-down'"
                class="text-gray-400 dark:text-gray-500"
              />
            </button>
            <UBadge color="neutral" variant="soft" size="sm">{{ section.total }}</UBadge>
          </div>

          <div v-if="section.format === null || !collapsedFormats.has(section.format)">
            <div v-if="section.cells.length > 0" :class="gridClass">
              <AnnouncementItemCell
                v-for="(cell, ci) in section.cells"
                :key="ci"
                :entity="cell.entity"
                :item="cell.item"
                :layout="layout"
              />
            </div>

            <div
              v-for="g in section.groups"
              :key="g.group"
              class="mt-4"
            >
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
                <UBadge color="neutral" variant="soft" size="sm">{{ g.cells.length + g.armorRows.length }}</UBadge>
              </div>
              <div v-if="!collapsedGroups.has(g.group)">
                <div v-if="g.armorRows.length > 0" :class="gridClass">
                  <div
                    v-for="row in g.armorRows"
                    :key="row.id"
                    class="flex min-w-0 items-center justify-between gap-2 px-1 py-0.5"
                  >
                    <NuxtLink
                      :to="`/card/${row.id}`"
                      target="_blank"
                      class="min-w-0 truncate text-sm font-medium hover:underline"
                    >
                      {{ row.name }}
                    </NuxtLink>
                    <span class="shrink-0 text-sm tabular-nums text-gray-500 dark:text-gray-400">
                      {{ row.prev ?? '—' }} → <span class="font-medium text-gray-900 dark:text-gray-100">{{ row.curr ?? '—' }}</span>
                    </span>
                  </div>
                </div>
                <div v-else :class="gridClass">
                  <AnnouncementItemCell
                    v-for="(cell, ci) in g.cells"
                    :key="ci"
                    :entity="cell.entity"
                    :item="cell.item"
                    :layout="layout"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
      </UCard>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { Locale } from '#model/hearthstone/schema/basic';
import type { HearthstoneConfig } from '@tcg-cards/model/user-config';
import { buildUpdateCells, type UpdateEntity } from '~/utils/update-entity';

interface AnnouncementSide {
  side:     string;
  hash:     string;
  category: string;
  template: string;
}

interface AnnouncementDetailItem {
  id:                string;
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
  images:            AnnouncementSide[];
  delta:             { prev?: { armor?: number }, curr?: { armor?: number } } | null;
  cardName:          string | null;
  setName:           string | null;
}

interface SectionCell {
  entity: UpdateEntity | null;
  item:   AnnouncementDetailItem | null;
}

interface ArmorRow {
  id:   string;
  name: string;
  prev: number | null;
  curr: number | null;
}

interface GroupSection {
  group:     string;
  label:     string;
  cells:     SectionCell[];
  armorRows: ArmorRow[];
}

interface FormatSection {
  format: string | null;
  label:  string;
  cells:  SectionCell[];
  groups: GroupSection[];
  total:  number;
}

const { $orpc } = useNuxtApp();
const { t, te } = useI18n();
const route = useRoute('announcement-id');
const gameLocale = useGameLocale();
const lang = computed<Locale>(() => gameLocale.value as Locale);

const { config: gameConfig, setConfig: setGameConfig } = useUserConfig<HearthstoneConfig>();

definePageMeta({
  layout: 'main',
});

const { data, pending } = useAsyncData(`announcement-${route.params.id}`, () => {
  return $orpc.hearthstone.announcement.get({ id: route.params.id as string, lang: lang.value });
}, { watch: [lang] });

// ── Layout ───────────────────────────────────────────────────────────────────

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

// ── Sectioning ───────────────────────────────────────────────────────────────

const formatLabel = (format: string) => {
  const key = `hearthstone.format.${format}`;
  return te(key) ? t(key) : format;
};

const groupLabel = (group: string) => {
  const key = `hearthstone.group.${group}`;
  return te(key) ? t(key) : group;
};

const armorValue = (value: unknown): number | null => typeof value === 'number' ? value : null;

function armorRowsOf(items: AnnouncementDetailItem[]): ArmorRow[] {
  return items.flatMap((item): ArmorRow[] => {
    const prev = armorValue(item.delta?.prev?.armor);
    const curr = armorValue(item.delta?.curr?.armor);
    if (prev == null && curr == null) {
      return [];
    }
    const id = item.cardId ?? item.id;
    return [{ id, name: item.cardName ?? id, prev, curr }];
  });
}

function splitGroups(items: AnnouncementDetailItem[]): { ungrouped: AnnouncementDetailItem[], groups: GroupSection[] } {
  const ungrouped: AnnouncementDetailItem[] = [];
  const groups: GroupSection[] = [];
  const byGroup = new Map<string, AnnouncementDetailItem[]>();
  for (const item of items) {
    if (item.group == null) {
      ungrouped.push(item);
    } else {
      const list = byGroup.get(item.group) ?? [];
      list.push(item);
      byGroup.set(item.group, list);
    }
  }
  for (const [group, list] of byGroup) {
    const armorRows = group === 'bg_hero_armor' ? armorRowsOf(list) : [];
    groups.push({
      group,
      label: groupLabel(group),
      cells: armorRows.length > 0 ? [] : buildUpdateCells(list),
      armorRows,
    });
  }
  // Armor is secondary detail and always sits after the other Battlegrounds blocks.
  const ordered = groups.filter(group => group.group !== 'bg_hero_armor');
  ordered.push(...groups.filter(group => group.group === 'bg_hero_armor'));
  return { ungrouped, groups: ordered };
}

const sections = computed<FormatSection[]>(() => {
  const items = data.value?.items ?? [];
  const noFormatItems: AnnouncementDetailItem[] = [];
  const byFormat = new Map<string, AnnouncementDetailItem[]>();
  for (const item of items) {
    if (item.format == null) {
      noFormatItems.push(item);
    } else {
      const list = byFormat.get(item.format) ?? [];
      list.push(item);
      byFormat.set(item.format, list);
    }
  }

  const result: FormatSection[] = [];
  const noFormatSplit = splitGroups(noFormatItems);
  const noFormat: FormatSection = {
    format: null,
    label:  '',
    cells:  buildUpdateCells(noFormatSplit.ungrouped),
    groups: noFormatSplit.groups,
    total:  0,
  };
  noFormat.total = noFormat.cells.length
    + noFormatSplit.groups.reduce((n, g) => n + g.cells.length + g.armorRows.length, 0);
  result.push(noFormat);

  for (const [format, list] of byFormat) {
    const { ungrouped, groups } = splitGroups(list);
    const cells = buildUpdateCells(ungrouped);
    result.push({
      format,
      label: formatLabel(format),
      cells,
      groups,
      total: cells.length + groups.reduce((n, g) => n + g.cells.length + g.armorRows.length, 0),
    });
  }
  return result;
});

// ── Collapse state (format sections default expanded, group blocks default collapsed) ──

const collapsedFormats = ref<Set<string>>(new Set());
const collapsedGroups = ref<Set<string>>(new Set());

// Collapse each group once when it first appears, without re-triggering on
// collapsedGroups itself, so manual expand/collapse stays under user control.
const seenGroups = new Set<string>();
watch(sections, sections => {
  const next = new Set(collapsedGroups.value);
  let changed = false;
  for (const s of sections) {
    for (const g of s.groups) {
      if (!seenGroups.has(g.group)) {
        seenGroups.add(g.group);
        next.add(g.group);
        changed = true;
      }
    }
  }
  if (changed) collapsedGroups.value = next;
}, { immediate: true });

function toggleFormat(format: string) {
  const next = new Set(collapsedFormats.value);
  if (next.has(format)) next.delete(format);
  else next.add(format);
  collapsedFormats.value = next;
}

function toggleGroup(group: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(group)) next.delete(group);
  else next.add(group);
  collapsedGroups.value = next;
}

const gridClass = computed(() => layout.value === 'compact'
  ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2'
  : 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,400px),1fr))] gap-3');

useTitle(() => data.value?.name ?? t('hearthstone.announcement.$self'));
</script>
