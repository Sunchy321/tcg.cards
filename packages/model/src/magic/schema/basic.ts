import { z } from 'zod';

export const id = 'magic';

export const birthday = '1993-08-05';

export const mainLocale = z.enum(['en', 'zhs', 'zht', 'de', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'es']).describe('mainLocale');

export const locale = z.enum([...mainLocale.options, 'ph', 'he', 'ar', 'sa', 'grc', 'la', 'qya', 'dw', 'tlh']).describe('locale');

export const specificManaSymbols = [
  'W', 'U', 'B', 'R', 'G', 'C', 'X', 'Y', 'Z',
  'W/U', 'U/B', 'B/R', 'R/G', 'G/W', 'W/B', 'U/R', 'B/G', 'R/W', 'G/U',
  '2/W', '2/U', '2/B', '2/R', '2/G', 'W/P', 'U/P', 'B/P', 'R/P', 'G/P', 'C/P',
  'W/U/P', 'U/B/P', 'B/R/P', 'R/G/P', 'G/W/P', 'W/B/P', 'U/R/P', 'B/G/P', 'R/W/P', 'G/U/P',
  'C/W', 'C/U', 'C/B', 'C/R', 'C/G',
  'S', 'HW', 'HR',
  'D', 'L',
];

export const manaSymbols = [
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
  '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  'H1', '100', '100000', 'INF',
  ...specificManaSymbols,
];

export const symbols = [...manaSymbols, 'T', 'Q', 'H', 'E', 'A', 'P', 'PW', 'CHAOS', 'TK'];

/** Format choices ordered by paper, online, community adoption, and historical use. */
export const formatGroups = [
  ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'commander'],
  ['historic', 'timeless', 'alchemy', 'brawl', 'competitive-brawl', 'standard-brawl'],
  ['duelcommander', 'premodern', 'old-school', 'canadian-highlander', 'pauper-commander'],
  ['oathbreaker', 'penny', 'gladiator', 'predh', 'tiny-leader-reborn', 'pauper-duelcommander', 'conquest'],
  ['extended', 'explorer', 'commander1v1', 'leviathan-commander'],
];

export const formats = formatGroups.flat();

export const colors = ['W', 'U', 'B', 'R', 'G', 'O', 'P'];

export const color = z.string();

export const rarity = z.enum(['bonus', 'common', 'mythic', 'rare', 'special', 'uncommon']).describe('Rarity');

export const layout = z.enum([
  'adventure', 'aftermath', 'art_back_token', 'augment', 'battle', 'case',
  'class', 'combined', 'double_faced', 'emblem', 'flip', 'flip_token_bottom',
  'flip_token_top', 'host', 'leveler', 'meld', 'modal_dfc', 'multipart',
  'mutate', 'normal', 'planar', 'prepare', 'prototype', 'reversible_card',
  'saga', 'scheme', 'split', 'split_arena', 'token', 'transform',
  'transform_token', 'vanguard',
]).describe('Layout');

export const imageType = z.enum(['webp', 'jpg', 'png']).describe('ImageType');

export type MainLocale = z.infer<typeof mainLocale>;
export type Locale = z.infer<typeof locale>;
export type Color = z.infer<typeof color>;
export type Rarity = z.infer<typeof rarity>;
export type Layout = z.infer<typeof layout>;
export type ImageType = z.infer<typeof imageType>;
