import { z } from 'zod';

const sha256 = z.string().regex(/^[a-f0-9]{64}$/);

/** Games with search publication manifests, D1 snapshots, and local package groups. */
export const SEARCH_PUBLICATION_GAMES = ['magic', 'hearthstone', 'yugioh', 'pokemon'] as const;
/** One game with a search publication model. */
export type SearchPublicationGame = typeof SEARCH_PUBLICATION_GAMES[number];
/** Runtime schema for one search publication game identifier. */
export const searchPublicationGame = z.enum(SEARCH_PUBLICATION_GAMES);

/** SQLite meta table name shared by one game's local search packages. */
export function searchMetaTable(game: SearchPublicationGame): `${SearchPublicationGame}_search_meta` {
  return `${game}_search_meta`;
}

/** Increment only the affected game's version when its exported SQLite layout or projection contract changes. */
export const LOCAL_SEARCH_SCHEMA_VERSIONS = { magic: 2, hearthstone: 3, yugioh: 1, pokemon: 1 } as const;

const objectDescriptor = z.strictObject({
  role:  z.literal('base'),
  key:   z.string().min(1),
  sha256,
  bytes: z.number().int().positive(),
}).or(z.strictObject({
  role:   z.literal('locale'),
  locale: z.string().min(1),
  key:    z.string().min(1),
  sha256,
  bytes:  z.number().int().positive(),
}));

const packageList = z.array(objectDescriptor).min(1).superRefine((packages, context) => {
  const bases = packages.filter(item => item.role === 'base');
  const locales = packages.filter(item => item.role === 'locale');
  if (bases.length !== 1) {
    context.addIssue({ code: 'custom', message: 'A search release must contain exactly one base package.' });
  }
  if (new Set(locales.map(item => item.locale)).size !== locales.length) {
    context.addIssue({ code: 'custom', message: 'A search release cannot contain duplicate locale packages.' });
  }
  for (const item of packages) {
    if (!item.key.endsWith(`/objects/${item.sha256}.sqlite`)) {
      context.addIssue({ code: 'custom', message: 'Search package keys must be addressed by their SHA-256.' });
    }
  }
});

const releaseIdentity = {
  manifestVersion: z.literal(1),
  dataVersion:     z.string().min(1),
  schemaVersion:   z.number().int().positive(),
  releaseHash:     sha256,
  pgFingerprint:   sha256,
  generatedAt:     z.iso.datetime(),
  packages:        packageList,
};

/** Fixed public description of one game's independently activated local package group. */
export const searchPublicationManifest = z.discriminatedUnion('game', [
  z.strictObject({
    ...releaseIdentity,
    game:        z.literal('magic'),
    typeSymbols: z.array(z.string()),
    tagOwners:   z.record(z.string(), z.enum(['card-only', 'print-only', 'overlap'])),
  }),
  z.strictObject({
    ...releaseIdentity,
    game:        z.literal('hearthstone'),
    buildNumber: z.number().int().positive(),
  }),
  z.strictObject({
    ...releaseIdentity,
    game: z.literal('yugioh'),
  }),
  z.strictObject({
    ...releaseIdentity,
    game: z.literal('pokemon'),
  }),
]);

export type SearchPublicationManifest = z.infer<typeof searchPublicationManifest>;
export type SearchPublicationPackage = SearchPublicationManifest['packages'][number];
