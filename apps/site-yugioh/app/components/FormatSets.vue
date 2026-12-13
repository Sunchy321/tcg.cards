<template>
  <UCard v-if="sets.length">
    <h2 class="mb-4 text-lg font-semibold">可用系列</h2>
    <div class="flex flex-wrap gap-3">
      <NuxtLink v-for="pack in sets" :key="pack.id" :to="'/packs/' + pack.id" class="text-primary hover:underline">
        {{ pack.name }}
      </NuxtLink>
    </div>
  </UCard>
</template>

<script setup lang="ts">
/** Only formats with a verified pool supply the included packs. */
defineProps<{ sets: { id: string; name: string }[] }>();
</script>
