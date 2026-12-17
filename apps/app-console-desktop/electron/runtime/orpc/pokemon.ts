import { z } from 'zod';

import { resolvePath } from '../lib/game-paths';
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

/** Desktop procedures for the Pokémon CardCorpus data source. */
export const pokemonRouter = {
  getDataState,
};
