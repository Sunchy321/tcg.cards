<template>
  <div
    class="flex min-w-0 items-center gap-2 text-gray-900 scheme-light dark:text-gray-100 dark:scheme-dark"
    :class="announcement ? 'rounded-xl px-3 py-3 text-sm ring-1 ring-gray-200/50 ring-inset dark:ring-gray-800/60' : 'rounded-lg px-2 py-1'"
    :style="statusStyle"
  >
    <UTooltip v-if="status" :text="statusLabel">
      <StatusIcon :game="game" :status="status" :facet="facet" :score="score" :score-scale="scoreScale" :label="statusLabel" />
    </UTooltip>
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <slot />
    </div>
    <NuxtLink
      v-if="date && dateLink"
      :to="dateLink"
      class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-300"
    >{{ date }}</NuxtLink>
    <time v-else-if="date" :datetime="date" class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-300">{{ date }}</time>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
import { type ScoreScale, statusColors } from '../utils/status-colors';
import { statusCopyLimit } from '../utils/status-digits';

const props = defineProps<{
  announcement?: boolean;
  game?:         string;
  facet?:        string | null;
  statusLabel:   string;
  status?:       string | null;
  scoreScale?:   ScoreScale;
  score?:        number | null;
  date?:         string | null;
  dateLink?:     string;
}>();

const statusStyle = computed(() => {
  if (!props.status) {
    return undefined;
  }

  const limit = statusCopyLimit(props.game, props.status);
  return { backgroundColor: statusColors(props.status, props.score, limit, props.scoreScale).tint };
});
</script>
