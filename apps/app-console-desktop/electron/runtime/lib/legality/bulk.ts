import type { ReleaseFacts } from './yugioh-releases';
import { encodeLegality } from '@tcg-cards/model/magic/schema/legality';
import type { Config, Game, PrintRule } from '@tcg-cards/model/legality/config';
import { createLegalityCalculator, type LegalityCalculatorOptions, type PrintLegalities } from '@tcg-cards/shared/legality/compute';
import { battlegroundsTrinketPool, type Facts } from '@tcg-cards/model/legality/condition';
import type { ComparisonException, ComparisonReport } from '@tcg-cards/model/legality/comparison';
import { compareCardLegalities, emptyComparisonReport } from '@tcg-cards/shared/legality/comparison';
import { comparisonFormat, poolComparisonExceptionKey, type ComparisonFormat, type PoolAnnouncementSources, type PoolComparisonException, type PoolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import { appendHearthstoneComparison, compareHearthstonePool, emptyHearthstoneComparison } from './hearthstone-comparison';
import type { HearthstonePoolCardFact } from './hearthstone-pool-facts';

/** Stored overall state or per-format state for a card or print. */
export type LegalitiesValue = string | Record<string, string>;

/** Identity and current state for one Magic print. */
export type BatchPrint = {
  cardId:     string;
  version:    string;
  set:        string;
  number:     string;
  lang:       string;
  source:     string;
  legalities: LegalitiesValue;
  facts:      Facts['prints'][number];
};

/** Card facts and its current state, with all print rows from one database batch. */
export type BatchCard = {
  cardId:                 string;
  version:                string;
  name:                   string;
  legalities:             LegalitiesValue;
  classificationPoolIds?: ReadonlySet<string>;
  cardVariants?:          Facts[];
  hearthstoneClientPool?: Partial<Record<ComparisonFormat, boolean | undefined>>;
  scryfallLegalities?:    Record<string, string> | null;
  releases?:              ReleaseFacts;
  facts:                  Facts['card'];
  formatFactsByFormat?:   Record<string, Facts>;
  prints:                 BatchPrint[];
};

/** One card state change ready for a batch update. */
export type CardLegalityChange = Pick<BatchCard, 'cardId' | 'version'> & {
  legalities: LegalitiesValue;
};

/** One print state change ready for a batch update. */
export type PrintLegalityChange = Pick<BatchPrint, 'cardId' | 'version' | 'set' | 'number' | 'lang' | 'source'> & {
  legalities: PrintLegalities;
};

/** One card and format where no configurable rule matched. */
export type FallbackWarning = {
  cardId:     string;
  cardName:   string;
  formatId:   string;
  formatName: string;
};

/** Fallback matches for uncollectible cards, grouped instead of listed per card. */
export type FallbackCount = {
  formatId:   string;
  formatName: string;
  type:       string;
  count:      number;
};

/** Observable result for one database batch. */
export type BatchCalculation = {
  processedCards:         number;
  cardChanges:            CardLegalityChange[];
  printChanges:           PrintLegalityChange[];
  missingReleases?:       { cardId: string, cardName: string }[];
  fallbackWarnings:       FallbackWarning[];
  fallbackCounts:         FallbackCount[];
  comparison:             ComparisonReport;
  hearthstoneComparison?: PoolComparisonReport;
};

/** Format facts shared by card preview and bulk calculation. */
export type FormatFacts = Pick<Facts, 'formatSets' | 'formatBanlist' | 'formatBanGroups' | 'enabledMechanics'>;

/** Hearthstone entity fields retained for one imported patch. */
export type HearthstoneEntityFact = {
  cardId:       string;
  version:      number[];
  set:          string;
  type:         string;
  inBobsTavern: boolean;
  collectible:  boolean;
  rarity:       string | null;
  releaseDate:  string | null;
};

/** Card facts that come from the unpacked client tables rather than an entity row. */
export type HearthstoneCardFlags = {
  mercenaryCollectible?:      boolean;
  mercenarySkin?:             boolean;
  mercenarySkillOrEquipment?: boolean;
  battlegroundsSkin?:         boolean;
  coinSkin?:                  boolean;
};

/** Builds the current rule facts from the latest finished import and recorded versions. */
export function currentHearthstoneFacts(
  cardId: string,
  rows: HearthstoneEntityFact[],
  buildNumber?: number,
  flags: HearthstoneCardFlags = {},
): Facts {
  const current = buildNumber == null ? undefined : rows.find(row => row.version.includes(buildNumber));
  return {
    card: {
      id:                        cardId,
      set:                       current?.set ?? null,
      type:                      current?.type ?? null,
      inBobsTavern:              current?.inBobsTavern ?? false,
      collectible:               current?.collectible ?? false,
      mercenaryCollectible:      flags.mercenaryCollectible === true,
      mercenarySkin:             flags.mercenarySkin === true,
      mercenarySkillOrEquipment: flags.mercenarySkillOrEquipment === true,
      battlegroundsSkin:         flags.battlegroundsSkin === true,
      coinSkin:                  flags.coinSkin === true,
    },
    prints: rows.map(row => ({ set: row.set, rarity: row.rarity, releaseDate: row.releaseDate })),
  };
}

/** Builds one card's rule facts from the entity rows present at each format cutoff. */
export function hearthstoneFactsAtPatches(
  cardId: string,
  buildNumbers: Record<string, number>,
  formatFacts: FormatFacts,
  entities: HearthstoneEntityFact[],
  flags: HearthstoneCardFlags = {},
): Record<string, Facts> {
  return Object.fromEntries(Object.entries(buildNumbers).map(([formatId, buildNumber]) => {
    const rows = entities.filter(entity => entity.cardId === cardId && entity.version.includes(buildNumber));
    const entity = rows[0];
    return [formatId, {
      ...formatFacts,
      card: {
        id:                        cardId,
        set:                       entity?.set ?? null,
        type:                      entity?.type ?? null,
        inBobsTavern:              entity?.inBobsTavern ?? false,
        mercenaryCollectible:      flags.mercenaryCollectible === true,
        mercenarySkin:             flags.mercenarySkin === true,
        mercenarySkillOrEquipment: flags.mercenarySkillOrEquipment === true,
        battlegroundsSkin:         flags.battlegroundsSkin === true,
        coinSkin:                  flags.coinSkin === true,
        collectible:               entity?.collectible ?? false,
      },
      prints:           rows.map(row => ({ set: row.set, rarity: row.rarity, releaseDate: row.releaseDate })),
      formatCardExists: { [formatId]: entity != null },
    } satisfies Facts];
  }));
}

/** Adds saved and patch-derived list membership alongside the Battlegrounds markers. */
export function attachHearthstonePoolFacts(
  facts: Facts,
  formatFactsByFormat: Record<string, Facts>,
  poolFacts: HearthstonePoolCardFact,
): { facts: Facts, formatFactsByFormat: Record<string, Facts> } {
  const classificationPoolIds = new Set(poolFacts.classificationPoolIds);
  if (poolFacts.battlegroundsTrinketInPool) {
    classificationPoolIds.add(battlegroundsTrinketPool.id);
  }
  const sharedFacts: Facts = { ...facts, classificationPoolIds };
  const byFormat: Record<string, Facts> = Object.fromEntries(Object.entries(formatFactsByFormat).map(([formatId, formatFacts]) => [
    formatId,
    { ...formatFacts, classificationPoolIds },
  ]));
  const battlegroundsFacts = byFormat.battlegrounds ?? sharedFacts;
  byFormat.battlegrounds = {
    ...battlegroundsFacts,
    card: {
      ...battlegroundsFacts.card,
      battlegroundsTavernSpell:   poolFacts.battlegroundsTavernSpell,
      battlegroundsHeroDraftable: poolFacts.battlegroundsHeroDraftable,
      battlegroundsTrinketInPool: poolFacts.battlegroundsTrinketInPool,
      battlegroundsDarkGift:      poolFacts.battlegroundsDarkGift,
    },
  };
  return { facts: sharedFacts, formatFactsByFormat: byFormat };
}

/** Indexes announcement-derived statuses and group restrictions by format and card. */
export function magicFormatFacts(rows: {
  formatId: string;
  sets:     string[] | null;
  banlist:  { cardId: string, status: string, facet?: string, score: number | null, group: string | null }[];
}[]): FormatFacts {
  return {
    formatSets:    Object.fromEntries(rows.map(row => [row.formatId, row.sets])),
    formatBanlist: Object.fromEntries(rows.map(row => [
      row.formatId,
      Object.fromEntries(row.banlist.map(item => [
        item.cardId,
        encodeLegality(item),
      ])),
    ])),
    formatBanGroups: Object.fromEntries(rows.map(row => [
      row.formatId, Object.fromEntries(row.banlist.flatMap(item => item.status === 'banned' && item.group != null ? [[item.cardId, item.group]] : [])),
    ])),
  };
}

/** Indexes Hearthstone's replayed pools and announcement statuses by format. */
export function hearthstoneFormatFacts(rows: {
  formatId: string;
  sets:     string[] | null;
  banlist:  { cardId: string, status: string }[];
}[]): FormatFacts {
  return {
    formatSets:    Object.fromEntries(rows.map(row => [row.formatId, row.sets])),
    formatBanlist: Object.fromEntries(rows.map(row => [
      row.formatId,
      Object.fromEntries(row.banlist.map(item => [item.cardId, item.status])),
    ])),
  };
}

/** Inputs used to prepare the shared card calculator for one complete task. */
export type BatchCalculatorInput = {
  game:                              Game;
  config:                            Config;
  availableFormats:                  string[];
  formatNames:                       Record<string, string>;
  formatFacts:                       FormatFacts;
  printRules?:                       PrintRule[];
  comparisonExceptions?:             ComparisonException[];
  hearthstoneComparisonExceptions?:  PoolComparisonException[];
  hearthstoneAnnouncementSources?:   Record<string, PoolAnnouncementSources>;
  hearthstoneBattlegroundsBaseline?: ReadonlyMap<string, string>;
  pennyCardIds?:                     ReadonlySet<string>;
  derivation?:                       ReadonlyMap<string, ReadonlySet<string>>;
};

/** Reusable function that calculates one page of cards with prevalidated rules. */
export type BatchCalculator = (cards: BatchCard[]) => BatchCalculation;

/** Compares JSON legality values without depending on object property order. */
export function sameLegalities(left: LegalitiesValue, right: LegalitiesValue): boolean {
  if (typeof left !== typeof right) {
    return false;
  }

  if (typeof left === 'string' || typeof right === 'string') {
    return left === right;
  }

  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && leftKeys.every(key => left[key] === right[key]);
}

/** Prepares configuration once and evaluates any number of database batches. */
export function createLegalityBatchCalculator(input: BatchCalculatorInput): BatchCalculator {
  const calculator = createLegalityCalculator(
    input.game,
    input.config,
    input.availableFormats,
    input.printRules ?? [],
    { pennyCardIds: input.pennyCardIds, derivation: input.derivation } satisfies LegalityCalculatorOptions,
  );

  const hearthstoneFormats = input.game === 'hearthstone'
    ? input.config.formats.flatMap(format => {
      const parsed = comparisonFormat.safeParse(format);
      return parsed.success ? [{ formatId: parsed.data, formatName: input.formatNames[format] ?? format }] : [];
    })
    : [];
  const hearthstoneExceptions = new Set(input.hearthstoneComparisonExceptions?.map(poolComparisonExceptionKey));

  return cards => {
    const result: BatchCalculation = {
      processedCards:        cards.length,
      cardChanges:           [],
      printChanges:          [],
      fallbackWarnings:      [],
      fallbackCounts:        [],
      comparison:            emptyComparisonReport(),
      hearthstoneComparison: hearthstoneFormats.length > 0 ? emptyHearthstoneComparison() : undefined,
    };
    const fallbackCounts = new Map<string, FallbackCount>();

    for (const card of cards) {
      const facts: Facts = {
        ...input.formatFacts,
        card:                  card.releases ? { ...card.facts, ...card.releases.card } : card.facts,
        todayByField:          card.releases?.todayByField,
        prints:                card.prints.map(print => print.facts),
        classificationPoolIds: card.classificationPoolIds,
        cardVariants:          card.cardVariants,
      };
      /** Resolves the exact card facts used for the selected format and patch. */
      const factsForFormat = (format: string): Facts => {
        const formatFacts = card.formatFactsByFormat?.[format];
        return formatFacts == null ? facts : { ...input.formatFacts, ...formatFacts };
      };
      let legalities: LegalitiesValue;
      let printLegalities: PrintLegalities[] = [];
      let fallbackFormats: string[];
      if (input.game === 'magic') {
        const computed = calculator.computeCardWithPrintRules(card.cardId, facts);
        legalities = computed.legalities;
        printLegalities = computed.printLegalities;
        fallbackFormats = computed.fallbackFormats;
      } else {
        const computed = calculator.computeCard(card.cardId, facts, factsForFormat);
        legalities = computed.legalities;
        fallbackFormats = computed.fallbackFormats;

        if (result.hearthstoneComparison) {
          const withoutAnnouncements = new Map<string, LegalitiesValue>();
          const comparison = compareHearthstonePool(card, legalities, hearthstoneFormats, hearthstoneExceptions, (format, clientInPool) => {
            const formatFacts = factsForFormat(format);
            // Only a card whose mechanic is enabled can be expected to be obtainable.
            const active = card.facts.type === 'trinket'
              ? formatFacts.enabledMechanics?.has('trinket') === true
              : true;
            if (typeof legalities === 'string') {
              return { active };
            }

            // Check the format itself first, then look for an announcement that
            // changed a status read by a cross-format rule.
            const sourceFormats = [format, ...input.config.formats.filter(other => other !== format)];
            for (const sourceFormat of sourceFormats) {
              const source = input.hearthstoneAnnouncementSources?.[sourceFormat]?.get(card.cardId);
              if (source == null) {
                continue;
              }

              let withoutAnnouncement = withoutAnnouncements.get(sourceFormat);
              if (withoutAnnouncement == null) {
                withoutAnnouncement = calculator.computeCard(card.cardId, facts, currentFormat => {
                  const currentFacts = factsForFormat(currentFormat);
                  if (currentFormat !== sourceFormat) {
                    return currentFacts;
                  }
                  // The announcement rule only looks up the card being calculated.
                  const baseline = sourceFormat === 'battlegrounds' ? input.hearthstoneBattlegroundsBaseline?.get(card.cardId) : undefined;
                  const statuses = baseline == null ? {} : { [card.cardId]: baseline };
                  return { ...currentFacts, formatBanlist: { ...currentFacts.formatBanlist, [sourceFormat]: statuses } };
                }).legalities;
                withoutAnnouncements.set(sourceFormat, withoutAnnouncement);
              }
              const status = typeof withoutAnnouncement === 'string' ? withoutAnnouncement : withoutAnnouncement[format];
              if (status != null && (status === 'legal') === clientInPool) {
                return { source, status: factsForFormat(sourceFormat).formatBanlist?.[sourceFormat]?.[card.cardId], active };
              }
            }
            return { active };
          });
          appendHearthstoneComparison(result.hearthstoneComparison, comparison);
        }
      }

      if (input.game === 'magic') {
        const comparison = compareCardLegalities({
          cardId:   card.cardId,
          cardName: card.name,
          facts,
          computed: legalities,
          scryfall: card.scryfallLegalities ?? null,
        }, input.config.formats.map(formatId => ({
          formatId,
          formatName: input.formatNames[formatId] ?? formatId,
        })), input.comparisonExceptions ?? []);
        result.comparison.covered += comparison.covered;
        result.comparison.missing += comparison.missing;
        result.comparison.same += comparison.same;
        result.comparison.explained.push(...comparison.explained);
        result.comparison.unresolved.push(...comparison.unresolved);
      }

      // Tokens and Skills have no physical constructed pool to investigate.
      if (card.releases && Object.keys(card.releases.card).length === 0 && card.facts.skill !== true
        && !(Array.isArray(card.facts.typeSub) && card.facts.typeSub.includes('token'))) {
        (result.missingReleases ??= []).push({ cardId: card.cardId, cardName: card.name });
      }

      if (!sameLegalities(card.legalities, legalities)) {
        result.cardChanges.push({
          cardId:  card.cardId,
          version: card.version,
          legalities,
        });
      }

      if (input.game === 'magic') {
        printLegalities.forEach((printState, index) => {
          const print = card.prints[index];
          if (print && !sameLegalities(print.legalities, printState)) {
            result.printChanges.push({
              cardId:     print.cardId,
              version:    print.version,
              set:        print.set,
              number:     print.number,
              lang:       print.lang,
              source:     print.source,
              legalities: printState,
            });
          }
        });
      }

      for (const formatId of fallbackFormats) {
        const formatFacts = factsForFormat(formatId);
        const formatName = input.formatNames[formatId] ?? formatId;
        // Visible playable cards stay actionable one by one; the rest is counted.
        if (formatFacts.card.collectible !== false) {
          result.fallbackWarnings.push({
            cardId:   card.cardId,
            cardName: card.name,
            formatId,
            formatName,
          });
          continue;
        }

        const type = String(formatFacts.card.type ?? 'unknown');
        const key = `${formatId}\u0000${type}`;
        const entry = fallbackCounts.get(key);
        if (entry == null) {
          fallbackCounts.set(key, { formatId, formatName, type, count: 1 });
        } else {
          entry.count += 1;
        }
      }
    }

    result.fallbackCounts = [...fallbackCounts.values()].sort((left, right) => left.formatId.localeCompare(right.formatId)
      || right.count - left.count
      || left.type.localeCompare(right.type));

    return result;
  };
}

/** Calculates a complete in-memory batch using the same reusable task calculator. */
export function computeLegalityBatch(input: BatchCalculatorInput & { cards: BatchCard[] }): BatchCalculation {
  return createLegalityBatchCalculator(input)(input.cards);
}
