import {
  cardDetailInput,
  printDetailInput,
  type CardDetail,
  type PrintDetail,
} from '@tcg-cards/model/pokemon/detail';

import type { createDb } from '@tcg-cards/db';
import {
  PokemonDetailNotFoundError,
  readPokemonCardDetail,
  readPokemonPrintDetail,
} from './pokemon-detail';

type Database = ReturnType<typeof createDb>;

/** HTTP-level error raised by exact detail handlers before the Nitro adapter. */
export class PokemonHttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly statusMessage: string,
  ) {
    super(statusMessage);
    this.name = 'PokemonHttpError';
  }
}

/** Validates and executes one exact card JSON query. */
export async function handleCardDetailQuery(database: Database, query: unknown): Promise<CardDetail> {
  const parsed = cardDetailInput.safeParse(query);
  if (!parsed.success) {
    throw new PokemonHttpError(400, 'Invalid query parameters');
  }
  try {
    return await readPokemonCardDetail(database, parsed.data);
  } catch (error) {
    if (error instanceof PokemonDetailNotFoundError) {
      throw new PokemonHttpError(404, 'Card not found');
    }
    throw error;
  }
}

/** Validates and executes one exact print JSON query. */
export async function handlePrintDetailQuery(
  database: Database,
  query: unknown,
  assetBaseUrl: string,
): Promise<PrintDetail> {
  const parsed = printDetailInput.safeParse(query);
  if (!parsed.success) {
    throw new PokemonHttpError(400, 'Invalid query parameters');
  }
  try {
    return await readPokemonPrintDetail(database, parsed.data, { assetBaseUrl });
  } catch (error) {
    if (error instanceof PokemonDetailNotFoundError) {
      throw new PokemonHttpError(404, 'Print not found');
    }
    throw error;
  }
}
