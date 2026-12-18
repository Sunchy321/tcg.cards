import { z } from 'zod';
import { cardCorpusImportHistoryTask as cardCorpusImportHistoryTaskSchema } from '@tcg-cards/model/pokemon/cardcorpus-import';
import { pokemonProjectionHistoryTask as pokemonProjectionHistoryTaskSchema } from '@tcg-cards/model/pokemon/projection';

import { resolvePath } from '../lib/game-paths';
import { listCardCorpusImportHistory } from '../lib/pokemon/cardcorpus/history';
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

/** Desktop procedures for the Pokémon CardCorpus data source. */
export const pokemonRouter = {
  getDataState,
  listImportHistory,
  listProjectionHistory,
};
