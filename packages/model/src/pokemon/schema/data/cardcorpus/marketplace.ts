import { z } from 'zod';

/** External catalog whose card identifiers CardCorpus pairs with its own. */
export const externalIdPlatform = z.enum([
  'pokemontcg-io',
  'tcgdex',
  'tcgplayer',
  'cardmarket',
]);

/** Pointer from an external card id to the CardCorpus card or variant it pairs with. */
export const externalIdPointer = z.looseObject({
  $kind: z.enum(['card', 'variant']),
  set:   z.string(),
  id:    z.string(),
  card:  z.string().optional(),
}).refine(
  value => value.$kind === 'card' || typeof value.card === 'string',
  { message: '变体指针缺少卡牌标识' },
);

/** Paired external card ids keyed by the external identifier. */
export const externalIds = z.looseObject({
  cardCount: z.int().nonnegative(),
  cards:     z.record(z.string(), externalIdPointer),
});

/** Paired TCGdex card ids keyed by TCGdex language code and then external identifier. */
export const tcgdexExternalIds = z.looseObject({
  cardCount: z.int().nonnegative(),
  cards:     z.record(z.string(), z.record(z.string(), externalIdPointer)),
});

/** External card ids known not to pair with any CardCorpus card, with their reasons. */
export const unpairedIds = z.looseObject({
  checkedCount: z.int().nonnegative(),
  notYetCount:  z.int().nonnegative(),
  checked:      z.record(z.string(), z.string()),
  notYet:       z.record(z.string(), z.string()),
});

/** TCGdex ids known not to pair with any CardCorpus card, keyed by language code. */
export const tcgdexUnpairedIds = z.looseObject({
  checkedCount: z.int().nonnegative(),
  notYetCount:  z.int().nonnegative(),
  checked:      z.record(z.string(), z.record(z.string(), z.string())),
  notYet:       z.record(z.string(), z.record(z.string(), z.string())),
});

/** TCGplayer product and price subtype that price one variant. */
export const marketplaceTcgplayerVariant = z.looseObject({
  product: z.int().nonnegative(),
  subtype: z.string(),
});

/** Cardmarket product that prices one variant. */
export const marketplaceCardmarketVariant = z.looseObject({
  product:     z.int().nonnegative(),
  reverseHolo: z.literal(true).optional(),
});

/** Marketplace products that price one variant of a card. */
export const marketplaceVariant = z.looseObject({
  tcgplayer:  marketplaceTcgplayerVariant.optional(),
  cardmarket: marketplaceCardmarketVariant.optional(),
});

/** Marketplace products that sell one card and each of its variants. */
export const marketplaceCard = z.looseObject({
  tcgplayer:  z.array(z.int().nonnegative()).optional(),
  cardmarket: z.array(z.int().nonnegative()).optional(),
  variants:   z.record(z.string(), marketplaceVariant).optional(),
});

/** Complete marketplace file stored as `marketplaces/{set}.json`. */
export const marketplaceSet = z.looseObject({
  set:   z.string(),
  cards: z.record(z.string(), marketplaceCard),
});

/** Listing of sets with marketplace files stored as `marketplaces.json`. */
export const marketplaceSets = z.looseObject({
  sets:   z.array(z.string()),
  hashes: z.record(z.string(), z.string().regex(/^[0-9a-f]{16}$/)),
});

export type ExternalIdPlatform = z.infer<typeof externalIdPlatform>;
export type ExternalIdPointer = z.infer<typeof externalIdPointer>;
export type ExternalIds = z.infer<typeof externalIds>;
export type TcgdexExternalIds = z.infer<typeof tcgdexExternalIds>;
export type UnpairedIds = z.infer<typeof unpairedIds>;
export type TcgdexUnpairedIds = z.infer<typeof tcgdexUnpairedIds>;
export type MarketplaceTcgplayerVariant = z.infer<typeof marketplaceTcgplayerVariant>;
export type MarketplaceCardmarketVariant = z.infer<typeof marketplaceCardmarketVariant>;
export type MarketplaceVariant = z.infer<typeof marketplaceVariant>;
export type MarketplaceCard = z.infer<typeof marketplaceCard>;
export type MarketplaceSet = z.infer<typeof marketplaceSet>;
export type MarketplaceSets = z.infer<typeof marketplaceSets>;
