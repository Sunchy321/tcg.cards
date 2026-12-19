<template>
  <div class="desktop-page h-full space-y-4 overflow-y-auto">
    <div class="rounded-xl border border-default bg-default p-4">
      <div class="flex flex-wrap items-center gap-2">
        <UIcon name="i-lucide-shield-alert" class="size-5 text-primary" />
        <h1 class="text-xl font-semibold">身份变化确认</h1>
        <UButton
          class="ml-auto"
          label="刷新"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="ghost"
          :loading="loading || historyLoading"
          @click="refresh"
        />
      </div>
      <p class="mt-1 text-sm text-muted">
        查看投影发现的卡牌身份变化并逐条确认。确认后会更新该卡的身份基线和卡牌标识；下一次正式投影会按需更新卡牌资料。
      </p>
    </div>

    <UAlert v-if="error" color="error" variant="soft" :description="error" />
    <UAlert v-if="success" color="success" variant="soft" :description="success" />

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">待确认的身份变化</span>
          <UBadge :label="`${events.length} 项`" color="warning" variant="soft" size="xs" />
          <UButton
            class="ml-auto"
            :label="`确认所选（${selectedCount}）`"
            icon="i-lucide-check-check"
            :loading="confirming && confirmingEventId == null"
            :disabled="selectedCount === 0 || confirming || events.length === 0"
            @click="confirmSelected([...selectedIds])"
          />
        </div>
      </template>

      <div v-if="loading && events.length === 0" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-2" class="size-5 animate-spin text-muted" />
      </div>
      <div v-else-if="events.length === 0" class="py-10 text-center text-sm text-muted">
        暂无待确认的身份变化
      </div>
      <div v-else class="space-y-2">
        <p v-if="events.length > displayedEvents.length" class="text-xs text-muted">
          共 {{ events.length }} 项，仅显示前 {{ displayedEvents.length }} 项。
        </p>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm">
            <thead>
              <tr class="border-b border-default text-xs text-muted">
                <th class="w-10 px-3 py-2 font-normal">
                  <UCheckbox
                    :model-value="allDisplayedSelected"
                    :disabled="confirmableDisplayedCount === 0 || confirming"
                    aria-label="选择全部可确认的身份变化"
                    @update:model-value="toggleSelectAll"
                  />
                </th>
                <th class="px-3 py-2 font-normal">变化类型</th>
                <th class="px-3 py-2 font-normal">卡牌标识</th>
                <th class="px-3 py-2 font-normal">涉及来源卡</th>
                <th class="px-3 py-2 font-normal">说明</th>
                <th class="px-3 py-2 font-normal"><span class="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="event in displayedEvents"
                :key="event.id"
                class="border-b border-muted last:border-0"
              >
                <td class="px-3 py-2 align-top">
                  <UCheckbox
                    :model-value="selectedIds.includes(event.id)"
                    :disabled="!isDriftEventConfirmable(event) || confirming"
                    :aria-label="`选择 ${driftLabel(event.type)}`"
                    @update:model-value="onToggleSelection(event)"
                  />
                </td>
                <td class="px-3 py-2 align-top">
                  <UBadge
                    :label="driftLabel(event.type)"
                    color="warning"
                    variant="soft"
                    size="xs"
                  />
                </td>
                <td class="break-all px-3 py-2 align-top text-xs">
                  {{ event.cardId ?? '—' }}
                </td>
                <td class="px-3 py-2 align-top text-xs">
                  <div v-if="event.sourceKeys.length > 0" class="flex flex-col gap-0.5">
                    <span v-for="key in event.sourceKeys" :key="`${event.id}:${key.setId}:${key.cardId}`">
                      {{ formatSourceKey(key) }}
                    </span>
                  </div>
                  <span v-else class="text-muted">—</span>
                </td>
                <td class="px-3 py-2 align-top text-xs">
                  <div>{{ event.message }}</div>
                  <div v-if="!isDriftEventConfirmable(event)" class="mt-1 text-warning">
                    需要先修正来源资料或人工身份决定，暂不能直接确认。
                  </div>
                </td>
                <td class="whitespace-nowrap px-3 py-2 align-top">
                  <div class="flex justify-end gap-1">
                    <UButton
                      label="查看详情"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      @click="openDetail(event)"
                    />
                    <UButton
                      label="确认"
                      size="xs"
                      color="primary"
                      variant="soft"
                      :loading="confirming && confirmingEventId === event.id"
                      :disabled="!isDriftEventConfirmable(event) || confirming"
                      @click="confirmSelected([event.id])"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">身份变更历史</span>
          <UBadge :label="`${history.length} 条`" color="neutral" variant="soft" size="xs" />
        </div>
      </template>

      <UAlert v-if="historyError" color="error" variant="soft" :description="historyError" />
      <div v-if="historyLoading && history.length === 0" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-2" class="size-5 animate-spin text-muted" />
      </div>
      <div v-else-if="history.length === 0" class="py-10 text-center text-sm text-muted">
        暂无身份变更历史
      </div>
      <div v-else class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead>
            <tr class="border-b border-default text-xs text-muted">
              <th class="px-3 py-2 font-normal">时间</th>
              <th class="px-3 py-2 font-normal">操作</th>
              <th class="px-3 py-2 font-normal">卡牌标识</th>
              <th class="px-3 py-2 font-normal">变化内容</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in history" :key="row.id" class="border-b border-muted last:border-0">
              <td class="whitespace-nowrap px-3 py-2 text-xs text-muted">
                {{ formatImportTime(row.createdAt, '时间未知') }}
              </td>
              <td class="px-3 py-2">
                <UBadge
                  :label="identityHistoryActionLabel(row.action)"
                  color="neutral"
                  variant="soft"
                  size="xs"
                />
              </td>
              <td class="break-all px-3 py-2 text-xs">
                <template v-if="row.previousCardId">
                  {{ row.previousCardId }} → {{ row.cardId }}
                </template>
                <template v-else>
                  {{ row.cardId }}
                </template>
              </td>
              <td class="px-3 py-2 text-xs">
                {{ identityHistorySummary(row) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="detailOpen"
      title="身份变化详情"
      :description="detailEvent ? driftLabel(detailEvent.type) : ''"
      :ui="{ content: 'max-w-2xl' }"
    >
      <template #body>
        <div v-if="detailEvent" class="space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="driftLabel(detailEvent.type)"
              color="warning"
              variant="soft"
              size="xs"
            />
            <span class="break-all text-sm">{{ detailEvent.message }}</span>
          </div>
          <div class="space-y-1 text-sm">
            <div class="text-xs text-muted">卡牌标识</div>
            <div class="break-all">{{ detailEvent.cardId ?? '—' }}</div>
          </div>
          <div v-if="detailEvent.sourceKeys.length > 0" class="space-y-1 text-sm">
            <div class="text-xs text-muted">涉及来源卡</div>
            <div class="flex flex-col gap-0.5">
              <span
                v-for="key in detailEvent.sourceKeys"
                :key="`${detailEvent.id}:${key.setId}:${key.cardId}`"
                class="break-all"
              >
                {{ formatSourceKey(key) }}
              </span>
            </div>
          </div>
          <div v-if="detailItems.length > 0" class="space-y-2">
            <div class="text-sm font-medium">变化内容</div>
            <div
              v-for="item in detailItems"
              :key="item.label"
              class="rounded-lg border border-default p-3 text-sm"
            >
              <div class="text-xs text-muted">{{ item.label }}</div>
              <div class="mt-1 break-words">{{ item.detail }}</div>
            </div>
          </div>
          <UAlert
            v-if="!isDriftEventConfirmable(detailEvent)"
            color="warning"
            variant="soft"
            description="该变化需要先修正来源资料或人工身份决定，暂不能直接确认。"
          />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="关闭" color="neutral" variant="ghost" @click="detailOpen = false" />
          <UButton
            v-if="detailEvent && isDriftEventConfirmable(detailEvent)"
            label="确认该变化"
            :loading="confirming && confirmingEventId === detailEvent.id"
            :disabled="confirming"
            @click="confirmSelected([detailEvent.id])"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import type {
  PokemonProjectionDriftConfirmation,
  PokemonProjectionDriftEvent,
  PokemonProjectionIdentityHistoryEntry,
  PokemonSourceKey,
} from '@tcg-cards/model/pokemon/projection';
import { orpc } from '~/lib/orpc';
import { formatImportTime } from '~/utils/cardcorpus-import';
import {
  areAllConfirmableEventsSelected,
  boundedDriftEvents,
  confirmableDriftEvents,
  driftConfirmationSummary,
  driftEventDetailItems,
  identityHistoryActionLabel,
  identityHistorySummary,
  isDriftEventConfirmable,
  selectedConfirmableEventIds,
  toggleAllConfirmableEvents,
  toggleDriftEventSelection,
} from '~/utils/pokemon-drift-events';
import { formatPokemonSourceKey } from '~/utils/pokemon-identity-decision';
import { pokemonProjectionDriftLabel as driftLabel } from '~/utils/pokemon-projection';

definePageMeta({ layout: 'admin', title: '身份变化确认' });

const events = ref<PokemonProjectionDriftEvent[]>([]);
const history = ref<PokemonProjectionIdentityHistoryEntry[]>([]);
const selectedIds = ref<string[]>([]);
const loading = ref(false);
const historyLoading = ref(false);
const confirming = ref(false);
const confirmingEventId = ref<string | null>(null);
const error = ref('');
const historyError = ref('');
const success = ref('');
const detailOpen = ref(false);
const detailEvent = ref<PokemonProjectionDriftEvent | null>(null);

const displayedEvents = computed(() => boundedDriftEvents(events.value));
const selectedCount = computed(() => (
  selectedConfirmableEventIds(displayedEvents.value, selectedIds.value).length
));
const confirmableDisplayedCount = computed(() => confirmableDriftEvents(displayedEvents.value).length);
const allDisplayedSelected = computed(() => (
  areAllConfirmableEventsSelected(displayedEvents.value, selectedIds.value)
));
const detailItems = computed(() => (
  detailEvent.value ? driftEventDetailItems(detailEvent.value) : []
));

/** Formats one source card key for maintainer-facing copy. */
function formatSourceKey(key: PokemonSourceKey): string {
  return formatPokemonSourceKey(key);
}

/** Loads pending drift events and drops stale selections. */
async function loadEvents(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    events.value = await orpc.pokemon.listDriftEvents() as PokemonProjectionDriftEvent[];
    selectedIds.value = selectedConfirmableEventIds(events.value, selectedIds.value);
  } catch {
    error.value = '无法读取待确认的身份变化，请检查本地数据库连接后重试。';
  } finally {
    loading.value = false;
  }
}

/** Loads recent card identity history entries. */
async function loadHistory(): Promise<void> {
  historyLoading.value = true;
  historyError.value = '';
  try {
    history.value = await orpc.pokemon.listIdentityHistory({ limit: 100 }) as PokemonProjectionIdentityHistoryEntry[];
  } catch {
    historyError.value = '无法读取身份变更历史，请检查本地数据库连接后重试。';
  } finally {
    historyLoading.value = false;
  }
}

/** Refreshes both pending events and identity history. */
async function refresh(): Promise<void> {
  success.value = '';
  await Promise.all([loadEvents(), loadHistory()]);
}

/** Toggles one event row in the pending selection. */
function onToggleSelection(event: PokemonProjectionDriftEvent): void {
  selectedIds.value = toggleDriftEventSelection(selectedIds.value, event);
}

/** Selects or clears every confirmable event currently displayed. */
function toggleSelectAll(): void {
  selectedIds.value = toggleAllConfirmableEvents(displayedEvents.value, selectedIds.value);
}

/** Opens the detail modal for one drift event. */
function openDetail(event: PokemonProjectionDriftEvent): void {
  detailEvent.value = event;
  detailOpen.value = true;
}

/** Confirms only the selected events, updates synced lists and reports the result. */
async function confirmSelected(ids: string[]): Promise<void> {
  const targetIds = selectedConfirmableEventIds(events.value, ids);
  if (targetIds.length === 0) {
    error.value = '请选择可确认的身份变化。';
    return;
  }
  confirming.value = true;
  confirmingEventId.value = targetIds.length === 1 ? targetIds[0]! : null;
  error.value = '';
  success.value = '';
  try {
    const result = await orpc.pokemon.confirmDriftEvents({ eventIds: targetIds }) as PokemonProjectionDriftConfirmation;
    success.value = driftConfirmationSummary(result);
    detailOpen.value = false;
    await Promise.all([loadEvents(), loadHistory()]);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : '所选身份变化未能确认，请刷新后重试。';
  } finally {
    confirming.value = false;
    confirmingEventId.value = null;
  }
}

onMounted(async () => {
  await Promise.all([loadEvents(), loadHistory()]);
});
</script>
