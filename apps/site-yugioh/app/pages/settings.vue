<template>
  <div class="mx-auto max-w-2xl">
    <SettingsCard title="常规">
      <SettingsRow label="外观">
        <USelect
          v-model="colorMode.preference"
          :items="appearanceOptions"
          aria-label="外观"
          class="w-full sm:w-44"
        />
      </SettingsRow>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ layout: 'main', title: '设置' });

const colorMode = useColorMode();
const appearanceOptions = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];
</script>
