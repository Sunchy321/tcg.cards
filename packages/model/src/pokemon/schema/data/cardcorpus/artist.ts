import { z } from 'zod';

import { catalog } from './basic';
import { cardSummary } from './card';

/** One artist listed in `artists.json` with their credits and available catalog lists. */
export const artistSummary = z.looseObject({
  id:        z.string(),
  name:      z.string(),
  cardCount: z.int().nonnegative(),
  catalogs:  z.array(catalog).optional(),
  credits:   z.array(z.string()).optional(),
});

/** Complete `artists.json` artist listing. */
export const artists = z.looseObject({
  artistCount: z.int().nonnegative(),
  artists:     z.array(artistSummary),
});

/** Card summary list for one artist in one catalog stored as `artists/{catalog}/{id}.json`. */
export const artist = z.looseObject({
  id:      z.string(),
  name:    z.string(),
  catalog: catalog,
  cards:   z.array(cardSummary),
});

export type ArtistSummary = z.infer<typeof artistSummary>;
export type Artists = z.infer<typeof artists>;
export type Artist = z.infer<typeof artist>;
