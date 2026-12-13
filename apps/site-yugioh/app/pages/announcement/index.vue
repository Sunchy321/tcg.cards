<template>
  <div class="mx-auto max-w-275 px-4 pt-6 pb-10 sm:pt-8">
    <UCard :ui="{ root: 'overflow-visible rounded-2xl', body: 'p-0 sm:p-0' }">
      <AnnouncementList :rows="rows ?? []" :source-options="sourceOptions">
        <template #header>
          <h1 class="text-2xl font-semibold tracking-tight">游戏王公告</h1>
        </template>
      </AnnouncementList>
    </UCard>
  </div>
</template>

<script setup lang="ts">
import { sourceOptions as publishers } from '@tcg-cards/model/yugioh/schema/format';

definePageMeta({ layout: 'main', title: '游戏王公告' });

const { data: rows, error } = await useFetch('/api/yugioh/announcements');
if (error.value) {
  throw createError(error.value);
}

const sourceOptions = computed(() => {
  const available = new Set(rows.value?.map(row => row.source));
  return [
    { label: '全部来源', value: 'all' },
    ...publishers.filter(option => available.has(option.value)),
  ];
});
</script>
