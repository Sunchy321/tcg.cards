<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-xl font-semibold">卡牌搜索</h1>
        <UButton
          to="/search/advanced"
          icon="lucide:sliders-horizontal"
          color="neutral"
          variant="outline"
          label="高级搜索"
        />
      </div>
    </template>

    <UEmpty
      :icon="hasQuery ? 'lucide:search-x' : 'lucide:search'"
      :title="hasQuery ? '暂时无法搜索卡牌' : '输入关键词搜索卡牌'"
      :description="hasQuery ? '请稍后重试。你也可以先浏览卡包。' : '可以按卡名、编号或效果文本搜索。'"
      :actions="hasQuery ? [{ to: '/packs', label: '浏览卡包', color: 'neutral', variant: 'outline' }] : []"
    />
  </UCard>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'main', title: '卡牌搜索', titleType: 'input' });

const route = useRoute();
const hasQuery = computed(() => typeof route.query.q === 'string' && route.query.q.trim() !== '');
</script>
