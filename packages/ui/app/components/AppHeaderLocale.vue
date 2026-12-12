<template>
  <UDropdownMenu
    :items="localeMenuItems"
    :ui="{ content: 'min-w-fit' }"
  >
    <UButton
      color="neutral"
      variant="ghost"
      class="text-white hover:bg-white/20 hover:text-white font-mono font-semibold"
    >
      {{ gameLocale }}
    </UButton>
    <template #locale-item="{ item }">
      <span class="font-mono shrink-0 min-w-10">{{ item.code }}</span>
      <span class="text-muted-foreground">{{ item.label }}</span>
    </template>
  </UDropdownMenu>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const appConfig = useAppConfig();
const gameLocale = useGameLocale();
const gameLocales = (appConfig as { locales?: string[] }).locales ?? [];
const { setConfig: setGameConfig } = useUserConfig();
const { t, te } = useI18n();

/** Resolves a card-language name from game-specific or shared language messages. */
function localeName(code: string): string {
  const localeCode = code === 'ae' ? 'en:asia' : code;
  const gameLocaleKey = `locale.${localeCode}`;
  if (te(gameLocaleKey)) {
    return t(gameLocaleKey);
  }

  const languageKey = `lang.${localeCode}`;
  return te(languageKey) ? t(languageKey) : code;
}

const localeMenuItems = computed(() => {
  return gameLocales.map(l => ({
    code:     l,
    label:    localeName(l),
    slot:     'locale-item' as const,
    onSelect: () => { setGameConfig('locale', l); },
  }));
});

defineExpose({ gameLocale });
</script>
