import { z } from 'zod';

import { catalog, language } from './basic';

/** Picture identifier assigned by CardCorpus. */
const pictureId = z.string().regex(/^[0-9a-f]{32}$/);

/** Partial calendar date used by source release records. */
const releaseDate = z.string().regex(/^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$/);

/** Pointer to another variant in the same or a related card. */
export const variantPointer = z.looseObject({
  $kind:    z.literal('variant'),
  set:      z.string(),
  card:     z.string(),
  id:       z.string(),
  relation: z.literal('original').optional(),
});

/** Pointer to the painting a card prints. */
export const paintingPointer = z.looseObject({
  $kind: z.literal('painting'),
  id:    z.string(),
});

/** Pointer to the play group sharing the same game effect. */
export const playPointer = z.looseObject({
  $kind: z.literal('play'),
  id:    z.string(),
});

const artistPointer = z.looseObject({
  $kind: z.literal('artist'),
  id:    z.string(),
  name:  z.string(),
});

const speciesForm = z.looseObject({
  id:   z.string(),
  name: z.string(),
});

const speciesPointer = z.looseObject({
  $kind: z.literal('species'),
  id:    z.int().min(1),
  name:  z.string(),
  forms: z.array(speciesForm).min(1).optional(),
});

const characterPointer = z.looseObject({
  $kind: z.literal('character'),
  id:    z.string(),
  name:  z.string(),
  role:  z.enum(['subject', 'owner']),
});

const cardPointer = z.looseObject({
  $kind: z.literal('card'),
  set:   z.string(),
  id:    z.string(),
});

const setVersionPointer = z.looseObject({
  $kind: z.literal('set-version'),
  set:   z.string(),
  id:    z.string(),
});

const distributionPointer = z.looseObject({
  $kind:    z.literal('distribution'),
  id:       z.string(),
  name:     z.string(),
  category: z.string(),
  as:       z.string().optional(),
  region:   z.string().optional(),
});

const pictureFront = z.looseObject({
  image:     pictureId,
  of:        variantPointer.optional(),
  watermark: z.string().optional(),
});

const pictureBack = z.looseObject({
  image: pictureId,
});

const picture = z.looseObject({
  front:     pictureFront.optional(),
  back:      pictureBack.optional(),
  oversized: z.literal(true).optional(),
});

const variantAxes = z.looseObject({
  edition:    z.string().optional(),
  finish:     z.string().optional(),
  material:   z.string().optional(),
  stamp:      z.string().optional(),
  errorState: z.string().optional(),
  serialCode: z.string().optional(),
});

const differedVariantAxes = z.looseObject({
  edition:    z.string().optional(),
  finish:     z.string().optional(),
  material:   z.string().optional(),
  stamp:      z.string().optional(),
  errorState: z.string().optional(),
  serialCode: z.string().optional(),
}).refine(value => Object.keys(value).length > 0, {
  message: '差异轴不能为空对象',
});

const textBlock = z.looseObject({
  text: z.string(),
});

const cardNumber = z.looseObject({
  printed: z.string().optional(),
  short:   z.string(),
});

const cardReleased = z.looseObject({
  date:     releaseDate.optional(),
  sort:     z.string(),
  inferred: z.literal(true).optional(),
});

const cardLegality = z.looseObject({
  standard: z.enum(['legal', 'banned', 'notLegal']),
  expanded: z.enum(['legal', 'banned', 'notLegal']),
});

const cardTell = z.looseObject({
  text: z.string().nullable(),
});

const piece = z.looseObject({
  format:   z.enum(['v_union', 'legend']),
  position: z.int().min(1),
  cards:    z.array(cardPointer).min(2),
});

/** One physical variant of a card, such as a finish, stamp or print run. */
export const variant = z.looseObject({
  id:                  z.string(),
  name:                z.string(),
  role:                z.enum(['standard', 'print_run', 'parallel', 'serial_code', 'special', 'error', 'test', 'oversized']),
  finish:              z.string().optional(),
  material:            z.string().optional(),
  edition:             z.string().optional(),
  serialCode:          z.string().regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/).optional(),
  serialCodeVariantOf: variantPointer.optional(),
  stamp:               z.string().optional(),
  errorState:          z.string().optional(),
  eReaderStrip:        z.enum(['dot_code', 'holo_bars', 'blank']).optional(),
  editionMark:         z.literal('first_edition').optional(),
  printRun:            z.string().optional(),
  differsFromStandard: differedVariantAxes.optional(),
  tell:                textBlock.optional(),
  picture:             z.looseObject({
    front: pictureFront.optional(),
    back:  pictureBack.optional(),
  }).optional(),
  description:   textBlock.optional(),
  distributions: z.array(distributionPointer).optional(),
});

/** Card fields shared by catalog listings and full set records. */
export const cardSummary = z.looseObject({
  $kind:           z.literal('card'),
  set:             z.string(),
  id:              z.string(),
  name:            z.string(),
  englishName:     z.string().optional(),
  subtitle:        z.string().optional(),
  englishSubtitle: z.string().optional(),
  number:          cardNumber.optional(),
  rarity:          z.string().nullable().optional(),
  cardType:        z.enum(['pokemon', 'trainer', 'energy']).optional(),
  language:        language,
  released:        cardReleased,
  credit:          z.string().optional(),
  artists:         z.array(artistPointer).min(1).optional(),
  species:         z.array(speciesPointer).min(1).optional(),
  picture:         picture.optional(),
  defaultVariant:  z.string(),
  painting:        paintingPointer.optional(),
});

/** Complete card record stored inside a set file, including every variant. */
export const card = z.looseObject({
  ...cardSummary.shape,
  regulationMark:    z.string().regex(/^[A-Z]$/).optional(),
  legality:          cardLegality.optional(),
  description:       textBlock.optional(),
  tell:              cardTell.optional(),
  eReaderLayout:     z.enum(['e_card', 'ex']).optional(),
  characters:        z.array(characterPointer).min(1).optional(),
  differsInSet:      variantAxes.optional(),
  printVersion:      z.int().min(1).optional(),
  onlyInSetVersions: z.array(setVersionPointer).min(1).optional(),
  pieces:            piece.optional(),
  variants:          z.array(variant).min(1),
  printRuns:         z.array(variantPointer).optional(),
  play:              playPointer.optional(),
});

/** Slim card entry used by one catalog's `cards/{catalog}.json` lookup list. */
export const cardListItem = z.looseObject({
  $kind:           z.literal('card'),
  set:             z.string(),
  id:              z.string(),
  name:            z.string(),
  englishName:     z.string().optional(),
  subtitle:        z.string().optional(),
  englishSubtitle: z.string().optional(),
  number:          cardNumber.optional(),
  rarity:          z.string().nullable().optional(),
  cardType:        z.enum(['pokemon', 'trainer', 'energy']).optional(),
  language:        language,
  released:        z.looseObject({ date: releaseDate }).optional(),
  picture:         z.looseObject({
    front: z.looseObject({ image: pictureId }),
  }).optional(),
});

/** One catalog's complete slim card list, stored as `cards/{catalog}.json`. */
export const cards = z.looseObject({
  catalog:   catalog,
  cardCount: z.int().nonnegative(),
  cards:     z.array(cardListItem),
});

export type CardVariant = z.infer<typeof variant>;
export type CardSummary = z.infer<typeof cardSummary>;
export type Card = z.infer<typeof card>;
export type CardListItem = z.infer<typeof cardListItem>;
export type Cards = z.infer<typeof cards>;
