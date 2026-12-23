import { os } from '@orpc/server';

import {
  essentialSearchResult,
  pokemonSearchInput,
  searchResult,
} from '@tcg-cards/model/pokemon/schema/search';
import { SearchTimingRecorder } from '#search/server/timing';

import { search } from '../../search';
import { refreshPokemonSearchDataset } from '../../search/accelerated-adapter';

/** Returns complete basic card search results. */
const basic = os
  .route({
    method:      'GET',
    description: 'Search for cards',
    tags:        ['Pokemon', 'Search'],
  })
  .input(pokemonSearchInput)
  .output(searchResult)
  .handler(async ({ input }) => {
    await refreshPokemonSearchDataset();
    const { q, page, pageSize, lang, orderBy, ambit } = input;

    return search.search('search', q, {
      page,
      pageSize,
      lang,
      orderBy,
      dsl: q,
      ambit,
    });
  });

/** Returns compact list card search results with optional timings. */
const essential = os
  .route({
    method:      'GET',
    description: 'Search for cards with essential result fields',
    tags:        ['Pokemon', 'Search'],
  })
  .input(pokemonSearchInput)
  .output(essentialSearchResult)
  .handler(async ({ input }) => {
    const serverStartedAt = performance.now();
    const timing = new SearchTimingRecorder();
    await timing.measure('dataset-status-check', refreshPokemonSearchDataset);
    const { q, page, pageSize, lang, orderBy, ambit } = input;

    const result = await search.search('essential', q, {
      page,
      pageSize,
      lang,
      orderBy,
      dsl: q,
      ambit,
      timing,
    });

    return {
      ...result,
      timing: {
        serverTotalMs: performance.now() - serverStartedAt,
        stages:        timing.snapshot(),
      },
    };
  });

export const searchTrpc = {
  basic,
  essential,
};
