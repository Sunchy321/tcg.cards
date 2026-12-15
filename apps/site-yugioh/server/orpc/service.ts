import { userConfigTrpc } from '@tcg-cards/console-api/user-config';
import { searchTrpc } from './yugioh/search';

export const router = {
  yugioh: {
    userConfig: userConfigTrpc,
    search:     searchTrpc,
  },
};

/** Describes the Yu-Gi-Oh! site's authenticated RPC procedures. */
export type Router = typeof router;
