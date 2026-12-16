export const GAMES = [
  'magic',
  'hearthstone',
  'yugioh',
  'shadowverse',
  'pokemon',
] as const;

export type Game = (typeof GAMES)[number];
