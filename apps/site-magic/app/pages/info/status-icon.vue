<template>
  <StatusIconGuide
    :statuses="statuses"
    :legality="legality.options"
    :card-updates="changeStatusByType.card_update.statuses"
    :facets="facets"
  />
</template>

<script setup lang="ts">
import { changeStatus, changeStatusByType, legality } from '@tcg-cards/model/magic/schema/announcement';
import { gameChangerFacets } from '~/utils/banlist';

definePageMeta({ layout: 'main' });

const statusLabel = useStatusLabel();

const statuses = [...changeStatus.options, ...legality.options, 'unknown', 'format_birth', 'format_death'];
const facets = computed(() => ({
  'game-changer': gameChangerFacets.map(facet => ({
    facet,
    label: statusLabel('game-changer', null, facet),
  })),
}));
</script>
