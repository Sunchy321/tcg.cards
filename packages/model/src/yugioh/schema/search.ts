import z from 'zod';

import { createSearchNormalResult, createSearchResult, searchTiming } from '#search/schema';

import { ambit } from '../../ambit';
import { yugiohLocale } from '../../user-config';

/** Decoded monster stats exposed by Yu-Gi-Oh! search results. */
export const yugiohCardSearchStats = z.strictObject({
  attack:     z.union([z.number().int(), z.literal('?')]).optional(),
  defense:    z.union([z.number().int(), z.literal('?')]).optional(),
  level:      z.number().int().optional(),
  rank:       z.number().int().optional(),
  link:       z.number().int().optional(),
  linkArrows: z.string().array().optional(),
  scales:     z.tuple([z.number().int(), z.number().int()]).optional(),
});

/** Carries the card fields needed to render one Yu-Gi-Oh! search list item. */
export const essentialCardSearchItem = z.strictObject({
  cardId:       z.string().min(1),
  imageKey:     z.string().nullable(),
  imageSha256:  z.string().nullable(),
  locale:       yugiohLocale.nullable(),
  source:       z.string().nullable(),
  name:         z.string().nullable(),
  typeline:     z.string().nullable(),
  text:         z.string().nullable(),
  pendulumText: z.string().nullable(),
  typeMain:     z.string().array(),
  typeSub:      z.string().array(),
  attribute:    z.number().int().nullable(),
  race:         z.number().int().nullable(),
  stats:        yugiohCardSearchStats,
});

/** Carries the complete basic search row for one Yu-Gi-Oh! card. */
export const cardSearchItem = essentialCardSearchItem.extend({
  cid:        z.number().int().nullable(),
  password:   z.string().nullable(),
  rubyName:   z.string().nullable(),
  legalities: z.union([z.string(), z.record(z.string(), z.string())]),
});

/** Describes one page of complete basic search rows and its landing ambit. */
export const normalResult = createSearchNormalResult(cardSearchItem).extend({
  ambit,
});

/** Describes one complete basic search response or its public errors. */
export const searchResult = createSearchResult(normalResult);

/** Describes one page of compact list search rows and its landing ambit. */
export const essentialNormalResult = createSearchNormalResult(essentialCardSearchItem).extend({
  ambit,
});

/** Describes one compact list search response with optional server timings. */
export const essentialSearchResult = createSearchResult(essentialNormalResult).extend({
  timing: searchTiming.optional(),
});

/** Carries the compact list fields of one Yu-Gi-Oh! search result. */
export type EssentialCardSearchItem = z.infer<typeof essentialCardSearchItem>;

/** Carries the complete basic fields of one Yu-Gi-Oh! search result. */
export type CardSearchItem = z.infer<typeof cardSearchItem>;

/** Describes one complete basic search page. */
export type NormalResult = z.infer<typeof normalResult>;

/** Wraps one complete basic search page or its errors. */
export type SearchResult = z.infer<typeof searchResult>;

/** Describes one compact list search page. */
export type EssentialNormalResult = z.infer<typeof essentialNormalResult>;

/** Wraps one compact list search page, timings, or its errors. */
export type EssentialSearchResult = z.infer<typeof essentialSearchResult>;
