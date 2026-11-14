<template>
  <LegalityEditor game="magic" title="万智牌" :search="search" :resolve="resolve" />
</template>

<script setup lang="ts">
import LegalityEditor from '~/components/legality/Editor.vue';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '万智牌可用性' });

/** Searches local Magic cards for the editor. */
function search(query: string, format: string) {
  return orpc.magic.announcement.searchCards({ q: query, format: format || undefined });
}

/** Resolves selected Magic card names. */
function resolve(ids: string[]) {
  return orpc.magic.announcement.resolveCardNames({ cardIds: ids });
}
</script>
