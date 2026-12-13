<template>
  <component
    :is="linked ? NuxtLink : 'span'"
    v-bind="linked ? { to: path, target: '_blank' } : {}"
    class="inline"
    :class="{ underline: !$attrs.class }"
  >
    <UPopover
      v-model:open="open"
      mode="hover"
      :content="{ side: 'top', align: 'center' }"
      :arrow="false"
      :open-delay="0"
      :close-delay="100"
      :ui="{ content: 'pointer-events-none border-0 bg-transparent p-0 shadow-none ring-0 empty:hidden' }"
    >
      <span><slot name="label">{{ displayName }}</slot></span>
      <template #content>
        <img
          v-if="imageUrl && imageUrl !== failedImage"
          :key="imageUrl"
          :src="imageUrl"
          :alt="displayName"
          class="h-auto w-[250px] rounded-md"
          @error="failedImage = imageUrl"
        >
      </template>
    </UPopover>
  </component>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components';
import type { YugiohConfig } from '@tcg-cards/model/user-config';

const props = defineProps<{
  cardId: string;
  name?:  string | null;
  noLink?: boolean;
}>();

const route = useRoute();
const locale = useGameLocale();
const { config } = useUserConfig<YugiohConfig>();
const { public: { assetBaseUrl } } = useRuntimeConfig();
const path = computed(() => `/cards/${encodeURIComponent(props.cardId)}`);
const linked = computed(() => !props.noLink && route.path !== path.value);
const open = ref(false);
const failedImage = ref<string | null>(null);
const fetchedName = ref<string | null>(null);
const imageUrl = ref<string | null>(null);
const displayName = computed(() => props.name ?? fetchedName.value ?? props.cardId);

// Lists already supply names. Fetch details only on first preview for those cards.
const requested = ref(false);
watch(open, value => {
  if (value) {
    requested.value = true;
  }
});
watch(path, () => {
  requested.value = open.value;
});

const request = computed(() => {
  if (!requested.value && props.name != null) {
    return null;
  }

  return {
    url: `/api/yugioh/cards/${encodeURIComponent(props.cardId)}` as const,
    query: {
      locale: locale.value,
      sourceOrder: JSON.stringify(config.value.sourceOrder),
    },
  };
});

if (import.meta.client) {
  watch(request, async (input, _, onCleanup) => {
    fetchedName.value = null;
    imageUrl.value = null;
    failedImage.value = null;
    if (!input) {
      return;
    }

    const controller = new AbortController();
    onCleanup(() => controller.abort());

    const { signal } = controller;
    const card = await $fetch(input.url, { query: input.query, signal }).catch(() => null);
    if (!card || signal.aborted) {
      return;
    }

    fetchedName.value = card.text?.name ?? card.password;
    if (card.image) {
      const base = assetBaseUrl.replace(/\/+$/, '');
      const version = card.image.version ? `?v=${card.image.version}` : '';
      imageUrl.value = `${base}/${card.image.key}${version}`;
    }
  }, { immediate: true });
}
</script>
