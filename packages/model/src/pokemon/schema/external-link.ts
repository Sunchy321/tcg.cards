import { z } from 'zod';

/** External card lookup sites linked from card details. */
export const externalLinkPlatform = z.enum([
  'pokemontcg-io',
  'tcgdex',
  'tcgplayer',
  'cardmarket',
]);

export type ExternalLinkPlatform = z.infer<typeof externalLinkPlatform>;
