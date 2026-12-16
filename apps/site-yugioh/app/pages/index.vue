<template>
  <div class="grid grid-cols-3 gap-4 mt-8">
    <div class="flex flex-col gap-2 justify-start items-center">
      <NuxtLink
        to="/search?advanced"
        class="entry-link"
      >
        <UIcon name="lucide:sliders-horizontal" class="text-md shrink-0" />
        <span>高级搜索</span>
      </NuxtLink>
    </div>
    <div class="flex flex-col gap-2 justify-start items-center">
      <NuxtLink
        to="/format/ocg"
        class="entry-link"
      >
        <UIcon name="lucide:layout-list" class="text-md shrink-0" />
        <span>赛制</span>
      </NuxtLink>
      <NuxtLink
        to="/packs"
        class="entry-link"
      >
        <UIcon name="lucide:library" class="text-md shrink-0" />
        <span>卡包列表</span>
      </NuxtLink>
    </div>
    <div class="flex flex-col gap-2 justify-start items-center">
      <NuxtLink
        to="/announcement"
        class="entry-link"
      >
        <UIcon name="lucide:megaphone" class="text-md shrink-0" />
        <span>公告</span>
      </NuxtLink>
    </div>
  </div>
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
