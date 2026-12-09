<template>
  <div class="hs-announcement-item-cell" :class="{ 'p-1': layout !== 'history' }">
    <div
      v-if="announcementDate || announcementName"
      class="mb-1 truncate text-[11px] text-gray-500 dark:text-gray-400"
    >
      <template v-if="announcementDate">{{ announcementDate }}</template>
      <template v-if="announcementName"><span v-if="announcementDate"> · </span>{{ announcementName }}</template>
    </div>

    <template v-if="entity">
      <div v-if="layout === 'compact'" class="flex min-w-0 items-center gap-1.5">
        <UPopover
          mode="hover"
          :content="{ side: 'top', align: 'center' }"
          :arrow="false"
          :open-delay="0"
          :close-delay="100"
          :ui="{ content: 'bg-transparent shadow-none ring-0 border-0 p-0 pointer-events-none' }"
        >
          <NuxtLink
            :to="`/card/${entity.id}`"
            target="_blank"
            class="min-w-0 truncate font-medium hover:underline"
          >
            {{ entity.name ?? entity.id }}
          </NuxtLink>
          <template #content>
            <div class="flex items-center gap-2">
              <div
                v-for="(u, ui) in entity.updates"
                :key="ui"
                class="flex items-center gap-1"
              >
                <template v-for="(side, si) in u.images" :key="side.side">
                  <CardImage
                    class="update-entity-image"
                    :card-id="u.parentId ?? entity.id"
                    :version="0"
                    type="minion"
                    :render-hash="side.hash"
                    :category="side.category"
                    :variant="variantOf(side.template)"
                    :mechanics="announcementImageMechanics(side)"
                  />
                  <UIcon
                    v-if="si < u.images.length - 1"
                    name="lucide:arrow-right"
                    class="shrink-0 text-gray-400 dark:text-gray-500"
                  />
                </template>
              </div>
            </div>
          </template>
        </UPopover>
        <TypeBadge v-if="entity.status" :type="entity.type" :status="entity.status" size="xs" class="shrink-0" />
      </div>

      <div v-else class="grid grid-cols-1 justify-items-center">
        <AnnouncementCardStacks
          v-if="hasEntityImages"
          :card-id="entity.id"
          :card-name="entity.name ?? entity.id"
          :updates="entity.updates"
          :type="entity.type"
          :status="entity.status"
        />
        <div class="mt-1 flex min-w-0 max-w-full items-center gap-1.5">
          <NuxtLink
            :to="`/card/${entity.id}`"
            target="_blank"
            class="truncate text-sm font-medium hover:underline"
          >
            {{ entity.name ?? entity.id }}
          </NuxtLink>
          <TypeBadge v-if="entity.status" :type="entity.type" :status="entity.status" size="xs" class="shrink-0" />
        </div>
        <span v-if="hasEntityImages && relatedUpdates.length" class="text-xs text-muted">
          {{ t('hearthstone.announcement.comparison.related', relatedUpdates.length) }}
        </span>
      </div>
    </template>

    <template v-else-if="item">
      <div v-if="layout !== 'full'" class="flex min-w-0 items-center gap-1.5">
        <CardUpdateAvatar
          v-if="item.type === 'card_update' && item.cardId"
          :card-id="item.cardId"
          :version="version"
          :type="item.type"
          :name="layout === 'history' ? statusText : item.cardName"
          :no-link="layout === 'history'"
          :prev="sideOf('prev')"
          :curr="sideOf('curr')"
          class="min-w-0 truncate"
        >
          <template v-if="layout === 'history'" #label>
            <StatusIcon :status="item.status ?? item.type" :score="item.score" :label="statusText" class="align-middle" />
          </template>
        </CardUpdateAvatar>
        <CardAvatar
          v-else-if="item.type === 'card_change' && item.cardId"
          :card-id="item.cardId"
          :version="version"
          :type="item.type"
          :name="layout === 'history' ? statusText : item.cardName"
          :no-link="layout === 'history'"
          :render-hash="sideOf('base')?.hash"
          :variant="variantOf(sideOf('base')?.template)"
          :mechanics="announcementImageMechanics(sideOf('base'))"
          class="min-w-0 truncate"
        >
          <template v-if="layout === 'history'" #label>
            <StatusIcon :status="item.status ?? item.type" :score="item.score" :label="statusText" class="align-middle" />
          </template>
        </CardAvatar>
        <StatusIcon v-else-if="layout === 'history'" :status="item.status ?? item.type" :score="item.score" :label="statusText" />
        <span v-else class="min-w-0 truncate font-medium">{{ displayText }}</span>
        <TypeBadge v-if="layout === 'compact' && hasItemBadge" :type="item.type" :status="item.status" :score="item.score" size="xs" class="shrink-0" />
      </div>

      <div v-else class="grid grid-cols-1 justify-items-center">
        <AnnouncementCardStacks
          v-if="item.cardId && itemUpdates.length"
          :card-id="item.cardId"
          :card-name="item.cardName ?? item.cardId"
          :updates="itemUpdates"
          :version="version"
          :type="item.type"
          :status="item.status"
          :score="item.score"
        />
        <div v-else-if="hasImages" class="flex flex-wrap justify-center gap-2">
          <div v-for="side in item.images" :key="side.side" class="w-28">
            <CardImage
              :card-id="item.cardId"
              :version="version"
              type="minion"
              :render-hash="side.hash"
              :category="side.category"
              :variant="variantOf(side.template)"
              :mechanics="announcementImageMechanics(side)"
            />
            <div class="mt-0.5 text-center text-[11px] text-gray-500 dark:text-gray-400">{{ sideLabel(side.side) }}</div>
          </div>
        </div>
        <div class="mt-1 flex min-w-0 max-w-full items-center gap-1.5">
          <span class="truncate text-sm font-medium">{{ displayText }}</span>
          <TypeBadge v-if="hasItemBadge" :type="item.type" :status="item.status" :score="item.score" size="xs" class="shrink-0" />
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import AnnouncementCardStacks from '~/components/AnnouncementCardStacks.vue';
import { announcementImageMechanics, type AnnouncementSide, type EntityUpdate, type UpdateEntity } from '~/utils/update-entity';

interface CellItem {
  id:                string;
  type:              string;
  format?:           string | null;
  status?:           string | null;
  score?:            number | null;
  version?:          number | null;
  cardId?:           string | null;
  setId?:            string | null;
  ruleId?:           string | null;
  images?:           AnnouncementSide[];
  cardName?:         string | null;
  setName?:          string | null;
  relatedCardNames?: string[];
}

const props = withDefaults(defineProps<{
  entity?:           UpdateEntity | null;
  item?:             CellItem | null;
  layout:            'compact' | 'full' | 'history';
  announcementName?: string | null;
  announcementDate?: string | null;
}>(), {
  entity:           null,
  item:             null,
  announcementName: null,
  announcementDate: null,
});

const { t, te } = useI18n();

const version = computed(() => props.item?.version ?? 0);

const relatedUpdates = computed(() => props.entity?.updates.filter(update => update.parentId != null) ?? []);
const hasEntityImages = computed(() => props.entity?.updates.some(update => update.images.length > 0));
const hasImages = computed(() => (props.item?.images?.length ?? 0) > 0);
const itemUpdates = computed<EntityUpdate[]>(() => hasImages.value
  ? [{
    parentId:   null,
    parentName: null,
    images:     props.item?.images ?? [],
  }]
  : []);
const hasItemBadge = computed(() => Boolean(props.item?.status)
  || props.item?.type === 'format_birth' || props.item?.type === 'format_death');

const sideOf = (side: string) => props.item?.images?.find(s => s.side === side) ?? null;

const variantOf = (template: string | undefined) => template === 'battlegrounds' ? 'battlegrounds' : 'normal';

const sideLabel = (side: string) => {
  const key = `hearthstone.announcement.side.${side}`;
  return te(key) ? t(key) : side;
};

const formatLabel = (format: string) => {
  const key = `hearthstone.format.${format}`;
  return te(key) ? t(key) : format;
};

const ruleLabel = (ruleId: string) => {
  const season = /^bg_season:(\d+)$/.exec(ruleId);
  if (season) {
    return t('hearthstone.rule.bg-season', { n: season[1] });
  }
  return ruleId;
};

/** Describes what happened when the card history already provides the subject and scope. */
const statusText = computed(() => {
  const item = props.item;
  if (!item) {
    return '';
  }
  if (item.status === 'score' && item.score != null) {
    return t('hearthstone.legalityDisplay.score', { n: item.score });
  }
  const key = `hearthstone.changeStatus.${item.status}`;
  return te(key) ? t(key) : t(`hearthstone.changeType.${item.type}`);
});

const displayText = computed(() => {
  const it = props.item;
  if (!it) return '';
  if (it.setId) return it.setName ?? it.setId;
  if (it.ruleId) return ruleLabel(it.ruleId);
  if (it.type === 'format_birth' || it.type === 'format_death') {
    return it.format ? formatLabel(it.format) : it.format ?? '';
  }
  const related = it.relatedCardNames?.length ? it.relatedCardNames.join(', ') : undefined;
  const typeKey = `hearthstone.changeType.${it.type}`;
  return it.cardName ?? it.cardId ?? related ?? (te(typeKey) ? t(typeKey) : '');
});
</script>

<style>
.update-entity-image {
  width: 150px;
}
</style>
