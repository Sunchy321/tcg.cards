import { z } from 'zod';

/** Lifecycle of one Pokémon domain publication batch. */
export const pokemonPublishStatus = z.enum(['planning', 'applying', 'completed', 'failed']);

/** Row-change counts reported for one Pokémon domain publication batch. */
export const pokemonPublishCounts = z.strictObject({
  totalRowCount:     z.int().nonnegative(),
  changedRowCount:   z.int().nonnegative(),
  insertedRowCount:  z.int().nonnegative(),
  updatedRowCount:   z.int().nonnegative(),
  unchangedRowCount: z.int().nonnegative(),
});

/** Latest state of one Pokémon domain publication batch shown to maintainers. */
export const pokemonPublishReport = z.strictObject({
  batchId:              z.string().min(1),
  game:                 z.string().min(1),
  target:               z.string().min(1),
  targetFingerprint:    z.string().min(1),
  manifestHash:         z.string().min(1),
  previousManifestHash: z.string().min(1).nullable(),
  status:               pokemonPublishStatus,
  error:                z.string().nullable(),
  ...pokemonPublishCounts.shape,
  createdAt:            z.string(),
  completedAt:          z.string().nullable(),
  pendingRowCount:      z.int().nonnegative().optional(),
});

/** Publication history and unfinished batch state for one selected target. */
export const pokemonPublishState = z.strictObject({
  incomplete: pokemonPublishReport.nullable(),
  batches:    z.array(pokemonPublishReport),
});

export type PokemonPublishStatus = z.infer<typeof pokemonPublishStatus>;
export type PokemonPublishCounts = z.infer<typeof pokemonPublishCounts>;
export type PokemonPublishReport = z.infer<typeof pokemonPublishReport>;
export type PokemonPublishState = z.infer<typeof pokemonPublishState>;
