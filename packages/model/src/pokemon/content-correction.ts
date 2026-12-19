import { z } from 'zod';

/** Source card fields that manual content corrections can override. */
export const pokemonContentCorrectionField = z.enum([
  'card.name',
  'card.englishName',
  'card.cardType',
  'card.rarity',
  'card.regulationMark',
  'card.number.printed',
  'card.number.short',
  'card.releaseDate',
  'card.artists',
  'card.illustrationId',
  'card.species',
  'text.name',
  'text.kind',
  'text.subtype',
  'text.markers',
  'text.stage',
  'text.level',
  'text.evolvesFrom',
  'text.hp',
  'text.types',
  'text.abilities',
  'text.attacks',
  'text.effect',
  'text.rules',
  'text.weakness',
  'text.resistance',
  'text.retreat',
  'text.flavor',
]);

/** Editable fields of one manual content correction before creation or update. */
export const pokemonContentCorrectionDraft = z.strictObject({
  sourceSetId:  z.string().min(1),
  sourceCardId: z.string().min(1),
  field:        pokemonContentCorrectionField,
  value:        z.json(),
  basis:        z.string().min(1),
});

/** One persisted manual content correction shown through the service interface. */
export const pokemonContentCorrection = z.strictObject({
  id:        z.uuid(),
  ...pokemonContentCorrectionDraft.shape,
  enabled:   z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type PokemonContentCorrectionField = z.infer<typeof pokemonContentCorrectionField>;
export type PokemonContentCorrectionDraft = z.infer<typeof pokemonContentCorrectionDraft>;
export type PokemonContentCorrection = z.infer<typeof pokemonContentCorrection>;
