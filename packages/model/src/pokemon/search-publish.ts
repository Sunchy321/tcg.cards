import { z } from 'zod';

import { taskRunStatus } from '../task';

/** Search activation stores reported for one Pokémon search publication. */
export const pokemonSearchPublishUnitKey = z.enum(['postgres', 'd1', 'local']);

/** Outcome of one independently activated search store. */
export const pokemonSearchPublishUnitStatus = z.enum(['completed', 'failed']);

/** Result of one search activation unit inside a Pokémon search publication report. */
export const pokemonSearchPublishUnitOutcome = z.strictObject({
  key:        pokemonSearchPublishUnitKey,
  label:      z.string().min(1),
  status:     pokemonSearchPublishUnitStatus,
  result:     z.record(z.string(), z.unknown()),
  error:      z.string().nullable(),
  durationMs: z.number().int().nonnegative(),
});

/** Structured result of one Pokémon remote search library publication run. */
export const pokemonSearchPublishReport = z.strictObject({
  game:        z.literal('pokemon'),
  target:      z.string().min(1),
  directory:   z.string().min(1),
  releaseHash: z.string().min(1).nullable(),
  units:       z.array(pokemonSearchPublishUnitOutcome),
  completed:   z.array(pokemonSearchPublishUnitKey),
  failed:      z.array(pokemonSearchPublishUnitKey),
  durationMs:  z.number().int().nonnegative(),
  finishedAt:  z.iso.datetime(),
});

/** Task types whose runs are listed in the Pokémon remote search library history. */
export const pokemonSearchPublishTaskType = z.enum([
  'pokemon_search_d1_publish',
  'pokemon_search_sqlite_export',
]);

/** One persisted Pokémon remote search library task run for page history. */
export const pokemonSearchPublishHistoryEntry = z.strictObject({
  taskRunId:    z.string().min(1),
  taskType:     pokemonSearchPublishTaskType,
  status:       taskRunStatus,
  target:       z.string().min(1).nullable(),
  directory:    z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  createdAt:    z.iso.datetime(),
  startedAt:    z.iso.datetime().nullable(),
  finishedAt:   z.iso.datetime().nullable(),
  report:       pokemonSearchPublishReport.nullable(),
});

export type PokemonSearchPublishUnitKey = z.infer<typeof pokemonSearchPublishUnitKey>;
export type PokemonSearchPublishUnitStatus = z.infer<typeof pokemonSearchPublishUnitStatus>;
export type PokemonSearchPublishUnitOutcome = z.infer<typeof pokemonSearchPublishUnitOutcome>;
export type PokemonSearchPublishReport = z.infer<typeof pokemonSearchPublishReport>;
export type PokemonSearchPublishTaskType = z.infer<typeof pokemonSearchPublishTaskType>;
export type PokemonSearchPublishHistoryEntry = z.infer<typeof pokemonSearchPublishHistoryEntry>;
