<template>
  <StatusIconGuide :statuses="statuses" :legality="legality.options" :card-updates="changeStatusByType.card_update.statuses" />
</template>

<script setup lang="ts">
import { changeStatus, changeStatusByType, legality } from '@tcg-cards/model/hearthstone/schema/announcement';

definePageMeta({ layout: 'main' });

const statuses = [...changeStatus.options, ...legality.options, 'unknown', 'format_birth', 'format_death'];
</script>
