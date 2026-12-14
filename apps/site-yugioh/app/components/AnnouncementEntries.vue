<template>
  <ul class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
    <li v-for="item in entries" :key="item.cardId + item.effectiveDate" class="min-w-0">
      <StatusEntry
        game="yugioh"
        class="h-full"
        :style="!announcement && item.previous ? transitionStyle(item.previous) : undefined"
        :status="item.current.icon"
        :score="item.current.score"
        :score-scale="item.current.scale"
        :status-label="item.current.label"
        :date="item.effectiveDate"
        :announcement="announcement"
      >
        <div class="min-w-0 flex-1">
          <CardAvatar
            :card-id="item.cardId"
            :name="item.name"
            class="leading-6 font-medium wrap-anywhere hover:underline"
          />
          <div v-if="announcement" class="flex items-center gap-1 text-xs">
            <template v-if="item.previous">
              {{ item.previous.label }}
              <UIcon name="lucide:arrow-right" />
            </template>
            {{ item.current.label }}
          </div>
        </div>
        <UTooltip
          v-if="!announcement && item.previous"
          :text="'原为' + item.previous.label"
        >
          <span class="inline-flex shrink-0 items-center text-xs text-muted dark:text-gray-300">
            <span aria-hidden="true" class="mr-1">（原</span>
            <StatusIcon
              game="yugioh"
              :status="item.previous.icon"
              :score="item.previous.score"
              :score-scale="item.previous.scale"
              :label="'原为' + item.previous.label"
            />
            <span aria-hidden="true">）</span>
          </span>
        </UTooltip>
      </StatusEntry>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { displayRestriction } from '~/utils/banlist';
import type { RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import { statusCopyLimit } from '@tcg-cards/ui/app/utils/status-digits';

/** Authored list entries have no previous restriction until replay. */
type Entry = Omit<RestrictionChange, 'previous'> & {
  previous?: RestrictionChange['previous'];
  name: string;
};

const props = defineProps<{
  format?:       string;
  items:         Entry[];
  announcement?: boolean;
}>();

const entries = computed(() => props.items.map(item => ({
  ...item,
  current:  displayRestriction(props.format, item.status, item.score),
  previous: item.previous ? displayRestriction(props.format, item.previous, item.previousScore, true) : undefined,
})));

/** Fade the previous tint over the current background supplied by StatusEntry. */
function transitionStyle(previous: ReturnType<typeof displayRestriction>) {
  const { icon, score, scale } = previous;
  const { tint } = statusColors(icon, score, statusCopyLimit('yugioh', icon), scale);
  return { backgroundImage: `linear-gradient(to right, transparent 60%, ${tint})` };
}
</script>
