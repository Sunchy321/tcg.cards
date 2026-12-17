import { z } from 'zod';

import { catalog, language } from './basic';
import { card } from './card';

/** Picture identifier assigned by CardCorpus. */
const pictureId = z.string().regex(/^[0-9a-f]{32}$/);

/** Partial calendar date used by source release records. */
const releaseDate = z.string().regex(/^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$/);

const setEraPointer = z.looseObject({
  $kind:       z.literal('era'),
  id:          z.string(),
  name:        z.string(),
  englishName: z.string().optional(),
});

const setLinePointer = z.looseObject({
  $kind: z.literal('line'),
  id:    z.string(),
  name:  z.string(),
  part:  z.string(),
});

const setReleased = z.looseObject({
  date:     releaseDate.optional(),
  inferred: z.literal(true).optional(),
});

const textBlock = z.looseObject({
  text: z.string(),
});

const setPrintRun = z.looseObject({
  edition:  z.string(),
  released: z.looseObject({
    date: releaseDate.optional(),
  }).optional(),
  tell:     textBlock.optional(),
  standard: z.literal(true).optional(),
});

const setVersion = z.looseObject({
  id:       z.string(),
  name:     z.string(),
  released: z.looseObject({
    date: releaseDate.optional(),
  }).optional(),
  image: pictureId.optional(),
});

const distributionPointer = z.looseObject({
  $kind:    z.literal('distribution'),
  id:       z.string(),
  name:     z.string(),
  category: z.string(),
  as:       z.string().optional(),
  region:   z.string().optional(),
});

const setLink = z.looseObject({
  $kind:         z.literal('set'),
  id:            z.string(),
  catalog:       catalog,
  relation:      z.enum(['merged_into', 'equivalent', 'subset_of', 'companion']),
  direction:     z.enum(['incoming', 'outgoing']),
  sameCardCount: z.int().nonnegative(),
});

/** Set fields shared by catalog listings and full set records. */
export const setSummary = z.looseObject({
  id:           z.string(),
  catalog:      catalog,
  name:         z.string(),
  englishName:  z.string(),
  era:          setEraPointer.optional(),
  type:         z.enum(['expansion', 'deck', 'special_expansion', 'box', 'promo', 'prize', 'tie_in', 'energy']),
  language:     language,
  position:     z.int().min(1).optional(),
  line:         setLinePointer.optional(),
  printedTotal: z.int().nonnegative().optional(),
  actualTotal:  z.int().nonnegative().optional(),
  cardCount:    z.int().nonnegative(),
  released:     setReleased.optional(),
  code:         z.string().optional(),
  printedCode:  z.string().nullable().optional(),
  logo:         pictureId.optional(),
  symbol:       pictureId.optional(),
  linkCount:    z.int().nonnegative(),
});

/** One catalog's slim listing of its sets, stored as `sets/{catalog}.json`. */
export const sets = z.looseObject({
  catalog:  catalog,
  setCount: z.int().nonnegative(),
  sets:     z.array(setSummary),
});

/** Complete set record stored as `sets/{set}.json`, including its cards. */
export const set = z.looseObject({
  ...setSummary.shape,
  linkCount:     z.int().nonnegative().optional(),
  description:   textBlock.optional(),
  tell:          textBlock.optional(),
  printRuns:     z.array(setPrintRun).optional(),
  versions:      z.array(setVersion).optional(),
  distributions: z.array(distributionPointer).optional(),
  backImage:     pictureId.optional(),
  links:         z.array(setLink).optional(),
  cards:         z.array(card).optional(),
});

export type SetSummary = z.infer<typeof setSummary>;
export type Sets = z.infer<typeof sets>;
export type CardSet = z.infer<typeof set>;
