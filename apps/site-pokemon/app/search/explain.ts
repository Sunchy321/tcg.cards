import type { I18N } from '#search/client/command';

/** Translates one message key with optional interpolated values. */
export type ExplainTranslate = (key: string, named?: Parameters<I18N>[1]) => string;

/** Checks whether one resolver key has a localized message. */
export type ExplainHas = (key: string) => boolean;

/** Resolves a search explainer key to the site's namespaced message key. */
export function searchExplainMessageKey(key: string): string {
  if (key.startsWith('$.')) {
    return `pokemon.search.${key.slice(2)}`;
  }

  if (key.startsWith('#.')) {
    return `pokemon.${key.slice(2)}`;
  }

  return `search.${key}`;
}

/** Builds the page translator used by the shared search DSL explainer. */
export function createSearchExplainI18n(
  translate: ExplainTranslate,
  has: ExplainHas,
): I18N {
  return (key, named) => {
    const realKey = searchExplainMessageKey(key);

    return translate(has(realKey) ? realKey : 'search.error.fallback', named);
  };
}
