import { and, gt, inArray, isNull, sql } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import { Card, CardLocalization } from '@tcg-cards/db/schema/shared/pokemon/card';
import { Print } from '@tcg-cards/db/schema/shared/pokemon/print';
import { Set as PokemonSet, SetLocalization } from '@tcg-cards/db/schema/shared/pokemon/set';
import {
  SearchCard,
  SearchCardAttack,
  SearchCardCandidatePrint,
  SearchCardLocalization,
  SearchCardLocalizationMove,
  SearchCardLocalizationText,
  SearchCardModifier,
  SearchCost,
  searchCostFixedSymbols,
} from '@tcg-cards/db/schema/shared/pokemon/search';
import { SearchPublicationMetadata } from '@tcg-cards/db/schema/remote';
import { fingerprintSearchProjection } from '@tcg-cards/db/search-fingerprint';
import { mainLocale, type Locale } from '@tcg-cards/model/pokemon/schema/basic';
import {
  parsePokemonDamageExpression,
  normalizePokemonCostTokens,
} from '@tcg-cards/model/pokemon/search/cost';
import {
  normalizePokemonModifierType,
  normalizePokemonModifierValue,
  type PokemonModifierKind,
} from '@tcg-cards/model/pokemon/search/modifier';
import { pokemonTypeLetters } from '@tcg-cards/model/pokemon/search/tokens';
import { LOCAL_SEARCH_SCHEMA_VERSIONS } from '@tcg-cards/model/search/publication';
import { selectDefaultPrint } from '@tcg-cards/shared/pokemon/print-selection';

/** Accepts the existing desktop database without a remote build dependency. */
type SearchDb = ReturnType<typeof createDb>;

/** Transaction handle used while one search projection rebuild runs. */
type SearchTransaction = Parameters<Parameters<SearchDb['transaction']>[0]>[0];

/** Row shape loaded from the Pokémon card domain table. */
type DomainCard = typeof Card.$inferSelect;

/** Row shape loaded from the Pokémon localization domain table. */
type DomainCardLocalization = typeof CardLocalization.$inferSelect;

/** Row shape loaded from the Pokémon print domain table. */
type DomainPrint = typeof Print.$inferSelect;

/** Row shape loaded from the Pokémon set domain table. */
type DomainSet = typeof PokemonSet.$inferSelect;

/** Row shape loaded from the Pokémon set-localization domain table. */
type DomainSetLocalization = typeof SetLocalization.$inferSelect;

/** Search card row before persistence timestamps are attached. */
export type PokemonSearchCardRow = Omit<typeof SearchCard.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search attack row before persistence timestamps are attached. */
export type PokemonSearchAttackRow = Omit<typeof SearchCardAttack.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search modifier row before persistence timestamps are attached. */
export type PokemonSearchModifierRow = Omit<typeof SearchCardModifier.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search localization row before persistence timestamps are attached. */
export type PokemonSearchLocalizationRow = Omit<typeof SearchCardLocalization.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search localization move row before persistence timestamps are attached. */
export type PokemonSearchMoveRow = Omit<typeof SearchCardLocalizationMove.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search localization text row before persistence timestamps are attached. */
export type PokemonSearchTextRow = Omit<typeof SearchCardLocalizationText.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search candidate print row before persistence timestamps are attached. */
export type PokemonSearchCandidatePrintRow = Omit<typeof SearchCardCandidatePrint.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

/** Search cost dictionary row before persistence timestamps are attached. */
export type PokemonSearchCostRow = Omit<typeof SearchCost.$inferInsert, 'createdAt' | 'updatedAt' | 'deletedAt'>;

const cardBatchSize = 500;
const rowBatchSize = 1000;

/** Maps canonical English type names to the uppercase Sigilora letters stored in modifiers. */
const typeLetterByName = new Map(
  Object.entries(pokemonTypeLetters).map(([letter, name]) => [name, letter.toUpperCase()]),
);

/** Fixed energy symbols with dedicated cost dictionary columns. */
const fixedCostSymbolSet = new Set<string>(searchCostFixedSymbols);

/** Formats one normalized symbol token list as a braced cost expression. */
function formatBracedCost(tokens: readonly string[]): string {
  return tokens.map(token => `{${token}}`).join('');
}

/** Normalizes a retreat cost count into its token list, distinguishing free and paid retreats. */
function retreatCostTokens(retreat: number): string[] {
  return retreat === 0 ? ['0'] : Array.from({ length: retreat }, () => 'C');
}

/** Normalizes an unparsed modifier value using the same textual folding as search queries. */
function normalizeModifierSourceText(raw: string | null | undefined): string {
  if (raw == null) {
    return '';
  }

  const firstLine = raw
    .split(/\r?\n/)
    .map(part => part.trim())
    .find(part => part !== '')
    ?? '';

  return firstLine
    .replace(/＋/g, '+')
    .replace(/[−–—－]/g, '-')
    .replace(/[xX]/g, '×')
    .replace(/\s+/g, '')
    .replace(/\.0+$/, '');
}

/** Projects one stored modifier type to its canonical energy letter or a source fallback. */
function projectModifierType(rawType: string): string {
  const canonicalName = normalizePokemonModifierType(rawType);
  if (canonicalName != null) {
    return typeLetterByName.get(canonicalName) ?? canonicalName;
  }

  const fallback = rawType.trim().toLowerCase();
  return fallback === '' ? '?' : fallback;
}

/** Projects one stored weakness or resistance entry into structured comparison columns. */
function projectModifierEntry(
  rawType: string,
  rawValue: string,
  kind: PokemonModifierKind,
): { type: string, valueKind: string | null, valueText: string | null, valueAmount: number | null } {
  const value = normalizePokemonModifierValue(rawValue, kind);
  if (value == null) {
    return {
      type:        projectModifierType(rawType),
      valueKind:   null,
      valueText:   normalizeModifierSourceText(rawValue),
      valueAmount: null,
    };
  }

  return {
    type:        projectModifierType(rawType),
    valueKind:   value.dimension,
    valueText:   value.text,
    valueAmount: value.amount,
  };
}

/** Projects one Pokémon domain card and its prints into the search card row. */
export function projectPokemonSearchCard(
  card: DomainCard,
  prints: readonly Pick<DomainPrint, 'lang'>[],
): PokemonSearchCardRow {
  const retreat = card.retreat;
  const retreatCost = card.kind === 'pokemon'
    ? (retreat == null ? null : formatBracedCost(retreatCostTokens(retreat)))
    : null;
  const printLanguageSet = new Set<string>(prints.map(print => print.lang));
  const printLangs = mainLocale.options.filter(locale => printLanguageSet.has(locale));

  return {
    cardId:  card.cardId,
    ambit:   card.ambit,
    kind:    card.kind,
    subtype: card.subtype,
    markers: card.markers,
    stage:   card.stage,
    level:   card.level,
    hp:      card.hp,
    types:   card.types,
    retreat,
    retreatCost,
    printLangs,
  };
}

/** Projects every attack on one Pokémon card into normalized cost and damage search rows. */
export function projectPokemonSearchAttacks(card: Pick<DomainCard, 'cardId' | 'attacks'>): PokemonSearchAttackRow[] {
  return card.attacks.map((attack, position) => {
    const costTokens = normalizePokemonCostTokens(attack.cost);
    const damage = parsePokemonDamageExpression(attack.damage);

    return {
      cardId:         card.cardId,
      position,
      cost:           formatBracedCost(costTokens),
      damage:         attack.damage,
      damageValue:    damage?.value ?? null,
      damageModifier: damage?.modifier ?? null,
    };
  });
}

/** Projects every weakness and resistance entry into structured search rows. */
export function projectPokemonSearchModifiers(
  card: Pick<DomainCard, 'cardId' | 'weakness' | 'resistance'>,
): PokemonSearchModifierRow[] {
  const rows: PokemonSearchModifierRow[] = [];

  card.weakness.forEach((entry, position) => {
    rows.push({
      cardId: card.cardId,
      kind:   'weakness',
      position,
      ...projectModifierEntry(entry.type, entry.value, 'weakness'),
    });
  });

  card.resistance.forEach((entry, position) => {
    rows.push({
      cardId: card.cardId,
      kind:   'resistance',
      position,
      ...projectModifierEntry(entry.type, entry.value, 'resistance'),
    });
  });

  return rows;
}

/** Splits one card localization into its same-record localization row, moves, and text rows. */
export function projectPokemonSearchLocalization(localization: DomainCardLocalization): {
  localization: PokemonSearchLocalizationRow;
  moves:        PokemonSearchMoveRow[];
  texts:        PokemonSearchTextRow[];
} {
  const moves: PokemonSearchMoveRow[] = [];
  const texts: PokemonSearchTextRow[] = [];

  localization.attacks.forEach((move, position) => {
    moves.push({
      cardId: localization.cardId,
      locale: localization.locale,
      kind:   'attack',
      position,
      name:   move.name,
      text:   move.text,
    });
  });

  localization.abilities.forEach((move, position) => {
    moves.push({
      cardId: localization.cardId,
      locale: localization.locale,
      kind:   'ability',
      position,
      name:   move.name,
      text:   move.text,
    });
  });

  localization.effect.forEach((text, position) => {
    texts.push({
      cardId: localization.cardId,
      locale: localization.locale,
      kind:   'effect',
      position,
      label:  null,
      text,
    });
  });

  localization.rules.forEach((rule, position) => {
    texts.push({
      cardId: localization.cardId,
      locale: localization.locale,
      kind:   'rule',
      position,
      label:  rule.label,
      text:   rule.text,
    });
  });

  return {
    localization: {
      cardId:      localization.cardId,
      locale:      localization.locale,
      name:        localization.name,
      rubyName:    localization.rubyName,
      evolvesFrom: localization.evolvesFrom,
    },
    moves,
    texts,
  };
}

/** Picks the localized set name using the request locale, English, then declared locale order. */
function localizedSetName(rows: readonly DomainSetLocalization[], requestLocale: Locale): string | null {
  const byLocale = new Map(rows.map(row => [row.lang, row.name]));
  const direct = byLocale.get(requestLocale) ?? byLocale.get('en');
  if (direct != null) {
    return direct;
  }

  const ordered = [...rows].sort((left, right) =>
    mainLocale.options.indexOf(left.lang) - mainLocale.options.indexOf(right.lang));
  return ordered[0]?.name ?? null;
}

/** Returns the default image resource shape when both the resource key and dimensions are complete. */
function candidateImage(print: DomainPrint): { key: string, width: number, height: number } | null {
  const resources = print.imageResources;
  const key = resources?.defaultKey ?? null;
  const dimensions = resources?.defaultDimensions ?? null;
  if (key == null || key === '' || dimensions == null) {
    return null;
  }

  if (dimensions.width <= 0 || dimensions.height <= 0) {
    return null;
  }

  return { key, width: dimensions.width, height: dimensions.height };
}

/** Projects one display candidate print for a card and request locale. */
export function projectPokemonSearchCandidatePrint(
  cardId: string,
  requestLocale: Locale,
  print: DomainPrint,
  set: DomainSet | undefined,
  setLocalizations: readonly DomainSetLocalization[],
): PokemonSearchCandidatePrintRow {
  const image = candidateImage(print);

  return {
    cardId,
    requestLocale,
    set:            print.set,
    setCode:        set?.code ?? null,
    setName:        localizedSetName(setLocalizations, requestLocale),
    number:         print.number,
    lang:           print.lang,
    rarity:         print.rarity,
    regulationMark: print.regulationMark,
    stamp:          print.stamp,
    edition:        print.edition,
    releaseDate:    print.releaseDate,
    pieceFormat:    print.pieceFormat,
    imageKey:       image?.key ?? null,
    imageWidth:     image?.width ?? null,
    imageHeight:    image?.height ?? null,
  };
}

/** Builds one normalized search cost dictionary row with fixed symbol counts and unknown symbols. */
export function projectPokemonSearchCost(cost: string, tokens: readonly string[]): PokemonSearchCostRow {
  const counts = new Map<string, number>();
  for (const symbol of searchCostFixedSymbols) {
    counts.set(symbol, 0);
  }

  for (const token of tokens) {
    if (fixedCostSymbolSet.has(token)) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }

  return {
    cost,
    tokens:   [...tokens],
    g:        counts.get('G') ?? 0,
    r:        counts.get('R') ?? 0,
    w:        counts.get('W') ?? 0,
    l:        counts.get('L') ?? 0,
    p:        counts.get('P') ?? 0,
    f:        counts.get('F') ?? 0,
    d:        counts.get('D') ?? 0,
    m:        counts.get('M') ?? 0,
    y:        counts.get('Y') ?? 0,
    n:        counts.get('N') ?? 0,
    c:        counts.get('C') ?? 0,
    specials: tokens.filter(token => !fixedCostSymbolSet.has(token)),
  };
}

/** Splits rows into bounded insert chunks. */
function chunks<T>(rows: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < rows.length; index += size) {
    result.push(rows.slice(index, index + size));
  }

  return result;
}

/** Writes one batch of search cards, clearing soft-delete markers for active cards. */
async function writeSearchCards(tx: SearchTransaction, rows: readonly PokemonSearchCardRow[]): Promise<void> {
  for (const batch of chunks(rows, rowBatchSize)) {
    const now = new Date();
    await tx.insert(SearchCard).values(batch.map(row => ({
      ...row,
      updatedAt: now,
      deletedAt: null,
    }))).onConflictDoUpdate({
      target: SearchCard.cardId,
      set:    {
        ambit:       sql`excluded.ambit`,
        kind:        sql`excluded.kind`,
        subtype:     sql`excluded.subtype`,
        markers:     sql`excluded.markers`,
        stage:       sql`excluded.stage`,
        level:       sql`excluded.level`,
        hp:          sql`excluded.hp`,
        types:       sql`excluded.types`,
        retreat:     sql`excluded.retreat`,
        retreatCost: sql`excluded.retreat_cost`,
        printLangs:  sql`excluded.print_langs`,
        updatedAt:   now,
        deletedAt:   null,
      },
    });
  }
}

/** Writes search card localization rows, clearing soft-delete markers for active cards. */
async function writeSearchLocalizations(
  tx: SearchTransaction,
  rows: readonly PokemonSearchLocalizationRow[],
): Promise<void> {
  for (const batch of chunks(rows, rowBatchSize)) {
    const now = new Date();
    await tx.insert(SearchCardLocalization).values(batch.map(row => ({
      ...row,
      updatedAt: now,
      deletedAt: null,
    }))).onConflictDoUpdate({
      target: [SearchCardLocalization.cardId, SearchCardLocalization.locale],
      set:    {
        name:        sql`excluded.name`,
        rubyName:    sql`excluded.ruby_name`,
        evolvesFrom: sql`excluded.evolves_from`,
        updatedAt:   now,
        deletedAt:   null,
      },
    });
  }
}

/** Writes one batch of display candidate prints, clearing soft-delete markers for active rows. */
async function writeSearchCandidates(
  tx: SearchTransaction,
  rows: readonly PokemonSearchCandidatePrintRow[],
): Promise<void> {
  for (const batch of chunks(rows, rowBatchSize)) {
    const now = new Date();
    await tx.insert(SearchCardCandidatePrint).values(batch.map(row => ({
      ...row,
      updatedAt: now,
      deletedAt: null,
    }))).onConflictDoUpdate({
      target: [SearchCardCandidatePrint.cardId, SearchCardCandidatePrint.requestLocale],
      set:    {
        set:            sql`excluded.set`,
        setCode:        sql`excluded.set_code`,
        setName:        sql`excluded.set_name`,
        number:         sql`excluded.number`,
        lang:           sql`excluded.lang`,
        rarity:         sql`excluded.rarity`,
        regulationMark: sql`excluded.regulation_mark`,
        stamp:          sql`excluded.stamp`,
        edition:        sql`excluded.edition`,
        releaseDate:    sql`excluded.release_date`,
        pieceFormat:    sql`excluded.piece_format`,
        imageKey:       sql`excluded.image_key`,
        imageWidth:     sql`excluded.image_width`,
        imageHeight:    sql`excluded.image_height`,
        updatedAt:      now,
        deletedAt:      null,
      },
    });
  }
}

/** Writes the normalized cost dictionary rows, clearing soft-delete markers for reused costs. */
async function writeSearchCosts(tx: SearchTransaction, rows: readonly PokemonSearchCostRow[]): Promise<void> {
  for (const batch of chunks(rows, rowBatchSize)) {
    const now = new Date();
    await tx.insert(SearchCost).values(batch.map(row => ({
      ...row,
      updatedAt: now,
      deletedAt: null,
    }))).onConflictDoUpdate({
      target: SearchCost.cost,
      set:    {
        tokens:    sql`excluded.tokens`,
        g:         sql`excluded.g`,
        r:         sql`excluded.r`,
        w:         sql`excluded.w`,
        l:         sql`excluded.l`,
        p:         sql`excluded.p`,
        f:         sql`excluded.f`,
        d:         sql`excluded.d`,
        m:         sql`excluded.m`,
        y:         sql`excluded.y`,
        n:         sql`excluded.n`,
        c:         sql`excluded.c`,
        specials:  sql`excluded.specials`,
        updatedAt: now,
        deletedAt: null,
      },
    });
  }
}

/** Inserts rows into one child projection table that has no soft-delete column. */
async function insertChildRows<T extends Record<string, unknown>>(
  insert: (rows: T[]) => PromiseLike<unknown>,
  rows: readonly T[],
): Promise<void> {
  for (const batch of chunks(rows, rowBatchSize)) {
    await insert(batch);
  }
}

/** Rebuilds the PostgreSQL Pokémon search projection and its publication metadata atomically. */
export async function rebuildPokemonSearchData(database: SearchDb): Promise<{ dataVersion: string }> {
  return database.transaction(async tx => {
    // Serialize full rebuilds so projection rows and publication metadata move together.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('pokemon.search-data'))`);
    const now = new Date();

    const [sets, setLocalizations] = await Promise.all([
      tx.select().from(PokemonSet).where(isNull(PokemonSet.deletedAt)),
      tx.select().from(SetLocalization)
        .where(isNull(SetLocalization.deletedAt))
        .orderBy(SetLocalization.setId, SetLocalization.lang),
    ]);
    const setById = new Map(sets.map(set => [set.setId, set]));
    const setLocalizationsBySet = new Map<string, DomainSetLocalization[]>();
    for (const localization of setLocalizations) {
      const rows = setLocalizationsBySet.get(localization.setId) ?? [];
      rows.push(localization);
      setLocalizationsBySet.set(localization.setId, rows);
    }

    // Tables carrying deleted_at retire active rows up front; matching rows are
    // reactivated by the upserts below, so removed cards and prints stay retired.
    await tx.update(SearchCard).set({ deletedAt: now, updatedAt: now }).where(isNull(SearchCard.deletedAt));
    await tx.update(SearchCardLocalization).set({ deletedAt: now, updatedAt: now })
      .where(isNull(SearchCardLocalization.deletedAt));
    await tx.update(SearchCardCandidatePrint).set({ deletedAt: now, updatedAt: now })
      .where(isNull(SearchCardCandidatePrint.deletedAt));
    await tx.update(SearchCost).set({ deletedAt: now, updatedAt: now }).where(isNull(SearchCost.deletedAt));

    // Child tables are fully derived within the transaction and have no
    // soft-delete column, so rebuilding them starts from an empty relation.
    await tx.delete(SearchCardLocalizationMove);
    await tx.delete(SearchCardLocalizationText);
    await tx.delete(SearchCardAttack);
    await tx.delete(SearchCardModifier);

    const costTokensByCost = new Map<string, string[]>();
    let lastCardId: string | null = null;

    while (true) {
      const cards = await tx.select().from(Card)
        .where(lastCardId == null
          ? isNull(Card.deletedAt)
          : and(isNull(Card.deletedAt), gt(Card.cardId, lastCardId)))
        .orderBy(Card.cardId)
        .limit(cardBatchSize);
      if (cards.length === 0) {
        break;
      }

      lastCardId = cards[cards.length - 1]!.cardId;
      const cardIds = cards.map(card => card.cardId);
      const [localizations, prints] = await Promise.all([
        tx.select().from(CardLocalization)
          .where(and(inArray(CardLocalization.cardId, cardIds), isNull(CardLocalization.deletedAt)))
          .orderBy(CardLocalization.cardId, CardLocalization.locale),
        tx.select().from(Print)
          .where(and(inArray(Print.cardId, cardIds), isNull(Print.deletedAt)))
          .orderBy(Print.cardId, Print.set, Print.number, Print.lang),
      ]);

      const localizationsByCard = new Map<string, DomainCardLocalization[]>();
      for (const localization of localizations) {
        const rows = localizationsByCard.get(localization.cardId) ?? [];
        rows.push(localization);
        localizationsByCard.set(localization.cardId, rows);
      }

      const printsByCard = new Map<string, DomainPrint[]>();
      for (const print of prints) {
        const rows = printsByCard.get(print.cardId) ?? [];
        rows.push(print);
        printsByCard.set(print.cardId, rows);
      }

      const cardRows: PokemonSearchCardRow[] = [];
      const attackRows: PokemonSearchAttackRow[] = [];
      const modifierRows: PokemonSearchModifierRow[] = [];
      const localizationRows: PokemonSearchLocalizationRow[] = [];
      const moveRows: PokemonSearchMoveRow[] = [];
      const textRows: PokemonSearchTextRow[] = [];
      const candidateRows: PokemonSearchCandidatePrintRow[] = [];

      for (const card of cards) {
        const cardPrints = printsByCard.get(card.cardId) ?? [];
        const cardRow = projectPokemonSearchCard(card, cardPrints);
        cardRows.push(cardRow);

        const attacks = projectPokemonSearchAttacks(card);
        attackRows.push(...attacks);
        for (const attack of attacks) {
          if (!costTokensByCost.has(attack.cost)) {
            const rawCost = card.attacks[attack.position]?.cost ?? [];
            costTokensByCost.set(attack.cost, normalizePokemonCostTokens(rawCost));
          }
        }

        if (cardRow.retreatCost != null && !costTokensByCost.has(cardRow.retreatCost)) {
          costTokensByCost.set(cardRow.retreatCost, retreatCostTokens(cardRow.retreat ?? 0));
        }

        modifierRows.push(...projectPokemonSearchModifiers(card));

        for (const localization of localizationsByCard.get(card.cardId) ?? []) {
          const projected = projectPokemonSearchLocalization(localization);
          localizationRows.push(projected.localization);
          moveRows.push(...projected.moves);
          textRows.push(...projected.texts);
        }

        if (cardPrints.length > 0) {
          for (const requestLocale of mainLocale.options) {
            const print = selectDefaultPrint(cardPrints, requestLocale);
            if (print == null) {
              continue;
            }

            candidateRows.push(projectPokemonSearchCandidatePrint(
              card.cardId,
              requestLocale,
              print,
              setById.get(print.set),
              setLocalizationsBySet.get(print.set) ?? [],
            ));
          }
        }
      }

      await writeSearchCards(tx, cardRows);
      await writeSearchLocalizations(tx, localizationRows);
      await writeSearchCandidates(tx, candidateRows);
      await insertChildRows(rows => tx.insert(SearchCardAttack).values(rows), attackRows);
      await insertChildRows(rows => tx.insert(SearchCardModifier).values(rows), modifierRows);
      await insertChildRows(rows => tx.insert(SearchCardLocalizationMove).values(rows), moveRows);
      await insertChildRows(rows => tx.insert(SearchCardLocalizationText).values(rows), textRows);
    }

    const costRows = [...costTokensByCost.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([cost, tokens]) => projectPokemonSearchCost(cost, tokens));
    await writeSearchCosts(tx, costRows);

    const [activeCards, attacks, modifiers, localizations, moves, texts, candidates, costs] = await Promise.all([
      tx.select().from(SearchCard).where(isNull(SearchCard.deletedAt)).orderBy(SearchCard.cardId),
      tx.select().from(SearchCardAttack).orderBy(SearchCardAttack.cardId, SearchCardAttack.position),
      tx.select().from(SearchCardModifier).orderBy(
        SearchCardModifier.cardId,
        SearchCardModifier.kind,
        SearchCardModifier.position,
      ),
      tx.select().from(SearchCardLocalization).where(isNull(SearchCardLocalization.deletedAt))
        .orderBy(SearchCardLocalization.cardId, SearchCardLocalization.locale),
      tx.select().from(SearchCardLocalizationMove).orderBy(
        SearchCardLocalizationMove.cardId,
        SearchCardLocalizationMove.locale,
        SearchCardLocalizationMove.kind,
        SearchCardLocalizationMove.position,
      ),
      tx.select().from(SearchCardLocalizationText).orderBy(
        SearchCardLocalizationText.cardId,
        SearchCardLocalizationText.locale,
        SearchCardLocalizationText.kind,
        SearchCardLocalizationText.position,
      ),
      tx.select().from(SearchCardCandidatePrint).where(isNull(SearchCardCandidatePrint.deletedAt))
        .orderBy(SearchCardCandidatePrint.cardId, SearchCardCandidatePrint.requestLocale),
      tx.select().from(SearchCost).where(isNull(SearchCost.deletedAt)).orderBy(SearchCost.cost),
    ]);

    const pgFingerprint = fingerprintSearchProjection([
      ['cards', activeCards],
      ['attacks', attacks],
      ['modifiers', modifiers],
      ['localizations', localizations],
      ['moves', moves],
      ['texts', texts],
      ['candidatePrints', candidates],
      ['costs', costs],
    ]);
    const dataVersion = pgFingerprint;
    const metadata = {
      game:            'pokemon',
      dataVersion,
      pgFingerprint,
      releaseHash:     null,
      schemaVersion:   LOCAL_SEARCH_SCHEMA_VERSIONS.pokemon,
      ready:           true,
      plannerMetadata: {},
      updatedAt:       new Date(),
    };

    await tx.insert(SearchPublicationMetadata).values(metadata).onConflictDoUpdate({
      target: SearchPublicationMetadata.game,
      set:    {
        dataVersion:     metadata.dataVersion,
        pgFingerprint:   metadata.pgFingerprint,
        releaseHash:     metadata.releaseHash,
        schemaVersion:   metadata.schemaVersion,
        ready:           metadata.ready,
        plannerMetadata: metadata.plannerMetadata,
        updatedAt:       metadata.updatedAt,
      },
    });

    return { dataVersion };
  }, { isolationLevel: 'repeatable read' });
}
