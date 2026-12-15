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
    <span v-else-if="badge" class="relative size-full" aria-hidden="true">
      <span class="badge-base absolute inset-0">
        <UIcon :name="icon" mode="svg" class="block size-full" />
      </span>
      <svg viewBox="0 0 24 24" class="pointer-events-none absolute inset-0 size-full overflow-visible">
        <circle cx="22" cy="22" r="5" fill="currentColor" />
        <path
          transform="translate(22 22) scale(.48) translate(-12 -12)"
          :d="badge.path"
          :fill="badge.solid ? 'currentColor' : 'none'"
          stroke="currentColor"
          :stroke-width="badge.width"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="text-white dark:text-[#142238]"
        />
      </svg>
    </span>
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
  facet?:      string | null;
  game?:       string;
  scoreScale?: ScoreScale;
  score?:      number | null;
  label?:      string;
}>();

const icon = computed(() => {
  const name = Object.hasOwn(statusTones, props.status) ? props.status.replaceAll('_', '-') : 'unknown';
  return `i:status-${name}`;
});

const gameChangerBadges = new Map([
  ['disruption', { path: 'M10.9 6 6.1 8Q6.3 14.3 11.1 17.8L9.8 12.5 11.1 10.9ZM13 6 17.9 8Q17.7 14.3 13.1 17.8L12 13 13.3 11.5Z', solid: true, width: 0.5 }],
  ['tutor', { path: 'M14.9 10.7a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 1 1 8.4 0M13.8 13.8l3.8 3.8', solid: false, width: 2.5 }],
  ['resource-advantage', { path: 'M5.8 9.5 12 6.2l6.2 3.3L12 12.8ZM6.2 13.8l5.8 3.1 5.8-3.1', solid: false, width: 2.5 }],
  ['permanent-fast-mana', { path: 'M13.9 5.5 7.3 13h4.1l-1.3 5.5 6.6-7.6h-4.1Z', solid: true, width: 1.25 }],
  ['combo-piece', { path: 'M9.5 11.4 8 12.9a3 3 0 0 0 4.24 4.24l1.55-1.55M10.2 8.4l1.55-1.55A3 3 0 0 1 16 11.1l-1.5 1.5M10.3 13.7l3.4-3.4', solid: false, width: 2.5 }],
]);

const badge = computed(() => props.status === 'game-changer' && props.facet
  ? gameChangerBadges.get(props.facet)
  : undefined);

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
/* Leave a transparent gap around the badge on any row background. */
.badge-base {
  mask-image: radial-gradient(ellipse 24.17% 24.17% at 91.67% 91.67%, transparent 96%, black 100%);
}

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
