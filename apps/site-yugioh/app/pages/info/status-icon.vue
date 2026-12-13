<template>
  <StatusIconGuide game="yugioh" :statuses="statuses" :legality="legality" :card-updates="[]" />
</template>

<script setup lang="ts">
import { restrictionIcons } from '~/utils/banlist';

definePageMeta({ layout: 'main' });

const legality = Object.values(restrictionIcons);
const statuses = [...legality, 'unknown', 'format_birth', 'format_death'];
</script>
