import type { SearchPublicationManifest } from '@tcg-cards/model/search/publication';

import type { SearchSnapshotBatch } from './snapshot-batch';
import type { SearchSnapshotReader } from './snapshot-reader';
import { pokemonSearchFtsSql } from './pokemon-fts-sql';

/** Tunable remote-call sizing; batches flush on either bound. */
export type PokemonD1SnapshotSizing = {
  maxStatements: number;
  maxBytes:      number;
};

/** Inputs for one Pokémon D1 snapshot generation from opened local package readers. */
export type PokemonD1SnapshotInput = {
  manifest: SearchPublicationManifest & { game: 'pokemon' };
  packages: { base: SearchSnapshotReader, locales: Record<string, SearchSnapshotReader> };
  /** `rebuild` regenerates the FTS index in one closing statement; `incremental` writes it row by row. */
  ftsMode:  'rebuild' | 'incremental';
  sizing?:  Partial<PokemonD1SnapshotSizing>;
  ftsSql?:  string;
};

/** Insert order is parents-first so remote foreign keys stay satisfied per segment. */
const POKEMON_BASE_TABLES = [
  'pokemon_search_cards',
  'pokemon_search_card_values',
  'pokemon_search_card_attacks',
  'pokemon_search_card_modifiers',
  'pokemon_search_costs',
  'pokemon_search_cost_specials',
] as const;

/** Locale-scoped tables copied from each language package in dependency-safe order. */
const POKEMON_LOCALE_TABLES = [
  { table: 'pokemon_search_card_localizations', column: 'locale' },
  { table: 'pokemon_search_card_localization_moves', column: 'locale' },
  { table: 'pokemon_search_card_localization_texts', column: 'locale' },
  { table: 'pokemon_search_card_candidates', column: 'request_locale' },
  { table: 'pokemon_search_text_rows', column: 'locale' },
] as const;

/** Delete order is children-first so the clearing batch respects the same foreign keys. */
const POKEMON_DELETE_TABLES = [
  'pokemon_search_cost_specials',
  'pokemon_search_costs',
  'pokemon_search_text_rows',
  'pokemon_search_card_candidates',
  'pokemon_search_card_localization_texts',
  'pokemon_search_card_localization_moves',
  'pokemon_search_card_localizations',
  'pokemon_search_card_modifiers',
  'pokemon_search_card_attacks',
  'pokemon_search_card_values',
  'pokemon_search_cards',
] as const;

const POKEMON_SIZING: PokemonD1SnapshotSizing = { maxStatements: 300, maxBytes: 512 * 1024 };

/**
 * Streams one replace-in-place Pokémon D1 snapshot as remotely applicable batches.
 * Readiness metadata is only written by the final batch so an interrupted load
 * keeps the store unready and the sites fall back to PostgreSQL.
 */
export async function* generatePokemonD1SnapshotBatches(
  input: PokemonD1SnapshotInput,
): AsyncGenerator<SearchSnapshotBatch> {
  const sizing = { ...POKEMON_SIZING, ...input.sizing };
  assertPackageMetadata(input.packages.base, input.manifest, 'base', null);
  for (const descriptor of input.manifest.packages) {
    if (descriptor.role !== 'locale') continue;
    const reader = input.packages.locales[descriptor.locale];
    if (reader == null) throw new Error(`Missing open package reader for locale ${descriptor.locale}.`);
    assertPackageMetadata(reader, input.manifest, 'locale', descriptor.locale);
  }

  yield {
    role:       'ddl',
    table:      null,
    final:      true,
    statements: [input.ftsSql ?? await pokemonSearchFtsSql()],
  };
  yield { role: 'meta-clear', table: null, final: true, statements: ['DELETE FROM pokemon_search_meta;'] };
  yield {
    role:       'clear',
    table:      null,
    final:      true,
    statements: POKEMON_DELETE_TABLES.map(table => `DELETE FROM ${table};`),
  };
  if (input.ftsMode === 'incremental') {
    yield {
      role:       'fts',
      table:      null,
      final:      true,
      statements: ['INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'delete-all\');'],
    };
  }

  for (const table of POKEMON_BASE_TABLES) {
    yield* insertTableBatches({
      reader:           input.packages.base,
      table,
      sizing,
      deleteStatements: [`DELETE FROM ${table};`],
    });
  }

  let nextTextId = 1;
  for (const descriptor of input.manifest.packages) {
    if (descriptor.role !== 'locale') continue;
    const reader = input.packages.locales[descriptor.locale]!;
    const localeLiteral = sqlLiteral(descriptor.locale);
    for (const { table, column } of POKEMON_LOCALE_TABLES) {
      const where = `${column} = ${localeLiteral}`;
      const isTextRows = table === 'pokemon_search_text_rows';
      yield* insertTableBatches({
        reader,
        table,
        where,
        sizing,
        ...(isTextRows
          ? {
            transform: row => ({ ...row, text_id: nextTextId++ }),
            ftsMode:   input.ftsMode === 'incremental' ? 'external-content' as const : undefined,
          }
          : {}),
        deleteStatements: [`DELETE FROM ${table} WHERE ${where};`],
      });
    }
  }

  if (input.ftsMode === 'rebuild') {
    yield {
      role:       'fts',
      table:      null,
      final:      true,
      statements: ['INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\');'],
    };
  }
  yield {
    role:       'meta',
    table:      null,
    final:      true,
    statements: [
      `INSERT INTO pokemon_search_meta (key, value) VALUES ('data_version', ${sqlLiteral(input.manifest.dataVersion)});`,
      `INSERT INTO pokemon_search_meta (key, value) VALUES ('release_hash', ${sqlLiteral(input.manifest.releaseHash)});`,
      `INSERT INTO pokemon_search_meta (key, value) VALUES ('schema_version', ${sqlLiteral(String(input.manifest.schemaVersion))});`,
      'INSERT INTO pokemon_search_meta (key, value) VALUES (\'ready\', \'1\');',
    ],
  };
}

/** Validates a package's embedded role, locale, schema, and logical data version. */
function assertPackageMetadata(
  reader: SearchSnapshotReader,
  manifest: SearchPublicationManifest,
  role: 'base' | 'locale',
  locale: string | null,
): void {
  const metadata = reader.readMeta();
  if (metadata.get('ready') !== '1'
    || metadata.get('data_version') !== manifest.dataVersion
    || Number(metadata.get('schema_version')) !== manifest.schemaVersion
    || metadata.get('package_role') !== role
    || (role === 'locale' && metadata.get('locale') !== locale)) {
    throw new Error('A local Pokémon package does not match the selected release.');
  }
}

/** Streams one table as insert batches, keeping every statement's table segment parents-first safe. */
async function* insertTableBatches(input: {
  reader:            SearchSnapshotReader;
  table:             string;
  where?:            string;
  sizing:            PokemonD1SnapshotSizing;
  transform?:        (row: Record<string, unknown>) => Record<string, unknown>;
  /** Emits one follow-up statement per row for incremental external-content FTS inserts. */
  ftsMode?:          'external-content';
  /** Exact-range deletes for this segment, attached to the first batch for idempotent replay. */
  deleteStatements?: string[];
}): AsyncGenerator<SearchSnapshotBatch> {
  const columns = input.reader.tableColumns(input.table);
  const selected = columns.map(quoteIdentifier).join(', ');
  let statements: string[] = [];
  let bytes = 0;
  let count = 0;
  let first = true;
  for (const sourceRow of input.reader.iterateRows(input.table, input.where)) {
    const row = input.transform?.(sourceRow) ?? sourceRow;
    const values = columns.map(column => sqlLiteral(row[column]));
    const statement = `INSERT INTO ${quoteIdentifier(input.table)} (${selected}) VALUES (${values.join(', ')});`;
    statements.push(statement);
    bytes += statement.length;
    if (input.ftsMode === 'external-content') {
      const ftsStatement = externalContentFtsStatement(input.table, row);
      statements.push(ftsStatement);
      bytes += ftsStatement.length;
    }
    count++;
    if (statements.length >= input.sizing.maxStatements || bytes >= input.sizing.maxBytes) {
      yield {
        role:  'insert',
        table: input.table,
        final: false,
        statements,
        ...(first ? { deleteStatements: input.deleteStatements } : {}),
      };
      first = false;
      statements = [];
      bytes = 0;
    }
  }
  yield {
    role:         'insert',
    table:        input.table,
    final:        true,
    expectedRows: count,
    statements,
    ...(first ? { deleteStatements: input.deleteStatements } : {}),
  };
}

/** Builds the incremental FTS companion statement for one text row. */
function externalContentFtsStatement(table: string, row: Record<string, unknown>): string {
  const ftsTable = table.replace(/_text_rows$/, '_text_fts');
  const rowid = row.text_id;
  const body = row.body;
  if (typeof rowid !== 'number' || typeof body !== 'string') {
    throw new Error(`The "${table}" row is missing its text identity or body.`);
  }
  return `INSERT INTO ${quoteIdentifier(ftsTable)}(rowid, body) VALUES (${rowid}, ${sqlLiteral(body)});`;
}

/** Escapes one SQLite table or column name selected from the fixed search schema. */
function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** Preserves arbitrary UTF-8 text and scalar values in a generated SQL statement. */
function sqlLiteral(value: unknown): string {
  if (value == null) return 'NULL';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string') {
    if (value.includes('\0')) return `CAST(X'${Buffer.from(value, 'utf8').toString('hex')}' AS TEXT)`;
    return `'${value.replaceAll('\'', '\'\'')}'`;
  }
  throw new Error('A local Pokémon package contains an unsupported SQL value.');
}
