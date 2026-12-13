<template>
  <nav aria-label="游戏王" class="mt-8 grid grid-cols-3 gap-4">
    <NuxtLink to="/search/advanced" class="entry-link">
      <UIcon name="lucide:sliders-horizontal" class="text-md shrink-0" />
      <span>高级搜索</span>
    </NuxtLink>
    <NuxtLink to="/packs" class="entry-link">
      <UIcon name="lucide:library" class="text-md shrink-0" />
      <span>卡包列表</span>
    </NuxtLink>
    <NuxtLink to="/announcement" class="entry-link">
      <UIcon name="lucide:newspaper" class="text-md shrink-0" />
      <span>公告</span>
    </NuxtLink>
  </nav>
</template>

<script setup lang="ts">
const randomAction = getYugiohRandomAction();

definePageMeta({
  layout:  'entry',
  title:   '游戏王',
  actions: [randomAction],
});

const { setActions } = useActions();
setActions([useYugiohRandomAction()]);
</script>
