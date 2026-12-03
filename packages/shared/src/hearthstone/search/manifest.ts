import { SIMPLE_TAG_IDS, type SimpleTags } from '@tcg-cards/model/hearthstone/search/manifest';

/** Copies only approved search and image tags without converting their original values. */
export function pickSimpleTags(mechanics: SimpleTags): SimpleTags {
  return Object.fromEntries(SIMPLE_TAG_IDS
    .filter(id => Object.hasOwn(mechanics, id))
    .map(id => [id, mechanics[id]!]));
}
