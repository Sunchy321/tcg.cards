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
      setResponseStatus(event, error.statusCode, error.statusMessage);
      return {
        statusCode:    error.statusCode,
        statusMessage: error.statusMessage,
      };
    }
    console.error('[pokemon/print] error:', error);
    setResponseStatus(event, 500, 'Internal server error');
    return { statusCode: 500, statusMessage: 'Internal server error' };
  }
});
