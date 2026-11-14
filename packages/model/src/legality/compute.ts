import type { Config, Game, PrintRule } from './config';
import { parseConfig, parsePrintRules } from './config';
import { evaluateCondition, type Facts } from './condition';

/** The result for one card, including formats that reached the fixed fallback. */
export type Result = {
  legalities:      string | Record<string, string>;
  fallbackFormats: string[];
};

/** A print's overall state or selected-format states. */
export type PrintLegalities = string | Record<string, string>;

/** Evaluates card-wide rules with original facts and format rules with eligibility facts. */
export function computeCard(
  game: Game,
  cardId: string,
  config: Config,
  availableFormats: string[],
  facts: Facts = { card: {}, prints: [] },
  formatFactsForFormat?: (format: string) => Facts,
): Result {
  const validated = parseConfig(config, game, availableFormats);
  const cardFacts = { ...facts, card: { ...facts.card, id: cardId } };
  const legalities: Record<string, string> = {};
  const fallbackFormats: string[] = [];
  const overallRule = validated.overallRules.find(rule =>
    (rule.cardIds.length === 0 || rule.cardIds.includes(cardId))
    && (!rule.payload.condition || evaluateCondition(rule.payload.condition, cardFacts)));

  if (overallRule) {
    return { legalities: overallRule.status, fallbackFormats };
  }

  for (const format of validated.formats) {
    const formatInput = formatFactsForFormat?.(format) ?? facts;
    const formatCardFacts = { ...formatInput, card: { ...formatInput.card, id: cardId } };
    const match = validated.rules.find(rule => {
      if ('kind' in rule) {
        return facts.formatBanlist?.[format]?.[cardId] != null;
      }

      return (rule.formats.length === 0 || rule.formats.includes(format))
        && (rule.cardIds.length === 0 || rule.cardIds.includes(cardId))
        && (!rule.payload.condition || evaluateCondition(rule.payload.condition, formatCardFacts, undefined, format));
    });
    if (match) {
      legalities[format] = 'kind' in match ? facts.formatBanlist![format]![cardId]! : match.status;
    } else {
      legalities[format] = 'legal';
      fallbackFormats.push(format);
    }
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
): Result & { printLegalities: PrintLegalities[] } {
  const validatedConfig = parseConfig(config, game, availableFormats);
  const printLegalities = computePrintLegalities(game, printRules, facts.prints, validatedConfig.formats, availableFormats);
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
    ...computeCard(game, cardId, validatedConfig, availableFormats, facts, formatFacts),
    printLegalities,
  };
}
