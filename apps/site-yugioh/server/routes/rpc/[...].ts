import { RPCHandler } from '@orpc/server/fetch';

import { auth } from '~~/server/lib/auth';
import type { YugiohSearchD1Database } from '~~/server/search/d1/types';
import { router } from '~~/server/orpc/service';

const handler = new RPCHandler(router);

export default defineEventHandler(async event => {
  const request = toWebRequest(event);
  const cloudflareEnv = event.context.cloudflare?.env as Record<string, unknown> | undefined;
  const searchD1 = cloudflareEnv?.YUGIOH_SEARCH_DB as YugiohSearchD1Database | undefined;
  const session = await auth.api.getSession({ headers: request.headers });
  const { response } = await handler.handle(request, {
    prefix:  '/rpc',
    context: {
      user:    session?.user ?? null,
      session: session?.session ?? null,
      searchD1,
    },
  });

  if (response) {
    return response;
  }

  setResponseStatus(event, 404, 'Not Found');
  return 'Not found';
});
