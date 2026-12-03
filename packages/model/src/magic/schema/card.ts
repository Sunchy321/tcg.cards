import { z } from 'zod';

import { ambit } from '../../ambit';
import { color, imageType, locale, layout, rarity } from './basic';

export const category = z.enum([
  'advertisement',
  'art',
  'auxiliary',
  'decklist',
  'default',
  'minigame',
  'player',
  'token',
]).describe('category');

export type Category = z.infer<typeof category>;

/** One overall state or a map of states keyed by format ID. */
export const legalities = z.union([
  z.string(),
  z.record(z.string(), z.string()),
]);

export const card = z.strictObject({
  cardId:  z.string(),
  version: z.string().default(''),

  partCount: z.int().min(1).default(1),

  /** Card ambit (ADR 0015) — the magic.cards.ambit column, NOT NULL on the table. */
  ambit,

  name:     z.string(),
  typeline: z.string(),

  manaValue:     z.number(),
  colorIdentity: color,

  keywords:       z.array(z.string()),
  counters:       z.array(z.string()),
  producibleMana: z.string().nullable(),

  tags: z.array(z.string()),

  category: category,

  legalities,

  hasContentWarning: z.boolean().nullable(),

  scryfallOracleId: z.array(z.string()),
});

export const cardLocalization = z.strictObject({
  cardId:  z.string(),
  version: z.string().default(''),
  locale,
  source:  z.string().default(''),

  name:     z.string(),
  rubyName: z.string().nullable().optional(),
  typeline: z.string(),
});

export const cardPart = z.strictObject({
  cardId:    z.string(),
  version:   z.string().default(''),
  partIndex: z.int().min(0),

  name:     z.string(),
  typeline: z.string(),
  text:     z.string(),

  /** Braced mana tokens in printed order (`{2}{C}{C}{C}{2}`). */
  cost:           z.string().nullable(),
  manaValue:      z.number().nullable(),
  color:          color.nullable(),
  colorIndicator: color.nullable(),

  typeSuper: z.array(z.string()).nullable(),
  typeMain:  z.array(z.string()),
  typeSub:   z.array(z.string()).nullable(),

  power:        z.string().nullable(),
  toughness:    z.string().nullable(),
  loyalty:      z.string().nullable(),
  defense:      z.string().nullable(),
  handModifier: z.string().nullable(),
  lifeModifier: z.string().nullable(),
});

export const cardPartLocalization = z.strictObject({
  cardId:    z.string(),
  version:   z.string().default(''),
  locale,
  source:    z.string().default(''),
  partIndex: z.int().min(0),

  name:     z.string(),
  typeline: z.string(),
  text:     z.string(),

  rubyName: z.string().nullable().optional(),
});

export const cardLocalizationAuthority = z.strictObject({
  cardId:  z.string(),
  version: z.string().default(''),
  locale,
  source:  z.string().default(''),

  name:      z.string(),
  typeline:  z.string(),
  text:      z.string(),
  partCount: z.int().min(1),

  sourceSet:         z.string().nullable(),
  sourceNumber:      z.string().nullable(),
  sourceReleaseDate: z.string().nullable(),
});

export const cardView = z.strictObject({
  cardId:    z.string(),
  version:   z.string(),
  locale,
  source:    z.string(),
  partIndex: z.int().min(0),

  card:             card.omit({ cardId: true, version: true }),
  localization:     cardLocalization.omit({ cardId: true, version: true, locale: true, source: true }),
  part:             cardPart.omit({ cardId: true, version: true, partIndex: true }),
  partLocalization: cardPartLocalization.omit({ cardId: true, version: true, partIndex: true, locale: true, source: true }),
});

export const cardProfile = z.strictObject({
  cardId: z.string(),

  localization: z.strictObject({
    locale: z.string(),
    name:   z.string(),
  }).array(),

  versions: z.strictObject({
    lang:        locale,
    set:         z.string(),
    number:      z.string(),
    rarity,
    layout,
    imageType,
    releaseDate: z.string(),
  }).array(),
});

export type Card = z.infer<typeof card>;
export type CardLocalization = z.infer<typeof cardLocalization>;
export type CardPart = z.infer<typeof cardPart>;
export type CardPartLocalization = z.infer<typeof cardPartLocalization>;
export type CardLocalizationAuthority = z.infer<typeof cardLocalizationAuthority>;

export type CardView = z.infer<typeof cardView>;
export type CardProfile = z.infer<typeof cardProfile>;
