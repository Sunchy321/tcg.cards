import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import { validateSearchPublicationLocales } from '@tcg-cards/shared/search/publication';

import { computeSearchReleaseHash, createSearchPublicationManifest } from './manifest';
import { prepareSearchPublication } from './prepare';

const baseTables = [
  'pokemon_search_cards',
  'pokemon_search_card_values',
  'pokemon_search_card_attacks',
  'pokemon_search_card_modifiers',
  'pokemon_search_costs',
  'pokemon_search_cost_specials',
  'pokemon_search_meta',
];

const localeTables = [
  'pokemon_search_card_localizations',
  'pokemon_search_card_localization_moves',
  'pokemon_search_card_localization_texts',
  'pokemon_search_card_candidates',
  'pokemon_search_text_rows',
  'pokemon_search_text_fts',
  'pokemon_search_meta',
];

/** Creates one minimal package file with the required table names and metadata. */
function createPackage(path: string, role: 'base' | 'locale', locale: string | null, version: string): void {
  const database = new DatabaseSync(path);
  try {
    for (const table of role === 'base' ? baseTables : localeTables) {
      database.exec(`CREATE TABLE ${table} (key TEXT, value TEXT)`);
    }
    const insert = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
    insert.run('package_role', role);
    insert.run('ready', '1');
    insert.run('data_version', version);
    insert.run('schema_version', String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon));
    if (locale != null) {
      insert.run('locale', locale);
    }
  } finally {
    database.close();
  }
}

describe('Pokémon search publication manifest', () => {
  test('creates a validated manifest over base plus all 16 locale packages', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pokemon-search-manifest-'));
    try {
      const paths: Array<{ role: 'base' | 'locale', locale?: string, path: string }> = [];
      const basePath = join(directory, 'pokemon-base.sqlite');
      createPackage(basePath, 'base', null, 'version-1');
      paths.push({ role: 'base', path: basePath });
      for (const locale of pokemonLocale.options) {
        const path = join(directory, `pokemon-${locale}.sqlite`);
        createPackage(path, 'locale', locale, 'version-1');
        paths.push({ role: 'locale', locale, path });
      }

      const prepared = await prepareSearchPublication({
        game:          'pokemon',
        directory,
        pgFingerprint: 'a'.repeat(64),
        generatedAt:   new Date('2026-12-23T00:00:00.000Z'),
      });
      expect(prepared.manifest).toMatchObject({
        manifestVersion: 1,
        game:            'pokemon',
        dataVersion:     'version-1',
        schemaVersion:   1,
        pgFingerprint:   'a'.repeat(64),
      });
      expect(prepared.manifest.packages).toHaveLength(pokemonLocale.options.length + 1);
      expect(validateSearchPublicationLocales(prepared.manifest)).toEqual(prepared.manifest);
      expect(computeSearchReleaseHash(prepared.manifest)).toBe(prepared.manifest.releaseHash);
      expect(prepared.files.map(file => file.key)).toEqual(prepared.manifest.packages.map(item => item.key));

      // Repeating the same content in another export directory reuses package objects and identity.
      const repeat = await createSearchPublicationManifest({
        game:          'pokemon',
        dataVersion:   'version-1',
        schemaVersion: 1,
        pgFingerprint: 'a'.repeat(64),
        generatedAt:   new Date('2026-12-24T00:00:00.000Z'),
        packages:      paths.map(item => item.role === 'base'
          ? { role: 'base' as const, path: item.path }
          : { role: 'locale' as const, locale: item.locale!, path: item.path }),
      });
      expect(repeat.releaseHash).toBe(prepared.manifest.releaseHash);
      expect(repeat.packages.map(item => item.key)).toEqual(prepared.manifest.packages.map(item => item.key));

      // A changed projection fingerprint changes the release identity while dataVersion stays logical.
      const changed = await createSearchPublicationManifest({
        game:          'pokemon',
        dataVersion:   'version-1',
        schemaVersion: 1,
        pgFingerprint: 'b'.repeat(64),
        generatedAt:   new Date('2026-12-23T00:00:00.000Z'),
        packages:      paths.map(item => item.role === 'base'
          ? { role: 'base' as const, path: item.path }
          : { role: 'locale' as const, locale: item.locale!, path: item.path }),
      });
      expect(changed.dataVersion).toBe(prepared.manifest.dataVersion);
      expect(changed.releaseHash).not.toBe(prepared.manifest.releaseHash);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test('content-addressed package keys reuse identical SQLite files', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pokemon-search-reuse-'));
    try {
      const identical = join(directory, 'identical.sqlite');
      await writeFile(identical, 'same-content');
      const manifest = await createSearchPublicationManifest({
        game:          'pokemon',
        dataVersion:   'version-1',
        schemaVersion: 1,
        pgFingerprint: 'c'.repeat(64),
        packages:      [
          { role: 'base', path: identical },
          ...pokemonLocale.options.map(locale => ({ role: 'locale' as const, locale, path: identical })),
        ],
      });
      expect(new Set(manifest.packages.map(item => item.sha256)).size).toBe(1);
      expect(new Set(manifest.packages.map(item => item.key)).size).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
