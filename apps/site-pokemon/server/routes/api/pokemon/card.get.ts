import { getPokemonDb } from '../../../utils/pokemon-db';
import { handleCardDetailQuery, PokemonHttpError } from '../../../utils/pokemon-http';

export default defineEventHandler(async event => {
  try {
    return await handleCardDetailQuery(getPokemonDb(), getQuery(event));
  } catch (error) {
    if (error instanceof PokemonHttpError) {
      throw createError({ statusCode: error.statusCode, statusMessage: error.statusMessage });
    }
    throw error;
  }
});
