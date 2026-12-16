import { z } from 'zod';

import { locale as magicLocale } from './magic/schema/basic';
import { locale as hearthstoneLocale } from './hearthstone/schema/basic';
import { locale as pokemonLocale } from './pokemon/schema/basic';

export const locale = z.enum(['en', 'zhs']);

export const globalConfig = z.strictObject({
  lang:         locale.default('zhs'),
  gameLocales:  z.record(z.string(), z.string()).default({}),
  theme:        z.enum(['light', 'dark', 'auto']).default('auto'),
  searchLayout: z.enum(['grid', 'list', 'table']).default('grid'),
}).strip();

export type GlobalConfig = z.infer<typeof globalConfig>;

export const magicConfig = z.strictObject({
  locale:       magicLocale.default('en'),
  searchLayout: z.enum(['grid', 'list', 'table']).default('grid'),
}).strip();

export type MagicConfig = z.infer<typeof magicConfig>;

export const hearthstoneConfig = z.strictObject({
  locale:             hearthstoneLocale.default('zhs'),
  searchLayout:       z.enum(['grid', 'list', 'table']).default('grid'),
  announcementLayout: z.enum(['compact', 'full']).default('compact'),
}).strip();

export type HearthstoneConfig = z.infer<typeof hearthstoneConfig>;

export const pokemonConfig = z.strictObject({
  locale:       pokemonLocale.default('en'),
  searchLayout: z.enum(['grid', 'list', 'table']).default('grid'),
}).strip();

export type PokemonConfig = z.infer<typeof pokemonConfig>;

/** Card languages available from Yu-Gi-Oh! card data sources. */
export const yugiohLocale = z.enum(['ja', 'en', 'zhs', 'ae', 'ko', 'fr', 'de', 'it', 'es', 'pt']);

/** Identifies a supported Yu-Gi-Oh! card language. */
export type YugiohLocale = z.infer<typeof yugiohLocale>;

/** Lists translation sources available for each Yu-Gi-Oh! card language. */
export const yugiohDefaultSourceOrders: Record<YugiohLocale, string[]> = {
  ja:  [''],
  en:  ['', 'babelcdb'],
  zhs: ['ygopro', '', 'nwbbs', 'cnocg', 'md'],
  ae:  [''],
  ko:  [''],
  fr:  [''],
  de:  [''],
  it:  [''],
  es:  [''],
  pt:  [''],
};

/** Returns a valid saved source order followed by sources added in the future. */
export function yugiohSourceOrderFor(
  locale: YugiohLocale,
  configured: Partial<Record<YugiohLocale, string[]>> = {},
): string[] {
  const available = yugiohDefaultSourceOrders[locale];
  const saved = configured[locale] ?? [];
  const validSaved = saved.filter(source => available.includes(source));

  return [...new Set([...validSaved, ...available])];
}

/** Stores the preferred card language, source order, and search layout. */
export const yugiohConfig = z.strictObject({
  locale:       yugiohLocale.default('ja'),
  sourceOrder:  z.record(z.string(), z.array(z.string())).default({}),
  searchLayout: z.enum(['grid', 'list', 'table']).default('grid'),
}).strip();

/** Stores Yu-Gi-Oh! card preferences for one user. */
export type YugiohConfig = z.infer<typeof yugiohConfig>;
