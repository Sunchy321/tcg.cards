import { orpc } from '~/lib/orpc';

/** Local CardCorpus repository summary returned by the desktop runtime. */
export interface PokemonDataState {
  dataDir:       string | null;
  status:        'unconfigured' | 'ready' | 'error';
  message:       string | null;
  commit:        string | null;
  schemaVersion: string | null;
  lastImportAt:  string | null;
}

/** Reads the configured CardCorpus repository state from the desktop runtime. */
export function getPokemonDataState() {
  return orpc.pokemon.getDataState() as Promise<PokemonDataState>;
}
