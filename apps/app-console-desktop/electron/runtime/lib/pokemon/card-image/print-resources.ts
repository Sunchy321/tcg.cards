import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';

import type { CardImageDimensions, CardImageResources } from '@tcg-cards/model/pokemon/schema/print';
import {
  AssetImage,
  CardImageAssociation,
  CardImageSourceFile,
  CardImageTarget,
  Print as PokemonPrint,
} from '@tcg-cards/db/schema/local/pokemon';

import type { LocalDb } from '../../local-db';
import { canonicalJson } from '../cardcorpus/canonical';

type TransactionDb = Parameters<Parameters<LocalDb['transaction']>[0]>[0];
type DbExecutor = LocalDb | TransactionDb;

const locatorChunkSize = 200;
const assetChunkSize = 500;

/** Identifies one projected Print row whose image facts are derived from image targets. */
export interface PrintImageLocator {
  cardId: string;
  set:    string;
  number: string;
  lang:   string;
}

/** One Print row's stored and currently effective image resources. */
interface PrintResourceEntry {
  locator: PrintImageLocator;
  current: CardImageResources;
  desired: CardImageResources;
}

/** Builds the stable lookup key for one Print locator. */
export function printImageLocatorKey(locator: PrintImageLocator): string {
  return [locator.cardId, locator.set, locator.number, locator.lang].join('\u0000');
}

/** Splits values into bounded query chunks. */
function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** Removes duplicate and incomplete Print locators while keeping deterministic order. */
function normalizeLocators(locators: readonly PrintImageLocator[]): PrintImageLocator[] {
  const result = new Map<string, PrintImageLocator>();
  for (const locator of locators) {
    if (!locator.cardId || !locator.set || !locator.number || !locator.lang) {
      continue;
    }
    result.set(printImageLocatorKey(locator), locator);
  }
  return [...result.values()];
}

/** Builds the OR predicate matching any of the given Print locators. */
function printLocatorPredicate(locators: readonly PrintImageLocator[]) {
  return or(...locators.map(locator => and(
    eq(PokemonPrint.cardId, locator.cardId),
    eq(PokemonPrint.set, locator.set),
    eq(PokemonPrint.number, locator.number),
    eq(PokemonPrint.lang, locator.lang as NonNullable<typeof PokemonPrint.$inferSelect.lang>),
  )))!;
}

/** Builds the OR predicate matching any target attached to the given Print locators. */
function targetLocatorPredicate(locators: readonly PrintImageLocator[]) {
  return or(...locators.map(locator => and(
    eq(CardImageTarget.printCardId, locator.cardId),
    eq(CardImageTarget.printSet, locator.set),
    eq(CardImageTarget.printNumber, locator.number),
    eq(CardImageTarget.printLang, locator.lang as NonNullable<typeof CardImageTarget.$inferSelect.printLang>),
  )))!;
}

/** Maps one target row's nullable Print fields into a locator, or null when it is a source-only target. */
export function targetPrintLocator(target: {
  printCardId: string | null;
  printSet:    string | null;
  printNumber: string | null;
  printLang:   string | null;
}): PrintImageLocator | null {
  if (
    target.printCardId == null
    || target.printSet == null
    || target.printNumber == null
    || target.printLang == null
  ) {
    return null;
  }
  return {
    cardId: target.printCardId,
    set:    target.printSet,
    number: target.printNumber,
    lang:   target.printLang,
  };
}

/** Converts an asset key and dimensions map into the printable shape with keep-or-null semantics. */
function dimensionsFor(
  key: string | null,
  dimensionsByKey: ReadonlyMap<string, CardImageDimensions>,
): CardImageDimensions | null {
  return key != null ? dimensionsByKey.get(key) ?? null : null;
}

/** Loads stored and currently effective image resources for the requested Print rows. */
async function loadPrintResourceEntries(
  executor: DbExecutor,
  locators: readonly PrintImageLocator[],
): Promise<PrintResourceEntry[]> {
  const normalized = normalizeLocators(locators);
  if (normalized.length === 0) {
    return [];
  }

  const printRows: Array<{
    locator:  PrintImageLocator;
    finishes: string[];
    current:  CardImageResources;
  }> = [];
  for (const batch of chunks(normalized, locatorChunkSize)) {
    const rows = await executor.select({
      cardId:         PokemonPrint.cardId,
      set:            PokemonPrint.set,
      number:         PokemonPrint.number,
      lang:           PokemonPrint.lang,
      finishes:       PokemonPrint.finishes,
      imageResources: PokemonPrint.imageResources,
    }).from(PokemonPrint)
      .where(and(isNull(PokemonPrint.deletedAt), printLocatorPredicate(batch)));
    for (const row of rows) {
      printRows.push({
        locator: {
          cardId: row.cardId,
          set:    row.set,
          number: row.number,
          lang:   row.lang,
        },
        finishes: row.finishes,
        current:  row.imageResources,
      });
    }
  }
  if (printRows.length === 0) {
    return [];
  }

  const targetRows: Array<{
    cardId:             string;
    set:                string;
    number:             string;
    lang:               string;
    slotKind:           'source' | 'default' | 'finish';
    finish:             string | null;
    manualAssetKey:     string | null;
    sourceFileAssetKey: string | null;
  }> = [];
  for (const batch of chunks(printRows.map(row => row.locator), locatorChunkSize)) {
    const rows = await executor.select({
      cardId:             CardImageTarget.printCardId,
      set:                CardImageTarget.printSet,
      number:             CardImageTarget.printNumber,
      lang:               CardImageTarget.printLang,
      slotKind:           CardImageTarget.slotKind,
      finish:             CardImageTarget.finish,
      manualAssetKey:     CardImageAssociation.manualAssetKey,
      sourceFileAssetKey: CardImageSourceFile.assetKey,
    }).from(CardImageTarget)
      .leftJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
      .leftJoin(CardImageSourceFile, eq(CardImageSourceFile.sourcePictureId, CardImageAssociation.sourcePictureId))
      .where(and(eq(CardImageTarget.active, true), targetLocatorPredicate(batch)));
    for (const row of rows) {
      if (row.cardId == null || row.set == null || row.number == null || row.lang == null) {
        continue;
      }
      targetRows.push({
        cardId:             row.cardId,
        set:                row.set,
        number:             row.number,
        lang:               row.lang,
        slotKind:           row.slotKind,
        finish:             row.finish,
        manualAssetKey:     row.manualAssetKey,
        sourceFileAssetKey: row.sourceFileAssetKey,
      });
    }
  }

  const displayKeys = [...new Set(targetRows
    .map(row => row.manualAssetKey ?? row.sourceFileAssetKey)
    .filter((key): key is string => key != null))];
  const dimensionsByKey = new Map<string, CardImageDimensions>();
  for (const batch of chunks(displayKeys, assetChunkSize)) {
    const rows = await executor.select({
      key:    AssetImage.key,
      width:  AssetImage.width,
      height: AssetImage.height,
    }).from(AssetImage).where(inArray(AssetImage.key, batch));
    for (const row of rows) {
      dimensionsByKey.set(row.key, { width: row.width, height: row.height });
    }
  }

  const targetsByPrint = new Map<string, typeof targetRows>();
  for (const row of targetRows) {
    const key = printImageLocatorKey(row);
    const list = targetsByPrint.get(key) ?? [];
    list.push(row);
    targetsByPrint.set(key, list);
  }

  return printRows.map(({ locator, finishes, current }) => {
    const key = printImageLocatorKey(locator);
    const rows = targetsByPrint.get(key) ?? [];
    let defaultKey: string | null = null;
    let defaultDimensions: CardImageDimensions | null = null;
    const finishKeyBySlot = new Map<string, string | null>();
    const finishDimensionsBySlot = new Map<string, CardImageDimensions | null>();
    for (const row of rows) {
      const displayKey = row.manualAssetKey ?? row.sourceFileAssetKey ?? null;
      const dimensions = dimensionsFor(displayKey, dimensionsByKey);
      if (row.slotKind === 'default') {
        defaultKey = displayKey;
        defaultDimensions = dimensions;
      } else if (row.slotKind === 'finish' && row.finish != null) {
        finishKeyBySlot.set(row.finish, displayKey);
        finishDimensionsBySlot.set(row.finish, dimensions);
      }
    }

    const finishKeys: Record<string, string | null> = {};
    const finishDimensions: Record<string, CardImageDimensions | null> = {};
    for (const finish of finishes) {
      finishKeys[finish] = finishKeyBySlot.get(finish) ?? null;
      finishDimensions[finish] = finishKeys[finish] != null
        ? finishDimensionsBySlot.get(finish) ?? null
        : null;
    }
    for (const [finish, finishKey] of finishKeyBySlot) {
      finishKeys[finish] = finishKey;
      finishDimensions[finish] = finishDimensionsBySlot.get(finish) ?? null;
    }
    return {
      locator,
      current,
      desired: {
        defaultKey,
        finishKeys,
        defaultDimensions,
        finishDimensions,
      },
    };
  });
}

/** Updates only the image resource fields of changed Print rows, returning the updated count. */
export async function syncPrintImageResources(
  executor: DbExecutor,
  locators: readonly PrintImageLocator[],
  now: Date,
): Promise<number> {
  const entries = await loadPrintResourceEntries(executor, locators);
  let updated = 0;
  for (const entry of entries) {
    if (canonicalJson(entry.current) === canonicalJson(entry.desired)) {
      continue;
    }
    await executor.update(PokemonPrint)
      .set({ imageResources: entry.desired, updatedAt: now })
      .where(and(
        eq(PokemonPrint.cardId, entry.locator.cardId),
        eq(PokemonPrint.set, entry.locator.set),
        eq(PokemonPrint.number, entry.locator.number),
        eq(PokemonPrint.lang, entry.locator.lang as NonNullable<typeof PokemonPrint.$inferSelect.lang>),
        isNull(PokemonPrint.deletedAt),
      ));
    updated += 1;
  }
  return updated;
}

/** Resolves current target rows to their Print locators and syncs those Print image resources. */
export async function syncPrintImageResourcesForTargets(
  executor: DbExecutor,
  targetIds: readonly string[],
  now: Date,
): Promise<number> {
  const ids = [...new Set(targetIds)];
  if (ids.length === 0) {
    return 0;
  }
  const locators: PrintImageLocator[] = [];
  for (const batch of chunks(ids, locatorChunkSize)) {
    const rows = await executor.select({
      printCardId: CardImageTarget.printCardId,
      printSet:    CardImageTarget.printSet,
      printNumber: CardImageTarget.printNumber,
      printLang:   CardImageTarget.printLang,
    }).from(CardImageTarget).where(inArray(CardImageTarget.id, batch));
    for (const row of rows) {
      const locator = targetPrintLocator(row);
      if (locator) {
        locators.push(locator);
      }
    }
  }
  return await syncPrintImageResources(executor, locators, now);
}

/** Syncs Print image resources for every active Print target whose accepted source maps to one picture id. */
export async function syncPrintImageResourcesForSource(
  executor: DbExecutor,
  sourcePictureId: string,
  now: Date,
): Promise<number> {
  const rows = await executor.selectDistinct({
    printCardId: CardImageTarget.printCardId,
    printSet:    CardImageTarget.printSet,
    printNumber: CardImageTarget.printNumber,
    printLang:   CardImageTarget.printLang,
  }).from(CardImageTarget)
    .innerJoin(CardImageAssociation, eq(CardImageAssociation.targetId, CardImageTarget.id))
    .where(and(
      eq(CardImageTarget.active, true),
      isNotNull(CardImageTarget.printCardId),
      eq(CardImageAssociation.sourcePictureId, sourcePictureId),
    ));
  const locators = rows
    .map(targetPrintLocator)
    .filter((locator): locator is PrintImageLocator => locator != null);
  return await syncPrintImageResources(executor, locators, now);
}
