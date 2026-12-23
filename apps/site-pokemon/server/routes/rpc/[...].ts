import { RPCHandler } from '@orpc/server/fetch';

import { router } from '~~/server/orpc/service';
import type { PokemonSearchD1Database } from '~~/server/search/d1/types';

const handler = new RPCHandler(router);

/** Reads the optional Cloudflare D1 binding for the Pokémon search snapshot. */
function searchD1Binding(event: unknown): PokemonSearchD1Database | undefined {
  const context = (event as {
    context?: { cloudflare?: { env?: Record<string, unknown> } };
  } | null)?.context;
  return context?.cloudflare?.env?.POKEMON_SEARCH_DB as PokemonSearchD1Database | undefined;
}

export default defineEventHandler(async event => {
  const request = toWebRequest(event);
  const searchD1 = searchD1Binding(event);
  const { response } = await handler.handle(request, {
    prefix:  '/rpc',
    context: { searchD1 },
  });

  if (response) {
    return response;
  }

  setResponseStatus(event, 404, 'Not Found');
  return 'Not found';
});
