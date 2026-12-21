import { getPokemonDb } from '../../../utils/pokemon-db';
import { handlePrintDetailQuery, PokemonHttpError } from '../../../utils/pokemon-http';

export default defineEventHandler(async event => {
  const config = useRuntimeConfig(event);
  try {
    return await handlePrintDetailQuery(
      getPokemonDb(),
      getQuery(event),
      String(config.public.assetBaseUrl),
    );
  } catch (error) {
    if (error instanceof PokemonHttpError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.statusMessage });
    }
    throw error;
  }
});
