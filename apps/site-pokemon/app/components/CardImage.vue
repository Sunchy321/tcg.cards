<template>
  <div
    class="block w-full"
    :class="framed ? 'card-image' : 'relative'"
    :style="rootStyle"
  >
    <div
      class="image"
      :style="layerStyle"
    >
      <img
        ref="image"
        :src="currentSource"
        :alt="alt"
        :loading="loading"
        class="block w-full"
        @error="markFailed"
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  cardImagePlaceholderDimensions,
  getFinishImageSource,
  resolveCardImageCandidates,
  selectCardImageCandidate,
  type CardImageOrientation,
  type CardImageResources,
} from '~/utils/card-image';

const props = withDefaults(defineProps<{
  /** Locally ready content-addressed keys for the print's default and finish images. */
  resources?:   CardImageResources | null;
  /** Selected finish code; omitted requests the print's default image. */
  finish?:      string | null;
  /** Orientation the card face should be displayed in. */
  orientation?: CardImageOrientation;
  /** Whether to render inside the standard portrait card slot. */
  framed?:      boolean;
  alt?:         string;
  loading?:     'eager' | 'lazy';
}>(), {
  resources:   null,
  finish:      null,
  orientation: 'portrait',
  framed:      true,
  alt:         '',
  loading:     'lazy',
});

const emit = defineEmits<{
  finishFallback: [fallback: boolean];
}>();

const { public: { assetBaseUrl } } = useRuntimeConfig();
const failedUrls = ref(new Set<string>());
const image = useTemplateRef<HTMLImageElement>('image');

const candidates = computed(() =>
  resolveCardImageCandidates(String(assetBaseUrl), props.resources, props.finish));
const currentCandidate = computed(() =>
  selectCardImageCandidate(candidates.value, failedUrls.value));
const currentSource = computed(() => currentCandidate.value.url);
const finishSource = computed(() => getFinishImageSource(String(assetBaseUrl), props.resources, props.finish));
const finishFallback = computed(() =>
  props.finish != null && currentSource.value !== finishSource.value);

const dimensions = computed(() =>
  currentCandidate.value.dimensions ?? cardImagePlaceholderDimensions);
const sourceOrientation = computed<CardImageOrientation>(() =>
  dimensions.value.width > dimensions.value.height ? 'landscape' : 'portrait');
const needsRotation = computed(() => props.orientation !== sourceOrientation.value);

/** Displayed dimensions after rotating into the requested orientation. */
const displayedDimensions = computed(() => (
  needsRotation.value
    ? { width: dimensions.value.height, height: dimensions.value.width }
    : dimensions.value
));

const rootStyle = computed(() => (
  props.framed
    ? undefined
    : { aspectRatio: `${displayedDimensions.value.width} / ${displayedDimensions.value.height}` }
));

const layerStyle = computed(() => (
  needsRotation.value
    ? { transform: `rotate(90deg) scale(${dimensions.value.width / dimensions.value.height})` }
    : undefined
));

watch(finishFallback, fallback => emit('finishFallback', fallback));

/** Retires the current source so the next fallback candidate takes over. */
function markFailed() {
  failedUrls.value = new Set(failedUrls.value).add(currentSource.value);
}

watch(candidates, () => {
  failedUrls.value = new Set();
});

onMounted(() => {
  // SSR images can fail before hydration attaches the error listener, including cached misses.
  if (image.value?.complete && image.value.naturalWidth === 0) {
    markFailed();
  }
});
</script>

<style lang="scss" scoped>
.card-image {
  position: relative;
  aspect-ratio: 745 / 1040;
  perspective: 1000px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  border-radius: 4.75%;

  :root.dark & {
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.6);

    img {
      filter: brightness(0.85);
    }
  }
}

.image {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  transition: transform 0.5s;
}
</style>
