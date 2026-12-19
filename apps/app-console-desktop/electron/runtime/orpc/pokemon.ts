import { z } from 'zod';
import { cardCorpusImportHistoryTask as cardCorpusImportHistoryTaskSchema } from '@tcg-cards/model/pokemon/cardcorpus-import';
import {
  pokemonContentCorrection as pokemonContentCorrectionSchema,
  pokemonContentCorrectionDraft as pokemonContentCorrectionDraftSchema,
} from '@tcg-cards/model/pokemon/content-correction';
import {
  pokemonIdentityDecision as pokemonIdentityDecisionSchema,
  pokemonIdentityDecisionDraft as pokemonIdentityDecisionDraftSchema,
  pokemonProjectionDriftConfirmation as pokemonProjectionDriftConfirmationSchema,
  pokemonProjectionDriftEvent as pokemonProjectionDriftEventSchema,
  pokemonProjectionHistoryTask as pokemonProjectionHistoryTaskSchema,
  pokemonProjectionIdentityHistoryEntry as pokemonProjectionIdentityHistoryEntrySchema,
} from '@tcg-cards/model/pokemon/projection';

import { resolvePath } from '../lib/game-paths';
import { listCardCorpusImportHistory } from '../lib/pokemon/cardcorpus/history';
import {
  createContentCorrection,
  listContentCorrections,
  setContentCorrectionEnabled,
  updateContentCorrection,
} from '../lib/pokemon/projection/corrections';
import {
  createIdentityDecision,
  listIdentityDecisions,
  setIdentityDecisionEnabled,
  updateIdentityDecision,
} from '../lib/pokemon/projection/decisions';
import {
  confirmDriftEvents,
  listIdentityHistory,
  listPendingDriftEvents,
} from '../lib/pokemon/projection/confirmation';
import { listPokemonProjectionHistory } from '../lib/pokemon/projection/run';
import { getLocalDb } from '../lib/hearthstone/hsdata-local-db';
import { readLocalDatabaseUrl } from '../runtime-config';
import { inspectCardCorpus, readLatestImportAt } from '../lib/pokemon/cardcorpus/state';
import { os } from './index';

const cardCorpusState = z.strictObject({
  dataDir:       z.string().nullable(),
  status:        z.enum(['unconfigured', 'ready', 'error']),
  message:       z.string().nullable(),
  commit:        z.string().nullable(),
  schemaVersion: z.string().nullable(),
  lastImportAt:  z.string().nullable(),
});

/** Reads the configured local CardCorpus repository summary and latest import time. */
const getDataState = os.output(cardCorpusState).handler(async () => {
  const dataDir = resolvePath('pokemon.data');
  const state = await inspectCardCorpus(dataDir);
  return {
    ...state,
    lastImportAt: await readLatestImportAt(),
  };
});

/** Lists persisted CardCorpus import tasks grouped with per-item statistics, newest first. */
const listImportHistory = os.output(z.array(cardCorpusImportHistoryTaskSchema)).handler(async () => (
  listCardCorpusImportHistory()
));

/** Lists persisted Pokémon projection task history, newest first. */
const listProjectionHistory = os.output(z.array(pokemonProjectionHistoryTaskSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listPokemonProjectionHistory(getLocalDb());
});

/** Lists manual identity decisions for the desktop editing page. */
const listIdentityDecisionsProcedure = os.output(z.array(pokemonIdentityDecisionSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listIdentityDecisions(getLocalDb());
});

/** Creates one manual identity decision. */
const createIdentityDecisionProcedure = os
  .input(pokemonIdentityDecisionDraftSchema)
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => createIdentityDecision(getLocalDb(), input));

/** Updates one manual identity decision while preserving its enabled state. */
const updateIdentityDecisionProcedure = os
  .input(z.strictObject({ id: z.uuid(), ...pokemonIdentityDecisionDraftSchema.shape }))
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => {
    const { id, ...draft } = input;
    return updateIdentityDecision(getLocalDb(), id, draft);
  });

/** Enables or disables one manual identity decision. */
const setIdentityDecisionEnabledProcedure = os
  .input(z.strictObject({ id: z.uuid(), enabled: z.boolean() }))
  .output(pokemonIdentityDecisionSchema)
  .handler(async ({ input }) => setIdentityDecisionEnabled(getLocalDb(), input.id, input.enabled));

/** Lists manual content corrections for service consumers. */
const listContentCorrectionsProcedure = os.output(z.array(pokemonContentCorrectionSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listContentCorrections(getLocalDb());
});

/** Creates one manual content correction with its required basis note. */
const createContentCorrectionProcedure = os
  .input(pokemonContentCorrectionDraftSchema)
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => createContentCorrection(getLocalDb(), input));

/** Updates one manual content correction while preserving its enabled state. */
const updateContentCorrectionProcedure = os
  .input(z.strictObject({ id: z.uuid(), ...pokemonContentCorrectionDraftSchema.shape }))
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => {
    const { id, ...draft } = input;
    return updateContentCorrection(getLocalDb(), id, draft);
  });

/** Enables or disables one manual content correction. */
const setContentCorrectionEnabledProcedure = os
  .input(z.strictObject({ id: z.uuid(), enabled: z.boolean() }))
  .output(pokemonContentCorrectionSchema)
  .handler(async ({ input }) => setContentCorrectionEnabled(getLocalDb(), input.id, input.enabled));

/** Lists pending identity drift events awaiting maintainer confirmation. */
const listDriftEventsProcedure = os.output(z.array(pokemonProjectionDriftEventSchema)).handler(async () => {
  if (!readLocalDatabaseUrl()) return [];
  return listPendingDriftEvents(getLocalDb());
});

/** Confirms selected drift events and updates the affected card baselines and cardIds. */
const confirmDriftEventsProcedure = os
  .input(z.strictObject({ eventIds: z.array(z.uuid()).min(1) }))
  .output(pokemonProjectionDriftConfirmationSchema)
  .handler(async ({ input }) => confirmDriftEvents(getLocalDb(), input.eventIds));

/** Lists recent card identity change history rows. */
const listIdentityHistoryProcedure = os
  .input(z.strictObject({ limit: z.int().min(1).max(200).default(100) }))
  .output(z.array(pokemonProjectionIdentityHistoryEntrySchema))
  .handler(async ({ input }) => {
    if (!readLocalDatabaseUrl()) return [];
    return listIdentityHistory(getLocalDb(), input.limit);
  });

/** Desktop procedures for the Pokémon CardCorpus data source and projection. */
export const pokemonRouter = {
  getDataState,
  listImportHistory,
  listProjectionHistory,
  listIdentityDecisions:       listIdentityDecisionsProcedure,
  createIdentityDecision:      createIdentityDecisionProcedure,
  updateIdentityDecision:      updateIdentityDecisionProcedure,
  setIdentityDecisionEnabled:  setIdentityDecisionEnabledProcedure,
  listContentCorrections:      listContentCorrectionsProcedure,
  createContentCorrection:     createContentCorrectionProcedure,
  updateContentCorrection:     updateContentCorrectionProcedure,
  setContentCorrectionEnabled: setContentCorrectionEnabledProcedure,
  listDriftEvents:             listDriftEventsProcedure,
  confirmDriftEvents:          confirmDriftEventsProcedure,
  listIdentityHistory:         listIdentityHistoryProcedure,
};
