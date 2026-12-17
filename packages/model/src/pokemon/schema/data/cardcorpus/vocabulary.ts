import { z } from 'zod';

import { catalog, language, vocabularyEntry } from './basic';

/** Rarity tier identifier used by rarity entries. */
export const rarityTierId = z.enum([
  'promo',
  'common',
  'uncommon',
  'rare',
  'holo',
  'ultra',
  'chase',
  'top_chase',
]);

/** Vocabulary entry for a variant's role, optionally describing its group. */
export const roleEntry = z.looseObject({
  ...vocabularyEntry.shape,
  description: z.string().optional(),
});

/** Vocabulary entry paired with a sort order. */
export const orderedEntry = z.looseObject({
  ...vocabularyEntry.shape,
  order: z.int().min(1).optional(),
});

/** Vocabulary entry for an edition with its optional mark and order. */
export const editionEntry = z.looseObject({
  ...vocabularyEntry.shape,
  mark:  z.literal('first_edition').optional(),
  order: z.int().min(1).optional(),
});

/** Vocabulary entry for a rarity linking it to a rarity tier. */
export const rarityEntry = z.looseObject({
  ...vocabularyEntry.shape,
  tier: rarityTierId.optional(),
});

/** Vocabulary entry for a rarity tier with its sorting rank. */
export const rarityTierEntry = z.looseObject({
  ...vocabularyEntry.shape,
  rank: z.int().nonnegative().optional(),
});

/** Vocabulary entry for a catalog with its language and display order. */
export const catalogEntry = z.looseObject({
  ...vocabularyEntry.shape,
  short:    z.string().optional(),
  language: language.optional(),
  order:    z.int().min(1).optional(),
});

/** Vocabulary entry for a language with its catalog and mark metadata. */
export const languageEntry = z.looseObject({
  ...vocabularyEntry.shape,
  catalog:        catalog.optional(),
  codeMark:       z.string().optional(),
  codeMarkJoined: z.literal(true).optional(),
});

/** Vocabulary entry for a set link with its incoming label. */
export const setLinkEntry = z.looseObject({
  ...vocabularyEntry.shape,
  incoming: z.string().optional(),
});

/** Vocabulary entry for a card printed in pieces with its positions. */
export const pieceEntry = z.looseObject({
  ...vocabularyEntry.shape,
  positions: z.string().array().optional(),
});

/** Complete CardCorpus vocabulary keyed by vocabulary axis. */
export const vocabulary = z.looseObject({
  role:         z.record(z.string(), roleEntry),
  differs:      z.record(z.string(), vocabularyEntry),
  finish:       z.record(z.string(), vocabularyEntry),
  material:     z.record(z.string(), vocabularyEntry),
  edition:      z.record(z.string(), editionEntry),
  stamp:        z.record(z.string(), vocabularyEntry),
  errorState:   z.record(z.string(), vocabularyEntry),
  distribution: z.record(z.string(), orderedEntry),
  rarity:       z.record(z.string(), rarityEntry),
  rarityTier:   z.record(z.string(), rarityTierEntry),
  catalog:      z.record(z.string(), catalogEntry),
  language:     z.record(z.string(), languageEntry),
  setType:      z.record(z.string(), vocabularyEntry),
  setLink:      z.record(z.string(), setLinkEntry),
  cardType:     z.record(z.string(), orderedEntry),
  piece:        z.record(z.string(), pieceEntry),
});

export type RarityTierId = z.infer<typeof rarityTierId>;
export type RoleEntry = z.infer<typeof roleEntry>;
export type OrderedEntry = z.infer<typeof orderedEntry>;
export type EditionEntry = z.infer<typeof editionEntry>;
export type RarityEntry = z.infer<typeof rarityEntry>;
export type RarityTierEntry = z.infer<typeof rarityTierEntry>;
export type CatalogEntry = z.infer<typeof catalogEntry>;
export type LanguageEntry = z.infer<typeof languageEntry>;
export type SetLinkEntry = z.infer<typeof setLinkEntry>;
export type PieceEntry = z.infer<typeof pieceEntry>;
export type Vocabulary = z.infer<typeof vocabulary>;
