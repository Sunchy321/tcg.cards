import { z } from 'zod';

import { catalog } from './basic';
import { cardSummary } from './card';

const role = z.enum(['subject', 'owner']);

/** How a character appears on one card: as its subject, owner of its Pokémon, or both. */
const characterRoles = z.array(role).min(1).max(2).refine(
  values => new Set(values).size === values.length,
  { message: '人物身份不能重复' },
);

/** One character listed in `characters.json` with card counts and available catalog lists. */
export const characterSummary = z.looseObject({
  id:        z.string(),
  name:      z.string(),
  cardCount: z.int().nonnegative(),
  catalogs:  z.array(catalog).optional(),
});

/** Complete `characters.json` character listing. */
export const characters = z.looseObject({
  characterCount: z.int().nonnegative(),
  characters:     z.array(characterSummary),
});

/** Card summary with the roles the character has on that card. */
export const characterCard = z.looseObject({
  ...cardSummary.shape,
  roles: characterRoles,
});

/** Card summary list for one character in one catalog stored as `characters/{catalog}/{id}.json`. */
export const character = z.looseObject({
  id:      z.string(),
  name:    z.string(),
  catalog: catalog,
  cards:   z.array(characterCard),
});

export type CharacterSummary = z.infer<typeof characterSummary>;
export type Characters = z.infer<typeof characters>;
export type CharacterCard = z.infer<typeof characterCard>;
export type Character = z.infer<typeof character>;
