<template>
  <span
v-if="!failedUrls.has(url)" :class="{
    'inline-flex shrink-0': plain || tinted,
    'overflow-hidden text-sm': tinted,
    'hs-set-icon-tile': !plain && !tinted,
  }">
    <!-- Clip the source image and keep its colored shadow so CDN icons can inherit the text color without a cross-origin mask. -->
    <img
      ref="image"
      :src="url"
      alt=""
      :class="{
        'size-[1em] -translate-x-full object-contain [filter:drop-shadow(1em_0_0_currentColor)]': tinted,
        'size-5 object-contain brightness-0 dark:invert': plain && !tinted,
        'hs-set-icon-image hs-set-icon-image--mono': !plain && !tinted,
      }"
      @error="failedUrls.add(url)"
    >
  </span>
</template>

<script setup lang="ts">
import { hearthstoneSetIconUrl } from '~/utils/hearthstone-set-icons';

const props = defineProps<{ setId: string, plain?: boolean, tinted?: boolean }>();
const { public: { assetBaseUrl } } = useRuntimeConfig();
const fallbackUrl = `${String(assetBaseUrl).replace(/\/+$/, '')}/hearthstone/set/icon/default.svg`;
const failedUrls = ref(new Set<string>());
const image = useTemplateRef<HTMLImageElement>('image');
const url = computed(() => {
  const primaryUrl = hearthstoneSetIconUrl(String(assetBaseUrl), props.setId);
  return failedUrls.value.has(primaryUrl) ? fallbackUrl : primaryUrl;
});

onMounted(() => {
  // SSR images can fail before hydration attaches the error listener.
  // Recover completed failures too, including cached 404 responses.
  if (image.value?.complete && image.value.naturalWidth === 0) {
    failedUrls.value.add(url.value);
  }
});
</script>
