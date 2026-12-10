<template>
  <UCard v-if="pack">
    <template #header>
      <div class="space-y-3">
        <UButton
          to="/packs"
          icon="lucide:arrow-left"
          color="neutral"
          variant="link"
          class="p-0"
          label="返回卡包列表"
        />
        <h1 class="text-2xl font-semibold wrap-anywhere" :lang="pack.region === 'ocg' ? 'ja' : 'en'">
          {{ pack.name }}
        </h1>
      </div>
    </template>

    <dl class="mb-6 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
      <div v-if="pack.code">
        <dt class="text-muted">卡包编号</dt>
        <dd class="mt-1 font-mono">{{ pack.code }}</dd>
      </div>
      <div>
        <dt class="text-muted">分区</dt>
        <dd class="mt-1">{{ pack.region.toUpperCase() }}</dd>
      </div>
      <div v-if="pack.releasedAt">
        <dt class="text-muted">发售日期</dt>
        <dd class="mt-1 tabular-nums">{{ pack.releasedAt }}</dd>
      </div>
      <div>
        <dt class="text-muted">卡牌数量</dt>
        <dd class="mt-1 tabular-nums">{{ pack.cardCount }} 张</dd>
      </div>
    </dl>

    <UEmpty variant="subtle" icon="lucide:layers" title="暂无卡牌清单" />
  </UCard>
  <PlaceholderPage
    v-else
    icon="lucide:package-search"
    title="未找到该卡包"
    back-to="/packs"
    back-label="返回卡包列表"
  />
</template>

<script setup lang="ts">
import packs from '~/data/yugioh-sets.json';

definePageMeta({ layout: 'main', title: '卡包详情' });

const route = useRoute();
const pack = computed(() => packs.find(item => item.id === route.params.slug));

useTitle(() => pack.value?.name ?? '未找到该卡包');
</script>
