import { getPokemonDb } from '../../../utils/pokemon-db';
import { handleCardDetailQuery, PokemonHttpError } from '../../../utils/pokemon-http';

export default defineEventHandler(async event => {
  try {
    return await handleCardDetailQuery(getPokemonDb(), getQuery(event));
  } catch (error) {
    if (error instanceof PokemonHttpError) {
      setResponseStatus(event, error.statusCode, error.statusMessage);
      return {
        statusCode:    error.statusCode,
        statusMessage: error.statusMessage,
      };
    }
    console.error('[pokemon/card] error:', error);
    setResponseStatus(event, 500, 'Internal server error');
    return { statusCode: 500, statusMessage: 'Internal server error' };
  }
});
