import { z } from 'zod';

import { locale } from './basic';

export const speciesForm = z.strictObject({
  id:         z.string().min(1),
  name:       z.string(),
  category:   z.string().nullable(),
  generation: z.int().positive(),
});

export const species = z.strictObject({
  dex:        z.int().positive(),
  name:       z.string(),
  generation: z.int().positive(),
  category:   z.string(),
  // Pokédex families and types are independent of TCG evolution rules and types.
  family:     z.string(),
  types:      z.string().array(),
  forms:      speciesForm.array(),
});

export const speciesLocalization = z.strictObject({
  dex:  species.shape.dex,
  locale,
  name: z.string(),
});

/** One named form of a Pokédex species. */
export type SpeciesForm = z.infer<typeof speciesForm>;
/** Pokédex information shared across prints. */
export type Species = z.infer<typeof species>;
/** A localized Pokédex name. */
export type SpeciesLocalization = z.infer<typeof speciesLocalization>;
