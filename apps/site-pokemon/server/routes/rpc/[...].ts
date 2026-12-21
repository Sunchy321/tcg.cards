import { RPCHandler } from '@orpc/server/fetch';

import { router } from '~~/server/orpc/service';

const handler = new RPCHandler(router);

export default defineEventHandler(async event => {
  const request = toWebRequest(event);
  const { response } = await handler.handle(request, { prefix: '/rpc' });

  if (response) {
    return response;
  }

  setResponseStatus(event, 404, 'Not Found');
  return 'Not found';
});
