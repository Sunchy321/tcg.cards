<template>
  <div class="space-y-4 pt-6">
    <div v-if="!showTimeline || data?.birthday || data?.deathdate" class="flex flex-wrap items-center gap-3">
      <span v-if="data?.birthday" class="rounded bg-default px-2 py-1 text-sm">开始日期 {{ data.birthday }}</span>
      <span v-if="data?.deathdate" class="rounded bg-default px-2 py-1 text-sm">结束日期 {{ data.deathdate }}</span>
      <div v-if="!showTimeline" class="ml-auto flex items-center gap-2 rounded-lg bg-default px-2 py-1">
        <UButton
          icon="lucide:arrow-left-circle" aria-label="上一期" variant="ghost" color="neutral"
          :disabled="!previous" @click="setDate(previous)"
        />
        <input
          :value="selected" type="date" aria-label="查看日期" :max="today"
          class="rounded border border-default px-2 py-1 font-mono text-sm"
          @change="changeDate"
        >
        <UButton
          icon="lucide:arrow-right-circle" aria-label="下一期" variant="ghost" color="neutral"
          :disabled="selected === today" @click="setDate(next)"
        />
      </div>
    </div>

    <UCard v-if="pending">正在加载卡表</UCard>
    <UCard v-else-if="error">{{ error.statusCode === 404 ? '未找到赛制' : '暂时无法查看卡表' }}</UCard>
    <template v-else-if="!showTimeline">
      <UCard>
        <div class="mb-4 flex items-center gap-4">
          <h2 class="text-lg font-semibold">{{ trinity ? '禁卡与积分表' : points ? '积分表' : '禁限卡表' }}</h2>
          <div class="flex gap-1">
            <UButton
              icon="lucide:square-stack" size="sm" aria-label="默认排序" title="默认排序"
              :variant="order === 'name' ? 'solid' : 'outline'" :aria-pressed="order === 'name'"
              @click="setOrder('name')"
            />
            <UButton
              icon="lucide:clock" size="sm" aria-label="按生效日期排序" title="按生效日期排序"
              :variant="order === 'date' ? 'solid' : 'outline'" :aria-pressed="order === 'date'"
              @click="setOrder('date')"
            />
          </div>
        </div>
        <div v-if="guide" class="mb-4 space-y-2 text-sm">
          <p>{{ guide.description }}</p>
          <div class="flex flex-wrap gap-3">
            <a
              v-for="link in guide.links" :key="link.url" :href="link.url"
              target="_blank" rel="noopener noreferrer" class="text-primary hover:underline"
            >{{ link.label }}</a>
          </div>
        </div>
        <AnnouncementEntries v-if="entries.length" :items="entries" />
        <p v-else-if="format === 'domain' && selected === today" class="text-sm">目前没有禁卡</p>
        <p v-else class="text-sm text-muted">该日期暂无记录</p>
      </UCard>
      <FormatSets :sets="data?.sets ?? []" />
    </template>

    <template v-else>
      <UCard>
        <h2 class="mb-4 text-lg font-semibold">{{ trinity ? '禁卡与有积分的卡牌数量' : points ? '有积分的卡牌数量' : '禁限卡数量' }}</h2>
        <p v-if="!days.length" class="text-sm text-muted">暂无变更记录</p>
        <div v-else class="overflow-x-auto">
          <div class="flex min-w-max gap-3 border-b border-default">
            <div v-for="day in days" :key="day.date" class="flex h-48 flex-1 flex-col justify-end text-center text-xs">
              <span class="mb-1 tabular-nums">{{ day.total }}</span>
              <div
                v-for="status in statuses" :key="status"
                class="mx-auto w-12"
                :style="{ height: (day.counts[status] / peak * 80) + '%', backgroundColor: colors[status] }"
                :title="labels[status] + ' ' + day.counts[status]"
              />
              <time class="mt-2 font-mono" :datetime="day.date">{{ day.date }}</time>
            </div>
          </div>
        </div>
        <div v-if="days.length" class="mt-3 flex gap-4 text-xs">
          <span v-for="status in statuses" :key="status" class="flex items-center gap-1">
            <span class="size-3 rounded-sm" :style="{ backgroundColor: colors[status] }" />
            {{ labels[status] }}
          </span>
        </div>
      </UCard>
      <UCard v-for="day in days.toReversed()" :key="day.date">
        <h2 class="font-mono text-lg font-semibold">{{ day.date }}</h2>
        <div v-for="[id, items] in day.groups" :key="id" class="mt-3">
          <NuxtLink :to="'/announcement/' + id" class="mb-3 inline-block text-sm text-primary hover:underline">
            {{ items[0]?.title }}
          </NuxtLink>
          <AnnouncementEntries :items="items" />
        </div>
      </UCard>
    </template>
  </div>
</template>

<script setup lang="ts">
import { isGenesys, restrictionLabels } from '@tcg-cards/model/yugioh/schema/announcement';
import { formatDate } from '@tcg-cards/model/yugioh/schema/format';
import { statusPalette } from '@tcg-cards/ui/app/utils/status-colors';
import { communityGuides } from '~/utils/community-formats';
import { banlistAt, sortBanlist, timeline } from '~/utils/banlist';

definePageMeta({
  layout: 'main',
  titleParam: 'id',
  params: [
    { id: 'format', type: 'select' },
    { id: 'timeline', type: 'switch', icon: 'lucide:chart-gantt' },
  ],
});

const route = useRoute();
const router = useRouter();
const locale = useGameLocale();
const format = computed(() => String(route.params.id));
const path = computed(() => `/api/yugioh/formats/${encodeURIComponent(format.value)}` as const);
const { data, pending, error } = await useFetch(path, { query: { locale } });
if (import.meta.server && error.value) {
  setResponseStatus(error.value.statusCode ?? 500);
}

useTitle(() => data.value?.name ?? '赛制');
const showTimeline = computed(() => route.query.timeline !== undefined);
const { setParams } = useParams();
setParams([
  {
    id: 'format',
    type: 'select',
    items: computed(() => data.value?.groups ?? []),
    value: format,
    onChange: value => router.push({ path: '/format/' + value, query: route.query }),
  },
  {
    id: 'timeline',
    type: 'switch',
    value: showTimeline,
    onChange: value => router.replace({ query: { ...route.query, timeline: value ? null : undefined } }),
  },
]);

const today = computed(() => data.value?.today ?? new Date().toISOString().slice(0, 10));
const selected = computed(() => {
  const date = formatDate.safeParse(route.query.date).data;
  return date && date <= today.value ? date : today.value;
});

/** Restore the displayed date even if an invalid edit leaves the URL unchanged. */
function changeDate(event: Event) {
  const input = event.target as HTMLInputElement;
  const date = input.value;
  input.value = selected.value;
  setDate(date);
}

/** Leaves the current view undated so a saved link follows new releases. */
function setDate(date?: string) {
  router.push({ query: { ...route.query, date: date && date < today.value ? date : undefined } });
}

const guide = computed(() => communityGuides[format.value]);
const trinity = computed(() => format.value === 'trinity');
const points = computed(() => isGenesys(format.value));
const labels = { ...restrictionLabels, score: '有积分的卡牌' };
const statuses = computed(() => trinity.value
  ? ['banned', 'score'] as const
  : points.value ? ['score'] as const : ['banned', 'limited', 'semi_limited'] as const);
const colors = {
  score: statusPalette.blue.ink,
  banned: statusPalette.red.ink,
  limited: statusPalette.orange.ink,
  semi_limited: statusPalette.yellow.ink,
};

const order = computed(() => route.query.order === 'date' ? 'date' : 'name');

/** Preserves the selected historical date when switching list order. */
function setOrder(value: 'name' | 'date') {
  router.push({ query: { ...route.query, order: value === 'date' ? value : undefined } });
}

const activeEntries = computed(() => {
  // A fixed list without announcement history must not invent timeline events.
  if (!data.value?.changes.length) {
    return data.value?.banlist.filter(item => item.status !== 'legal' && item.effectiveDate <= selected.value) ?? [];
  }

  return banlistAt(data.value.changes, selected.value)
    .map(({ cardId, name, effectiveDate, status, score }) => ({ cardId, name, effectiveDate, status, score }));
});
const entries = computed(() => sortBanlist(activeEntries.value, order.value));

const days = computed(() => timeline(data.value?.changes ?? []).map(day => ({
  ...day,
  total: statuses.value.reduce((sum, status) => sum + day.counts[status], 0),
  groups: Map.groupBy(day.changes, change => change.announcementId),
})));
const peak = computed(() => Math.max(1, ...days.value.map(day => day.total)));
const previous = computed(() => days.value.findLast(day => day.date < selected.value)?.date);
const next = computed(() => days.value.find(day => day.date > selected.value && day.date <= today.value)?.date);
</script>
