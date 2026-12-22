import { cardImageUrl } from '@tcg-cards/shared/pokemon/card-image';

/** Shared placeholder displayed when no ready image exists or a resource request fails. */
export const cardImagePlaceholderUrl = '/card-not-found.svg';

/** Pixel dimensions of one card image file. */
export interface CardImageDimensions {
  width:  number;
  height: number;
}

/** Aspect of the shared portrait placeholder image. */
export const cardImagePlaceholderDimensions: CardImageDimensions = {
  width:  745,
  height: 1040,
};

/** Orientation of one card image face as stored in the asset file. */
export type CardImageOrientation = 'portrait' | 'landscape';

/** Locally ready content-addressed keys for one print's front images. */
export interface CardImageResources {
  /** Key for the print's default front image when locally ready. */
  defaultKey?:        string | null;
  /** Keys for finish-specific front images, keyed by finish code. */
  finishKeys?:        Record<string, string | null> | null;
  /** Pixel dimensions of the default front image when ready. */
  defaultDimensions?: CardImageDimensions | null;
  /** Pixel dimensions of finish-specific front images, keyed by finish code. */
  finishDimensions?:  Record<string, CardImageDimensions | null> | null;
}

/** One image candidate with the dimensions of its stored file when known. */
export interface CardImageCandidate {
  url:        string;
  dimensions: CardImageDimensions | null;
}

/** Resolves one key to a self-hosted URL, treating malformed keys as missing. */
function sourceUrl(assetBaseUrl: string, key: string | null | undefined): string | null {
  if (key == null || key.length === 0) {
    return null;
  }

  try {
    return cardImageUrl(assetBaseUrl, key);
  } catch {
    // Malformed stored keys fall back to the placeholder instead of breaking render.
    return null;
  }
}

/** Keeps only usable positive integer dimensions. */
function validDimensions(
  dimensions: CardImageDimensions | null | undefined,
): CardImageDimensions | null {
  if (dimensions == null) {
    return null;
  }
  if (!Number.isInteger(dimensions.width) || dimensions.width <= 0) {
    return null;
  }
  if (!Number.isInteger(dimensions.height) || dimensions.height <= 0) {
    return null;
  }
  return { width: dimensions.width, height: dimensions.height };
}

/** Resolves the self-hosted URL for one finish's independent image when it is ready. */
export function getFinishImageSource(
  assetBaseUrl: string,
  resources: CardImageResources | null | undefined,
  finish?: string | null,
): string | null {
  if (finish == null || finish.length === 0) {
    return null;
  }
  return sourceUrl(assetBaseUrl, resources?.finishKeys?.[finish]);
}

/** Builds ordered image candidates for one print slot, ending with the placeholder. */
export function resolveCardImageCandidates(
  assetBaseUrl: string,
  resources: CardImageResources | null | undefined,
  finish?: string | null,
): CardImageCandidate[] {
  const candidates: CardImageCandidate[] = [];
  const add = (
    url: string | null | undefined,
    dimensions: CardImageDimensions | null | undefined,
  ) => {
    if (url != null && !candidates.some(candidate => candidate.url === url)) {
      candidates.push({ url, dimensions: validDimensions(dimensions) });
    }
  };

  add(
    getFinishImageSource(assetBaseUrl, resources, finish),
    finish != null ? resources?.finishDimensions?.[finish] : null,
  );
  add(sourceUrl(assetBaseUrl, resources?.defaultKey), resources?.defaultDimensions);
  add(cardImagePlaceholderUrl, cardImagePlaceholderDimensions);
  return candidates;
}

/** Selects the first candidate that has not failed to load, settling on the shared placeholder. */
export function selectCardImageCandidate(
  candidates: readonly CardImageCandidate[],
  failedUrls: ReadonlySet<string>,
): CardImageCandidate {
  return candidates.find(candidate => !failedUrls.has(candidate.url))
    ?? candidates[candidates.length - 1]!;
}

/** Builds ordered self-hosted image sources for one print slot, ending with the placeholder. */
export function resolveCardImageSources(
  assetBaseUrl: string,
  resources: CardImageResources | null | undefined,
  finish?: string | null,
): string[] {
  return resolveCardImageCandidates(assetBaseUrl, resources, finish)
    .map(candidate => candidate.url);
}

/** Selects the first candidate that has not failed to load, settling on the shared placeholder. */
export function selectCardImageSource(
  sources: readonly string[],
  failedUrls: ReadonlySet<string>,
): string {
  return sources.find(source => !failedUrls.has(source)) ?? cardImagePlaceholderUrl;
}
