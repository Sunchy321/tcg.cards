<template>
  <SourceImportPage
    title="CardCorpus 导入"
    icon="i-lucide-download"
    description="从本地 CardCorpus 仓库读取实体宝可梦卡牌资料。"
    settings-to="/settings/games/pokemon"
    :load-data-state="getPokemonDataState"
  >
    <template #meta="{ dataState }">
      <div
        v-if="dataState?.status === 'ready'"
        class="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted"
      >
        <span>
          数据版本
          <code class="ml-1 break-all font-mono text-xs text-default">{{ dataState.commit }}</code>
        </span>
        <span>
          结构版本
          <span class="font-medium text-default">{{ dataState.schemaVersion }}</span>
        </span>
        <span>
          最近导入
          <span class="font-medium text-default">{{ formatImportTime(dataState.lastImportAt) }}</span>
        </span>
      </div>
    </template>

    <template #alert="{ dataState }">
      <UAlert
        v-if="dataState?.status === 'error'"
        color="error"
        variant="soft"
        icon="i-lucide-circle-alert"
        :description="dataState.message ?? '无法读取本地 CardCorpus 资料。'"
      />
    </template>
  </SourceImportPage>
</template>

<script setup lang="ts">
import { getPokemonDataState } from '~/composables/usePokemonData';

definePageMeta({ layout: 'admin', title: 'CardCorpus 导入' });

/** Formats an import completion timestamp, or states that no local import history exists yet. */
function formatImportTime(value: string | null) {
  if (!value) return '尚未导入';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}
</script>
