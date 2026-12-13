<template>
  <div class="pt-6">
    <div v-if="!showTimeline || data?.birthday || data?.deathdate" class="mb-6 flex flex-wrap items-center gap-3">
      <div v-if="data?.birthday || data?.deathdate" class="flex flex-wrap gap-2 text-sm">
        <span v-if="data?.birthday" class="rounded-md border border-accented bg-default px-2 py-1 text-default">
          {{ $t('magic.ui.format.birthday') }} · <time :datetime="data.birthday">{{ data.birthday }}</time>
        </span>
        <span v-if="data?.deathdate" class="rounded-md border border-accented bg-default px-2 py-1 text-default">
          {{ $t('magic.ui.format.deathdate') }} · <time :datetime="data.deathdate">{{ data.deathdate }}</time>
        </span>
      </div>

      <div v-if="!showTimeline" class="ml-auto flex items-center gap-2 bg-white dark:bg-gray-900 rounded-lg px-2 py-1">
        <UButton icon="lucide:arrow-left-circle" variant="ghost" color="neutral" size="sm" @click="toPrevDate" />
        <input
          type="date"
          class="bg-transparent border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white rounded px-2 py-1 text-sm font-mono"
          :value="date ?? ''"
          :min="dateFrom ?? undefined"
          :max="dateTo"
          @change="(e) => setDate((e.target as HTMLInputElement).value || null)"
        >
        <UButton icon="lucide:arrow-right-circle" variant="ghost" color="neutral" size="sm" @click="toNextDate" />
      </div>
    </div>

    <!-- Timeline view -->
    <div v-if="showTimeline">
      <!-- Ban history chart -->
      <UCard class="mb-6">
        <div class="mb-3">
          <UButton
            icon="lucide:save"
            :label="$t('magic.ui.format.save_svg')"
            size="sm"
            variant="outline"
            @click="downloadSvg"
          />
        </div>
        <div class="overflow-x-auto overflow-y-hidden border border-dashed border-gray-200 dark:border-gray-700 rounded-lg p-3">
          <svg
            v-if="chartPoints.length > 0"
            ref="svgRef"
            width="100%"
            :height="chartHeight + 24"
            :viewBox="`0 0 ${svgWidth} ${chartHeight + 24}`"
            preserveAspectRatio="xMinYMin meet"
          >
            <!-- Axis -->
            <line :x1="outerPadding" :y1="chartHeight - 1" :x2="outerPadding + chartWidth" :y2="chartHeight - 1" stroke="#999" stroke-width="1" />

            <!-- Area fill -->
            <template v-for="s in [...banlistStatusOrder].reverse()" :key="'area-' + s">
              <path
                v-if="statusAreaPaths[s]"
                :d="statusAreaPaths[s]"
                :fill="statusChartColor(s)"
                fill-opacity="1"
              />
            </template>

            <!-- Labels at change points -->
            <template v-for="p in labelPoints" :key="'lbl-' + p.date">
              <text
                :x="outerPadding + p.x"
                :y="chartHeight - p.labelPixelHeight - 6"
                text-anchor="middle"
                class="chart-total"
              >{{ p.total }}</text>
            </template>

            <!-- X-axis ticks -->
            <template v-for="t in xTicks" :key="t.label">
              <line :x1="outerPadding + t.x" :y1="chartHeight - 1" :x2="outerPadding + t.x" :y2="chartHeight + 6" stroke="#999" stroke-width="1" />
              <text :x="outerPadding + t.x" :y="chartHeight + 16" text-anchor="middle" class="chart-date">{{ t.label }}</text>
            </template>
          </svg>
          <div v-else class="text-gray-400 text-sm">{{ $t('magic.ui.format.no_data') }}</div>
        </div>

        <!-- Legend -->
        <div class="flex flex-wrap gap-3 mt-3">
          <div v-for="s in banlistStatusOrder" :key="s" class="flex items-center gap-1.5">
            <span class="w-3 h-3 rounded-sm inline-block" :style="{ background: statusChartColor(s) }" />
            <span class="text-xs text-gray-500">{{ $t('magic.legality.' + s) }}</span>
          </div>
        </div>
      </UCard>

      <!-- Change nodes -->
      <UCard v-for="n in nodes" :key="n.date" class="mb-4">
        <div class="flex items-center gap-2 mb-3">
          <span class="text-lg font-semibold font-mono">{{ n.date }}</span>
          <NuxtLink
            v-for="announcement in n.announcements"
            :key="announcement.id"
            :to="`/announcement/${announcement.id}`"
            :title="announcement.name"
            class="inline-flex items-center text-gray-400 hover:text-gray-600"
          >
            <UIcon name="lucide:link" class="block size-4" />
          </NuxtLink>
        </div>

        <div v-if="n.sets.length > 0" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-3">
          <StatusEntry
            v-for="{ setId: id, status } in n.sets"
            :key="id"
            :status="status"
            :status-label="statusLabel(status)"
            :date="n.date"
          >
            <SetAvatar :set-id="id" />
          </StatusEntry>
        </div>

        <div v-if="n.banlist.length > 0" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <StatusEntry
            v-for="{ cardId: id, status, score, group, copiedFrom } in n.banlist"
            :key="`${id}-${status}`"
            :status="status"
            :status-label="statusLabel(status, score)"
            :score="score"
            :date="n.date"
          >
            <CardAvatar :id="id" />
            <span v-if="group != null" class="text-xs text-gray-500 dark:text-gray-400 font-variant-small-caps">{{ groupShort(group) }}</span>
            <span v-if="copiedFrom" class="text-xs text-gray-500 dark:text-gray-400">{{ $t('magic.announcement.copiedFrom', { format: formatNames(copiedFrom) }) }}</span>
          </StatusEntry>
        </div>
      </UCard>
    </div>

    <!-- Snapshot view -->
    <template v-else>
      <UCard class="mb-4">
        <div class="flex items-center gap-4 mb-4">
          <span class="text-lg font-semibold">{{ $t('magic.ui.format.banlist') }}</span>

          <!-- Order toggle -->
          <div class="flex gap-1">
            <UButton
              :variant="order === 'name' ? 'solid' : 'outline'"
              size="sm"
              icon="lucide:square-stack"
              @click="setOrder('name')"
            />
            <UButton
              :variant="order === 'date' ? 'solid' : 'outline'"
              size="sm"
              icon="lucide:clock"
              @click="setOrder('date')"
            />
          </div>

          <!-- Group expand toggle -->
          <UButton
            v-if="hasGroups"
            :variant="expandGroups ? 'outline' : 'solid'"
            size="sm"
            icon="lucide:folders"
            @click="setExpandGroups(!expandGroups)"
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <template
            v-for="item in displayBanlist"
            :key="item._type === 'item' ? `${item.cardId}-${item.status}` : `group-${item.group}`"
          >
            <!-- Individual card entry -->
            <StatusEntry
              v-if="item._type === 'item'"
              :status="item.status"
              :status-label="statusLabel(item.status, item.score)"
              :score="item.score"
              :date="item.date"
              :date-link="`/announcement/${item.announcementId}`"
            >
              <CardAvatar :id="item.cardId" />
              <span v-if="item.group != null" class="text-xs text-gray-500 dark:text-gray-400 font-variant-small-caps">{{ groupShort(item.group) }}</span>
            </StatusEntry>

            <!-- Collapsed group entry -->
            <StatusEntry v-else :status="item.status" :status-label="statusLabel(item.status)" :date="item.date">
              <span class="text-sm font-semibold font-variant-small-caps">{{ groupName(item.group) }}</span>
              <UBadge :label="String(item.count)" size="sm" variant="subtle" />
              <template #actions>
                <UButton
                  icon="lucide:list"
                  size="xs"
                  variant="ghost"
                  color="neutral"
                  @click="selectedGroup = item.group"
                />
              </template>
            </StatusEntry>
          </template>
        </div>
      </UCard>

      <UCard v-if="sets.length > 0">
        <div class="mb-3">
          <span class="text-lg font-semibold">{{ $t('magic.ui.format.set') }}</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <SetAvatar v-for="id in sets" :key="id" :set-id="id" />
        </div>
      </UCard>
    </template>

    <!-- Group cards modal -->
    <UModal
      v-model:open="groupModalOpen"
      :title="selectedGroup ? groupName(selectedGroup) : ''"
      scrollable
    >
      <template #body>
        <div class="flex flex-col gap-2">
          <StatusEntry
            v-for="card in selectedGroupItems"
            :key="card.cardId"
            :status="card.status"
            :status-label="statusLabel(card.status, card.score)"
            :score="card.score"
            :date="card.date"
            :date-link="`/announcement/${card.announcementId}`"
          >
            <CardAvatar :id="card.cardId" />
          </StatusEntry>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { last } from 'lodash-es';

import type { Format } from '@tcg-cards/model/magic/schema/format';
import type { Legality } from '@tcg-cards/model/magic/schema/announcement';
import { statusChartColor } from '@tcg-cards/ui/app/utils/status-colors';

import { birthday as magicBirthday, formatGroups as magicFormatGroups } from '#model/magic/schema/basic';

// ── Types ──────────────────────────────────────────────────────────────────────

interface BanlistItem {
  date:           string;
  announcementId: string;
  cardId:         string;
  status:         Legality;
  score?:         number;
  group?:         string;
  copiedFrom?:    string[];
}

interface DisplayBanlistItem extends BanlistItem {
  _type: 'item';
}

interface DisplayBanlistGroup {
  _type:  'group';
  group:  string;
  count:  number;
  status: Legality;
  date:   string;
}

type DisplayBanlistEntry = DisplayBanlistItem | DisplayBanlistGroup;

interface TimelineNode {
  date:          string;
  announcements: { id: string, name: string }[];
  sets:          { setId: string, status: 'legal' | 'unavailable' }[];
  banlist:       { cardId: string, status: Legality, score?: number, group?: string, copiedFrom?: string[] }[];
}

// ── Static constants ──────────────────────────────────────────────────────────

const banlistStatusOrder: Legality[] = [
  'banned', 'banned_in_bo1', 'banned_as_commander', 'banned_as_companion',
  'restricted', 'suspended', 'score',
];

const banlistSourceOrder = [null, 'ante', 'legendary', 'conspiracy', 'unfinity', 'offensive'];

// Chart layout
const chartHeight = 150;
const outerPadding = 16;
const barPadding = 6;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

// ── Page setup ────────────────────────────────────────────────────────────────

definePageMeta({
  layout:     'main',
  game:       'magic',
  titleParam: 'id',
  // Static param definitions — dynamic state (items, value, onChange) is
  // registered at runtime via setParams() below.
  params:     [
    { id: 'format', type: 'select' },
    { id: 'timeline', type: 'switch', icon: 'lucide:chart-gantt' },
  ],
});

const { $orpc } = useNuxtApp();
const route = useRoute('format-id');
const router = useRouter();
const i18n = useI18n();
const statusLabel = useStatusLabel();
const { setParams } = useParams();

// ── Route params / query ──────────────────────────────────────────────────────

const format = computed(() => route.params.id);
useTitle(() => i18n.t(`magic.format.${format.value}`));

const showTimeline = computed(() => route.query.timeline !== undefined);

const date = computed(() => (route.query.date as string | undefined) ?? null);

const order = computed<'name' | 'date'>(() => {
  const v = route.query.order as string | undefined;
  return v === 'date' ? 'date' : 'name';
});

const expandGroups = computed(() => route.query.expand !== undefined);

// ── Params ────────────────────────────────────────────────────────────────────

const formatList = ref<string[]>([]);

onMounted(async () => {
  formatList.value = await $orpc.magic.format.list();
});

// Nested choice arrays render separators while keeping translations reactive.
const formatItems = computed(() => {
  const remaining = new Set(formatList.value);
  const groups = magicFormatGroups.map(group => group.filter(id => remaining.delete(id)));

  // Preserve database-only formats at the end instead of hiding their pages.
  groups[groups.length - 1]!.push(...[...remaining].sort());

  return groups.filter(group => group.length > 0).map(group =>
    group.map(id => ({ value: id, label: i18n.t(`magic.format.${id}`) })),
  );
});

// Register dynamic param state once.  We pass computed refs so the composable
// can read the latest items/value reactively without extra watchers.
setParams([
  {
    id:       'format',
    type:     'select',
    // ref 1 — configures the enumerable choices shown in the AppHeader dropdown
    items:    formatItems,
    // ref 2 — tracks which format is currently selected
    value:    format,
    onChange: (val: string) => router.push({ path: `/format/${val}`, query: route.query }),
  },
  {
    id:       'timeline',
    type:     'switch',
    // ref 2 — tracks the current toggle state
    value:    showTimeline,
    onChange: (val: boolean) => router.replace({ query: { ...route.query, timeline: val ? null : undefined } }),
  },
]);

// ── Helpers ───────────────────────────────────────────────────────────────────

const setDate = (d: string | null) => {
  router.push({ query: { ...route.query, date: d ?? undefined } });
};

const setOrder = (o: 'name' | 'date') => {
  router.push({ query: { ...route.query, order: o === 'name' ? undefined : o } });
};

const setExpandGroups = (v: boolean) => {
  router.push({ query: { ...route.query, expand: v ? null : undefined } });
};

const groupShort = (group: string) => {
  switch (group) {
  case 'ante': return 'ante';
  case 'legendary': return 'leg.';
  case 'conspiracy': return 'consp.';
  case 'unfinity': return 'unf.';
  case 'offensive': return 'off.';
  default: return group;
  }
};

const selectedGroup = ref<string | null>(null);
const groupModalOpen = computed({
  get: () => selectedGroup.value != null,
  set: (v: boolean) => { if (!v) selectedGroup.value = null; },
});
const selectedGroupItems = computed<BanlistItem[]>(() =>
  selectedGroup.value == null
    ? []
    : banlist.value.filter(b => b.group === selectedGroup.value && b.copiedFrom == null),
);

const groupName = (group: string) => {
  const key = `magic.ui.format.group.${group}`;
  const result = i18n.t(key);
  return result !== key ? result : group;
};

/** Shows a copied card's actual source by its localized format name. */
const formatName = (id: string) => {
  const key = `magic.format.${id}`;
  return i18n.te(key) ? i18n.t(key) : id;
};

const formatNames = (ids: string[]) => ids.map(formatName).join(i18n.locale.value === 'zhs' ? '、' : ', ');

// ── Data loading ──────────────────────────────────────────────────────────────

/** One format change event, typed from the ORPC client output schema. */
type FormatChange = Awaited<ReturnType<typeof $orpc.magic.format.changes>>[number];

const data = ref<Format | null>(null);
const changes = ref<FormatChange[]>([]);

const loadData = async () => {
  const [fmtData, fmtChanges] = await Promise.all([
    $orpc.magic.format.full({ formatId: format.value }),
    $orpc.magic.format.changes({ formatId: format.value }),
  ]);

  data.value = fmtData;
  changes.value = fmtChanges;
};

watch(format, loadData, { immediate: true });

// ── Computed derivations ──────────────────────────────────────────────────────

const dateFrom = computed(() => data.value?.birthday ?? magicBirthday);

const dateTo = computed(() => data.value?.deathdate ?? new Date().toISOString().split('T')[0] ?? '');

/** Timeline change nodes (sorted by date ascending) */
const nodes = computed<TimelineNode[]>(() => {
  const result: TimelineNode[] = [];

  for (const c of changes.value) {
    const node = (() => {
      const existing = result.find(r => r.date === c.date);
      if (existing) return existing;
      const n: TimelineNode = { date: c.date, announcements: [], sets: [], banlist: [] };
      result.push(n);
      return last(result)!;
    })();

    if (!node.announcements.some(announcement => announcement.id === c.announcementId)) {
      node.announcements.push({ id: c.announcementId, name: c.name });
    }

    if (c.type === 'set_change') {
      node.sets.push({ setId: c.setId!, status: c.status as 'legal' | 'unavailable' });
    } else if (c.type === 'card_change') {
      node.banlist.push({
        cardId:     c.cardId!,
        status:     c.status as Legality,
        score:      c.score ?? undefined,
        group:      c.group ?? undefined,
        copiedFrom: c.copiedFrom,
      });
    }
  }

  for (const v of result) {
    v.sets.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'legal' ? -1 : 1;
      return a.setId < b.setId ? -1 : 1;
    });

    v.banlist.sort((a, b) => {
      if (a.status !== b.status) {
        return banlistStatusOrder.indexOf(a.status) - banlistStatusOrder.indexOf(b.status);
      } else if (a.score !== b.score) {
        return (b.score ?? 0) - (a.score ?? 0);
      } else if (a.group !== b.group) {
        return banlistSourceOrder.indexOf(a.group ?? null) - banlistSourceOrder.indexOf(b.group ?? null);
      }
      return a.cardId < b.cardId ? -1 : 1;
    });
  }

  return result;
});

/** Legal sets as of current date */
const sets = computed<string[]>(() => {
  const effectiveDate = date.value ?? dateTo.value;
  let result: string[] = [];

  for (const c of changes.value) {
    if (c.type === 'set_change') {
      if (effectiveDate && c.date > effectiveDate) break;
      if (c.status === 'legal') {
        result.push(c.setId!);
      } else {
        result = result.filter(s => s !== c.setId);
      }
    }
  }
  return result;
});

/** Banlist as of current date */
const banlist = computed<BanlistItem[]>(() => {
  const effectiveDate = date.value ?? dateTo.value;
  let result: BanlistItem[] = [];

  for (const c of changes.value) {
    if (c.type === 'card_change') {
      if (effectiveDate && c.date > effectiveDate) break;

      if (c.status === 'legal' || c.status === 'unavailable') {
        result = result.filter(v => v.cardId !== c.cardId);
      } else {
        const idx = result.findIndex(b => b.cardId === c.cardId);
        const value: BanlistItem = {
          date:           c.date,
          announcementId: c.announcementId,
          cardId:         c.cardId!,
          status:         c.status as Legality,
          score:          c.score ?? undefined,
          group:          c.group ?? undefined,
          copiedFrom:     c.copiedFrom,
        };
        if (idx === -1) result.push(value);
        else result.splice(idx, 1, value);
      }
    }
  }

  return result;
});

const hasGroups = computed(() => banlist.value.some(b => b.group != null && b.copiedFrom == null));

const displayBanlist = computed<DisplayBanlistEntry[]>(() => {
  if (expandGroups.value) {
    const items = banlist.value.map(item => ({ _type: 'item' as const, ...item }));
    if (order.value === 'name') {
      items.sort((a, b) => {
        if (a.status !== b.status) return banlistStatusOrder.indexOf(a.status) - banlistStatusOrder.indexOf(b.status);
        if (a.score !== b.score) return (b.score ?? 0) - (a.score ?? 0);
        if (a.group !== b.group) return banlistSourceOrder.indexOf(a.group ?? null) - banlistSourceOrder.indexOf(b.group ?? null);
        return a.cardId < b.cardId ? -1 : 1;
      });
    } else {
      items.sort((a, b) => {
        if (a.group !== b.group) return banlistSourceOrder.indexOf(a.group ?? null) - banlistSourceOrder.indexOf(b.group ?? null);
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        if (a.status !== b.status) return banlistStatusOrder.indexOf(a.status) - banlistStatusOrder.indexOf(b.status);
        if (a.score !== b.score) return (b.score ?? 0) - (a.score ?? 0);
        return a.cardId < b.cardId ? -1 : 1;
      });
    }
    return items;
  }

  // Build group summaries
  const groupMap = new Map<string, DisplayBanlistGroup>();
  for (const item of banlist.value) {
    if (item.group == null || item.copiedFrom != null || groupMap.has(item.group)) continue;
    const groupItems = banlist.value.filter(b => b.group === item.group && b.copiedFrom == null);
    const count = groupItems.length;
    const status = groupItems.reduce<Legality>((best, cur) => {
      const bi = banlistStatusOrder.indexOf(best);
      const ci = banlistStatusOrder.indexOf(cur.status);
      return ci !== -1 && (bi === -1 || ci < bi) ? cur.status : best;
    }, groupItems[0]!.status);
    const date = groupItems.reduce((earliest, cur) => cur.date < earliest ? cur.date : earliest, groupItems[0]!.date);
    groupMap.set(item.group, { _type: 'group' as const, group: item.group, count, status, date });
  }

  const noGroupItems: DisplayBanlistItem[] = banlist.value
    .filter(b => b.group == null || b.copiedFrom != null)
    .map(item => ({ _type: 'item' as const, ...item }));
  const groupEntries = [...groupMap.values()];

  if (order.value === 'name') {
    // Groups always first (in banlistSourceOrder), then individual items
    groupEntries.sort((a, b) =>
      banlistSourceOrder.indexOf(a.group) - banlistSourceOrder.indexOf(b.group),
    );
    noGroupItems.sort((a, b) => {
      if (a.status !== b.status) return banlistStatusOrder.indexOf(a.status) - banlistStatusOrder.indexOf(b.status);
      if (a.score !== b.score) return (b.score ?? 0) - (a.score ?? 0);
      return a.cardId < b.cardId ? -1 : 1;
    });
    return [...groupEntries, ...noGroupItems];
  } else {
    // date order: mix groups with individual items by their earliest date
    const all: DisplayBanlistEntry[] = [...noGroupItems, ...groupEntries];
    all.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a._type !== b._type) return a._type === 'group' ? -1 : 1;
      return 0;
    });
    return all;
  }
});

/** Events for the date navigator (dates that have changes) */
const timelineEvents = computed(() => {
  const result: { date: string, color: string }[] = [];
  for (const c of changes.value) {
    const v = result.find(r => r.date === c.date);
    if (v != null) {
      if (c.type === 'set_change') v.color = 'cyan';
    } else {
      result.push({ date: c.date, color: c.type === 'set_change' ? 'cyan' : 'orange' });
    }
  }
  return result;
});

const toPrevDate = () => {
  const curr = date.value ?? new Date().toISOString().split('T')[0] ?? '';
  for (const { date: d } of [...timelineEvents.value].reverse()) {
    if (d < curr) {
      setDate(d);
      return;
    }
  }
};

const toNextDate = () => {
  const curr = date.value ?? new Date().toISOString().split('T')[0] ?? '';
  for (const { date: d } of timelineEvents.value) {
    if (d > curr) {
      setDate(d);
      return;
    }
  }
};

// ── Chart ─────────────────────────────────────────────────────────────────────

const parseDateMs = (d: string) => {
  const s = d.endsWith('*') ? d.slice(0, -1) : d;
  return new Date(s + 'T00:00:00Z').getTime();
};

const addMonths = (dateStr: string, months: number) => {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

const rawDates = computed(() => {
  const effectiveDate = date.value;
  const byDate: Record<string, true> = {};
  for (const c of changes.value) {
    if (c.type === 'card_change') {
      if (effectiveDate != null && c.date > effectiveDate) break;
      byDate[c.date] = true;
    }
  }
  return Object.keys(byDate).sort();
});

const chartMeta = computed(() => {
  const dates = rawDates.value;
  const leftDate = data.value?.birthday ?? magicBirthday ?? dates[0];
  if (!leftDate) return { minMs: 0, maxMs: 0, width: 0 };

  const todayStr = new Date().toISOString().split('T')[0] ?? '';
  const lastRecord = dates.length > 0 ? dates[dates.length - 1]! : leftDate;
  const plusOne = addMonths(lastRecord, 1);
  const rightDate = plusOne < todayStr ? plusOne : todayStr;

  const minMs = parseDateMs(leftDate);
  const maxMs = parseDateMs(rightDate);
  const stepMin = 28;
  const estimatedWidth = Math.max(dates.length * stepMin + barPadding * 2, 320);
  return { minMs, maxMs, width: estimatedWidth };
});

const chartWidth = computed(() => chartMeta.value.width);
const svgWidth = computed(() => chartWidth.value + outerPadding * 2);

const chartPoints = computed(() => {
  const byDate: Record<string, Record<Legality, number>> = {};
  const active: Record<string, Legality | undefined> = {};

  for (const c of changes.value) {
    if (c.type === 'card_change') {
      if (date.value != null && c.date > date.value) break;
      const currDate = c.date;
      if (c.status === 'legal' || c.status === 'unavailable') {
        active[c.cardId!] = undefined;
      } else {
        active[c.cardId!] = c.status as Legality;
      }
      const bucket = byDate[currDate]
        ?? (byDate[currDate] = Object.fromEntries(banlistStatusOrder.map(s => [s, 0])) as Record<Legality, number>);
      for (const st of banlistStatusOrder) bucket[st] = 0;
      for (const s of Object.values(active)) {
        if (s != null && banlistStatusOrder.includes(s)) bucket[s] = (bucket[s] ?? 0) + 1;
      }
    }
  }

  const dates = rawDates.value;
  const maxTotal = dates.reduce((m, d) => {
    const b = byDate[d] ?? {} as Record<Legality, number>;
    const total = banlistStatusOrder.reduce((acc, s) => acc + (b[s] ?? 0), 0);
    return Math.max(m, total);
  }, 0);

  const maxBarHeight = 120;
  const { minMs, maxMs } = chartMeta.value;
  const spanMs = Math.max(1, maxMs - minMs);
  const innerWidth = chartWidth.value;

  return dates.map(d => {
    const b = byDate[d] ?? {} as Record<Legality, number>;
    const total = banlistStatusOrder.reduce((acc, s) => acc + (b[s] ?? 0), 0);
    let acc = 0;
    const segments = [...banlistStatusOrder].reverse().map(s => {
      const cnt = b[s] ?? 0;
      const h = maxTotal > 0 ? (maxBarHeight * cnt) / maxTotal : 0;
      const seg = { status: s, h, y: acc + h };
      acc += h;
      return seg;
    });
    const pixelHeight = segments[segments.length - 1]?.y ?? 0;
    const ratio = spanMs > 0 ? (parseDateMs(d) - minMs) / spanMs : 0;
    const x = Math.round(ratio * innerWidth);
    return { date: d, segments, total, pixelHeight, x };
  });
});

const statusAreaPaths = computed<Record<Legality, string>>(() => {
  const paths: Partial<Record<Legality, string>> = {};
  const pts = chartPoints.value;
  if (pts.length === 0) return {} as Record<Legality, string>;
  const innerWidth = chartWidth.value;
  const startX = outerPadding;
  const endX = startX + innerWidth;

  for (const s of [...banlistStatusOrder].reverse()) {
    const xArr: number[] = [];
    const topArr: number[] = [];
    const botArr: number[] = [];
    let hasArea = false;

    for (const p of pts) {
      const seg = p.segments.find(ss => ss.status === s);
      const h = seg?.h ?? 0;
      const yTop = seg ? (chartHeight - seg.y - 1) : (chartHeight - 1);
      const yBot = seg ? (chartHeight - (seg.y - seg.h) - 1) : (chartHeight - 1);
      xArr.push(startX + p.x);
      topArr.push(yTop);
      botArr.push(yBot);
      if (h > 0) hasArea = true;
    }

    if (!hasArea) {
      paths[s] = '';
      continue;
    }

    const n = xArr.length;
    const parts: string[] = [`M ${xArr[0]} ${topArr[0]}`];
    for (let i = 0; i < n; i++) {
      const nextX = i < n - 1 ? xArr[i + 1]! : endX;
      parts.push(`H ${nextX}`);
      if (i < n - 1) parts.push(`V ${topArr[i + 1]}`);
    }
    parts.push(`V ${botArr[n - 1]}`);
    parts.push(`H ${xArr[n - 1]}`);
    for (let i = n - 1; i >= 1; i--) {
      parts.push(`V ${botArr[i - 1]}`);
      parts.push(`H ${xArr[i - 1]}`);
    }
    parts.push(`V ${topArr[0]}`, 'Z');
    paths[s] = parts.join(' ');
  }
  return paths as Record<Legality, string>;
});

const xTicks = computed(() => {
  const { minMs, maxMs } = chartMeta.value;
  const width = chartWidth.value;
  if (rawDates.value.length === 0 || maxMs <= minMs || width <= 0) return [];

  const spanMs = maxMs - minMs;
  const maxLabels = 12;
  return Array.from({ length: maxLabels + 1 }, (_, i) => {
    const ratio = i / maxLabels;
    const tMs = minMs + Math.round(spanMs * ratio);
    const x = Math.round(ratio * width);
    const d = new Date(tMs);
    const label = spanMs / MS_PER_DAY > 24
      ? `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      : `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    return { x, label };
  });
});

const labelPoints = computed(() => {
  const pts = chartPoints.value;
  return pts.reduce<{ date: string, x: number, total: number, labelPixelHeight: number }[]>((acc, p, i) => {
    if (i === 0 || p.total !== pts[i - 1]!.total) {
      const prevH = i > 0 ? pts[i - 1]!.pixelHeight : p.pixelHeight;
      const labelPixelHeight = Math.max(prevH, p.pixelHeight);
      acc.push({ date: p.date, x: p.x, total: p.total, labelPixelHeight });
    }
    return acc;
  }, []);
});

// ── SVG download ─────────────────────────────────────────────────────────────

const svgRef = ref<SVGSVGElement | null>(null);

const downloadSvg = () => {
  const svg = svgRef.value;
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

  const css = `
.chart-date { font-size: 10px; fill: #808080; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
.chart-total { font-size: 11px; fill: #333; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
`;
  const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.setAttribute('type', 'text/css');
  styleEl.appendChild(document.createTextNode(css));
  clone.insertBefore(styleEl, clone.firstChild);

  const source = new XMLSerializer().serializeToString(clone);
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ban-history-${format.value}-${date.value ?? 'latest'}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};
</script>

<style scoped>
.chart-date {
  font-size: 10px;
  fill: #808080;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.chart-total {
  font-size: 11px;
  fill: #333;
  font-weight: 600;
}
</style>
