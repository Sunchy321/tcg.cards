import { z } from 'zod';

import { locale } from './schema/basic';
import { card, cardLocalization } from './schema/card';
import { externalLinkPlatform } from './schema/external-link';
import { pieceFormat, print } from './schema/print';
import { set } from './schema/set';
import { species, speciesLocalization } from './schema/species';

/** Pixel dimensions of one stored card image. */
export const cardImageDimensions = z.strictObject({
  width:  z.int().min(1),
  height: z.int().min(1),
});

/** Content-addressed self-hosted resource keys for one print's front images. */
export const cardImageResources = z.strictObject({
  defaultKey:        z.string().nullable(),
  finishKeys:        z.record(z.string(), z.string().nullable()),
  defaultDimensions: cardImageDimensions.nullable(),
  finishDimensions:  z.record(z.string(), cardImageDimensions.nullable()),
});

/** Complete self-hosted image URLs returned by the standalone JSON endpoints. */
export const fullCardImageResources = z.strictObject({
  default:           z.string().nullable(),
  finishes:          z.record(z.string(), z.string().nullable()),
  defaultDimensions: cardImageDimensions.nullable(),
  finishDimensions:  z.record(z.string(), cardImageDimensions.nullable()),
});

/** One external card lookup search link generated from card data. */
export const cardLink = z.strictObject({
  platform: externalLinkPlatform,
  url:      z.string(),
});

/** Pokédex species, its forms and localized species names. */
export const speciesDetail = species.extend({
  localization: speciesLocalization.array(),
});

/** One other printing shown in the version switcher summary. */
export const printVersionSummary = z.strictObject({
  set:            z.string().min(1),
  setName:        z.string().nullable(),
  setCode:        z.string().nullable(),
  setReleaseDate: z.iso.date().nullable(),
  number:         z.string().min(1),
  lang:           locale,
  rarity:         z.string().nullable(),
  releaseDate:    z.iso.date().nullable(),
  stamp:          z.string().nullable(),
  illustrationId: z.string().nullable(),
  finishes:       z.string().array(),
});

/** Whether one language has standard text and/or any print for this card. */
export const cardLocaleAvailability = z.strictObject({
  locale,
  text:  z.boolean(),
  print: z.boolean(),
});

/** One piece in a multi-card print group with its local resource keys. */
export const cardPieceBase = z.strictObject({
  format:   pieceFormat,
  position: z.int().min(1),
  set:      z.string().min(1),
  number:   z.string().min(1),
  lang:     locale,
});

/** One piece returned by the aggregate query using self-hosted resource keys. */
export const cardPiece = cardPieceBase.extend({
  images: cardImageResources,
});

/** One piece returned by the standalone print JSON using complete CDN URLs. */
export const printPiece = cardPieceBase.extend({
  images: fullCardImageResources,
});

/** Aggregate detail query input. */
export const cardFuzzyInput = z.strictObject({
  cardId: z.string().min(1),
  locale,
  set:    z.string().min(1).optional(),
  number: z.string().min(1).optional(),
});

/** Aggregate detail response shared by the page and the fuzzy procedure. */
export const cardFuzzyResult = z.strictObject({
  card,
  localization: cardLocalization.nullable(),
  print,
  set,
  images:       cardImageResources,
  pieces:       cardPiece.array(),
  species:      speciesDetail.array(),
  versions:     printVersionSummary.array(),
  locales:      cardLocaleAvailability.array(),
  links:        cardLink.array(),
});

/** Exact card JSON query input; no fallback is applied. */
export const cardDetailInput = z.strictObject({
  cardId: z.string().min(1),
  locale,
});

/** Exact card JSON response with one language's standard wording. */
export const cardDetail = z.strictObject({
  card,
  localization: cardLocalization,
});

/** Exact print JSON query input; no fallback is applied. */
export const printDetailInput = z.strictObject({
  cardId: z.string().min(1),
  set:    z.string().min(1),
  number: z.string().min(1),
  lang:   locale,
});

/** Exact print JSON response with complete self-hosted image URLs. */
export const printDetail = z.strictObject({
  print,
  images: fullCardImageResources,
  pieces: printPiece.array(),
});

export type CardImageDimensions = z.infer<typeof cardImageDimensions>;
export type CardImageResources = z.infer<typeof cardImageResources>;
export type FullCardImageResources = z.infer<typeof fullCardImageResources>;
export type CardLink = z.infer<typeof cardLink>;
export type SpeciesDetail = z.infer<typeof speciesDetail>;
export type PrintVersionSummary = z.infer<typeof printVersionSummary>;
export type CardLocaleAvailability = z.infer<typeof cardLocaleAvailability>;
export type CardPiece = z.infer<typeof cardPiece>;
export type PrintPiece = z.infer<typeof printPiece>;
export type CardFuzzyInput = z.infer<typeof cardFuzzyInput>;
export type CardFuzzyResult = z.infer<typeof cardFuzzyResult>;
export type CardDetailInput = z.infer<typeof cardDetailInput>;
export type CardDetail = z.infer<typeof cardDetail>;
export type PrintDetailInput = z.infer<typeof printDetailInput>;
export type PrintDetail = z.infer<typeof printDetail>;
