<template>
  <UCard>
    <template #header>
      <h1 class="text-xl font-semibold">卡包列表</h1>
    </template>

    <UTabs v-model="activeRegion" :items="tabs" aria-label="卡包分区">
      <template #content="{ item }">
        <div
          v-if="item.value === activeRegion"
          class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,13.5rem),1fr))] gap-3"
        >
          <NuxtLink
            v-for="pack in packsByRegion[item.value]"
            :key="pack.id"
            :to="`/packs/${pack.id}`"
            class="flex min-w-0 items-center gap-3 rounded-lg border border-default bg-default p-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
          >
            <UIcon name="lucide:layers" class="size-5 shrink-0 text-primary" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <div class="font-medium wrap-anywhere">{{ pack.name }}</div>
              <div class="flex flex-wrap items-center gap-x-2 text-xs text-muted">
                <span v-if="pack.code" class="font-mono">{{ pack.code }}</span>
                <span>{{ pack.cardCount }} 张</span>
              </div>
            </div>
            <UIcon name="lucide:chevron-right" class="size-4 shrink-0 text-muted" aria-hidden="true" />
          </NuxtLink>
        </div>
      </template>
    </UTabs>
  </UCard>
</template>

<script setup lang="ts">
import packs from '~/data/yugioh-sets.json';

definePageMeta({ layout: 'main', title: '卡包列表' });

// Identifies an OCG or TCG catalog partition.
type Region = 'ocg' | 'tcg';

const activeRegion = ref<Region>('ocg');
const regions: Region[] = ['ocg', 'tcg'];
const tabs = regions.map(value => ({
  value,
  label: `${value.toUpperCase()}（${packs.filter(pack => pack.region === value).length}）`,
}));
const packsByRegion = {
  ocg: packs.filter(pack => pack.region === 'ocg'),
  tcg: packs.filter(pack => pack.region === 'tcg'),
};
</script>
