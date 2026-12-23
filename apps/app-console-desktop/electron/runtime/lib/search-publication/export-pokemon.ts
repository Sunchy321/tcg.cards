import { lstatSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseSync as Database } from 'node:sqlite';

import { eq } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import { locale as pokemonLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';

import {
  fingerprintPokemonSearchProjection,
  loadPokemonSearchProjectionRows,
  type PokemonSearchProjectionRows,
} from '../search-publication';

type LocaleCode = (typeof pokemonLocale.options)[number];
type ProjectionDb = Parameters<typeof loadPokemonSearchProjectionRows>[0];

/** Carries one repeatable-read Pokémon projection snapshot for a base or locale package. */
export type SnapshotInput = PokemonSearchProjectionRows & {
  dataVersion: string;
  locale?:     LocaleCode;
  packageRole: 'base' | 'locale';
};

/** Joins non-null pieces with the same newline separator used by the search projection. */
function concatWs(parts: ReadonlyArray<string | null>): string | null {
  const present = parts.filter((part): part is string => part != null);
  return present.length === 0 ? null : present.join('\n');
}

/** Builds the exact full-wording body used by the search projection for one localization. */
function localizationBody(
  input: SnapshotInput,
  cardId: string,
  locale: LocaleCode,
): string {
  const moves = input.moves.filter(move => move.cardId === cardId && move.locale === locale);
  const texts = input.texts.filter(text => text.cardId === cardId && text.locale === locale);
  const effectRows = texts
    .filter(text => text.kind === 'effect')
    .sort((left, right) => left.position - right.position);
  const effectRaw = effectRows.length === 0
    ? null
    : effectRows.map(text => text.text).join('\n');
  const abilityRows = moves
    .filter(move => move.kind === 'ability')
    .sort((left, right) => left.position - right.position);
  const attackRows = moves
    .filter(move => move.kind === 'attack')
    .sort((left, right) => left.position - right.position);
  const ruleRows = texts
    .filter(text => text.kind === 'rule')
    .sort((left, right) => left.position - right.position);
  return concatWs([
    effectRaw === '' ? null : effectRaw,
    abilityRows.length === 0 ? null : abilityRows.map(move => move.text ?? '').join('\n'),
    attackRows.length === 0 ? null : attackRows.map(move => move.text ?? '').join('\n'),
    ruleRows.length === 0 ? null : ruleRows.map(text => text.text).join('\n'),
  ]) ?? '';
}

/** Writes one package with reused prepared statements inside the caller's transaction. */
function populateSnapshot(database: Database, input: SnapshotInput): void {
  const insertCard = database.prepare(`
    INSERT INTO pokemon_search_cards (
      card_id, ambit, kind, subtype, stage, level, hp, retreat, retreat_cost
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertCardValue = database.prepare(
    'INSERT INTO pokemon_search_card_values (card_id, field, position, value) VALUES (?, ?, ?, ?)',
  );
  const insertAttack = database.prepare(`
    INSERT INTO pokemon_search_card_attacks (
      card_id, position, cost, damage, damage_value, damage_modifier
    ) VALUES (?, ?, ?, ?, ?, ?)`);
  const insertModifier = database.prepare(`
    INSERT INTO pokemon_search_card_modifiers (
      card_id, kind, position, type, value_kind, value_text, value_amount
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const insertCost = database.prepare(`
    INSERT INTO pokemon_search_costs (cost, g, r, w, l, p, f, d, m, y, n, c)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertCostSpecial = database.prepare(
    'INSERT INTO pokemon_search_cost_specials (cost, symbol, count) VALUES (?, ?, ?)',
  );
  const insertLocalization = database.prepare(`
    INSERT INTO pokemon_search_card_localizations (
      card_id, locale, name, ruby_name, evolves_from
    ) VALUES (?, ?, ?, ?, ?)`);
  const insertMove = database.prepare(`
    INSERT INTO pokemon_search_card_localization_moves (
      card_id, locale, kind, position, name, text
    ) VALUES (?, ?, ?, ?, ?, ?)`);
  const insertText = database.prepare(`
    INSERT INTO pokemon_search_card_localization_texts (
      card_id, locale, kind, position, label, text
    ) VALUES (?, ?, ?, ?, ?, ?)`);
  const insertCandidate = database.prepare(`
    INSERT INTO pokemon_search_card_candidates (
      card_id, request_locale, "set", set_code, set_name, number, lang, rarity,
      regulation_mark, stamp, edition, release_date, piece_format,
      image_key, image_width, image_height
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertTextRow = database.prepare(`
    INSERT INTO pokemon_search_text_rows (text_id, card_id, locale, kind, position, body)
    VALUES (?, ?, ?, ?, ?, ?)`);
  const insertMeta = database.prepare('INSERT INTO pokemon_search_meta (key, value) VALUES (?, ?)');
  let textId = 0;

  if (input.packageRole === 'base') {
    for (const card of input.cards) {
      insertCard.run(
        card.cardId,
        card.ambit,
        card.kind,
        card.subtype,
        card.stage,
        card.level,
        card.hp,
        card.retreat,
        card.retreatCost,
      );
      for (const [field, values] of [
        ['type', card.types],
        ['marker', card.markers],
        ['print-lang', card.printLangs],
      ] as const) {
        for (const [position, value] of values.entries()) {
          insertCardValue.run(card.cardId, field, position, value);
        }
      }
    }
    for (const attack of input.attacks) {
      insertAttack.run(
        attack.cardId,
        attack.position,
        attack.cost,
        attack.damage,
        attack.damageValue,
        attack.damageModifier,
      );
    }
    for (const modifier of input.modifiers) {
      insertModifier.run(
        modifier.cardId,
        modifier.kind,
        modifier.position,
        modifier.type,
        modifier.valueKind,
        modifier.valueText,
        modifier.valueAmount,
      );
    }
    for (const cost of input.costs) {
      insertCost.run(
        cost.cost,
        cost.g,
        cost.r,
        cost.w,
        cost.l,
        cost.p,
        cost.f,
        cost.d,
        cost.m,
        cost.y,
        cost.n,
        cost.c,
      );
      const counts = new Map<string, number>();
      for (const symbol of cost.specials) {
        counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
      }
      for (const [symbol, count] of [...counts.entries()].sort(([left], [right]) => left < right ? -1 : 1)) {
        insertCostSpecial.run(cost.cost, symbol, count);
      }
    }
  } else {
    const locale = input.locale!;
    const localizations = input.localizations.filter(row => row.locale === locale);
    const moves = input.moves.filter(row => row.locale === locale);
    const texts = input.texts.filter(row => row.locale === locale);
    const candidates = input.candidates.filter(row => row.requestLocale === locale);

    for (const row of localizations) {
      insertLocalization.run(row.cardId, row.locale, row.name, row.rubyName, row.evolvesFrom);
    }
    for (const row of moves) {
      insertMove.run(row.cardId, row.locale, row.kind, row.position, row.name, row.text);
    }
    for (const row of texts) {
      insertText.run(row.cardId, row.locale, row.kind, row.position, row.label, row.text);
    }
    for (const row of candidates) {
      insertCandidate.run(
        row.cardId,
        row.requestLocale,
        row.set,
        row.setCode,
        row.setName,
        row.number,
        row.lang,
        row.rarity,
        row.regulationMark,
        row.stamp,
        row.edition,
        row.releaseDate,
        row.pieceFormat,
        row.imageKey,
        row.imageWidth,
        row.imageHeight,
      );
    }

    for (const localization of localizations) {
      insertTextRow.run(
        ++textId,
        localization.cardId,
        localization.locale,
        'name',
        0,
        localization.name,
      );
      if (localization.rubyName != null && localization.rubyName !== '') {
        insertTextRow.run(
          ++textId,
          localization.cardId,
          localization.locale,
          'ruby',
          0,
          localization.rubyName,
        );
      }
      if (localization.evolvesFrom != null && localization.evolvesFrom !== '') {
        insertTextRow.run(
          ++textId,
          localization.cardId,
          localization.locale,
          'evolves-from',
          0,
          localization.evolvesFrom,
        );
      }
      const body = localizationBody(input, localization.cardId, localization.locale);
      if (body !== '') {
        insertTextRow.run(
          ++textId,
          localization.cardId,
          localization.locale,
          'text',
          0,
          body,
        );
      }
      const abilityNames = moves
        .filter(move => move.cardId === localization.cardId && move.kind === 'ability')
        .sort((left, right) => left.position - right.position)
        .map(move => move.name)
        .join('\n');
      if (abilityNames !== '') {
        insertTextRow.run(
          ++textId,
          localization.cardId,
          localization.locale,
          'ability',
          0,
          abilityNames,
        );
      }
      for (const move of moves
        .filter(candidate => candidate.cardId === localization.cardId && candidate.kind === 'attack')
        .sort((left, right) => left.position - right.position)) {
        if (move.name !== '') {
          insertTextRow.run(
            ++textId,
            localization.cardId,
            localization.locale,
            'attack',
            move.position,
            move.name,
          );
        }
      }
      const rulesText = texts
        .filter(text => text.cardId === localization.cardId && text.kind === 'rule')
        .sort((left, right) => left.position - right.position)
        .map(text => text.text)
        .join('\n');
      if (rulesText !== '') {
        insertTextRow.run(
          ++textId,
          localization.cardId,
          localization.locale,
          'rule',
          0,
          rulesText,
        );
      }
    }
  }

  const metadata = [
    ['data_version', input.dataVersion],
    ['schema_version', String(LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon)],
    ['ready', '1'],
    ['package_role', input.packageRole],
    ...(input.packageRole === 'locale' ? [['locale', input.locale!]] : []),
  ];
  database.exec('INSERT INTO pokemon_search_text_fts(pokemon_search_text_fts) VALUES (\'rebuild\')');
  for (const [key, value] of metadata) {
    insertMeta.run(key, value);
  }
}

/** Generates a same-version base and the requested locale deltas from the PG projection. */
export async function exportPokemonSearch(
  connection: string,
  output: string,
  requestedLocales: readonly string[],
  ddl: string,
  onFileWritten?: () => Promise<void>,
): Promise<void> {
  if (requestedLocales.length === 0) throw new Error('At least one locale is required.');
  const locales = [...new Set(requestedLocales)] as LocaleCode[];
  if (locales.length !== requestedLocales.length || locales.some(value => !pokemonLocale.options.includes(value))) {
    throw new Error('Locale arguments must be supported, unique Pokémon locale codes.');
  }
  const outputDirectory = resolve(output);
  await mkdir(outputDirectory, { recursive: true });
  const outputFiles = [
    `${outputDirectory}/pokemon-base.sqlite`,
    ...locales.map(value => `${outputDirectory}/pokemon-${value}.sqlite`),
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
        const rows = await loadPokemonSearchProjectionRows(tx as unknown as ProjectionDb);
        const pgFingerprint = fingerprintPokemonSearchProjection(rows);
        const [publication] = await tx.select().from(SearchPublicationMetadata)
          .where(eq(SearchPublicationMetadata.game, 'pokemon'));
        if (publication == null || !publication.ready
          || publication.pgFingerprint !== pgFingerprint
          || publication.dataVersion !== pgFingerprint
          || publication.schemaVersion !== LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon) {
          throw new Error('The Pokémon search projection has no matching completed publication metadata. Rebuild it in the desktop runtime first.');
        }
        return {
          ...rows,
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
    await writeDatabase(basePath, ddl, { ...snapshot, packageRole: 'base' });
    await writeManifest(basePath, {
      game:          'pokemon',
      dataVersion:   snapshot.dataVersion,
      schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
      packageRole:   'base',
      rows:          snapshot.cards.length,
    });
    console.log(JSON.stringify({ packageRole: 'base', output: basePath, bytes: (await stat(basePath)).size }));
    await onFileWritten?.();

    for (const [index, locale] of locales.entries()) {
      const outputPath = outputFiles[index + 1]!;
      await writeDatabase(outputPath, ddl, {
        ...snapshot,
        locale,
        packageRole: 'locale',
      });
      await writeManifest(outputPath, {
        game:          'pokemon',
        dataVersion:   snapshot.dataVersion,
        schemaVersion: LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
        packageRole:   'locale',
        locale,
        rows:          snapshot.localizations.filter(row => row.locale === locale).length,
      });
      console.log(JSON.stringify({ packageRole: 'locale', locale, output: outputPath, bytes: (await stat(outputPath)).size }));
      await onFileWritten?.();
    }
    await writeFile(`${outputDirectory}/search-publication-input.json`, `${JSON.stringify({
      game:          'pokemon',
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
