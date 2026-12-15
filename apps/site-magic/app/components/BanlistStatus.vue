<template>
  <UTooltip :text="tooltip" :prevent="tooltip === ''">
    <span
      class="inline-flex items-center gap-1 w-32 scheme-light dark:scheme-dark"
      :class="align === 'right' ? 'flex-row-reverse justify-start' : undefined"
      :style="{ color: statusColors(iconStatus, scoreValue).ink }"
    >
      <StatusIcon :status="iconStatus" :score="scoreValue" />
      <span>{{ shortLabel }}</span>
      <span v-if="tooltip" class="text-xs opacity-60">…</span>
    </span>
  </UTooltip>
</template>

<script setup lang="ts">
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';

const props = defineProps<{
  status: string;
  align?: 'left' | 'right';
}>();

const { t, te } = useI18n();

// Long statuses that are shortened to "banned" in display; full text shown in tooltip
const SHORT_LABEL: Record<string, string> = {
  'banned-in-bo1':       'banned',
  'banned-as-commander': 'banned',
  'banned-as-companion': 'banned',
};

const isScore = computed(() => /^score-\d+$/.test(props.status));
const scoreValue = computed(() => isScore.value ? parseInt(props.status.slice(6)) : null);
const iconStatus = computed(() => isScore.value ? 'score' : props.status);

const fullLabel = computed(() => {
  if (isScore.value) {
    return te('magic.legality.score') ? t('magic.legality.score', { n: scoreValue.value }) : `Score ${scoreValue.value}`;
  }

  if (props.status === 'score') {
    return t('magic.changeStatus.score');
  }
  const key = `magic.legality.${props.status}`;
  return te(key) ? t(key) : t('magic.changeStatus.unknown');
});

const shortLabel = computed(() => {
  if (isScore.value) {
    return te('magic.legality.score') ? t('magic.legality.score', { n: scoreValue.value }) : `Score ${scoreValue.value}`;
  }

  if (props.status in SHORT_LABEL) {
    return te('magic.legality.banned') ? t('magic.legality.banned') : 'banned';
  }

  return fullLabel.value;
});

const tooltip = computed(() => shortLabel.value !== fullLabel.value ? fullLabel.value : '');
</script>
