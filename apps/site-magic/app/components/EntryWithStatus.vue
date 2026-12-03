<template>
  <div
    class="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-gray-900 scheme-light dark:text-gray-100 dark:scheme-dark"
    :style="statusStyle"
  >
    <UTooltip v-if="status" :text="statusLabel">
      <StatusIcon :status="status" :score="score" :label="statusLabel" />
    </UTooltip>
    <div class="flex min-w-0 flex-1 items-center gap-2">
      <slot />
    </div>
    <NuxtLink
      v-if="date && dateLink"
      :to="dateLink"
      class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-400"
    >{{ date }}</NuxtLink>
    <span v-else-if="date" class="shrink-0 font-mono text-xs text-gray-500 dark:text-gray-400">{{ date }}</span>
    <slot name="actions" />
  </div>
</template>

<script setup lang="ts">
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';

const props = defineProps<{
  status?:   string | null;
  score?:    number | null;
  date?:     string | null;
  dateLink?: string;
}>();
const { t, te } = useI18n();

const statusLabel = computed(() => {
  if (props.status === 'score' && props.score != null) {
    return t('magic.legality.score', { n: props.score });
  }
  if (props.status === 'format_birth' || props.status === 'format_death') {
    return t(`magic.announcement.types.${props.status}`);
  }
  const key = `magic.changeStatus.${props.status}`;
  return te(key) ? t(key) : t('magic.changeStatus.unknown');
});

const statusStyle = computed(() => props.status
  ? { backgroundColor: statusColors(props.status, props.score).tint }
  : undefined);
</script>
