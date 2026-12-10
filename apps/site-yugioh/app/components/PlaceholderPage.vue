<template>
  <UCard>
    <UEmpty
      :icon="icon"
      :title="title"
      :description="description"
      :actions="[{ to: backTo, label: backLabel, icon: 'lucide:arrow-left', color: 'neutral', variant: 'outline' }]"
    />
  </UCard>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  title: string;
  description?: string;
  icon: string;
  backTo?: string;
  backLabel?: string;
}>(), {
  description: '',
  backTo: '/',
  backLabel: '返回游戏王首页',
});
</script>
