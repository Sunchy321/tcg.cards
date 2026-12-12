<template>
  <PlaceholderPage
    title="暂时无法随机选卡"
    description="请稍后重试。"
    icon="lucide:shuffle"
    back-to="/packs"
    back-label="浏览卡包"
  />
</template>

<script setup lang="ts">
const randomAction = getYugiohRandomAction();

definePageMeta({
  layout:  'main',
  title:   '随机卡牌',
  actions: [randomAction],
});

const { setActions } = useActions();
setActions([useYugiohRandomAction()]);

const { data: id } = await useFetch('/api/yugioh/random-card');

if (id.value) {
  await navigateTo(`/cards/${encodeURIComponent(id.value)}`, { replace: true, redirectCode: 302 });
}
</script>
