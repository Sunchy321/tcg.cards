<template>
  <UBadge :size="(size as any)" :class="cls" :style="statusStyle">
    {{ typeLabel }}
    <StatusIcon v-if="type === 'format_birth' || type === 'format_death'" :status="type" class="ml-1" />
    <UTooltip v-else-if="status" :text="statusLabel">
      <StatusIcon :status="status" :score="score" :label="statusLabel" class="ml-1" />
    </UTooltip>
  </UBadge>
</template>

<script setup lang="ts">
import { statusColors } from '@tcg-cards/ui/app/utils/status-colors';

import { changeTypeClass, changeTypeLabel } from '~/utils/announcement';

const props = defineProps<{ type: string, status?: string | null, score?: number | null, size?: string }>();

const { t, te } = useI18n();

const statusStyle = computed(() => {
  if (props.type !== 'card_update' || !props.status) {
    return undefined;
  }
  const { ink, tint } = statusColors(props.status, props.score);
  return { color: ink, backgroundColor: tint };
});

const cls = computed(() => statusStyle.value ? 'scheme-light dark:scheme-dark' : changeTypeClass(props.type));

const typeLabel = computed(() => {
  const key = `hearthstone.changeType.${props.type}`;
  return te(key) ? t(key) : changeTypeLabel(props.type);
});

const statusLabel = computed(() => {
  if (props.status === 'score' && props.score != null) {
    return t('hearthstone.legalityDisplay.score', { n: props.score });
  }
  const key = `hearthstone.changeStatus.${props.status}`;
  const legalityKey = `hearthstone.legality.${props.status}`;
  return te(key) ? t(key) : te(legalityKey) ? t(legalityKey) : t('hearthstone.legality.unknown');
});
</script>
