<template>
  <img
    ref="image"
    :src="currentSource"
    :alt="alt"
    :loading="loading"
    @error="markFailed"
  >
</template>

<script setup lang="ts">
import {
  getFinishImageSource,
  resolveCardImageSources,
  selectCardImageSource,
  type CardImageResources,
} from '~/utils/card-image';

const props = withDefaults(defineProps<{
  /** Locally ready content-addressed keys for the print's default and finish images. */
  resources?: CardImageResources | null;
  /** Selected finish code; omitted requests the print's default image. */
  finish?:    string | null;
  alt?:       string;
  loading?:   'eager' | 'lazy';
}>(), {
  resources: null,
  finish:    null,
  alt:       '',
  loading:   'lazy',
});

const emit = defineEmits<{
  finishFallback: [fallback: boolean];
}>();

const { public: { assetBaseUrl } } = useRuntimeConfig();
const failedUrls = ref(new Set<string>());
const image = useTemplateRef<HTMLImageElement>('image');

const sources = computed(() => resolveCardImageSources(String(assetBaseUrl), props.resources, props.finish));
const currentSource = computed(() => selectCardImageSource(sources.value, failedUrls.value));
const finishSource = computed(() => getFinishImageSource(String(assetBaseUrl), props.resources, props.finish));
const finishFallback = computed(() =>
  props.finish != null && currentSource.value !== finishSource.value);

watch(finishFallback, fallback => emit('finishFallback', fallback));

/** Retires the current source so the next fallback candidate takes over. */
function markFailed() {
  failedUrls.value = new Set(failedUrls.value).add(currentSource.value);
}

watch(sources, () => {
  failedUrls.value = new Set();
});

onMounted(() => {
  // SSR images can fail before hydration attaches the error listener, including cached misses.
  if (image.value?.complete && image.value.naturalWidth === 0) {
    markFailed();
  }
});
</script>
