<template>
  <UTooltip :text="tooltip" :ui="{ content: 'h-auto max-w-xs py-1', text: 'whitespace-normal' }">
    <component
      :is="to ? NuxtLink : 'span'"
      :to="to"
      :target="target"
      :rel="target === '_blank' ? 'noopener' : undefined"
      :aria-label="to ? label ?? t('hearthstone.announcement.$self') : undefined"
      :tabindex="!to && tooltip ? 0 : undefined"
      class="inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-primary"
    >
      <UBadge
        size="sm"
        :style="badgeStyle"
        class="scheme-light whitespace-nowrap tabular-nums hover:ring-1 hover:ring-current dark:scheme-dark"
      >
        <HearthstoneSetIcon v-if="badge?.setId" :set-id="badge.setId" tinted />
        <template v-if="badge?.patchLabel">{{ badge.patchLabel }}</template>
        <UIcon v-else-if="!badge?.setId && !visibleDate" :name="to ? 'lucide:link' : 'lucide:calendar'" class="size-3.5" aria-hidden="true" />
        <template v-if="visibleDate">
          <span v-if="badge.patchLabel || badge.setId" aria-hidden="true">·</span>
          <time :datetime="visibleDate">{{ visibleDate }}</time>
        </template>
      </UBadge>
    </component>
  </UTooltip>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components';

import { resolveTimeline, type Timeline } from '@tcg-cards/model/hearthstone/schema/timeline';

const props = withDefaults(defineProps<{
  date:     string | null;
  variant?: 'short' | 'long';
  to?:      string;
  target?:  '_self' | '_blank';
  label?:   string | null;
}>(), {
  variant: 'short',
  to:      undefined,
  target:  undefined,
  label:   undefined,
});

const { t, locale } = useI18n();
const { data: timeline } = useAsyncData('hearthstone-date-timeline', () => $fetch<Timeline>('/api/hearthstone/timeline'), {
  default:       () => null,
  dedupe:        'defer',
  getCachedData: (key, app, { cause }) => cause === 'initial' ? app.payload.data[key] ?? app.static.data[key] : undefined,
});

const badge = computed(() => resolveTimeline(timeline.value, props.date));
const visibleDate = computed(() => props.variant === 'long' ? props.date : null);
const tooltip = computed(() => {
  const language = locale.value === 'zhs' ? 'zhs' : 'en';
  const yearName = badge.value.year?.names[language];
  const seriesName = badge.value.seriesNames?.[language] ?? badge.value.seriesNames?.en;
  return [...new Set([props.date, yearName, seriesName, props.label].filter(Boolean))].join(' · ');
});
const badgeStyle = computed(() => {
  const [lightBackground, lightForeground] = badge.value.year?.light ?? ['#E8E6E2', '#484643'];
  const [darkBackground, darkForeground] = badge.value.year?.dark ?? ['#343230', '#E1DBD4'];

  return {
    backgroundColor: `light-dark(${lightBackground}, ${darkBackground})`,
    color:           `light-dark(${lightForeground}, ${darkForeground})`,
  };
});
</script>
