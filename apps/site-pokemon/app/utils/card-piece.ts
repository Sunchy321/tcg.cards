import type { CardPiece } from '@tcg-cards/model/pokemon/detail';
import type { PieceFormat } from '@tcg-cards/model/pokemon/schema/print';

import type { CardImageOrientation } from '~/utils/card-image';

/** Whether the image area shows the whole assembled card or one selected piece. */
export type CardPieceViewMode = 'full' | 'piece';

/** Standard portrait card image aspect ratio used to fit fullscreen layouts. */
export const cardImageAspectRatio = 745 / 1040;

/** Standard landscape card image aspect ratio used to fit fullscreen layouts. */
export const landscapeCardAspectRatio = 1040 / 745;

/** Whether a card stage is the single BREAK card printed in landscape orientation. */
export function isBreakStage(stage: string | null | undefined): boolean {
  return stage?.trim().toLowerCase() === 'break';
}

/** Aspect ratio of one card image displayed in the requested orientation. */
export function cardImageAspectRatioFor(orientation: CardImageOrientation): number {
  return orientation === 'landscape' ? landscapeCardAspectRatio : cardImageAspectRatio;
}

/** Orders pieces by their source position for display and assembly. */
export function sortPieces(pieces: readonly CardPiece[]): CardPiece[] {
  return [...pieces].sort((left, right) =>
    left.position - right.position
    || left.set.localeCompare(right.set)
    || left.number.localeCompare(right.number)
    || left.lang.localeCompare(right.lang),
  );
}

/** Number of grid columns used to assemble one piece format. */
export function pieceGridColumns(format: PieceFormat): 1 | 2 {
  return format === 'legend' ? 1 : 2;
}

/** Aspect ratio of the assembled grid for the current piece list and display orientation. */
export function pieceAssemblyAspectRatio(
  pieces: readonly CardPiece[],
  orientation: CardImageOrientation = 'portrait',
): number {
  if (pieces.length === 0) return cardImageAspectRatioFor(orientation);
  const columns = pieceGridColumns(pieces[0]!.format);
  const rows = Math.ceil(pieces.length / columns);
  return (columns * cardImageAspectRatioFor(orientation)) / rows;
}

/** Stable key identifying one piece group so page view state resets only on group changes. */
export function pieceGroupKey(pieces: readonly CardPiece[]): string {
  return sortPieces(pieces)
    .map(piece => `${piece.set}:${piece.number}:${piece.lang}`)
    .join('|');
}

/** Finds the piece entry matching the print selected in the page URL. */
export function findCurrentPiece(
  pieces: readonly CardPiece[],
  print: { set: string, number: string, lang: string },
): CardPiece | null {
  return pieces.find(piece =>
    piece.set === print.set
    && piece.number === print.number
    && piece.lang === print.lang,
  ) ?? null;
}

/** Returns the translation key for one piece position, or null when unknown. */
export function piecePositionI18nKey(format: PieceFormat, position: number): string | null {
  const prefix = 'pokemon.detail.pieces.positions';
  if (format === 'legend') {
    if (position === 1) return `${prefix}.legendTop`;
    if (position === 2) return `${prefix}.legendBottom`;
    return null;
  }
  if (position === 1) return `${prefix}.vUnionTopLeft`;
  if (position === 2) return `${prefix}.vUnionTopRight`;
  if (position === 3) return `${prefix}.vUnionBottomLeft`;
  if (position === 4) return `${prefix}.vUnionBottomRight`;
  return null;
}
