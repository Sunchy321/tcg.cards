<template>
  <UPopover
    v-model:open="open"
    mode="hover"
    :content="{ side: 'top', align: 'center' }"
    :arrow="false"
    :open-delay="80"
    :close-delay="120"
    :ui="{ content: 'max-w-md p-3' }"
  >
    <button
      type="button"
      class="inline-flex shrink-0 cursor-help items-center text-muted transition hover:text-default"
      :aria-label="label"
    >
      <UIcon name="lucide:scroll-text" class="size-4" />
    </button>
    <template #content>
      <div class="max-h-96 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed">
        {{ text }}
      </div>
    </template>
  </UPopover>
</template>

<script setup lang="ts">
defineProps<{
  text:  string;
  label: string;
}>();

const open = ref(false);
</script>
