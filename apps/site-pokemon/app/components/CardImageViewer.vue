<template>
  <Teleport v-if="open" to="body">
    <div
      class="fixed inset-0 z-50 flex touch-none items-center justify-center overflow-hidden bg-black/85 select-none"
      role="dialog"
      aria-modal="true"
      :aria-label="alt"
      @wheel.prevent="onWheel"
      @click.self="close"
    >
      <div
        class="relative touch-none"
        :class="scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'"
        :style="imageStyle"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @click.stop
      >
        <CardImageDisplay
          :resources="resources"
          :finish="finish"
          :orientation="orientation"
          :framed="false"
          :alt="alt"
          :pieces="pieces"
          :mode="mode"
          :selected-piece="selectedPiece"
          loading="eager"
          :style="{ width: frameWidth }"
        />

        <UButton
          v-if="canRotate"
          class="absolute top-1/2 right-[5%] -translate-y-1/2 rounded-full"
          color="neutral"
          variant="outline"
          size="sm"
          square
          icon="mdi:rotate-right"
          :aria-label="t('pokemon.detail.rotateImage')"
          @pointerdown.stop
          @click.stop="emit('toggleOrientation')"
        />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import type { CardPiece } from '@tcg-cards/model/pokemon/detail';
import type { CardImageOrientation, CardImageResources } from '~/utils/card-image';
import {
  cardImageAspectRatioFor,
  pieceAssemblyAspectRatio,
  type CardPieceViewMode,
} from '~/utils/card-piece';

const { t } = useI18n();

/** Fullscreen viewer scale limits. */
const minScale = 1;
const maxScale = 6;

const props = withDefaults(defineProps<{
  /** Whether the viewer overlay is shown. */
  open:           boolean;
  /** Locally ready keys for the print's default and finish images. */
  resources?:     CardImageResources | null;
  /** Selected finish code; omitted displays the print's default image. */
  finish?:        string | null;
  /** Orientation the card face is displayed in. */
  orientation?:   CardImageOrientation;
  /** Alternative text describing the viewed image. */
  alt?:           string;
  /** Current multi-card piece group when present. */
  pieces?:        CardPiece[] | null;
  /** Whether the viewer shows the complete assembled card or one piece. */
  mode?:          CardPieceViewMode;
  /** Print selected in the page URL. */
  selectedPiece?: CardPiece | null;
  /** Whether the viewed card can switch between landscape and portrait display. */
  canRotate?:     boolean;
}>(), {
  resources:     null,
  finish:        null,
  orientation:   'portrait',
  alt:           '',
  pieces:        null,
  mode:          'full',
  selectedPiece: null,
  canRotate:     false,
});

const emit = defineEmits<{
  'update:open':       [open: boolean];
  'toggleOrientation': [];
}>();

/** One active pointer position used for dragging and pinch zoom. */
interface PointerPosition {
  x: number;
  y: number;
}

/** Pointer state captured when a drag or pinch begins. */
interface DragStart {
  pointerId: number;
  x:         number;
  y:         number;
  offsetX:   number;
  offsetY:   number;
}

/** Pointer state captured when a pinch gesture begins. */
interface PinchStart {
  distance: number;
  scale:    number;
  midX:     number;
  midY:     number;
  offsetX:  number;
  offsetY:  number;
}

const scale = ref(minScale);
const offsetX = ref(0);
const offsetY = ref(0);
const pointers = new Map<number, PointerPosition>();
let dragStart: DragStart | null = null;
let pinchStart: PinchStart | null = null;

const assembled = computed(() => (
  props.pieces != null && props.pieces.length > 1 && props.mode === 'full'
));

const frameWidth = computed(() => {
  const aspect = assembled.value
    ? pieceAssemblyAspectRatio(props.pieces ?? [], props.orientation)
    : cardImageAspectRatioFor(props.orientation);
  return `min(94vw, ${(92 * aspect).toFixed(2)}vh)`;
});

const imageStyle = computed(() => ({
  transform: `translate3d(${offsetX.value}px, ${offsetY.value}px, 0) scale(${scale.value})`,
}));

/** Clamps a zoom factor to the viewer range. */
function clampScale(value: number): number {
  return Math.min(maxScale, Math.max(minScale, value));
}

/** Returns viewport-center-relative coordinates for one client point. */
function centerPoint(clientX: number, clientY: number): { x: number, y: number } {
  return {
    x: clientX - window.innerWidth / 2,
    y: clientY - window.innerHeight / 2,
  };
}

/** Resets zoom and pan to the initial centered fit. */
function resetTransform() {
  scale.value = minScale;
  offsetX.value = 0;
  offsetY.value = 0;
}

/** Zooms around one client point so the image content under it stays in place. */
function zoomAt(nextScale: number, clientX: number, clientY: number) {
  const clamped = clampScale(nextScale);
  if (clamped === minScale) {
    resetTransform();
    return;
  }
  const point = centerPoint(clientX, clientY);
  const contentX = (point.x - offsetX.value) / scale.value;
  const contentY = (point.y - offsetY.value) / scale.value;
  offsetX.value = point.x - contentX * clamped;
  offsetY.value = point.y - contentY * clamped;
  scale.value = clamped;
}

/** Applies wheel zoom around the pointer position. */
function onWheel(event: WheelEvent) {
  const factor = Math.exp(-event.deltaY * 0.0015);
  zoomAt(scale.value * factor, event.clientX, event.clientY);
}

/** Captures the two-pointer midpoint, distance and transform for pinch zoom. */
function startPinch() {
  const [first, second] = [...pointers.values()];
  if (!first || !second) {
    return;
  }
  dragStart = null;
  pinchStart = {
    distance: Math.hypot(first.x - second.x, first.y - second.y),
    scale:    scale.value,
    midX:     (first.x + second.x) / 2,
    midY:     (first.y + second.y) / 2,
    offsetX:  offsetX.value,
    offsetY:  offsetY.value,
  };
}

/** Starts tracking one pointer for pan or pinch interaction. */
function onPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return;
  }
  try {
    (event.currentTarget as HTMLElement | null)?.setPointerCapture(event.pointerId);
  } catch {
    // Synthetic pointer events may not have an active pointer to capture.
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 1) {
    dragStart = {
      pointerId: event.pointerId,
      x:         event.clientX,
      y:         event.clientY,
      offsetX:   offsetX.value,
      offsetY:   offsetY.value,
    };
    pinchStart = null;
  } else if (pointers.size === 2) {
    startPinch();
  }
}

/** Updates pan or pinch zoom as active pointers move. */
function onPointerMove(event: PointerEvent) {
  if (!pointers.has(event.pointerId)) {
    return;
  }
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (pointers.size >= 2) {
    updatePinch();
    return;
  }
  if (!dragStart || dragStart.pointerId !== event.pointerId || scale.value <= minScale) {
    return;
  }
  offsetX.value = dragStart.offsetX + (event.clientX - dragStart.x);
  offsetY.value = dragStart.offsetY + (event.clientY - dragStart.y);
}

/** Applies a pinch zoom and pan around the moving two-pointer midpoint. */
function updatePinch() {
  if (!pinchStart) {
    return;
  }
  const [first, second] = [...pointers.values()];
  if (!first || !second) {
    return;
  }
  const distance = Math.hypot(first.x - second.x, first.y - second.y);
  if (distance <= 0 || pinchStart.distance <= 0) {
    return;
  }
  const nextScale = clampScale(pinchStart.scale * (distance / pinchStart.distance));
  if (nextScale === minScale) {
    resetTransform();
    return;
  }
  const midX = (first.x + second.x) / 2;
  const midY = (first.y + second.y) / 2;
  const startCenter = centerPoint(pinchStart.midX, pinchStart.midY);
  const currentCenter = centerPoint(midX, midY);
  const contentX = (startCenter.x - pinchStart.offsetX) / pinchStart.scale;
  const contentY = (startCenter.y - pinchStart.offsetY) / pinchStart.scale;
  scale.value = nextScale;
  offsetX.value = currentCenter.x - contentX * nextScale;
  offsetY.value = currentCenter.y - contentY * nextScale;
}

/** Releases one pointer and resets gesture baselines for the remaining pointers. */
function onPointerUp(event: PointerEvent) {
  pointers.delete(event.pointerId);
  pinchStart = null;
  dragStart = null;
  if (pointers.size === 1) {
    const entry = [...pointers.entries()][0];
    if (entry) {
      const [remainingId, remaining] = entry;
      dragStart = {
        pointerId: remainingId,
        x:         remaining.x,
        y:         remaining.y,
        offsetX:   offsetX.value,
        offsetY:   offsetY.value,
      };
    }
  }
}

/** Closes the overlay and reports the new state to the parent. */
function close() {
  emit('update:open', false);
}

/** Closes the viewer when Escape is pressed. */
function onKeydown(event: KeyboardEvent) {
  if (props.open && event.key === 'Escape') {
    event.preventDefault();
    close();
  }
}

watch(
  () => props.open,
  open => {
    pointers.clear();
    dragStart = null;
    pinchStart = null;
    resetTransform();
    if (import.meta.client) {
      document.body.style.overflow = open ? 'hidden' : '';
    }
  },
);

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (import.meta.client) {
    document.body.style.overflow = '';
  }
});
</script>
