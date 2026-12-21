import { cardTrpc } from './pokemon/card';

export const router = {
  pokemon: {
    card: cardTrpc,
  },
};

export type Router = typeof router;
