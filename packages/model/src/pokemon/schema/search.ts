import z from 'zod';

import {
  createSearchNormalResult,
  createSearchResult,
  searchInput,
  searchTiming,
} from '#search/schema';

import { ambit } from '../../ambit';
import { locale } from './basic';
import { card, cardLocalization, kind } from './card';
import { pieceFormat, print } from './print';

/** Compact self-hosted list image retained for one display candidate print. */
export const searchPrintImage = z.strictObject({
  key:    z.string().nullable(),
  width:  z.int().positive().nullable(),
  height: z.int().positive().nullable(),
});

/** Summary of the display print returned with compact search rows. */
export const searchPrintSummary = z.strictObject({
  set:            z.string().min(1),
  setCode:        z.string().nullable(),
  setName:        z.string().nullable(),
  number:         print.shape.number,
  lang:           locale,
  rarity:         print.shape.rarity,
  regulationMark: print.shape.regulationMark,
  stamp:          print.shape.stamp,
  edition:        print.shape.edition,
  releaseDate:    print.shape.releaseDate,
  pieceFormat:    pieceFormat.nullable(),
  image:          searchPrintImage,
});

const cardSearchBaseShape = {
  cardId:   card.shape.cardId,
  ambit,
  locale:   locale.nullable(),
  name:     z.string().nullable(),
  rubyName: z.string().nullable(),
  kind,
  subtype:  card.shape.subtype,
  markers:  card.shape.markers,
  stage:    card.shape.stage,
  level:    card.shape.level,
  hp:       card.shape.hp,
  types:    card.shape.types,
  retreat:  card.shape.retreat,
};

/** Carries the card fields needed to render one compact list search item. */
export const essentialCardSearchItem = z.strictObject({
  ...cardSearchBaseShape,
  print: searchPrintSummary,
});

/** Carries the complete search row for one Pokémon card and its display print. */
export const cardSearchItem = z.strictObject({
  ...cardSearchBaseShape,
  card,
  localization: cardLocalization.nullable(),
  print,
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

/** Shared input shape for the Pokémon site search procedures. */
export const pokemonSearchInput = searchInput.extend({
  lang:    locale.default('en'),
  orderBy: z.string().default('name+'),
});

/** Carries the compact list fields of one Pokémon search result. */
export type EssentialCardSearchItem = z.infer<typeof essentialCardSearchItem>;

/** Carries the complete search row of one Pokémon card. */
export type CardSearchItem = z.infer<typeof cardSearchItem>;

/** Describes one page of complete search rows and its landing ambit. */
export type NormalResult = z.infer<typeof normalResult>;

/** Wraps one complete search page or its public errors. */
export type SearchResult = z.infer<typeof searchResult>;

/** Describes one page of compact search rows and its landing ambit. */
export type EssentialNormalResult = z.infer<typeof essentialNormalResult>;

/** Wraps one compact search page, its timings, or its public errors. */
export type EssentialSearchResult = z.infer<typeof essentialSearchResult>;

/** Shared input shape for the Pokémon site search procedures. */
export type PokemonSearchInput = z.infer<typeof pokemonSearchInput>;
