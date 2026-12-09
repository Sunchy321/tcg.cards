<template>
  <div class="announcement-card-stacks relative isolate grid w-full max-w-100">
    <div class="pointer-events-none isolate grid items-center gap-2" :class="comparisonColumns" aria-hidden="true">
      <template v-for="side in sides" :key="side">
        <UIcon
          v-if="side === 'curr' && sides.length === 2"
          name="lucide:arrow-right"
          class="size-4 text-muted"
          data-comparison-arrow
        />
        <div class="relative grid min-w-0 justify-items-center" :data-side="side">
          <div class="relative grid w-full justify-items-center" :class="{ 'card-fan': cards.length > 1 }">
            <div
              v-for="(card, index) in cards"
              :key="index"
              class="grid min-w-0 place-items-center"
              :class="cards.length > 1 ? 'stack-card' : 'w-full max-w-32'"
              :style="cards.length > 1 ? placement(index, cards.length) : undefined"
            >
              <CardImage
                :class="cards.length > 1 ? 'size-full min-w-0' : 'w-full'"
                :card-id="card.id"
                :version="version"
                type="minion"
                :render-hash="imageFor(card, side)?.hash"
                :category="imageFor(card, side)?.category"
                :variant="variantOf(card, side)"
                :mechanics="announcementImageMechanics(imageFor(card, side))"
              />
            </div>
          </div>
        </div>
      </template>
    </div>

    <UModal
      :title="t('hearthstone.announcement.comparison.title')"
      :ui="{ content: cards.length > 1 ? 'sm:max-w-2xl lg:max-w-5xl' : 'sm:max-w-2xl', body: 'px-3 sm:px-6' }"
    >
      <button
        type="button"
        class="absolute inset-0 z-10 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        :aria-label="t('hearthstone.announcement.comparison.view', { name: cardName })"
        aria-haspopup="dialog"
      />

      <template #body>
        <ul class="grid divide-y divide-default" :class="{ 'lg:grid-cols-2 lg:gap-6 lg:divide-y-0': cards.length > 1 }">
          <li
            v-for="(card, index) in cards"
            :key="index"
            class="min-w-0 py-4 first:pt-0 last:pb-0"
            :class="{ 'lg:py-0': cards.length > 1 }"
          >
            <div class="mx-auto grid max-w-md items-center gap-2" :class="comparisonColumns">
              <template v-for="side in sides" :key="side">
                <UIcon
                  v-if="side === 'curr' && sides.length === 2"
                  name="lucide:arrow-right"
                  class="size-5 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <figure class="grid min-w-0 justify-items-center gap-1">
                  <CardImage
                    v-if="imageFor(card, side)"
                    class="pointer-events-none w-full max-w-50"
                    :card-id="card.id"
                    :version="version"
                    type="minion"
                    :render-hash="imageFor(card, side)?.hash"
                    :category="imageFor(card, side)?.category"
                    :variant="variantOf(card, side)"
                    :mechanics="announcementImageMechanics(imageFor(card, side))"
                  />
                  <span v-else class="text-center text-sm text-muted">{{ t('hearthstone.announcement.comparison.unavailable') }}</span>
                </figure>
              </template>
            </div>
            <div class="mt-2 flex min-w-0 flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center">
              <CardAvatar
                class="min-w-0 font-semibold wrap-anywhere hover:underline"
                :card-id="card.id"
                :version="version"
                type="minion"
                :name="card.name"
              />
              <TypeBadge
                v-if="card.type && card.status"
                :type="card.type"
                :status="card.status"
                :score="card.score"
                size="xs"
              />
            </div>
          </li>
        </ul>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { announcementImageMechanics, type AnnouncementSide, type EntityUpdate } from '~/utils/update-entity';

/** Identifies a version in a card comparison. */
type Side = 'prev' | 'curr';

/** Holds the available artwork for a card in the announcement. */
interface StackCard {
  id:      string;
  name:    string;
  type?:   string;
  status?: string | null;
  score?:  number | null;
  base:    AnnouncementSide | undefined;
  prev:    AnnouncementSide | undefined;
  curr:    AnnouncementSide | undefined;
}

const props = withDefaults(defineProps<{
  cardId:   string;
  cardName: string;
  updates:  EntityUpdate[];
  type:     string;
  status?:  string | null;
  score?:   number | null;
  version?: number;
}>(), {
  status:  null,
  score:   null,
  version: 0,
});

const { t } = useI18n();

const cards = computed(() => {
  const main = props.updates.find(update => update.parentId == null);
  const related = props.updates.filter(update => update.parentId != null);
  return [
    toStackCard({
      id:     props.cardId,
      name:   props.cardName,
      type:   props.type,
      status: props.status,
      score:  props.score,
    }, main?.images),
    ...related.map(update => toStackCard({
      id:   update.parentId ?? props.cardId,
      name: update.parentName ?? update.parentId ?? props.cardName,
      ...update.change,
    }, update.images)),
  ];
});

const hasBefore = computed(() => cards.value.some(card => card.prev != null));
const hasAfter = computed(() => cards.value.some(card => card.curr != null));
const hasVersionImages = computed(() => hasBefore.value || hasAfter.value);

const sides = computed<Side[]>(() => {
  if (hasVersionImages.value && (cards.value.length > 1 || (hasBefore.value && hasAfter.value))) {
    return ['prev', 'curr'];
  }
  return [hasBefore.value ? 'prev' : 'curr'];
});

const comparisonColumns = computed(() => sides.value.length === 2
  ? 'grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]'
  : 'grid-cols-1');

/** Collects the static and versioned images for one card. */
function toStackCard(card: Omit<StackCard, 'base' | 'prev' | 'curr'>, images: AnnouncementSide[] = []): StackCard {
  return {
    ...card,
    base: images.find(image => image.side === 'base' || image.side === 'main'),
    prev: images.find(image => image.side === 'prev'),
    curr: images.find(image => image.side === 'curr'),
  };
}

/** Repeats unchanged artwork in both stacks while leaving missing versions empty. */
function imageFor(card: StackCard, side: Side) {
  return card[side] ?? card.base;
}

/** Uses the same card frame for a missing side and its available counterpart. */
function variantOf(card: StackCard, side: Side) {
  const template = (imageFor(card, side) ?? card.prev ?? card.curr)?.template;
  return template === 'battlegrounds' ? 'battlegrounds' : 'normal';
}

/** Centers an evenly spaced fan with the main card on top. */
function placement(index: number, count: number) {
  const gaps = count - 1;
  const angleStep = Math.min(13, 39 / Math.max(1, gaps));
  const fanPosition = index === 0 ? gaps : index - 1;
  const angle = (fanPosition - gaps / 2) * angleStep;
  return {
    '--stack-angle': `${angle}deg`,
    '--stack-layer': index === 0 ? count : index,
  };
}
</script>

<style scoped>
.card-fan {
  height: clamp(9rem, 20vw, 11.5rem);
}

.stack-card {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 72%;
  height: 85%;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  z-index: var(--stack-layer);
  transform: translate(-50%, -50%) rotate(var(--stack-angle));
  transform-origin: 50% 81%;
}
</style>
