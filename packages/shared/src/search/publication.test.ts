import { describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { searchPublicationManifest } from '@tcg-cards/model/search/publication';
import { validateSearchPublicationLocales } from './publication';

/** Builds one valid Pokémon release manifest with every supported locale package. */
function pokemonManifest(locales: readonly string[]) {
  const baseHash = 'a'.repeat(64);
  const packages = [
    { role: 'base' as const, key: `/search/pokemon/objects/${baseHash}.sqlite`, sha256: baseHash, bytes: 1 },
    ...locales.map((locale, index) => {
      const sha = index.toString(16).padStart(64, 'b');
      return {
        role:   'locale' as const,
        locale,
        key:    `/search/pokemon/objects/${sha}.sqlite`,
        sha256: sha,
        bytes:  1,
      };
    }),
  ];
  return searchPublicationManifest.parse({
    manifestVersion: 1,
    game:            'pokemon',
    dataVersion:     '2026-12-22',
    schemaVersion:   1,
    releaseHash:     baseHash,
    pgFingerprint:   baseHash,
    generatedAt:     '2026-12-22T00:00:00.000Z',
    packages,
  });
}

describe('search publication locales', () => {
  test('accepts all 16 Pokémon languages', () => {
    const manifest = pokemonManifest(pokemonLocale.options);
    expect(validateSearchPublicationLocales(manifest).game).toBe('pokemon');
  });

  test('rejects a Pokémon release missing one supported language', () => {
    const manifest = pokemonManifest(pokemonLocale.options.slice(0, -1));
    expect(() => validateSearchPublicationLocales(manifest)).toThrow('The search package release must include each supported locale exactly once.');
  });
});
