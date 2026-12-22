import type { EssentialCardSearchItem } from '@tcg-cards/model/pokemon/schema/search';
import type { CardImageResources } from '~/utils/card-image';

/** Builds the card detail path for one search result and its display print. */
export function searchCardDetailLink(
  item: Pick<EssentialCardSearchItem, 'cardId' | 'locale'> & {
    print: Pick<EssentialCardSearchItem['print'], 'set' | 'number'>;
  },
): string {
  const params = new URLSearchParams();
  if (item.locale != null) {
    params.set('locale', item.locale);
  }
  params.set('set', item.print.set);
  params.set('number', item.print.number);

  return `/card/${encodeURIComponent(item.cardId)}?${params.toString()}`;
}

/** Converts one compact search print image into the shared card image resource shape. */
export function searchPrintImageResources(
  image: EssentialCardSearchItem['print']['image'],
): CardImageResources {
  const dimensions = image.key != null && image.width != null && image.height != null
    ? { width: image.width, height: image.height }
    : null;

  return {
    defaultKey:        image.key,
    finishKeys:        {},
    defaultDimensions: dimensions,
    finishDimensions:  {},
  };
}
