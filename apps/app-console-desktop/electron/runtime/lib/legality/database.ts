import { and, asc, count, eq, inArray, isNull, sql } from 'drizzle-orm';

import {
  Card as MagicCard,
  CardPart as MagicCardPart,
  Format as MagicFormat,
  Print as MagicPrint,
  ScryfallCard,
} from '@tcg-cards/db/schema/local/magic';
import {
  BaseCard as HearthstoneBaseCard,
  Card as HearthstoneCard,
  LatestCardEntityView,
  LegalityClassificationPool,
  LegalityClassificationPoolMember,
} from '@tcg-cards/db/schema/local/hearthstone';
import {
  Card as YugiohCard,
  CardLocalization as YugiohCardLocalization,
  Format as YugiohFormat,
} from '@tcg-cards/db/schema/local/yugioh';
import type { Game, PrintRule } from '@tcg-cards/model/legality/config';
import type { ComparisonFormat, PoolAnnouncementSources, PoolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import type { MissingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';
import { assertClassificationPoolsExist, conditionReferencesPennyList } from '@tcg-cards/shared/legality/condition';
import { parseConfig } from '@tcg-cards/shared/legality/config';
import { isYugiohSkillCard } from '@tcg-cards/shared/yugioh/card-type';
import type { ComparisonException, ComparisonReport } from '@tcg-cards/model/legality/comparison';
import { emptyComparisonReport } from '@tcg-cards/shared/legality/comparison';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { getLocalDb } from '../hearthstone/hsdata-local-db';
import { convertLegalities } from '../magic/project/project-card';
import { listFormats, readConfig, readStoredComparisonExceptions, readStoredPrintRules } from '../../orpc/legality';
import {
  attachHearthstonePoolFacts,
  createLegalityBatchCalculator,
  currentHearthstoneFacts,
  hearthstoneFactsAtPatches,
  magicFormatFacts,
  type BatchCalculation,
  type BatchCard,
  type BatchCalculatorInput,
  type FallbackCount,
  type FallbackWarning,
  type FormatFacts,
} from './bulk';
import { loadHearthstoneLegalityHistory } from './hearthstone-history-data';
import { loadMercenaryCardIds, type MercenaryCardIds } from './hearthstone-mercenaries';
import { loadCoinSkinCardIds } from './hearthstone-coins';
import { loadBattlegroundsHeroSkinCardIds } from './hearthstone-skins';
import { attachHearthstoneCoreFacts, loadHearthstoneCoreFacts, loadHearthstoneCoreVersions, readHearthstoneEntityFacts, type HearthstoneCoreVersions } from './hearthstone-core-versions';
import { loadHearthstoneDerivation } from './hearthstone-derivation-data';
import { unusedBattlegroundsMechanics } from './hearthstone-history';
import { loadPennySnapshot } from './penny';
import { maxCharacteristicManaValue } from './magic-mana-value';
import { oldSchoolComparisonStatus } from './old-school-comparison';
import { loadHearthstoneClientMarkers, loadHearthstonePoolFacts } from './hearthstone-pool-facts';

import { appendHearthstoneComparison, emptyHearthstoneComparison, hearthstoneClientPool, hearthstoneComparisonBuilds, readPoolComparisonExceptions } from './hearthstone-comparison';
import { loadReleaseIndex } from './yugioh-releases';
import { yugiohFormatFacts } from './yugioh-facts';

const CARD_BATCH_SIZE = 200;
const WRITE_BATCH_SIZE = 800;

/** Last ordered key used to continue a page scan. */
export type LegalityCursor = { cardId: string, version: string } | null;

/** Snapshot and counters retained for one complete legality task. */
export type LegalityRun = {
  game:                             Game;
  compareOldSchool:                 boolean;
  totalCards:                       number;
  calculator:                       ReturnType<typeof createLegalityBatchCalculator>;
  formatFacts:                      FormatFacts;
  formatPatchByFormat:              Record<string, number>;
  latestImportedBuildNumber?:       number;
  hearthstoneMercenaryCardIds?:     MercenaryCardIds | null;
  hearthstoneBattlegroundsSkinIds?: ReadonlySet<string> | null;
  hearthstoneCoinSkinIds?:          ReadonlySet<string> | null;
  hearthstoneCoreVersions?:         HearthstoneCoreVersions;
  hearthstoneCoreFacts?:            Awaited<ReturnType<typeof loadHearthstoneCoreFacts>>;
  hearthstoneComparisonBuilds:      Map<ComparisonFormat, number | undefined>;
  hearthstoneAnnouncementSources?:  Record<string, PoolAnnouncementSources>;
  classificationPoolIdsByCard:      ReadonlyMap<string, ReadonlySet<string>>;
  comparisonExceptions:             ComparisonException[];
  formats:                          { formatId: string, name: string }[];
  cursor:                           LegalityCursor;
  cardsComputed:                    number;
  printsComputed:                   number;
  cardsChanged:                     number;
  printsChanged:                    number;
  releases?:                        Awaited<ReturnType<typeof loadReleaseIndex>>;
  missingReleases?:                 BatchCalculation['missingReleases'];
  fallbackWarnings:                 FallbackWarning[];
  fallbackCounts:                   FallbackCount[];
  unusedMechanics?:                 string[];
  missingDerivationRelations?:      MissingDerivationRelation[];
  comparison:                       ComparisonReport;
  hearthstoneComparison?:           PoolComparisonReport;
  pennyList:                        { fileName: string, unmatchedCount: number } | null;
  databaseCalls:                    number;
  startedAt:                        number;
};

/** One completed database page and its next cursor. */
export type LegalityPage = {
  calculation: BatchCalculation;
  cursor:      LegalityCursor;
  done:        boolean;
  changed:     { cards: number, prints: number };
};

/** Final report for a complete calculation task. */
export type LegalityReport = {
  cardsComputed:               number;
  printsComputed:              number;
  cardsChanged:                number;
  printsChanged:               number;
  elapsedMs:                   number;
  databaseCalls:               number;
  missingReleases?:            BatchCalculation['missingReleases'];
  fallbackWarnings:            FallbackWarning[];
  fallbackCounts:              FallbackCount[];
  unusedMechanics?:            string[];
  missingDerivationRelations?: MissingDerivationRelation[];
  comparison:                  ComparisonReport;
  hearthstoneComparison?:      PoolComparisonReport;
  pennyList?:                  { fileName: string, unmatchedCount: number } | null;
};

/** Identifies one card row across a Magic card batch. */
function cardKey(cardId: string, version: string): string {
  return `${cardId}\u0000${version}`;
}

/** Splits large update lists below PostgreSQL's bind-parameter limit. */
function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

/** Counts one SQL statement before the database driver executes it. */
function trackQuery(run: LegalityRun): void {
  run.databaseCalls += 1;
}

/** Loads rule and format facts once before the card scan starts. */
export async function prepareLegalityRun(game: Game): Promise<LegalityRun> {
  const run: LegalityRun = {
    game,
    compareOldSchool:            false,
    totalCards:                  0,
    calculator:                  null as unknown as ReturnType<typeof createLegalityBatchCalculator>,
    formatFacts:                 {},
    formatPatchByFormat:         {},
    hearthstoneComparisonBuilds: new Map(),
    classificationPoolIdsByCard: new Map(),
    comparisonExceptions:        [],
    formats:                     [] as { formatId: string, name: string }[],
    cursor:                      null,
    cardsComputed:               0,
    printsComputed:              0,
    cardsChanged:                0,
    printsChanged:               0,
    fallbackWarnings:            [] as FallbackWarning[],
    fallbackCounts:              [] as FallbackCount[],
    comparison:                  emptyComparisonReport(),
    pennyList:                   null,
    databaseCalls:               0,
    startedAt:                   performance.now(),
  };
  const tracking = { onQuery: () => trackQuery(run) };
  const database = getLocalDb();

  const [storedConfig, formats] = await Promise.all([
    readConfig(game, tracking),
    listFormats(game, tracking),
  ]);
  const availableFormats = formats.map(format => format.formatId);
  const config = parseConfig(storedConfig, game, availableFormats);
  run.formats = formats;
  if (game === 'hearthstone') {
    trackQuery(run);
    const poolSnapshot = await database.select({
      poolId: LegalityClassificationPool.id,
      cardId: LegalityClassificationPoolMember.cardId,
    }).from(LegalityClassificationPool)
      .leftJoin(LegalityClassificationPoolMember, eq(LegalityClassificationPoolMember.poolId, LegalityClassificationPool.id));
    assertClassificationPoolsExist(config, new Set(poolSnapshot.map(pool => pool.poolId)));
    const poolIdsByCard = new Map<string, Set<string>>();
    for (const row of poolSnapshot) {
      if (row.cardId == null) {
        continue;
      }
      const poolIds = poolIdsByCard.get(row.cardId) ?? new Set<string>();
      poolIds.add(row.poolId);
      poolIdsByCard.set(row.cardId, poolIds);
    }
    run.classificationPoolIdsByCard = poolIdsByCard;
  }
  run.compareOldSchool = game === 'magic' && config.formats.includes('old-school');
  const usesPennyList = config.rules.some(rule => !('kind' in rule) && conditionReferencesPennyList(rule.payload.condition));
  const pennySnapshot = game === 'magic' && usesPennyList && config.formats.includes('penny')
    ? await loadPennySnapshot(database, () => trackQuery(run))
    : null;
  run.pennyList = pennySnapshot
    ? { fileName: pennySnapshot.fileName, unmatchedCount: pennySnapshot.unmatchedCount }
    : null;

  let printRules: PrintRule[] = [];
  if (game === 'magic') {
    const [storedPrintRules, comparisonExceptions] = await Promise.all([
      readStoredPrintRules(tracking),
      readStoredComparisonExceptions(tracking),
    ]);
    printRules = storedPrintRules;
    run.comparisonExceptions = comparisonExceptions;
  }

  const selectedFormats = config.formats;
  let formatFacts: FormatFacts;
  let derivation: ReadonlyMap<string, ReadonlySet<string>> | undefined;
  let hearthstoneComparison: Pick<BatchCalculatorInput,
    'hearthstoneComparisonExceptions' | 'hearthstoneAnnouncementSources' | 'hearthstoneBattlegroundsBaseline'> = {};
  if (game === 'magic') {
    trackQuery(run);
    const rows = await database.select({
      formatId: MagicFormat.formatId,
      sets:     MagicFormat.sets,
      banlist:  MagicFormat.banlist,
    }).from(MagicFormat).where(inArray(MagicFormat.formatId, selectedFormats));
    formatFacts = magicFormatFacts(rows);
  } else if (game === 'yugioh') {
    trackQuery(run);
    const rows = await database.select({
      formatId: YugiohFormat.formatId,
      sets:     YugiohFormat.sets,
      banlist:  YugiohFormat.banlist,
    }).from(YugiohFormat).where(inArray(YugiohFormat.formatId, selectedFormats));
    formatFacts = yugiohFormatFacts(rows);
    run.releases = await loadReleaseIndex(config);
  } else {
    trackQuery(run);
    run.hearthstoneCoreVersions = await loadHearthstoneCoreVersions(database);
    const history = await loadHearthstoneLegalityHistory(database, selectedFormats, { ...tracking, equivalentCardIds: run.hearthstoneCoreVersions });
    formatFacts = history.formatFacts;
    run.unusedMechanics = unusedBattlegroundsMechanics(config, formatFacts.enabledMechanics);
    run.formatPatchByFormat = history.patchByFormat;
    run.latestImportedBuildNumber = history.latestImportedBuildNumber;
    if (history.latestImportedBuildNumber != null) {
      run.hearthstoneBattlegroundsSkinIds = await loadBattlegroundsHeroSkinCardIds(
        database,
        history.latestImportedBuildNumber,
        () => trackQuery(run),
      );
      run.hearthstoneCoinSkinIds = await loadCoinSkinCardIds(
        database,
        history.latestImportedBuildNumber,
        () => trackQuery(run),
      );
    }
    if (selectedFormats.includes('mercenaries') && history.latestImportedBuildNumber != null) {
      run.hearthstoneMercenaryCardIds = await loadMercenaryCardIds(
        database,
        history.latestImportedBuildNumber,
        () => trackQuery(run),
      );
    }
    run.hearthstoneComparisonBuilds = hearthstoneComparisonBuilds(selectedFormats, history.patchByFormat, history.latestImportedBuildNumber);
    run.hearthstoneAnnouncementSources = history.cardAnnouncementSources;
    if (run.hearthstoneComparisonBuilds.size > 0) {
      trackQuery(run);
      run.hearthstoneComparison = emptyHearthstoneComparison();
      hearthstoneComparison = {
        hearthstoneComparisonExceptions:  await readPoolComparisonExceptions(database),
        hearthstoneAnnouncementSources:   history.cardAnnouncementSources,
        hearthstoneBattlegroundsBaseline: history.battlegroundsBaseline,
      };
    }
    run.hearthstoneCoreFacts = await loadHearthstoneCoreFacts(database, run.hearthstoneCoreVersions, history, tracking, run.classificationPoolIdsByCard);
    const prepared = await loadHearthstoneDerivation(database, config, availableFormats, history, tracking,
      run.classificationPoolIdsByCard, {
        versions: run.hearthstoneCoreVersions,
        facts:    run.hearthstoneCoreFacts.byCard,
        flags:    cardId => ({
          mercenaryCollectible:      run.hearthstoneMercenaryCardIds?.collectible.has(cardId) === true,
          mercenarySkin:             run.hearthstoneMercenaryCardIds?.skins.has(cardId) === true,
          mercenarySkillOrEquipment: run.hearthstoneMercenaryCardIds?.skillOrEquipment.has(cardId) === true,
          battlegroundsSkin:         run.hearthstoneBattlegroundsSkinIds?.has(cardId) === true,
          coinSkin:                  run.hearthstoneCoinSkinIds?.has(cardId) === true,
        }),
      });
    derivation = prepared.byFormat;
    run.missingDerivationRelations = prepared.missingRelations;
  }
  run.formatFacts = formatFacts;

  trackQuery(run);
  if (game === 'magic') {
    const [row] = await database.select({ total: count() }).from(MagicCard).where(isNull(MagicCard.deletedAt));
    run.totalCards = Number(row?.total ?? 0);
  } else if (game === 'yugioh') {
    const [row] = await database.select({ total: count() }).from(YugiohCard).where(isNull(YugiohCard.deletedAt));
    run.totalCards = Number(row?.total ?? 0);
  } else {
    const [row] = await database.select({ total: count() }).from(HearthstoneBaseCard).where(isNull(HearthstoneBaseCard.deletedAt));
    run.totalCards = Number(row?.total ?? 0);
  }

  run.calculator = createLegalityBatchCalculator({
    game,
    config,
    availableFormats,
    formatNames:          Object.fromEntries(formats.map(format => [format.formatId, format.name])),
    formatFacts,
    printRules,
    comparisonExceptions: run.comparisonExceptions,
    pennyCardIds:         pennySnapshot?.cardIds,
    derivation,
    ...hearthstoneComparison,
  });

  return run;
}

/** Reads, computes and writes one page without issuing per-card queries. */
export async function processLegalityPage(run: LegalityRun, cursor: LegalityCursor): Promise<LegalityPage> {
  const database = getLocalDb();
  const cards = run.game === 'magic'
    ? await readMagicPage(database, run, cursor)
    : run.game === 'yugioh'
      ? await readYugiohPage(database, run, cursor)
      : await readHearthstonePage(database, run, cursor);

  if (cards.length === 0) {
    return { calculation: emptyCalculation(), cursor, done: true, changed: { cards: 0, prints: 0 } };
  }

  const calculation = run.calculator(cards);
  if (run.game === 'hearthstone') {
    await resolveHearthstoneReportNames(database, run, calculation);
  } else if (run.game === 'yugioh') {
    await resolveYugiohReportNames(database, run, calculation);
  }
  const changed = run.game === 'magic'
    ? await writeMagicChanges(database, run, calculation)
    : run.game === 'yugioh'
      ? await writeYugiohChanges(database, run, calculation)
      : await writeHearthstoneChanges(database, run, calculation);
  const last = cards.at(-1)!;
  const nextCursor = { cardId: last.cardId, version: last.version };

  run.cardsComputed += calculation.processedCards;
  run.printsComputed += cards.reduce((sum, card) => sum + card.prints.length, 0);
  run.cardsChanged += changed.cards;
  run.printsChanged += changed.prints;
  if (calculation.missingReleases) {
    (run.missingReleases ??= []).push(...calculation.missingReleases);
  }
  run.fallbackWarnings.push(...calculation.fallbackWarnings);
  for (const entry of calculation.fallbackCounts) {
    const existing = run.fallbackCounts.find(item => item.formatId === entry.formatId && item.type === entry.type);
    if (existing == null) {
      run.fallbackCounts.push({ ...entry });
    } else {
      existing.count += entry.count;
    }
  }
  run.comparison.covered += calculation.comparison.covered;
  run.comparison.missing += calculation.comparison.missing;
  run.comparison.same += calculation.comparison.same;
  run.comparison.explained.push(...calculation.comparison.explained);
  run.comparison.unresolved.push(...calculation.comparison.unresolved);
  if (run.hearthstoneComparison && calculation.hearthstoneComparison) {
    appendHearthstoneComparison(run.hearthstoneComparison, calculation.hearthstoneComparison);
  }
  run.cursor = nextCursor;

  return {
    calculation,
    cursor: nextCursor,
    done:   run.cardsComputed >= run.totalCards,
    changed,
  };
}

/** Finalizes the task report after the last page has been applied. */
export function finishLegalityRun(run: LegalityRun): LegalityReport {
  return {
    cardsComputed:              run.cardsComputed,
    printsComputed:             run.printsComputed,
    cardsChanged:               run.cardsChanged,
    printsChanged:              run.printsChanged,
    elapsedMs:                  Math.max(0, Math.round(performance.now() - run.startedAt)),
    databaseCalls:              run.databaseCalls,
    missingReleases:            run.missingReleases,
    fallbackWarnings:           run.fallbackWarnings,
    fallbackCounts:             run.fallbackCounts,
    unusedMechanics:            run.unusedMechanics,
    missingDerivationRelations: run.missingDerivationRelations,
    comparison:                 run.comparison,
    hearthstoneComparison:      run.hearthstoneComparison,
    pennyList:                  run.pennyList,
  };
}

/** Reads one stable, ordered page of active Magic cards and their facts. */
async function readMagicPage(database: LocalDb, run: LegalityRun, cursor: LegalityCursor): Promise<BatchCard[]> {
  const cursorFilter = cursor == null
    ? undefined
    : sql`(${MagicCard.cardId}, ${MagicCard.version}) > (${cursor.cardId}, ${cursor.version})`;
  const where = cursorFilter == null
    ? isNull(MagicCard.deletedAt)
    : and(isNull(MagicCard.deletedAt), cursorFilter);
  trackQuery(run);
  const cards = await database.select({
    cardId:           MagicCard.cardId,
    version:          MagicCard.version,
    name:             MagicCard.name,
    category:         MagicCard.category,
    manaValue:        MagicCard.manaValue,
    legalities:       MagicCard.legalities,
    scryfallOracleId: MagicCard.scryfallOracleId,
  }).from(MagicCard)
    .where(where)
    .orderBy(asc(MagicCard.cardId), asc(MagicCard.version))
    .limit(CARD_BATCH_SIZE);
  if (cards.length === 0) {
    return [];
  }

  const sourceOracleByCard = new Map<string, string>();
  for (const card of cards) {
    const sourceOracleId = [...new Set(card.scryfallOracleId.filter(Boolean))].sort()[0];
    if (sourceOracleId) {
      sourceOracleByCard.set(cardKey(card.cardId, card.version), sourceOracleId);
    }
  }
  const oracleIds = [...new Set(sourceOracleByCard.values())];
  const scryfallByOracle = new Map<string, Record<string, string>>();
  if (oracleIds.length > 0) {
    const oldSchoolSets = new Set(run.formatFacts.formatSets?.['old-school'] ?? []);
    const selection = {
      oracleId:        ScryfallCard.oracleId,
      legalities:      ScryfallCard.legalities,
      set:             ScryfallCard.set,
      collectorNumber: ScryfallCard.collectorNumber,
      releasedAt:      ScryfallCard.releasedAt,
      games:           ScryfallCard.games,
      finishes:        ScryfallCard.finishes,
      digital:         ScryfallCard.digital,
    };

    trackQuery(run);
    const query = run.compareOldSchool
      ? database.select(selection)
      : database.selectDistinctOn([ScryfallCard.oracleId], selection);
    const scryfallRows = await query.from(ScryfallCard)
      .where(and(
        eq(ScryfallCard.lang, 'en'),
        inArray(ScryfallCard.oracleId, oracleIds as never),
        isNull(ScryfallCard.deletedAt),
      ))
      .orderBy(asc(ScryfallCard.oracleId), asc(ScryfallCard.cardId));

    for (const [oracleId, prints] of groupBy(scryfallRows, row => row.oracleId ?? '')) {
      if (!oracleId) {
        continue;
      }
      // Preserve the first English record's values for formats other than Old School.
      const rawLegalities = { ...prints[0]!.legalities };
      if (run.compareOldSchool) {
        const status = oldSchoolComparisonStatus(prints, oldSchoolSets);
        if (status === undefined) {
          delete rawLegalities.oldschool;
        } else {
          rawLegalities.oldschool = status;
        }
      }
      scryfallByOracle.set(oracleId, convertLegalities(rawLegalities));
    }
  }

  const cardIds = cards.map(card => card.cardId);
  const versions = [...new Set(cards.map(card => card.version))];
  trackQuery(run);
  const parts = await database.select({
    cardId:    MagicCardPart.cardId,
    version:   MagicCardPart.version,
    partIndex: MagicCardPart.partIndex,
    typeMain:  MagicCardPart.typeMain,
    typeSub:   MagicCardPart.typeSub,
    manaValue: MagicCardPart.manaValue,
    cost:      MagicCardPart.cost,
    text:      MagicCardPart.text,
  }).from(MagicCardPart)
    .where(and(inArray(MagicCardPart.cardId, cardIds), inArray(MagicCardPart.version, versions), isNull(MagicCardPart.deletedAt)));

  trackQuery(run);
  const prints = await database.select({
    cardId:        MagicPrint.cardId,
    version:       MagicPrint.version,
    set:           MagicPrint.set,
    number:        MagicPrint.number,
    lang:          MagicPrint.lang,
    source:        MagicPrint.source,
    games:         MagicPrint.games,
    legalities:    MagicPrint.legalities,
    rarity:        MagicPrint.rarity,
    releaseDate:   MagicPrint.releaseDate,
    borderColor:   MagicPrint.borderColor,
    securityStamp: MagicPrint.securityStamp,
    printTags:     MagicPrint.printTags,
  }).from(MagicPrint)
    .where(and(inArray(MagicPrint.cardId, cardIds), inArray(MagicPrint.version, versions), isNull(MagicPrint.deletedAt)));

  const partsByCard = groupBy(parts, part => cardKey(part.cardId, part.version));
  const printsByCard = groupBy(prints, print => cardKey(print.cardId, print.version));

  return cards.map(card => {
    const cardParts = partsByCard.get(cardKey(card.cardId, card.version)) ?? [];
    const front = cardParts.find(part => part.partIndex === 0);
    const cardPrints = printsByCard.get(cardKey(card.cardId, card.version)) ?? [];
    return {
      cardId:             card.cardId,
      version:            card.version,
      name:               card.name,
      legalities:         card.legalities,
      scryfallLegalities: scryfallByOracle.get(sourceOracleByCard.get(cardKey(card.cardId, card.version)) ?? '') ?? null,
      facts:              {
        category:                   card.category,
        typeMain:                   [...new Set(cardParts.flatMap(part => part.typeMain))],
        typeSub:                    [...new Set(cardParts.flatMap(part => part.typeSub ?? []))],
        frontTypeMain:              front?.typeMain ?? [],
        frontTypeSub:               front?.typeSub ?? [],
        maxCharacteristicManaValue: maxCharacteristicManaValue(card.manaValue, cardParts),
      },
      prints: cardPrints.map(print => ({
        cardId:     print.cardId,
        version:    print.version,
        set:        print.set,
        number:     print.number,
        lang:       print.lang,
        source:     print.source,
        legalities: print.legalities,
        facts:      {
          set:           print.set,
          number:        print.number,
          lang:          print.lang,
          source:        print.source,
          games:         print.games,
          rarity:        print.rarity,
          releaseDate:   print.releaseDate,
          borderColor:   print.borderColor,
          securityStamp: print.securityStamp,
          printTags:     print.printTags,
        },
      })),
    };
  });
}

/** Reads one stable, ordered page of Hearthstone cards and current entity facts. */
async function readHearthstonePage(database: LocalDb, run: LegalityRun, cursor: LegalityCursor): Promise<BatchCard[]> {
  const cursorFilter = cursor == null ? undefined : sql`${HearthstoneCard.cardId} > ${cursor.cardId}`;
  const where = cursorFilter == null
    ? isNull(HearthstoneCard.deletedAt)
    : and(isNull(HearthstoneCard.deletedAt), cursorFilter);
  trackQuery(run);
  const cards = await database.select({
    cardId:     HearthstoneCard.cardId,
    legalities: HearthstoneCard.legalities,
  }).from(HearthstoneCard)
    .where(where)
    .orderBy(asc(HearthstoneCard.cardId))
    .limit(CARD_BATCH_SIZE);
  if (cards.length === 0) {
    return [];
  }

  const cardIds = cards.map(card => card.cardId);
  trackQuery(run);
  const entities = await readHearthstoneEntityFacts(database, cardIds);

  const entitiesByCard = groupBy(entities, entity => entity.cardId);
  const markerBuilds = new Set([...run.hearthstoneComparisonBuilds.values()]
    .filter((build): build is number => build != null));
  const comparisonCardIds = [...new Set(cardIds.flatMap(id => run.hearthstoneCoreVersions?.get(id) ?? [id]))];
  for (const [format, sources] of Object.entries(run.hearthstoneAnnouncementSources ?? {})) {
    if (!run.hearthstoneComparisonBuilds.has(format as ComparisonFormat)) {
      continue;
    }
    // Align each announcement-sourced status with the client version it belongs to.
    for (const cardId of comparisonCardIds) {
      const version = sources.get(cardId)?.version;
      if (version != null) {
        markerBuilds.add(version);
      }
    }
  }
  const [poolFactsByCard, markersByBuild] = await Promise.all([
    loadHearthstonePoolFacts(
      database,
      cardIds,
      run.formatPatchByFormat.battlegrounds ?? run.latestImportedBuildNumber,
      () => trackQuery(run),
      run.classificationPoolIdsByCard,
    ),
    Promise.all([...markerBuilds].map(async build => {
      trackQuery(run);
      return [build, await loadHearthstoneClientMarkers(database, build, comparisonCardIds)] as const;
    })).then(entries => new Map(entries)),
  ]);

  return cards.map(card => {
    const poolFacts = poolFactsByCard[card.cardId]!;
    const rows = entitiesByCard.get(card.cardId) ?? [];
    const mercenaryRoles = run.hearthstoneMercenaryCardIds;
    const cardFlags = {
      mercenaryCollectible:      mercenaryRoles?.collectible.has(card.cardId) === true,
      mercenarySkin:             mercenaryRoles?.skins.has(card.cardId) === true,
      mercenarySkillOrEquipment: mercenaryRoles?.skillOrEquipment.has(card.cardId) === true,
      battlegroundsSkin:         run.hearthstoneBattlegroundsSkinIds?.has(card.cardId) === true,
      coinSkin:                  run.hearthstoneCoinSkinIds?.has(card.cardId) === true,
    };
    const historicalFactsByFormat = hearthstoneFactsAtPatches(
      card.cardId,
      run.formatPatchByFormat,
      run.formatFacts,
      rows,
      cardFlags,
    );
    const cardFacts = attachHearthstonePoolFacts(
      currentHearthstoneFacts(card.cardId, rows, run.latestImportedBuildNumber, cardFlags),
      historicalFactsByFormat,
      poolFacts,
    );
    const attachedFacts = attachHearthstoneCoreFacts(cardFacts, run.hearthstoneCoreFacts?.byCard.get(card.cardId));
    const memberPools = (run.hearthstoneCoreVersions?.get(card.cardId) ?? [card.cardId]).map(id => {
      const entities = id === card.cardId ? rows : run.hearthstoneCoreFacts?.entities.get(id) ?? [];
      const builds = new Map([...run.hearthstoneComparisonBuilds].map(([format, base]) => {
        const version = run.hearthstoneAnnouncementSources?.[format]?.get(id)?.version;
        return [format, version ?? base] as const;
      }));
      return { id, entities, builds };
    });
    const clientPool = Object.fromEntries([...run.hearthstoneComparisonBuilds].map(([format]) => {
      const statuses: (boolean | undefined)[] = [];
      for (const member of memberPools) {
        const build = member.builds.get(format);
        const entity = build == null ? undefined : member.entities.find(row => row.version.includes(build));
        if (build == null || entity == null) {
          continue;
        }
        statuses.push(hearthstoneClientPool(format, entity, markersByBuild.get(build)?.get(member.id), run.formatFacts.formatSets?.[format]));
      }
      // One qualifying version proves eligibility. A negative result requires evidence for every version present.
      return [format, statuses.includes(true) ? true : statuses.length > 0 && statuses.every(status => status === false) ? false : undefined];
    }));
    return {
      cardId:                card.cardId,
      version:               '',
      name:                  card.cardId,
      legalities:            card.legalities,
      facts:                 attachedFacts.facts.card,
      classificationPoolIds: attachedFacts.facts.classificationPoolIds,
      cardVariants:          attachedFacts.facts.cardVariants,
      formatFactsByFormat:   attachedFacts.formatFactsByFormat,
      hearthstoneClientPool: clientPool,
      prints:                rows.map(entity => ({
        cardId:     card.cardId,
        version:    '',
        set:        entity.set,
        number:     '',
        lang:       '',
        source:     '',
        legalities: {},
        facts:      { set: entity.set, rarity: entity.rarity ?? null, releaseDate: entity.releaseDate },
      })),
    };
  });
}

/** Reads one stable, ordered page of Yu-Gi-Oh! cards and current facts. */
async function readYugiohPage(database: LocalDb, run: LegalityRun, cursor: LegalityCursor): Promise<BatchCard[]> {
  const cursorFilter = cursor == null ? undefined : sql`${YugiohCard.id} > ${cursor.cardId}`;
  const where = cursorFilter == null
    ? isNull(YugiohCard.deletedAt)
    : and(isNull(YugiohCard.deletedAt), cursorFilter);
  trackQuery(run);
  const cards = await database.select({
    id:         YugiohCard.id,
    cid:        YugiohCard.cid,
    typeMain:   YugiohCard.typeMain,
    typeSub:    YugiohCard.typeSub,
    ot:         YugiohCard.ot,
    legalities: YugiohCard.legalities,
  }).from(YugiohCard)
    .where(where)
    .orderBy(asc(YugiohCard.id))
    .limit(CARD_BATCH_SIZE);

  return cards.map(card => ({
    cardId:     card.id,
    version:    '',
    name:       card.id,
    releases:   run.releases?.(card.cid),
    legalities: card.legalities,
    facts:      {
      id:       card.id,
      typeMain: card.typeMain,
      typeSub:  card.typeSub,
      skill:    isYugiohSkillCard(card.ot),
    },
    prints: [],
  }));
}

/** Resolves localized names for Yu-Gi-Oh! cards that appear in fallback warnings. */
async function resolveYugiohReportNames(database: LocalDb, run: LegalityRun, calculation: BatchCalculation) {
  const entries = [...calculation.fallbackWarnings, ...(calculation.missingReleases ?? [])];
  if (entries.length === 0) {
    return;
  }

  const cardIds = [...new Set(entries.map(entry => entry.cardId))];
  trackQuery(run);
  const names = await database.select({
    cardId: YugiohCardLocalization.cardId,
    locale: YugiohCardLocalization.locale,
    name:   YugiohCardLocalization.name,
  }).from(YugiohCardLocalization)
    .where(and(inArray(YugiohCardLocalization.cardId, cardIds), isNull(YugiohCardLocalization.deletedAt)));

  const localeRank: Record<string, number> = { zhs: 0, ja: 1, en: 2 };
  const namesByCard = new Map<string, { rank: number, name: string }>();
  for (const item of names) {
    if (item.name == null || item.name.trim() === '') {
      continue;
    }
    const rank = localeRank[item.locale] ?? 3;
    const current = namesByCard.get(item.cardId);
    if (current == null || rank < current.rank) {
      namesByCard.set(item.cardId, { rank, name: item.name });
    }
  }
  for (const entry of entries) {
    entry.cardName = namesByCard.get(entry.cardId)?.name ?? entry.cardId;
  }
}

/** Resolves names only for cards that appear in warnings or direct pool differences. */
async function resolveHearthstoneReportNames(database: LocalDb, run: LegalityRun, calculation: BatchCalculation) {
  const entries = [
    ...calculation.fallbackWarnings,
    ...(calculation.hearthstoneComparison?.explained ?? []),
    ...(calculation.hearthstoneComparison?.unresolved ?? []),
  ];
  if (entries.length === 0) {
    return;
  }

  const cardIds = [...new Set(entries.map(entry => entry.cardId))];
  trackQuery(run);
  const names = await database.select({
    cardId: LatestCardEntityView.cardId,
    lang:   LatestCardEntityView.lang,
    name:   sql<string>`${LatestCardEntityView.localization.name}`,
  }).from(LatestCardEntityView)
    .where(inArray(LatestCardEntityView.cardId, cardIds))
    .orderBy(asc(LatestCardEntityView.cardId), asc(LatestCardEntityView.lang));

  const namesByCard = new Map<string, { lang: string, name: string }>();
  for (const item of names) {
    const current = namesByCard.get(item.cardId);
    if (item.lang === 'zhs' || (!current || (current.lang !== 'zhs' && item.lang === 'en'))) {
      namesByCard.set(item.cardId, { lang: item.lang, name: item.name });
    }
  }
  for (const entry of entries) {
    entry.cardName = namesByCard.get(entry.cardId)?.name ?? entry.cardId;
  }
}

/** Groups database rows by a stable key. */
function groupBy<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const values = groups.get(key) ?? [];
    values.push(row);
    groups.set(key, values);
  }
  return groups;
}

/** Writes changed Magic card and print states in parameter-bounded batches. */
async function writeMagicChanges(database: LocalDb, run: LegalityRun, calculation: BatchCalculation) {
  if (calculation.cardChanges.length === 0 && calculation.printChanges.length === 0) {
    return { cards: 0, prints: 0 };
  }

  return database.transaction(async tx => {
    let cards = 0;
    let prints = 0;
    for (const batch of chunks(calculation.cardChanges, WRITE_BATCH_SIZE)) {
      const values = sql.join(batch.map(change => sql`(
        ${change.cardId}::text,
        ${change.version}::text,
        ${JSON.stringify(change.legalities)}::jsonb
      )`), sql`, `);
      trackQuery(run);
      const rows = await tx.execute<{ cardId: string }>(sql`
        UPDATE ${MagicCard} AS card
        SET legalities = changes.legalities, updated_at = NOW()
        FROM (VALUES ${values}) AS changes(card_id, version, legalities)
        WHERE card.card_id = changes.card_id
          AND card.version = changes.version
          AND card.deleted_at IS NULL
          AND card.legalities IS DISTINCT FROM changes.legalities
        RETURNING card.card_id AS "cardId"
      `);
      cards += rows.length;
    }
    for (const batch of chunks(calculation.printChanges, WRITE_BATCH_SIZE)) {
      const values = sql.join(batch.map(change => sql`(
        ${change.cardId}::text,
        ${change.version}::text,
        ${change.set}::text,
        ${change.number}::text,
        ${change.lang}::magic.locale,
        ${change.source}::text,
        ${JSON.stringify(change.legalities)}::jsonb
      )`), sql`, `);
      trackQuery(run);
      const rows = await tx.execute<{ cardId: string }>(sql`
        UPDATE ${MagicPrint} AS print
        SET print_legalities = changes.legalities, updated_at = NOW()
        FROM (VALUES ${values}) AS changes(card_id, version, set, number, lang, source, legalities)
        WHERE print.card_id = changes.card_id
          AND print.version = changes.version
          AND print.set = changes.set
          AND print.number = changes.number
          AND print.lang = changes.lang
          AND print.source = changes.source
          AND print.deleted_at IS NULL
          AND print.print_legalities IS DISTINCT FROM changes.legalities
        RETURNING print.card_id AS "cardId"
      `);
      prints += rows.length;
    }
    return { cards, prints };
  });
}

/** Writes changed Hearthstone card states with one query per bounded group. */
async function writeHearthstoneChanges(database: LocalDb, run: LegalityRun, calculation: BatchCalculation) {
  let cards = 0;
  for (const batch of chunks(calculation.cardChanges, WRITE_BATCH_SIZE)) {
    const values = sql.join(batch.map(change => sql`(
      ${change.cardId}::text,
      ${JSON.stringify(change.legalities)}::jsonb
    )`), sql`, `);
    trackQuery(run);
    const rows = await database.execute<{ cardId: string }>(sql`
      UPDATE ${HearthstoneBaseCard} AS card
      SET legalities = changes.legalities, updated_at = NOW()
      FROM (VALUES ${values}) AS changes(card_id, legalities)
      WHERE card.card_id = changes.card_id
        AND card.deleted_at IS NULL
        AND card.legalities IS DISTINCT FROM changes.legalities
      RETURNING card.card_id AS "cardId"
    `);
    cards += rows.length;
  }
  return { cards, prints: 0 };
}

/** Writes changed Yu-Gi-Oh! card states with one query per bounded group. */
async function writeYugiohChanges(database: LocalDb, run: LegalityRun, calculation: BatchCalculation) {
  let cards = 0;
  for (const batch of chunks(calculation.cardChanges, WRITE_BATCH_SIZE)) {
    const values = sql.join(batch.map(change => sql`(
      ${change.cardId}::text,
      ${JSON.stringify(change.legalities)}::jsonb
    )`), sql`, `);
    trackQuery(run);
    const rows = await database.execute<{ cardId: string }>(sql`
      UPDATE ${YugiohCard} AS card
      SET legalities = changes.legalities, updated_at = NOW()
      FROM (VALUES ${values}) AS changes(card_id, legalities)
      WHERE card.id = changes.card_id
        AND card.deleted_at IS NULL
        AND card.legalities IS DISTINCT FROM changes.legalities
      RETURNING card.id AS "cardId"
    `);
    cards += rows.length;
  }
  return { cards, prints: 0 };
}

/** Represents an empty final page without allocating mutable shared arrays. */
function emptyCalculation(): BatchCalculation {
  return { processedCards: 0, cardChanges: [], printChanges: [], fallbackWarnings: [], fallbackCounts: [], comparison: emptyComparisonReport() };
}
