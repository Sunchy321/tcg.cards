<template>
  <span
    class="status-icon inline-flex size-5 shrink-0 items-center justify-center scheme-light dark:scheme-dark"
    :data-appearance="appearance"
    :style="iconStyle"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : true"
  >
    <svg v-if="numberText" viewBox="0 0 24 24" class="size-full">
      <circle cx="12" cy="12" r="10.25" fill="var(--status-icon-fill, var(--status-tint, none))" stroke="currentColor" stroke-width="2" />
      <path v-if="isYugiohScore" d="M4.16 18.6H19.84A10.25 10.25 0 0 1 4.16 18.6Z" fill="currentColor" />
      <g :transform="numberDigits.transform" fill="none" :stroke-width="statusDigitStroke" stroke-linecap="round" stroke-linejoin="round">
        <path v-for="digit in numberDigits.digits" :key="digit.x" :d="digit.path" :transform="`translate(${digit.x} 0)`" stroke="currentColor" />
      </g>
    </svg>
    <UIcon v-else :name="icon" mode="svg" class="size-full" />
  </span>
</template>

<script setup lang="ts">
import { type ScoreScale, statusColors, statusSolidInk, statusTones } from '../utils/status-colors';
import { statusDigitLayout, statusDigitStroke, statusCopyLimit } from '../utils/status-digits';

// Select one appearance for every status icon in the application.
const appearance: 'outline' | 'solid' | 'tinted' = 'outline';

const props = defineProps<{
  status:      string;
  game?:       string;
  scoreScale?: ScoreScale;
  score?:      number | null;
  label?:      string;
}>();

const icon = computed(() => {
  const name = Object.hasOwn(statusTones, props.status) ? props.status.replaceAll('_', '-') : 'unknown';
  return `i:status-${name}`;
});

const copyLimit = computed(() => statusCopyLimit(props.game, props.status));
const isYugiohScore = computed(() => props.game === 'yugioh' && props.status === 'score');

const numberText = computed(() => {
  if (copyLimit.value !== undefined) {
    return String(copyLimit.value);
  }
  if (props.status !== 'score' || props.score == null) {
    return '';
  }
  if (isYugiohScore.value && Number.isSafeInteger(props.score * 2)) {
    return String(props.score);
  }
  if (!Number.isSafeInteger(props.score)) {
    return '';
  }
  return props.score.toLocaleString('en-US', { useGrouping: false });
});
const numberDigits = computed(() => statusDigitLayout(numberText.value, isYugiohScore.value));

const iconStyle = computed(() => {
  const { ink, tint } = statusColors(props.status, props.score, copyLimit.value, props.scoreScale);
  return {
    'color':              ink,
    '--status-tint':      tint,
    '--status-solid-ink': statusSolidInk,
  };
});
</script>

<style scoped>
.status-icon[data-appearance='outline'] {
  --status-icon-fill: none;
}

.status-icon[data-appearance='solid'] {
  --status-icon-fill: currentColor;
}

.status-icon[data-appearance='solid'] :deep(circle) {
  r: 11.25px;
  stroke: none;
}

.status-icon[data-appearance='solid'] :deep(path) {
  color: var(--status-solid-ink);
}
</style>
