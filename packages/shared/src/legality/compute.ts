import type { AnnouncementRule, Config, Game, PrintRule } from '@tcg-cards/model/legality/config';
import { legalityStatus } from '@tcg-cards/model/magic/schema/legality';
import { parseConfig, parsePrintRules } from './config';
import { evaluateCondition, formatStatusReferences } from './condition';
import type { Facts } from '@tcg-cards/model/legality/condition';

/** The result for one card, including formats that reached the fixed fallback. */
export type Result = {
  legalities:      string | Record<string, string>;
  fallbackFormats: string[];
};

/** Identifies the rule source that produced one calculated status. */
export type RuleMatch = {
  source: 'overall' | 'format' | 'announcement' | 'default';
  slug:   string;
};

/** Rule matches collected for an explainable single-card calculation. */
export type RuleMatchTrace = {
  overall: RuleMatch | null;
  formats: Record<string, RuleMatch>;
};

/** A print's overall state or selected-format states. */
export type PrintLegalities = string | Record<string, string>;

/** Reuses validated rules for single-card and batch calculations. */
export interface LegalityCalculator {
  computeCard(cardId: string, facts?: Facts, formatFactsForFormat?: (format: string) => Facts): Result;
  computeCardWithPrintRules(cardId: string, facts: Facts): Result & { printLegalities: PrintLegalities[] };
}

/** Runtime-only values supplied by data sources that remain outside the rules database. */
export type LegalityCalculatorOptions = {
  pennyCardIds?: ReadonlySet<string>;
  derivation?:   ReadonlyMap<string, ReadonlySet<string>>;
};

/** Parses a game's rules once and returns reusable single-card evaluators. */
export function createLegalityCalculator(
  game: Game,
  config: Config,
  availableFormats: string[],
  printRules: PrintRule[] = [],
  options: LegalityCalculatorOptions = {},
): LegalityCalculator {
  const validated = parseConfig(config, game, availableFormats);
  const validatedPrintRules = game === 'magic' ? parsePrintRules(printRules, game, availableFormats) : [];

  return {
    computeCard(cardId, facts = { card: {}, prints: [] }, formatFactsForFormat) {
      return computeCardValidated(game, cardId, validated, facts, formatFactsForFormat, options);
    },
    computeCardWithPrintRules(cardId, facts) {
      if (game !== 'magic') {
        throw new Error('Print rules are only available for Magic');
      }
      return computeCardWithValidatedPrintRules(game, cardId, validated, facts, validatedPrintRules, options);
    },
  };
}

/** Evaluates one card after validating the supplied configuration. */
export function computeCard(
  game: Game,
  cardId: string,
  config: Config,
  availableFormats: string[],
  facts: Facts = { card: {}, prints: [] },
  formatFactsForFormat?: (format: string) => Facts,
  options: LegalityCalculatorOptions = {},
): Result {
  const validated = parseConfig(config, game, availableFormats);
  return computeCardValidated(game, cardId, validated, facts, formatFactsForFormat, options);
}

/** Calculates a card and records the rule source selected for its overall or format statuses. */
export function computeCardWithRuleTrace(
  game: Game,
  cardId: string,
  config: Config,
  availableFormats: string[],
  facts: Facts = { card: {}, prints: [] },
  formatFactsForFormat?: (format: string) => Facts,
  options: LegalityCalculatorOptions = {},
): Result & { ruleMatchTrace: RuleMatchTrace } {
  const validated = parseConfig(config, game, availableFormats);
  const ruleMatchTrace: RuleMatchTrace = { overall: null, formats: {} };
  const result = computeCardValidated(game, cardId, validated, facts, formatFactsForFormat, options, ruleMatchTrace);
  return { ...result, ruleMatchTrace };
}

/** Evaluates card-wide rules with original facts and format rules with eligibility facts. */
function computeCardValidated(
  game: Game,
  cardId: string,
  validated: Config,
  facts: Facts,
  formatFactsForFormat?: (format: string) => Facts,
  options: LegalityCalculatorOptions = {},
  ruleMatchTrace?: RuleMatchTrace,
): Result {
  const cardFacts = { ...facts, card: { ...facts.card, id: cardId } };
  const legalities: Record<string, string> = {};
  const fallbackFormats: string[] = [];
  const overallRule = validated.overallRules.find(rule =>
    (facts.cardVariants ?? [cardFacts]).some(variant =>
      (rule.cardIds.length === 0 || rule.cardIds.includes(String(variant.card.id)))
      && (!rule.payload.condition || evaluateCondition(rule.payload.condition, variant))));

  if (ruleMatchTrace != null) {
    ruleMatchTrace.overall = overallRule == null ? null : { source: 'overall', slug: overallRule.slug };
  }

  if (overallRule) {
    return { legalities: overallRule.status, fallbackFormats };
  }

  const formatStatuses: Record<string, string> = {};
  const calculating = new Set<string>();
  const calculateFormat = (format: string): string => {
    if (formatStatuses[format] != null) {
      return formatStatuses[format]!;
    }
    if (calculating.has(format)) {
      throw new Error(`Cross-format conditions contain a cycle at ${format}`);
    }
    calculating.add(format);

    const formatInput = formatFactsForFormat?.(format) ?? facts;
    if (formatInput.cardVariants != null ? formatInput.cardVariants.length === 0 : formatInput.formatCardExists?.[format] === false) {
      const status = 'unavailable';
      if (ruleMatchTrace != null) {
        ruleMatchTrace.formats[format] = { source: 'default', slug: 'default' };
      }
      calculating.delete(format);
      legalities[format] = status;
      formatStatuses[format] = game === 'magic' ? legalityStatus(status) : status;
      return formatStatuses[format]!;
    }

    for (const rule of validated.rules) {
      if ('kind' in rule || (rule.formats.length > 0 && !rule.formats.includes(format)) || !rule.payload.condition) {
        continue;
      }
      for (const dependency of formatStatusReferences(rule.payload.condition)) {
        calculateFormat(dependency);
      }
    }

    const candidates = formatInput.cardVariants ?? [{ ...formatInput, card: { ...formatInput.card, id: cardId } }];
    const formatCardFacts = candidates.map(candidate => ({
      ...candidate,
      formatBanlist:  formatInput.formatBanlist,
      formatStatuses: { ...formatStatuses },
      pennyCardIds:   options.pennyCardIds ?? candidate.pennyCardIds,
      derivable:      game === 'hearthstone' && candidate.card.collectible !== true
        && options.derivation?.get(format)?.has(String(candidate.card.id)) === true,
    }));
    const announcedStatus = formatInput.formatBanlist?.[format]?.[cardId];
    let removal: AnnouncementRule | undefined;
    const match = validated.rules.find(rule => {
      if ('kind' in rule) {
        // Removing a card from the tavern leaves its in-match derivation possible.
        if (game === 'hearthstone' && format === 'battlegrounds' && announcedStatus === 'unavailable' && formatCardFacts.some(candidate => candidate.derivable)) {
          removal = rule;
          return false;
        }
        return announcedStatus != null;
      }

      return (removal == null || rule.status === 'derived')
        && (rule.formats.length === 0 || rule.formats.includes(format))
        && formatCardFacts.some(candidate =>
          (rule.cardIds.length === 0 || rule.cardIds.includes(String(candidate.card.id)))
          && (!rule.payload.condition || evaluateCondition(rule.payload.condition, candidate, undefined, format)));
    }) ?? removal;

    let status: string;
    if (!match) {
      status = 'unavailable';
      fallbackFormats.push(format);
      if (ruleMatchTrace != null) {
        ruleMatchTrace.formats[format] = { source: 'default', slug: 'default' };
      }
    } else if ('kind' in match) {
      status = formatInput.formatBanlist![format]![cardId]!;
      if (ruleMatchTrace != null) {
        ruleMatchTrace.formats[format] = { source: 'announcement', slug: match.slug };
      }
    } else {
      status = match.status;
      if (ruleMatchTrace != null) {
        ruleMatchTrace.formats[format] = { source: 'format', slug: match.slug };
      }
    }

    calculating.delete(format);
    legalities[format] = status;
    formatStatuses[format] = game === 'magic' ? legalityStatus(status) : status;
    return formatStatuses[format]!;
  };

  for (const format of validated.formats) {
    calculateFormat(format);
  }

  return { legalities, fallbackFormats };
}

/** Evaluates overall print rules first, then one ordered rule for each selected format. */
export function computePrintLegalities(
  game: Game,
  rules: PrintRule[],
  prints: Facts['prints'],
  formats: string[],
  availableFormats: string[] = formats,
): PrintLegalities[] {
  const validated = parsePrintRules(rules, game, availableFormats);
  return computePrintLegalitiesValidated(validated, prints, formats);
}

/** Evaluates print rules that were already validated for this run. */
function computePrintLegalitiesValidated(
  validated: PrintRule[],
  prints: Facts['prints'],
  formats: string[],
): PrintLegalities[] {
  const emptyFacts: Facts = { card: {}, prints: [] };

  return prints.map(print => {
    const overallMatch = validated.find(rule =>
      rule.mode === 'overall'
      && (!rule.payload.condition || evaluateCondition(rule.payload.condition, emptyFacts, print)));
    if (overallMatch) {
      return 'unavailable';
    }

    const legalities: Record<string, string> = {};
    for (const format of formats) {
      const match = validated.find(rule =>
        rule.mode === 'format'
        && rule.format === format
        && (!rule.payload.condition || evaluateCondition(rule.payload.condition, emptyFacts, print, format)));
      if (match) {
        legalities[format] = 'unavailable';
      } else {
        legalities[format] = 'legal';
      }
    }
    return legalities;
  });
}

/** Computes print restrictions first, then excludes restricted prints from card eligibility facts. */
export function computeCardWithPrintRules(
  game: Game,
  cardId: string,
  config: Config,
  availableFormats: string[],
  facts: Facts,
  printRules: PrintRule[],
  options: LegalityCalculatorOptions = {},
): Result & { printLegalities: PrintLegalities[] } {
  const validatedConfig = parseConfig(config, game, availableFormats);
  const validatedPrintRules = parsePrintRules(printRules, game, availableFormats);
  return computeCardWithValidatedPrintRules(game, cardId, validatedConfig, facts, validatedPrintRules, options);
}

/** Calculates Magic card and print statuses while recording the selected card-rule source. */
export function computeCardWithPrintRulesAndRuleTrace(
  game: Game,
  cardId: string,
  config: Config,
  availableFormats: string[],
  facts: Facts,
  printRules: PrintRule[],
  options: LegalityCalculatorOptions = {},
): Result & { printLegalities: PrintLegalities[], ruleMatchTrace: RuleMatchTrace } {
  const validatedConfig = parseConfig(config, game, availableFormats);
  const validatedPrintRules = parsePrintRules(printRules, game, availableFormats);
  const ruleMatchTrace: RuleMatchTrace = { overall: null, formats: {} };
  const result = computeCardWithValidatedPrintRules(game, cardId, validatedConfig, facts, validatedPrintRules, options, ruleMatchTrace);
  return { ...result, ruleMatchTrace };
}

/** Computes print restrictions before evaluating card rules against eligible prints. */
function computeCardWithValidatedPrintRules(
  game: Game,
  cardId: string,
  validatedConfig: Config,
  facts: Facts,
  validatedPrintRules: PrintRule[],
  options: LegalityCalculatorOptions = {},
  ruleMatchTrace?: RuleMatchTrace,
): Result & { printLegalities: PrintLegalities[] } {
  const printLegalities = computePrintLegalitiesValidated(validatedPrintRules, facts.prints, validatedConfig.formats);
  const formatFacts = (format: string): Facts => ({
    ...facts,
    prints: facts.prints.filter((_, index) => {
      const legality = printLegalities[index]!;
      return typeof legality === 'string'
        ? legality !== 'unavailable'
        : legality[format] !== 'unavailable';
    }),
  });

  return {
    ...computeCardValidated(game, cardId, validatedConfig, facts, formatFacts, options, ruleMatchTrace),
    printLegalities,
  };
}
