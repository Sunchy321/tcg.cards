import type { DatabaseSync } from 'node:sqlite';

import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '#model/search/publication';

/** Base package tables routed from the shared card-fact package. */
const BASE_TABLES = [
  'pokemon_search_cards',
  'pokemon_search_card_values',
  'pokemon_search_card_attacks',
  'pokemon_search_card_modifiers',
  'pokemon_search_costs',
  'pokemon_search_cost_specials',
] as const;

/** Locale package tables routed from the selected language delta. */
const LOCALE_TABLES = [
  'pokemon_search_card_localizations',
  'pokemon_search_card_localization_moves',
  'pokemon_search_card_localization_texts',
  'pokemon_search_card_candidates',
  'pokemon_search_text_rows',
] as const;

/** Reads one required metadata value from one attached package schema. */
function readMeta(
  database: DatabaseSync,
  schema: 'search_base' | 'search_locale',
  key: string,
): string {
  const row = database.prepare(`SELECT value FROM ${schema}.pokemon_search_meta WHERE key = ?`).get(key);
  if (typeof row?.value !== 'string') {
    throw new Error(`Missing Pokémon package metadata: ${schema}.${key}`);
  }
  return row.value;
}

/** Verifies the base and locale packages belong to one matching release and language. */
export function assertPokemonLocalPackages(database: DatabaseSync, locale: string): string {
  const baseVersion = readMeta(database, 'search_base', 'data_version');
  const localeVersion = readMeta(database, 'search_locale', 'data_version');
  if (baseVersion !== localeVersion
    || readMeta(database, 'search_base', 'package_role') !== 'base'
    || readMeta(database, 'search_locale', 'package_role') !== 'locale'
    || readMeta(database, 'search_locale', 'locale') !== locale
    || readMeta(database, 'search_base', 'schema_version') !== String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon)
    || readMeta(database, 'search_locale', 'schema_version') !== String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon)
    || readMeta(database, 'search_base', 'ready') !== '1'
    || readMeta(database, 'search_locale', 'ready') !== '1') {
    throw new Error('Pokémon local search packages have mismatched versions, roles, or locale.');
  }
  return baseVersion;
}

/** Creates temporary views routing each search table to its attached package. */
export function createPokemonLocalSearchViews(database: DatabaseSync): void {
  database.exec(`
    ${BASE_TABLES.map(table => `CREATE TEMP VIEW ${table} AS SELECT * FROM search_base.${table};`).join('\n')}
    ${LOCALE_TABLES.map(table => `CREATE TEMP VIEW ${table} AS SELECT * FROM search_locale.${table};`).join('\n')}
    CREATE TEMP VIEW pokemon_search_meta AS
      SELECT key, value FROM search_base.pokemon_search_meta
      UNION ALL
      SELECT key, value FROM search_locale.pokemon_search_meta
      WHERE key NOT IN ('data_version', 'schema_version', 'ready', 'package_role');
  `);
}
