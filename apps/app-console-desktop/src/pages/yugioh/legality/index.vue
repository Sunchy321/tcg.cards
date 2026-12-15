<template>
  <LegalityEditor game="yugioh" title="游戏王" :search="search" :resolve="resolve" />
</template>

<script setup lang="ts">
import LegalityEditor from '~/components/legality/Editor.vue';
import { orpc } from '~/lib/orpc';

definePageMeta({ layout: 'admin', title: '游戏王可用性' });

/** Searches local Yu-Gi-Oh! cards for the editor. */
function search(query: string) {
  return orpc.yugioh.announcement.searchCards({ q: query });
}

/** Resolves selected Yu-Gi-Oh! card names. */
function resolve(ids: string[]) {
  return orpc.yugioh.announcement.resolveCardNames({ cardIds: ids });
}
</script>
