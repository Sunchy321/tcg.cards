<template>
  <SettingsFrame :title="`${label}设置`">
    <UAlert v-if="error" role="alert" color="error" :description="error" />
    <UCard v-for="kind in kinds" :key="kind.key">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-medium">{{ kind.label }}</h2>
          <UButton v-if="game === 'yugioh' && kind.key === 'image'" label="前往卡图导入" icon="i-lucide-image" color="neutral" variant="soft" to="/yugioh/image-import" />
        </div>
      </template>
      <div class="space-y-5">
        <SettingField
          :label="kind.key === 'image' ? '图片根目录' : rootLabel"
          :value="snapshot?.config.paths[`${game}.${kind.key}`]"
          :placeholder="derived?.[kind.key].root ?? '未配置'"
          directory
          :save="value => savePath(`${game}.${kind.key}`, value)"
        />
        <SettingField
          v-for="leaf in kind.key === 'data' || game === 'magic' || game === 'pokemon' ? (derived?.[kind.key].leaves ?? []) : []"
          :key="leaf.key"
          :label="leaf.label"
          :value="snapshot?.config.paths[leaf.key]"
          :placeholder="leaf.path ?? '未配置'"
          directory
          :save="value => savePath(leaf.key, value)"
        />
      </div>
    </UCard>
    <UCard v-if="game === 'hearthstone'">
      <template #header><h2 class="font-medium">图片设置</h2></template>
      <div class="space-y-5">
        <SettingField
          label="图片渲染服务地址"
          :value="snapshot?.config.games.hearthstone?.image?.rendererBaseUrl"
          :save="value => update('games.hearthstone.image.rendererBaseUrl', value)"
        />
      </div>
    </UCard>
    <YugiohYugiohManager v-if="game === 'yugioh'" />
  </SettingsFrame>
</template>
<script setup lang="ts">
import { useDesktopSettings, settingsError } from '~/composables/useDesktopSettings';
import type { GamePaths } from '../../electron/contract';
import type { PathGame } from '../../shared/settings';
const props = defineProps<{ game: PathGame }>();
const label = { magic: '万智牌', hearthstone: '炉石传说', yugioh: '游戏王', pokemon: '宝可梦' }[props.game];
const rootLabel = computed(() => props.game === 'pokemon' ? '资料根目录' : '根目录');
const kinds = computed(() => props.game === 'pokemon'
  ? [
    { key: 'data' as const, label: '资料目录' },
    { key: 'image' as const, label: '图片目录' },
  ]
  : [
    { key: 'data' as const, label: '数据目录' },
    { key: 'image' as const, label: '图片目录' },
  ]);
const { snapshot, update, bridge } = useDesktopSettings();
const derived = ref<GamePaths | null>(null);
const error = ref('');
/** Reads effective folders without persisting automatically derived paths. */
async function refresh() {
  try {
    derived.value = await bridge.paths(props.game);
  } catch (cause) {
    error.value = settingsError(cause);
  }
}
/** Refreshes derived previews after a confirmed explicit override changes. */
async function savePath(key: string, value: string | null) {
  await update(`paths.${key}`, value);
  await refresh();
}
watch(() => snapshot.value?.revision, refresh);
onMounted(refresh);
</script>
