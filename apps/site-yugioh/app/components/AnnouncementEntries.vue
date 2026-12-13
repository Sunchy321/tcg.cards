<template>
  <ul class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
    <li v-for="item in items" :key="item.cardId + item.effectiveDate" class="min-w-0">
      <StatusEntry
        game="yugioh"
        class="h-full"
        :style="!announcement && item.previous ? transitionStyle(item.previous, item.previousScore) : undefined"
        :status="restrictionIcons[item.status]"
        :score="item.score"
        :status-label="valueLabel(item.status, item.score)"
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
              {{ valueLabel(item.previous, item.previousScore, true) }}
              <UIcon name="lucide:arrow-right" />
            </template>
            {{ valueLabel(item.status, item.score) }}
          </div>
        </div>
        <UTooltip
          v-if="!announcement && item.previous"
          :text="'原为' + valueLabel(item.previous, item.previousScore, true)"
        >
          <span class="inline-flex shrink-0 items-center text-xs text-muted dark:text-gray-300">
            <span aria-hidden="true" class="mr-1">（原</span>
            <StatusIcon
              game="yugioh"
              :status="restrictionIcons[item.previous]"
              :score="item.previousScore"
              :label="'原为' + valueLabel(item.previous, item.previousScore, true)"
            />
            <span aria-hidden="true">）</span>
          </span>
        </UTooltip>
      </StatusEntry>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { restrictionIcons, valueLabel } from '~/utils/banlist';
import type { RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import { statusCopyLimit } from '@tcg-cards/ui/app/utils/status-digits';

/** Authored list entries have no previous restriction until replay. */
type Entry = Omit<RestrictionChange, 'previous'> & {
  previous?: RestrictionChange['previous'];
  name: string;
};

defineProps<{
  items:         Entry[];
  announcement?: boolean;
}>();

/** Fade the previous tint over the current background supplied by StatusEntry. */
function transitionStyle(previous: RestrictionChange['previous'], score?: number) {
  const status = restrictionIcons[previous];
  const { tint } = statusColors(status, score, statusCopyLimit('yugioh', status));
  return { backgroundImage: `linear-gradient(to right, transparent 60%, ${tint})` };
}
</script>
