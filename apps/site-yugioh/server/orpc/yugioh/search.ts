import { os } from '../index';

import { essentialSearchResult, searchResult } from '#model/yugioh/schema/search';
import { SearchTimingRecorder } from '#search/server/timing';

import { search } from '~~/server/search';
import { refreshYugiohSearchDataset } from '~~/server/search/accelerated-adapter';
import { searchProcedureInput } from '~~/server/search/input';

/** Returns complete basic card search results. */
const basic = os
  .input(searchProcedureInput)
  .output(searchResult)
  .handler(async ({ input, context }) => {
    await refreshYugiohSearchDataset();
    const { q, page, pageSize, lang, sourceOrder, ambit } = input;

    return search.search('search', q, {
      page,
      pageSize,
      lang,
      sourceOrder,
      dsl: q,
      ambit,
      d1:  context.searchD1,
    });
  });

/** Returns compact list card search results with optional timings. */
const essential = os
  .input(searchProcedureInput)
  .output(essentialSearchResult)
  .handler(async ({ input, context }) => {
    const serverStartedAt = performance.now();
    const timing = new SearchTimingRecorder();
    await timing.measure('dataset-status-check', refreshYugiohSearchDataset);
    const { q, page, pageSize, lang, sourceOrder, ambit } = input;

    const result = await search.search('essential', q, {
      page,
      pageSize,
      lang,
      sourceOrder,
      dsl: q,
      ambit,
      timing,
      d1: context.searchD1,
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
