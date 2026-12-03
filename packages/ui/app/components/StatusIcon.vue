<template>
  <span
    class="status-icon inline-flex shrink-0 items-center justify-center scheme-light dark:scheme-dark"
    :class="numberText.length > 2 ? 'size-[1.18rem]' : 'size-4'"
    :data-appearance="appearance"
    :style="iconStyle"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :aria-hidden="label ? undefined : true"
  >
    <svg v-if="numberText" viewBox="0 0 24 24" class="size-full">
      <circle cx="12" cy="12" r="10.25" fill="var(--status-icon-fill, var(--status-tint, none))" stroke="currentColor" stroke-width="2" />
      <g :transform="numberDigits.transform" fill="none" :stroke-width="statusDigitStroke" stroke-linecap="round" stroke-linejoin="round">
        <path v-for="digit in numberDigits.digits" :key="digit.x" :d="digit.path" :transform="`translate(${digit.x} 0)`" stroke="currentColor" />
      </g>
    </svg>
    <UIcon v-else :name="icon" mode="svg" class="size-full" />
  </span>
</template>

<script setup lang="ts">
import { statusColors, statusSolidInk, statusTones } from '../utils/status-colors';
import { statusDigitLayout, statusDigitStroke, yugiohCopyLimits } from '../utils/status-digits';

// Select one appearance for every status icon in the application.
const appearance: 'outline' | 'solid' | 'tinted' = 'outline';

const props = defineProps<{
  status: string;
  game?:  string;
  score?: number | null;
  label?: string;
}>();

const icon = computed(() => {
  const name = Object.hasOwn(statusTones, props.status) ? props.status.replaceAll('_', '-') : 'unknown';
  return `i:status-${name}`;
});

const copyLimit = computed(() => props.game === 'yugioh' ? yugiohCopyLimits.get(props.status) : undefined);

const numberText = computed(() => {
  if (copyLimit.value !== undefined) {
    return String(copyLimit.value);
  }
  if (props.status !== 'score' || props.score == null || !Number.isSafeInteger(props.score)) {
    return '';
  }
  return props.score.toLocaleString('en-US', { useGrouping: false });
});
const numberDigits = computed(() => statusDigitLayout(numberText.value));

const iconStyle = computed(() => {
  const { ink, tint } = statusColors(props.status, props.score, copyLimit.value);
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
