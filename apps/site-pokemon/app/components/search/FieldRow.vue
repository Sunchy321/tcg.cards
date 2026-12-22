<template>
  <div class="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
    <div class="shrink-0 text-xs text-gray-500 dark:text-white/50 sm:w-28 sm:pt-2">
      <UIcon v-if="icon" :name="icon" class="mr-1 inline-block text-sm" />
      {{ label }}
    </div>

    <div class="min-w-0 flex-1">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  label: string;
  icon?: string;
}>();
</script>
