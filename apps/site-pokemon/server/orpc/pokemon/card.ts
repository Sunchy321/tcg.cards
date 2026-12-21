import { ORPCError, os } from '@orpc/server';
import { random as randomInt } from 'lodash-es';
import { isNull } from 'drizzle-orm';
import { z } from 'zod';

import { cardFuzzyInput, cardFuzzyResult } from '@tcg-cards/model/pokemon/detail';

import { Card } from '@tcg-cards/db/schema/remote/pokemon';

import { getPokemonDb } from '../../utils/pokemon-db';
import { PokemonDetailNotFoundError, readPokemonCardFuzzy } from '../../utils/pokemon-detail';

const random = os
  .route({
    method:      'GET',
    description: 'Get random card ID',
    tags:        ['Pokemon', 'Card'],
  })
  .input(z.any())
  .output(z.string())
  .handler(async () => {
    const cards = await getPokemonDb().select({ cardId: Card.cardId })
      .from(Card)
      .where(isNull(Card.deletedAt));

    if (cards.length === 0) {
      throw new ORPCError('NOT_FOUND');
    }

    return cards[randomInt(0, cards.length - 1)]!.cardId;
  });

const fuzzy = os
  .route({
    method:      'GET',
    description: 'Get aggregated card detail for the card page',
    tags:        ['Pokemon', 'Card'],
  })
  .input(cardFuzzyInput)
  .output(cardFuzzyResult)
  .handler(async ({ input }) => {
    try {
      return await readPokemonCardFuzzy(getPokemonDb(), input);
    } catch (error) {
      if (error instanceof PokemonDetailNotFoundError) {
        throw new ORPCError('NOT_FOUND');
      }
      throw error;
    }
  });

export const cardTrpc = {
  random,
  fuzzy,
};
