import { z } from 'zod';

import { locale } from './basic';
import { ability, attack, card, cardLocalization, moveLocalization } from './card';
import { species, speciesForm } from './species';

// Reprints can differ in both printed values and move order. Keep each
// move's wording with its printed values independently of the standard text.
export const printedText = z.strictObject({
  ...card.omit({ cardId: true, ambit: true }).shape,
  ...cardLocalization.omit({ cardId: true, locale: true, abilities: true, attacks: true }).shape,
  abilities: ability.extend(moveLocalization.shape).array(),
  attacks:   attack.extend(moveLocalization.shape).array(),
  level:     card.shape.level.optional(),
  flavor:    z.string().nullable().optional(),
});

export const printSpecies = z.strictObject({
  id:    species.shape.dex,
  forms: speciesForm.shape.id.array(),
});

export const finish = z.string().min(1);

/** Pixel dimensions of one stored card image. */
export const cardImageDimensions = z.strictObject({
  width:  z.int().min(1),
  height: z.int().min(1),
});

/** Content-addressed self-hosted resource keys for one print's front images. */
export const cardImageResources = z.strictObject({
  defaultKey:        z.string().nullable(),
  finishKeys:        z.record(finish, z.string().nullable()),
  defaultDimensions: cardImageDimensions.nullable(),
  finishDimensions:  z.record(finish, cardImageDimensions.nullable()),
});

export const pieceFormat = z.enum(['legend', 'v_union']);

// Counterparts stay within one Card but can cross sets and collector numbers.
// The number includes the disambiguating dagger for same-number variants.
export const printReference = z.strictObject({
  set:    z.string().min(1),
  number: z.string().min(1),
  lang:   locale,
});

export const print = printReference.extend({
  cardId:      card.shape.cardId,
  releaseDate: z.iso.date().nullable(),
  rarity:      z.string().nullable(),

  regulationMark: z.string().nullable(),
  stamp:          z.string().nullable(),
  edition:        z.string().nullable(),
  editionMark:    z.string().nullable().optional(),
  material:       z.string().nullable().optional(),
  errorState:     z.string().nullable().optional(),
  serialCode:     z.string().nullable().optional(),
  printRun:       z.string().nullable().optional(),
  eReaderStrip:   z.string().nullable().optional(),
  artists:        z.string().array(),
  illustrationId: z.string().nullable(),

  species:      printSpecies.array(),
  printedText:  printedText.nullable(),
  counterparts: printReference.array(),

  finishes:       finish.array(),
  // A finish can share the default picture or supply its own.
  image:          z.string().nullable(),
  finishImages:   z.record(finish, z.string()),
  imageResources: cardImageResources,

  pieceGroupId:  z.string().min(1).nullable(),
  pieceFormat:   pieceFormat.nullable(),
  piecePosition: z.int().min(1).nullable(),
});

/** The actual text and values on one printing, including pre-errata wording. */
export type PrintedText = z.infer<typeof printedText>;
/** A species and the forms associated with a specific print. */
export type PrintSpecies = z.infer<typeof printSpecies>;
/** A surface treatment available on a print. */
export type Finish = z.infer<typeof finish>;
/** Pixel dimensions of one stored card image. */
export type CardImageDimensions = z.infer<typeof cardImageDimensions>;
/** Content-addressed self-hosted resource keys for one print's front images. */
export type CardImageResources = z.infer<typeof cardImageResources>;
/** Format of a card printed in pieces. */
export type PieceFormat = z.infer<typeof pieceFormat>;
/** A print locator within a card. */
export type PrintReference = z.infer<typeof printReference>;
/** One language printing with its own artwork, text and available finishes. */
export type Print = z.infer<typeof print>;
