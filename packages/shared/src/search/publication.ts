import { locale as hearthstoneLocale } from '@tcg-cards/model/hearthstone/schema/basic';
import { locale as magicLocale } from '@tcg-cards/model/magic/schema/basic';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import type { SearchPublicationManifest } from '@tcg-cards/model/search/publication';

/** Validates the full locale set before a release can become the fixed manifest. */
export function validateSearchPublicationLocales(
  manifest: SearchPublicationManifest,
): SearchPublicationManifest {
  const expected = manifest.game === 'magic'
    ? magicLocale.options
    : manifest.game === 'hearthstone'
      ? hearthstoneLocale.options
      : manifest.game === 'yugioh'
        ? yugiohLocale.options
        : pokemonLocale.options;
  const actual = manifest.packages
    .filter((item): item is Extract<typeof item, { role: 'locale' }> => item.role === 'locale')
    .map(item => item.locale);
  const expectedSet = new Set<string>(expected);
  const actualSet = new Set(actual);
  const missing = expected.filter(locale => !actualSet.has(locale));
  const unsupported = actual.filter(locale => !expectedSet.has(locale));
  if (missing.length > 0 || unsupported.length > 0 || actual.length !== expected.length) {
    throw new Error('The search package release must include each supported locale exactly once.');
  }
  const expectedPrefix = `/search/${manifest.game}/objects/`;
  if (manifest.packages.some(item => !item.key.startsWith(expectedPrefix) || !item.key.endsWith(`/${item.sha256}.sqlite`))) {
    throw new Error('The search package key does not match its game and SHA-256.');
  }
  return manifest;
}

/** Serializes the content identity shared by the package publisher, clients, and D1 exporters. */
export function searchReleaseIdentityJson(manifest: SearchPublicationManifest): string {
  const {
    generatedAt: _generatedAt,
    manifestVersion: _manifestVersion,
    releaseHash: _releaseHash,
    dataVersion: _dataVersion,
    ...identity
  } = manifest;
  return canonicalJson(identity);
}

/** Emits deterministic JSON for the plain manifest values used in release identity. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('The search release identity contains a non-finite number.');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  throw new Error('The search release identity contains a non-JSON value.');
}
