<template>
  <PlaceholderPage
    title="暂时无法查看卡牌"
    description="请稍后重试。"
    icon="lucide:layers"
    back-to="/search"
    back-label="返回卡牌搜索"
  />
</template>

<script setup lang="ts">
definePageMeta({ layout: 'main', title: '卡牌详情' });
</script>
