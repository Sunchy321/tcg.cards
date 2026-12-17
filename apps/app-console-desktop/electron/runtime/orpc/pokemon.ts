import { z } from 'zod';
import { cardCorpusImportHistoryTask as cardCorpusImportHistoryTaskSchema } from '@tcg-cards/model/pokemon/cardcorpus-import';

import { resolvePath } from '../lib/game-paths';
import { listCardCorpusImportHistory } from '../lib/pokemon/cardcorpus/history';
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

/** Desktop procedures for the Pokémon CardCorpus data source. */
export const pokemonRouter = {
  getDataState,
  listImportHistory,
};
