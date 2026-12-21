import type { CardImageResources } from './card-image';
import { getFinishImageSource } from './card-image';

/** Resolves the finish saved in the page URL against the current print's finishes. */
export function resolveRequestedFinish(
  value: unknown,
  finishes: readonly string[],
): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }
  return finishes.includes(value) ? value : null;
}

/** Keeps a finish after switching prints only when the target print supports it. */
export function keepFinishForPrint(
  finish: string | null,
  finishes: readonly string[],
): string | null {
  if (finish == null) {
    return null;
  }
  return finishes.includes(finish) ? finish : null;
}

/** Whether a finish has its own ready image instead of falling back to the print default. */
export function hasFinishImage(
  assetBaseUrl: string,
  resources: CardImageResources | null | undefined,
  finish: string | null,
): boolean {
  return getFinishImageSource(assetBaseUrl, resources, finish) != null;
}

/** Builds the async data key for one detail request; finish selection never triggers a fetch. */
export function cardDetailRequestKey(input: {
  cardId:  string;
  locale:  string;
  set?:    string;
  number?: string;
}): string {
  return [
    'pokemon-card-fuzzy',
    input.cardId,
    input.locale,
    input.set ?? '',
    input.number ?? '',
  ].join(':');
}
