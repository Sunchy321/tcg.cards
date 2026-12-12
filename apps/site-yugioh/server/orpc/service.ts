import { userConfigTrpc } from '@tcg-cards/console-api/user-config';

export const router = {
  yugioh: {
    userConfig: userConfigTrpc,
  },
};

/** Describes the Yu-Gi-Oh! site's authenticated RPC procedures. */
export type Router = typeof router;
