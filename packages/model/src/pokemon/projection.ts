import { z } from 'zod';

/** Row-level changes produced by one projection run. */
export const pokemonProjectionCounts = z.strictObject({
  inserted:  z.int().nonnegative(),
  updated:   z.int().nonnegative(),
  deleted:   z.int().nonnegative(),
  unchanged: z.int().nonnegative(),
});

/** One bounded warning sample shown in projection results and history. */
export const pokemonProjectionWarningSample = z.strictObject({
  recordId: z.string(),
  message:  z.string(),
});

/** Warnings grouped by type with a total and at most a bounded sample list. */
export const pokemonProjectionWarningGroup = z.strictObject({
  type:    z.string(),
  total:   z.int().nonnegative(),
  samples: z.array(pokemonProjectionWarningSample),
});

/** Result persisted by the desktop Pokémon projection task. */
export const pokemonProjectionResult = z.strictObject({
  dryRun:               z.boolean(),
  sourceCards:          z.int().nonnegative(),
  sourceSets:           z.int().nonnegative(),
  sourceSpecies:        z.int().nonnegative(),
  cards:                pokemonProjectionCounts,
  localizations:        pokemonProjectionCounts,
  sets:                 pokemonProjectionCounts,
  setLocalizations:     pokemonProjectionCounts,
  species:              pokemonProjectionCounts,
  speciesForms:         pokemonProjectionCounts,
  speciesLocalizations: pokemonProjectionCounts,
  identities:           z.strictObject({
    total:     z.int().nonnegative(),
    allocated: z.int().nonnegative(),
    retained:  z.int().nonnegative(),
  }),
  warnings: z.array(pokemonProjectionWarningGroup),
});

/** One projection task run shown in desktop history, newest first. */
export const pokemonProjectionHistoryTask = z.strictObject({
  taskRunId:  z.string(),
  dryRun:     z.boolean(),
  status:     z.enum(['completed', 'failed']),
  startedAt:  z.string(),
  finishedAt: z.string(),
  totalMs:    z.int().nonnegative(),
  result:     pokemonProjectionResult.nullable(),
  error:      z.string().nullable(),
});

export type PokemonProjectionCounts = z.infer<typeof pokemonProjectionCounts>;
export type PokemonProjectionWarningSample = z.infer<typeof pokemonProjectionWarningSample>;
export type PokemonProjectionWarningGroup = z.infer<typeof pokemonProjectionWarningGroup>;
export type PokemonProjectionResult = z.infer<typeof pokemonProjectionResult>;
export type PokemonProjectionHistoryTask = z.infer<typeof pokemonProjectionHistoryTask>;
