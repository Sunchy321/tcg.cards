import { cardImageUrl } from '@tcg-cards/shared/pokemon/card-image';

/** Shared placeholder displayed when no ready image exists or a resource request fails. */
export const cardImagePlaceholderUrl = '/card-not-found.svg';

/** Locally ready content-addressed keys for one print's front images. */
export interface CardImageResources {
  /** Key for the print's default front image when locally ready. */
  defaultKey?: string | null;
  /** Keys for finish-specific front images, keyed by finish code. */
  finishKeys?: Record<string, string | null> | null;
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

/** Builds ordered self-hosted image sources for one print slot, ending with the placeholder. */
export function resolveCardImageSources(
  assetBaseUrl: string,
  resources: CardImageResources | null | undefined,
  finish?: string | null,
): string[] {
  const sources: string[] = [];
  const add = (url: string | null | undefined) => {
    if (url != null && !sources.includes(url)) {
      sources.push(url);
    }
  };

  add(getFinishImageSource(assetBaseUrl, resources, finish));
  add(sourceUrl(assetBaseUrl, resources?.defaultKey));
  sources.push(cardImagePlaceholderUrl);
  return sources;
}

/** Selects the first candidate that has not failed to load, settling on the shared placeholder. */
export function selectCardImageSource(
  sources: readonly string[],
  failedUrls: ReadonlySet<string>,
): string {
  return sources.find(source => !failedUrls.has(source)) ?? cardImagePlaceholderUrl;
}
