import type { Ref } from 'vue';

/** Shares the format record and localized title between a format's pages. */
export function useHearthstoneFormat(formatId: Readonly<Ref<string>>) {
  const { $orpc } = useNuxtApp();
  const gameLocale = useGameLocale();
  const { t, te } = useI18n();
  const key = computed(() => `format-${formatId.value}`);
  const ready = useAsyncData(key, () => $orpc.hearthstone.format.get({ formatId: formatId.value }));
  const { data, pending } = ready;

  /** Labels a format using the site's translations or its identifier. */
  const formatLabel = (id: string) => {
    const translation = `hearthstone.format.${id}`;
    return te(translation) ? t(translation) : id;
  };

  const displayName = computed(() => {
    const localizations = data.value?.localization;
    const localization = localizations?.find(item => item.lang === gameLocale.value) ?? localizations?.[0];
    return localization?.name ?? formatLabel(formatId.value);
  });

  return { data, pending, displayName, formatLabel, ready };
}
