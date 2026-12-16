import { lstatSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync as Database } from 'node:sqlite';
import { eq, isNull } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import {
  SearchCard as SourceSearchCard,
  SearchCardLocalization as SourceSearchCardLocalization,
} from '@tcg-cards/db/schema/shared/yugioh/search';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import { fingerprintSearchProjection } from '@tcg-cards/db/search-fingerprint';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import { yugiohLocale } from '@tcg-cards/model/user-config';
import { yugiohFormatIds } from '@tcg-cards/model/yugioh/search/tokens';

type LocaleCode = (typeof yugiohLocale.options)[number];

/** One normalized format legality row for a local search package. */
export type YugiohLegalityRow = {
  format: string;
  status: string;
  score:  number | null;
};

/** Carries one repeatable-read source snapshot for a base or locale package. */
export type SnapshotInput = {
  cards:         Array<typeof SourceSearchCard.$inferSelect>;
  localizations: Array<typeof SourceSearchCardLocalization.$inferSelect>;
  dataVersion:   string;
  locale?:       LocaleCode;
  packageRole:   'base' | 'locale';
};

/** Splits stored legality strings into searchable format rows, expanding an overall status. */
export function yugiohLegalityRows(legalities: string | Record<string, string>): YugiohLegalityRow[] {
  const entries = typeof legalities === 'string'
    ? yugiohFormatIds.map(format => [format, legalities] as const)
    : Object.entries(legalities);

  return entries.map(([format, stored]) => {
    const separator = stored.indexOf(':');
    const status = separator === -1 ? stored : stored.slice(0, separator);
    const rawScore = separator === -1 ? '' : stored.slice(separator + 1);
    const score = status === 'score' && /^\d+(?:\.\d+)?$/.test(rawScore)
      ? Number(rawScore)
      : null;
    return { format, status, score };
  });
}

/** Writes one package with reused prepared statements inside the caller's transaction. */
function populateSnapshot(database: Database, input: SnapshotInput): void {
  const insertCard = database.prepare(`
    INSERT INTO yugioh_search_cards (
      card_id, cid, password, ambit, attribute, race, level, rank, link,
      scale_left, scale_right, link_arrows, attack, defense, image_key, image_sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertCardValue = database.prepare(
    'INSERT INTO yugioh_search_card_values (card_id, field, position, value) VALUES (?, ?, ?, ?)',
  );
  const insertLegality = database.prepare(
    'INSERT INTO yugioh_search_card_legalities (card_id, format, status, score) VALUES (?, ?, ?, ?)',
  );
  const insertLocalization = database.prepare(`
    INSERT INTO yugioh_search_card_localizations (
      card_id, locale, source, name, ruby_name, typeline, text, pendulum_text
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertText = database.prepare(`
    INSERT INTO yugioh_search_text_rows (text_id, card_id, locale, source, kind, body)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const insertMeta = database.prepare('INSERT INTO yugioh_search_meta (key, value) VALUES (?, ?)');
  let textId = 0;

  if (input.packageRole === 'base') {
    for (const card of input.cards) {
      insertCard.run(
        card.cardId,
        card.cid,
        card.password,
        card.ambit,
        card.attribute,
        card.race,
        card.level,
        card.rank,
        card.link,
        card.scaleLeft,
        card.scaleRight,
        card.linkArrows,
        card.attack,
        card.defense,
        card.primaryImageR2Key,
        card.primaryImageSha256,
      );
      for (const [field, values] of [
        ['typeMain', card.typeMain],
        ['typeSub', card.typeSub],
      ] as const) {
        for (const [position, value] of values.entries()) {
          insertCardValue.run(card.cardId, field, position, value);
        }
      }
      for (const legality of yugiohLegalityRows(card.legalities)) {
        insertLegality.run(card.cardId, legality.format, legality.status, legality.score);
      }
    }
  } else {
    for (const row of input.localizations) {
      insertLocalization.run(
        row.cardId,
        row.locale,
        row.source,
        row.name,
        row.rubyName,
        row.typeline,
        row.text,
        row.pendulumText,
      );
      for (const [kind, body] of [
        ['name', row.name],
        ['text', row.text],
        ['pendulum-text', row.pendulumText],
      ] as const) {
        if (body != null && body !== '') {
          insertText.run(++textId, row.cardId, row.locale, row.source, kind, body);
        }
      }
    }
  }

  const metadata = [
    ['data_version', input.dataVersion],
    ['schema_version', String(LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh)],
    ['ready', '1'],
    ['package_role', input.packageRole],
    ...(input.packageRole === 'locale' ? [['locale', input.locale!]] : []),
  ];
  database.exec('INSERT INTO yugioh_search_text_fts(yugioh_search_text_fts) VALUES (\'rebuild\')');
  for (const [key, value] of metadata) {
    insertMeta.run(key, value);
  }
}

/** Generates a same-version base and the requested locale deltas from the PG projection. */
export async function exportYugiohSearch(
  connection: string,
  output: string,
  requestedLocales: readonly string[],
  ddl: string,
  onFileWritten?: () => Promise<void>,
): Promise<void> {
  if (requestedLocales.length === 0) throw new Error('At least one locale is required.');
  const locales = [...new Set(requestedLocales)] as LocaleCode[];
  if (locales.length !== requestedLocales.length || locales.some(value => !yugiohLocale.options.includes(value))) {
    throw new Error('Locale arguments must be supported, unique Yu-Gi-Oh! locale codes.');
  }
  const outputDirectory = resolve(output);
  await mkdir(outputDirectory, { recursive: true });
  const outputFiles = [
    `${outputDirectory}/yugioh-base.sqlite`,
    ...locales.map(value => `${outputDirectory}/yugioh-${value}.sqlite`),
    `${outputDirectory}/search-publication-input.json`,
  ];
  for (const file of outputFiles) {
    if (lstatSync(file, { throwIfNoEntry: false }) || lstatSync(`${file}.json`, { throwIfNoEntry: false })) {
      throw new Error(`Refusing to overwrite an existing local search package: ${file}`);
    }
  }

  const database = createDb(connection);
  try {
    const snapshot = await database.transaction(
      async tx => {
        const cards = await tx.select().from(SourceSearchCard).where(isNull(SourceSearchCard.deletedAt))
          .orderBy(SourceSearchCard.cardId);
        const localizations = await tx.select().from(SourceSearchCardLocalization)
          .where(isNull(SourceSearchCardLocalization.deletedAt))
          .orderBy(
            SourceSearchCardLocalization.cardId,
            SourceSearchCardLocalization.locale,
            SourceSearchCardLocalization.source,
          );
        const pgFingerprint = fingerprintSearchProjection([
          ['cards', cards],
          ['localizations', localizations],
        ]);
        const [publication] = await tx.select().from(SearchPublicationMetadata)
          .where(eq(SearchPublicationMetadata.game, 'yugioh'));
        if (publication == null || !publication.ready
          || publication.pgFingerprint !== pgFingerprint
          || publication.dataVersion !== pgFingerprint
          || publication.schemaVersion !== LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh) {
          throw new Error('The Yu-Gi-Oh! search projection has no matching completed publication metadata. Rebuild it in the desktop runtime first.');
        }
        return {
          cards,
          localizations,
          dataVersion: publication.dataVersion,
          pgFingerprint,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    console.log(JSON.stringify({
      phase:         'source-loaded',
      cards:         snapshot.cards.length,
      localizations: snapshot.localizations.length,
      locales,
    }));

    const basePath = outputFiles[0]!;
    await writeDatabase(basePath, ddl, {
      ...snapshot,
      packageRole: 'base',
    });
    await writeManifest(basePath, {
      game:          'yugioh',
      dataVersion:   snapshot.dataVersion,
      schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh,
      packageRole:   'base',
      rows:          snapshot.cards.length,
    });
    console.log(JSON.stringify({ packageRole: 'base', output: basePath, bytes: (await stat(basePath)).size }));
    await onFileWritten?.();

    for (const [index, value] of locales.entries()) {
      const localeRows = snapshot.localizations.filter(row => row.locale === value);
      const outputPath = outputFiles[index + 1]!;
      await writeDatabase(outputPath, ddl, {
        ...snapshot,
        localizations: localeRows,
        locale:        value,
        packageRole:   'locale',
      });
      await writeManifest(outputPath, {
        game:          'yugioh',
        dataVersion:   snapshot.dataVersion,
        schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.yugioh,
        packageRole:   'locale',
        locale:        value,
        rows:          localeRows.length,
      });
      console.log(JSON.stringify({ packageRole: 'locale', locale: value, output: outputPath, bytes: (await stat(outputPath)).size }));
      await onFileWritten?.();
    }
    await writeFile(`${outputDirectory}/search-publication-input.json`, `${JSON.stringify({
      game:          'yugioh',
      pgFingerprint: snapshot.pgFingerprint,
    }, null, 2)}\n`);
  } finally {
    await database.$client.end({ timeout: 0 });
  }
}

/** Creates one SQLite file from the generated schema and the selected source rows. */
export async function writeDatabase(path: string, ddl: string, input: SnapshotInput): Promise<void> {
  const database = new Database(path);
  try {
    database.exec('PRAGMA foreign_keys = OFF');
    database.exec(ddl);
    database.exec('BEGIN IMMEDIATE');
    try {
      populateSnapshot(database, input);
      database.exec('COMMIT');
    } catch (error) {
      // SQLite can already have rolled back the transaction on disk or I/O failures.
      if (database.isTransaction) database.exec('ROLLBACK');
      throw error;
    }
  } finally {
    database.close();
  }
}

/** Writes package identity and file size next to the immutable SQLite database. */
async function writeManifest(path: string, metadata: Record<string, unknown>): Promise<void> {
  await writeFile(`${path}.json`, `${JSON.stringify({ ...metadata, bytes: (await stat(path)).size }, null, 2)}\n`);
}
