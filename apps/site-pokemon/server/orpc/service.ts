import { cardTrpc } from './pokemon/card';
import { searchTrpc } from './pokemon/search';

export const router = {
  pokemon: {
    card:   cardTrpc,
    search: searchTrpc,
  },
};

export type Router = typeof router;
