<template>
  <LegalityEditor game="hearthstone" title="炉石传说" :search="search" :resolve="resolve" />
</template>

<script setup lang="ts">
import LegalityEditor from '~/components/legality/Editor.vue';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '炉石传说可用性' });

/** Searches local Hearthstone cards for the editor. */
function search(query: string, format: string) {
  return orpc.hearthstone.announcement.searchCards({ q: query, format: format || undefined });
}

/** Resolves selected Hearthstone card names. */
function resolve(ids: string[]) {
  return orpc.hearthstone.announcement.resolveCardNames({ cardIds: ids });
}
</script>
