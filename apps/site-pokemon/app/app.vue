<template>
  <UApp>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>

<script setup lang="ts">
if (import.meta.dev) {
  await import('~/assets/sigilora/preview.css');
}
</script>
