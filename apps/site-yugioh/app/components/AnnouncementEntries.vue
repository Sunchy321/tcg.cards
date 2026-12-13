<template>
  <ul class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
    <li
      v-for="item in items"
      :key="item.cardId + item.effectiveDate"
      class="flex min-w-0 items-center gap-2 rounded-xl px-3 py-3 text-sm text-gray-900 ring-1 ring-gray-200/50 ring-inset scheme-light dark:text-gray-100 dark:ring-gray-800/60 dark:scheme-dark"
      :style="item.status === 'score' ? undefined : { backgroundColor: colors(item.status).tint }"
    >
      <StatusIcon v-if="item.status !== 'score'" game="yugioh" :status="statuses[item.status]" :label="restrictionLabels[item.status]" />
      <div class="min-w-0 flex-1">
        <NuxtLink :to="'/cards/' + item.cardId" class="leading-6 font-medium wrap-anywhere hover:underline">
          {{ item.name }}
        </NuxtLink>
        <div class="flex items-center gap-1 text-xs">
          <template v-if="item.previous">
            {{ valueLabel(item.previous, item.previousScore, true) }}
            <UIcon name="lucide:arrow-right" />
          </template>
          {{ valueLabel(item.status, item.score) }}
        </div>
      </div>
      <time :datetime="item.effectiveDate" class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-400">
        {{ item.effectiveDate }}
      </time>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { valueLabel } from '~/utils/banlist';
import { restrictionLabels, type RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';
import { yugiohCopyLimits } from '@tcg-cards/ui/app/utils/status-digits';

/** Authored list entries have no previous restriction until replay. */
type Entry = Omit<RestrictionChange, 'previous'> & {
  previous?: RestrictionChange['previous'];
  name: string;
};

defineProps<{ items: Entry[] }>();

// Shared status icons use the same identifiers as the other games.
const statuses = {
  banned: 'banned',
  limited: 'restricted',
  semi_limited: 'semi-restricted',
  legal: 'legal',
};

/** Matches the row tint to the number of copies permitted in a deck. */
function colors(status: keyof typeof statuses) {
  const key = statuses[status];
  return statusColors(key, null, yugiohCopyLimits.get(key));
}
</script>
