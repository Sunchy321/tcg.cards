<template>
  <div>
    <div
      v-if="assembled"
      class="grid gap-0"
      :class="gridClass"
      data-piece-assembly
    >
      <CardImage
        v-for="piece in orderedPieces"
        :key="`${piece.set}:${piece.number}:${piece.lang}:${piece.position}`"
        :resources="piece.images"
        :finish="finish"
        :orientation="orientation"
        :framed="false"
        :alt="alt"
        :loading="loading"
        class="block h-auto w-full"
        draggable="false"
        @finish-fallback="onPieceFinishFallback(piece, $event)"
      />
    </div>
    <CardImage
      v-else
      :resources="singleResources"
      :finish="finish"
      :orientation="orientation"
      :framed="framed"
      :alt="alt"
      :loading="loading"
      class="block h-auto w-full"
      :draggable="false"
      @finish-fallback="emit('finishFallback', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import type { CardPiece } from '@tcg-cards/model/pokemon/detail';
import type { CardImageOrientation, CardImageResources } from '~/utils/card-image';
import {
  pieceGridColumns,
  sortPieces,
  type CardPieceViewMode,
} from '~/utils/card-piece';

const props = withDefaults(defineProps<{
  /** Current print's default and finish image keys. */
  resources?:     CardImageResources | null;
  /** Selected finish code; omitted displays default images. */
  finish?:        string | null;
  /** Orientation the card face is displayed in. */
  orientation?:   CardImageOrientation;
  /** Whether a single card renders inside the standard portrait card slot. */
  framed?:        boolean;
  alt?:           string;
  /** All pieces in the current multi-card group when present. */
  pieces?:        CardPiece[] | null;
  /** Whether to show the complete assembled card or one piece. */
  mode?:          CardPieceViewMode;
  /** Print selected in the page URL, used to track finish fallback for its piece. */
  selectedPiece?: CardPiece | null;
  loading?:       'eager' | 'lazy';
}>(), {
  resources:     null,
  finish:        null,
  orientation:   'portrait',
  framed:        true,
  alt:           '',
  pieces:        null,
  mode:          'full',
  selectedPiece: null,
  loading:       'lazy',
});

const emit = defineEmits<{
  finishFallback: [fallback: boolean];
}>();

const orderedPieces = computed(() => sortPieces(props.pieces ?? []));
const assembled = computed(() => orderedPieces.value.length > 1 && props.mode === 'full');
const gridClass = computed(() => (
  pieceGridColumns(orderedPieces.value[0]?.format ?? 'legend') === 1 ? 'grid-cols-1' : 'grid-cols-2'
));

const singleResources = computed(() => (
  props.mode === 'piece' ? props.selectedPiece?.images ?? props.resources : props.resources
));

/** Emits finish fallback only for the piece matching the print selected in the page URL. */
function onPieceFinishFallback(piece: CardPiece, fallback: boolean) {
  const selected = props.selectedPiece;
  if (
    selected != null
    && selected.set === piece.set
    && selected.number === piece.number
    && selected.lang === piece.lang
  ) {
    emit('finishFallback', fallback);
  }
}
</script>
