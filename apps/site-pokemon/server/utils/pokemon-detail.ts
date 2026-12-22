import { and, eq, inArray, isNull } from 'drizzle-orm';

import type { createDb } from '@tcg-cards/db';
import {
  AssetImage,
  CardImageAssociation,
  CardImageSourceFile,
  CardImageTarget,
  CardLocalization,
  Card,
  Print,
  Set as PokemonSet,
  SetLocalization,
  Species,
  SpeciesForm,
  SpeciesLocalization,
} from '@tcg-cards/db/schema/remote/pokemon';
import type {
  CardDetail,
  CardFuzzyInput,
  CardFuzzyResult,
  CardImageDimensions,
  CardImageResources,
  CardLocaleAvailability,
  CardPiece,
  PrintDetail,
  PrintPiece,
  PrintVersionSummary,
  SpeciesDetail,
} from '@tcg-cards/model/pokemon/detail';
import type { MainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import { mainLocale } from '@tcg-cards/model/pokemon/schema/basic';
import type { Print as PokemonPrintModel, PrintReference, PrintedText, PrintSpecies } from '@tcg-cards/model/pokemon/schema/print';
import type { Set as PokemonSetModel } from '@tcg-cards/model/pokemon/schema/set';
import type { SpeciesForm as PokemonSpeciesFormModel } from '@tcg-cards/model/pokemon/schema/species';
import { cardImageUrl } from '@tcg-cards/shared/pokemon/card-image';
import { cardLookupLinks } from '@tcg-cards/shared/pokemon/external-link';
import { comparePrintNumber, selectPrint } from '@tcg-cards/shared/pokemon/print-selection';

type Database = ReturnType<typeof createDb>;

export { selectPrint };

/** Error raised when an exact detail query cannot find its requested records. */
export class PokemonDetailNotFoundError extends Error {
  constructor(readonly kind: 'card' | 'card-localization' | 'print') {
    super(`${kind} not found`);
    this.name = 'PokemonDetailNotFoundError';
  }
}

type CardRow = typeof Card.$inferSelect;
type CardLocalizationRow = typeof CardLocalization.$inferSelect;
type PrintRow = typeof Print.$inferSelect;
type SetRow = typeof PokemonSet.$inferSelect;
type SetLocalizationRow = typeof SetLocalization.$inferSelect;
type SpeciesFormRow = typeof SpeciesForm.$inferSelect;
type SpeciesLocalizationRow = typeof SpeciesLocalization.$inferSelect;

/** Converts a database Card row into the strict exportable model shape. */
function toCardModel(row: CardRow) {
  return {
    cardId:     row.cardId,
    ambit:      row.ambit,
    kind:       row.kind,
    subtype:    row.subtype,
    markers:    row.markers,
    stage:      row.stage,
    level:      row.level,
    hp:         row.hp,
    types:      row.types,
    abilities:  row.abilities,
    attacks:    row.attacks,
    weakness:   row.weakness,
    resistance: row.resistance,
    retreat:    row.retreat,
  };
}

/** Converts a database CardLocalization row into the strict exportable model shape. */
function toCardLocalizationModel(row: CardLocalizationRow) {
  return {
    cardId:      row.cardId,
    locale:      row.locale,
    name:        row.name,
    rubyName:    row.rubyName,
    evolvesFrom: row.evolvesFrom,
    abilities:   row.abilities,
    attacks:     row.attacks,
    effect:      row.effect,
    rules:       row.rules,
  };
}

/** Converts a database Print row into the strict exportable model shape. */
function toPrintModel(row: PrintRow): PokemonPrintModel {
  return {
    cardId:         row.cardId,
    set:            row.set,
    number:         row.number,
    lang:           row.lang,
    releaseDate:    row.releaseDate,
    rarity:         row.rarity,
    regulationMark: row.regulationMark,
    stamp:          row.stamp,
    edition:        row.edition,
    editionMark:    row.editionMark,
    material:       row.material,
    errorState:     row.errorState,
    serialCode:     row.serialCode,
    printRun:       row.printRun,
    eReaderStrip:   row.eReaderStrip,
    artists:        row.artists,
    illustrationId: row.illustrationId,
    species:        row.species as PrintSpecies[],
    printedText:    row.printedText as PrintedText | null,
    counterparts:   row.counterparts as PrintReference[],
    finishes:       row.finishes,
    image:          row.image,
    finishImages:   row.finishImages,
    imageResources: row.imageResources,
    pieceGroupId:   row.pieceGroupId,
    pieceFormat:    row.pieceFormat,
    piecePosition:  row.piecePosition,
  };
}

/** Converts a database Set row and localizations into the strict exportable model shape. */
function toSetModel(row: SetRow, localizations: readonly SetLocalizationRow[]): PokemonSetModel {
  return {
    setId:        row.setId,
    code:         row.code,
    type:         row.type,
    name:         row.name,
    printedSize:  row.printedSize,
    releaseDate:  row.releaseDate,
    langs:        row.langs,
    localization: localizations.map(localization => ({
      lang: localization.lang,
      name: localization.name,
    })),
    boosters: row.boosters,
  };
}

/** Picks the best localized set name for the requested language. */
function localizedSetName(
  localizations: readonly SetLocalizationRow[],
  locale: string,
): string | null {
  return localizations.find(row => row.lang === locale)?.name
    ?? localizations.find(row => row.lang === 'en')?.name
    ?? localizations[0]?.name
    ?? null;
}

/** Whether a standard localization actually carries printed text beyond the name. */
function hasLocalizationText(row: CardLocalizationRow): boolean {
  return row.abilities.length > 0
    || row.attacks.length > 0
    || row.effect.length > 0
    || row.rules.length > 0;
}

/** Picks usable standard text, falling back to Japanese, English and then other available languages. */
function selectCardLocalization(
  rows: readonly CardLocalizationRow[],
  requestedLocale: string,
): CardLocalizationRow | null {
  const direct = rows.find(row => row.locale === requestedLocale) ?? null;
  const ordered: CardLocalizationRow[] = [];
  const add = (row: CardLocalizationRow | null | undefined) => {
    if (row && !ordered.includes(row)) ordered.push(row);
  };
  add(direct);
  add(rows.find(row => row.locale === 'ja'));
  add(rows.find(row => row.locale === 'en'));
  for (const row of [...rows].sort((left, right) => localeSortIndex(left.locale) - localeSortIndex(right.locale))) {
    add(row);
  }
  return ordered.find(hasLocalizationText) ?? direct ?? ordered[0] ?? null;
}

/** Orders main locale codes in declared model order. */
function localeSortIndex(locale: string): number {
  const index = mainLocale.options.indexOf(locale as MainLocale);
  return index === -1 ? mainLocale.options.length : index;
}

/** Orders versions by set release date descending, then set ID, natural number and language. */
function compareVersionSummary(
  left: PrintVersionSummary,
  right: PrintVersionSummary,
): number {
  if (left.setReleaseDate !== right.setReleaseDate) {
    if (left.setReleaseDate == null) return 1;
    if (right.setReleaseDate == null) return -1;
    return right.setReleaseDate < left.setReleaseDate ? -1 : 1;
  }
  if (left.set !== right.set) return left.set < right.set ? -1 : 1;
  const number = comparePrintNumber(left.number, right.number);
  if (number !== 0) return number;
  return localeSortIndex(left.lang) - localeSortIndex(right.lang);
}

/** Resolves self-hosted resource keys for one print's default and finish images. */
async function readPrintImageResources(
  database: Database,
  print: Pick<PrintRow, 'cardId' | 'set' | 'number' | 'lang' | 'finishes'>,
): Promise<CardImageResources> {
  const rows = await database.select({
    slotKind:           CardImageTarget.slotKind,
    finish:             CardImageTarget.finish,
    manualAssetKey:     CardImageAssociation.manualAssetKey,
    sourceFileAssetKey: CardImageSourceFile.assetKey,
  }).from(CardImageTarget)
    .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
    .leftJoin(CardImageSourceFile, eq(CardImageSourceFile.sourcePictureId, CardImageAssociation.sourcePictureId))
    .where(and(
      eq(CardImageTarget.active, true),
      eq(CardImageTarget.printCardId, print.cardId),
      eq(CardImageTarget.printSet, print.set),
      eq(CardImageTarget.printNumber, print.number),
      eq(CardImageTarget.printLang, print.lang),
    ));

  const keys = [...new Set(rows
    .map(row => row.manualAssetKey ?? row.sourceFileAssetKey ?? null)
    .filter((key): key is string => key != null))];
  const assetRows = keys.length > 0
    ? await database.select({
      key:    AssetImage.key,
      width:  AssetImage.width,
      height: AssetImage.height,
    }).from(AssetImage).where(inArray(AssetImage.key, keys))
    : [];
  const dimensionsByKey = new Map(assetRows.map(row => [row.key, {
    width:  row.width,
    height: row.height,
  }]));

  let defaultKey: string | null = null;
  let defaultDimensions: CardImageDimensions | null = null;
  const finishKeyBySlot = new Map<string, string | null>();
  const finishDimensionsBySlot = new Map<string, CardImageDimensions | null>();
  for (const row of rows) {
    const key = row.manualAssetKey ?? row.sourceFileAssetKey ?? null;
    const dimensions = key != null ? dimensionsByKey.get(key) ?? null : null;
    if (row.slotKind === 'default') {
      defaultKey = key;
      defaultDimensions = dimensions;
    } else if (row.slotKind === 'finish' && row.finish != null) {
      finishKeyBySlot.set(row.finish, key);
      finishDimensionsBySlot.set(row.finish, dimensions);
    }
  }

  const finishKeys: Record<string, string | null> = {};
  const finishDimensions: Record<string, CardImageDimensions | null> = {};
  for (const finish of print.finishes) {
    finishKeys[finish] = finishKeyBySlot.get(finish) ?? null;
    finishDimensions[finish] = finishKeys[finish] != null
      ? finishDimensionsBySlot.get(finish) ?? null
      : null;
  }
  for (const [finish, key] of finishKeyBySlot) {
    finishKeys[finish] = key;
    finishDimensions[finish] = key != null
      ? finishDimensionsBySlot.get(finish) ?? null
      : null;
  }
  return { defaultKey, finishKeys, defaultDimensions, finishDimensions };
}

/** Locates the other pieces of a print's explicit piece group in reading order. */
async function readPrintPieceGroup(
  database: Database,
  print: Pick<PrintRow, 'cardId' | 'pieceGroupId' | 'pieceFormat' | 'piecePosition'>,
): Promise<Array<{ row: PrintRow, images: CardImageResources }>> {
  if (print.pieceGroupId == null || print.pieceFormat == null || print.piecePosition == null) {
    return [];
  }
  const rows = await database.select().from(Print).where(and(
    eq(Print.cardId, print.cardId),
    eq(Print.pieceGroupId, print.pieceGroupId),
    isNull(Print.deletedAt),
  ));
  const matched = rows
    .filter(row => row.pieceFormat === print.pieceFormat
      && row.piecePosition != null
      && row.pieceGroupId === print.pieceGroupId)
    .sort((left, right) =>
      (left.piecePosition ?? 0) - (right.piecePosition ?? 0)
      || comparePrintNumber(left.number, right.number)
      || left.lang.localeCompare(right.lang),
    );
  if (matched.length < 2) return [];
  return Promise.all(matched.map(async row => ({
    row,
    images: await readPrintImageResources(database, row),
  })));
}

/** Maps a piece group into aggregate resources for the page. */
function toCardPieces(entries: ReadonlyArray<{ row: PrintRow, images: CardImageResources }>): CardPiece[] {
  return entries.map(({ row, images }) => ({
    format:   row.pieceFormat!,
    position: row.piecePosition!,
    set:      row.set,
    number:   row.number,
    lang:     row.lang,
    images,
  }));
}

/** Maps a piece group into complete image URLs for the standalone print JSON. */
function toPrintPieces(
  assetBaseUrl: string,
  entries: ReadonlyArray<{ row: PrintRow, images: CardImageResources }>,
): PrintPiece[] {
  return entries.map(({ row, images }) => ({
    format:   row.pieceFormat!,
    position: row.piecePosition!,
    set:      row.set,
    number:   row.number,
    lang:     row.lang,
    images:   toFullImageResources(assetBaseUrl, images),
  }));
}

/** Resolves one key to a complete self-hosted URL, treating malformed keys as missing. */
function fullImageUrl(assetBaseUrl: string, key: string | null | undefined): string | null {
  if (key == null || key.length === 0) return null;
  try {
    return cardImageUrl(assetBaseUrl, key);
  } catch {
    return null;
  }
}

/** Converts key resources into complete URLs for standalone JSON responses. */
export function toFullImageResources(
  assetBaseUrl: string,
  resources: CardImageResources,
): PrintDetail['images'] {
  const defaultUrl = fullImageUrl(assetBaseUrl, resources.defaultKey);
  const finishes: Record<string, string | null> = {};
  const finishDimensions: Record<string, CardImageDimensions | null> = {};
  for (const [finish, key] of Object.entries(resources.finishKeys)) {
    const url = fullImageUrl(assetBaseUrl, key);
    finishes[finish] = url;
    finishDimensions[finish] = url != null
      ? resources.finishDimensions[finish] ?? null
      : null;
  }
  return {
    default:           defaultUrl,
    finishes,
    defaultDimensions: defaultUrl != null ? resources.defaultDimensions : null,
    finishDimensions,
  };
}

/** Loads species details for the dexes referenced by one print. */
async function readSpeciesDetails(
  database: Database,
  speciesRefs: readonly PrintSpecies[],
): Promise<SpeciesDetail[]> {
  if (speciesRefs.length === 0) return [];
  const dexes = [...new Set(speciesRefs.map(ref => ref.id))];
  const [speciesRows, formRows, localizationRows] = await Promise.all([
    database.select().from(Species).where(and(
      inArray(Species.dex, dexes),
      isNull(Species.deletedAt),
    )),
    database.select().from(SpeciesForm).where(and(
      inArray(SpeciesForm.dex, dexes),
      isNull(SpeciesForm.deletedAt),
    )),
    database.select().from(SpeciesLocalization).where(and(
      inArray(SpeciesLocalization.dex, dexes),
      isNull(SpeciesLocalization.deletedAt),
    )),
  ]);
  const speciesByDex = new Map(speciesRows.map(row => [row.dex, row]));
  const formsByDex = new Map<number, SpeciesFormRow[]>();
  for (const form of formRows) {
    const list = formsByDex.get(form.dex) ?? [];
    list.push(form);
    formsByDex.set(form.dex, list);
  }
  const localizationsByDex = new Map<number, SpeciesLocalizationRow[]>();
  for (const localization of localizationRows) {
    const list = localizationsByDex.get(localization.dex) ?? [];
    list.push(localization);
    localizationsByDex.set(localization.dex, list);
  }

  const result: SpeciesDetail[] = [];
  for (const ref of speciesRefs) {
    const row = speciesByDex.get(ref.id);
    if (!row) continue;
    const forms = (formsByDex.get(ref.id) ?? [])
      .map((form): PokemonSpeciesFormModel => ({
        id:         form.id,
        name:       form.name,
        category:   form.category,
        generation: form.generation,
      }))
      .sort((left, right) => left.id.localeCompare(right.id));
    const localization = (localizationsByDex.get(ref.id) ?? [])
      .map(item => ({
        dex:    item.dex,
        locale: item.locale,
        name:   item.name,
      }))
      .sort((left, right) => localeSortIndex(left.locale) - localeSortIndex(right.locale));
    result.push({
      dex:        row.dex,
      name:       row.name,
      generation: row.generation,
      category:   row.category,
      family:     row.family,
      types:      row.types,
      forms,
      localization,
    });
  }
  return result;
}

/** Loads version summaries for every print of one card. */
async function readVersionSummaries(
  database: Database,
  cardId: string,
  locale: string,
): Promise<PrintVersionSummary[]> {
  const prints = await database.select().from(Print).where(and(
    eq(Print.cardId, cardId),
    isNull(Print.deletedAt),
  )).orderBy(Print.set, Print.number, Print.lang);
  if (prints.length === 0) return [];

  const setIds = [...new Set(prints.map(print => print.set))];
  const [sets, localizations] = await Promise.all([
    database.select().from(PokemonSet).where(and(
      inArray(PokemonSet.setId, setIds),
      isNull(PokemonSet.deletedAt),
    )),
    database.select().from(SetLocalization).where(and(
      inArray(SetLocalization.setId, setIds),
      isNull(SetLocalization.deletedAt),
    )),
  ]);
  const setById = new Map(sets.map(row => [row.setId, row]));
  const localizationsBySet = new Map<string, SetLocalizationRow[]>();
  for (const localization of localizations) {
    const list = localizationsBySet.get(localization.setId) ?? [];
    list.push(localization);
    localizationsBySet.set(localization.setId, list);
  }

  return prints.map(print => {
    const setRow = setById.get(print.set);
    return {
      set:            print.set,
      setName:        localizedSetName(localizationsBySet.get(print.set) ?? [], locale),
      setCode:        setRow?.code ?? null,
      setReleaseDate: setRow?.releaseDate ?? null,
      number:         print.number,
      lang:           print.lang,
      rarity:         print.rarity,
      releaseDate:    print.releaseDate,
      stamp:          print.stamp,
      illustrationId: print.illustrationId,
      finishes:       print.finishes,
    };
  }).sort(compareVersionSummary);
}

/** Summarizes which languages provide standard text and prints for one card. */
function buildLocaleAvailability(
  textLocales: readonly string[],
  printLocales: readonly string[],
): CardLocaleAvailability[] {
  const textSet = new Set(textLocales);
  const printSet = new Set(printLocales);
  const all = [...new Set([...textLocales, ...printLocales])]
    .sort((left, right) => localeSortIndex(left) - localeSortIndex(right));
  return all.map(locale => ({
    locale: locale as CardLocaleAvailability['locale'],
    text:   textSet.has(locale),
    print:  printSet.has(locale),
  }));
}

/** Reads the exact general card and one language's standard wording. */
export async function readPokemonCardDetail(
  database: Database,
  input: { cardId: string, locale: string },
): Promise<CardDetail> {
  const [cardRow] = await database.select().from(Card).where(and(
    eq(Card.cardId, input.cardId),
    isNull(Card.deletedAt),
  )).limit(1);
  if (!cardRow) throw new PokemonDetailNotFoundError('card');
  const localizationRows = await database.select().from(CardLocalization).where(and(
    eq(CardLocalization.cardId, input.cardId),
    isNull(CardLocalization.deletedAt),
  ));
  const localizationRow = selectCardLocalization(localizationRows, input.locale);
  if (!localizationRow) throw new PokemonDetailNotFoundError('card-localization');
  return {
    card:         toCardModel(cardRow),
    localization: toCardLocalizationModel(localizationRow),
  };
}

/** Reads one exact printing with its printed text, finishes, full image URLs and piece list. */
export async function readPokemonPrintDetail(
  database: Database,
  input: { cardId: string, set: string, number: string, lang: string },
  options: { assetBaseUrl: string },
): Promise<PrintDetail> {
  const [printRow] = await database.select().from(Print).where(and(
    eq(Print.cardId, input.cardId),
    eq(Print.set, input.set),
    eq(Print.number, input.number),
    eq(Print.lang, input.lang as MainLocale),
    isNull(Print.deletedAt),
  )).limit(1);
  if (!printRow) throw new PokemonDetailNotFoundError('print');
  const [resources, pieceGroup] = await Promise.all([
    readPrintImageResources(database, printRow),
    readPrintPieceGroup(database, printRow),
  ]);
  return {
    print:  toPrintModel(printRow),
    images: toFullImageResources(options.assetBaseUrl, resources),
    pieces: toPrintPieces(options.assetBaseUrl, pieceGroup),
  };
}

/** Reads the aggregate page payload for one card and selected locale/print filters. */
export async function readPokemonCardFuzzy(
  database: Database,
  input: CardFuzzyInput,
): Promise<CardFuzzyResult> {
  const [cardRow] = await database.select().from(Card).where(and(
    eq(Card.cardId, input.cardId),
    isNull(Card.deletedAt),
  )).limit(1);
  if (!cardRow) throw new PokemonDetailNotFoundError('card');

  const printRows = await database.select().from(Print).where(and(
    eq(Print.cardId, input.cardId),
    isNull(Print.deletedAt),
  ));
  const printRow = selectPrint(printRows, input);
  if (!printRow) throw new PokemonDetailNotFoundError('print');

  const [localizationRows, setRow, imageResources, pieceGroup, species, versions] = await Promise.all([
    database.select().from(CardLocalization).where(and(
      eq(CardLocalization.cardId, input.cardId),
      isNull(CardLocalization.deletedAt),
    )),
    database.select().from(PokemonSet).where(and(
      eq(PokemonSet.setId, printRow.set),
      isNull(PokemonSet.deletedAt),
    )).then(rows => rows[0] ?? null),
    readPrintImageResources(database, printRow),
    readPrintPieceGroup(database, printRow),
    readSpeciesDetails(database, printRow.species),
    readVersionSummaries(database, input.cardId, input.locale),
  ]);
  const localizationRow = selectCardLocalization(localizationRows, input.locale);

  const setLocalizationRows = setRow == null
    ? []
    : await database.select().from(SetLocalization).where(and(
      eq(SetLocalization.setId, setRow.setId),
      isNull(SetLocalization.deletedAt),
    ));
  const set = setRow == null
    ? {
      setId:        printRow.set,
      code:         null,
      type:         'unknown',
      name:         printRow.set,
      printedSize:  null,
      releaseDate:  printRow.releaseDate,
      langs:        [printRow.lang],
      localization: [],
      boosters:     null,
    }
    : toSetModel(setRow, setLocalizationRows);

  const printLocales = [...new Set(printRows.map(print => print.lang))];
  const textLocales = localizationRows.map(row => row.locale);
  const locales = buildLocaleAvailability(textLocales, printLocales);

  return {
    card:         toCardModel(cardRow),
    localization: localizationRow ? toCardLocalizationModel(localizationRow) : null,
    print:        toPrintModel(printRow),
    set,
    images:       imageResources,
    pieces:       toCardPieces(pieceGroup),
    species,
    versions,
    locales,
    links:        cardLookupLinks({
      name:   localizationRow?.name ?? input.cardId,
      number: printRow.number,
      locale: input.locale,
    }),
  };
}
