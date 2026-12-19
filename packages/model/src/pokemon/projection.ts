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

/** One bounded sample of a cross-language standard-rule conflict. */
export const pokemonProjectionConflictSample = z.strictObject({
  cardId:  z.string(),
  message: z.string(),
});

/** Conflicts grouped by standard-rule field with a total and bounded samples. */
export const pokemonProjectionConflictGroup = z.strictObject({
  field:   z.string(),
  total:   z.int().nonnegative(),
  samples: z.array(pokemonProjectionConflictSample),
});

/** Kinds of high-risk identity drift detected against the frozen baseline. */
export const pokemonProjectionDriftType = z.enum([
  'identity_input_changed',
  'slug_changed',
  'kind_changed',
  'member_added',
  'member_removed',
  'members_merged',
  'members_split',
  'manual_decision_invalid',
  'allocation_order_changed',
  'short_code_collision_changed',
  'missing_required_data',
]);

/** One bounded sample of a high-risk identity drift item. */
export const pokemonProjectionDriftSample = z.strictObject({
  cardId:  z.string().nullable(),
  message: z.string(),
});

/** Drift items grouped by type with a total and at most a bounded sample list. */
export const pokemonProjectionDriftGroup = z.strictObject({
  type:    pokemonProjectionDriftType,
  total:   z.int().nonnegative(),
  samples: z.array(pokemonProjectionDriftSample),
});

/** Summary of high-risk identity drift found during one projection calculation. */
export const pokemonProjectionDriftSummary = z.strictObject({
  blocking: z.boolean(),
  total:    z.int().nonnegative(),
  groups:   z.array(pokemonProjectionDriftGroup),
});

/** Result persisted by the desktop Pokémon projection task. */
export const pokemonProjectionResult = z.strictObject({
  dryRun:               z.boolean(),
  sourceCards:          z.int().nonnegative(),
  sourceSets:           z.int().nonnegative(),
  sourceSpecies:        z.int().nonnegative(),
  cards:                pokemonProjectionCounts,
  localizations:        pokemonProjectionCounts,
  prints:               pokemonProjectionCounts,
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
  conflicts: z.strictObject({
    total:  z.int().nonnegative(),
    groups: z.array(pokemonProjectionConflictGroup),
  }),
  drift:    pokemonProjectionDriftSummary,
  warnings: z.array(pokemonProjectionWarningGroup),
});

/** Kinds of manual identity decisions that maintainers edit and projection applies. */
export const pokemonIdentityDecisionKind = z.enum([
  'manual_label',
  'trusted_english_name',
  'assignment',
  'force_merge',
  'forbid_merge',
]);

/** One source card addressed by its set identifier and source card number. */
export const pokemonSourceKey = z.strictObject({
  setId:  z.string().min(1),
  cardId: z.string().min(1),
});

/** Editable fields of one manual identity decision before creation or update. */
export const pokemonIdentityDecisionDraft = z.strictObject({
  kind:       pokemonIdentityDecisionKind,
  sourceKeys: z.array(pokemonSourceKey).min(1),
  value:      z.string().nullable(),
  targetKey:  pokemonSourceKey.nullable(),
  note:       z.string().nullable(),
});

/** One persisted manual identity decision shown in the desktop page. */
export const pokemonIdentityDecision = z.strictObject({
  id:        z.uuid(),
  ...pokemonIdentityDecisionDraft.shape,
  enabled:   z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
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
export type PokemonProjectionConflictSample = z.infer<typeof pokemonProjectionConflictSample>;
export type PokemonProjectionConflictGroup = z.infer<typeof pokemonProjectionConflictGroup>;
export type PokemonProjectionDriftType = z.infer<typeof pokemonProjectionDriftType>;
export type PokemonProjectionDriftSample = z.infer<typeof pokemonProjectionDriftSample>;
export type PokemonProjectionDriftGroup = z.infer<typeof pokemonProjectionDriftGroup>;
export type PokemonProjectionDriftSummary = z.infer<typeof pokemonProjectionDriftSummary>;
export type PokemonProjectionResult = z.infer<typeof pokemonProjectionResult>;
export type PokemonIdentityDecisionKind = z.infer<typeof pokemonIdentityDecisionKind>;
export type PokemonSourceKey = z.infer<typeof pokemonSourceKey>;
export type PokemonIdentityDecisionDraft = z.infer<typeof pokemonIdentityDecisionDraft>;
export type PokemonIdentityDecision = z.infer<typeof pokemonIdentityDecision>;
export type PokemonProjectionHistoryTask = z.infer<typeof pokemonProjectionHistoryTask>;
