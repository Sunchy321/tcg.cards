import type { Config, Game } from './config';
import { parseConfig } from './config';
import { evaluateCondition, type Facts } from './condition';

/** The result for one card, including formats that reached the fixed fallback. */
export type Result = {
  overallStatus:   string | null;
  legalities:      Record<string, string>;
  fallbackFormats: string[];
};

/** Evaluates the first matching rule in each selected format. */
export function computeCard(game: Game, cardId: string, config: Config, availableFormats: string[], facts: Facts = { card: {}, prints: [] }): Result {
  const validated = parseConfig(config, game, availableFormats);
  const cardFacts = { ...facts, card: { ...facts.card, id: cardId } };
  const legalities: Record<string, string> = {};
  const fallbackFormats: string[] = [];
  const overallRule = validated.overallRules.find(rule =>
    (rule.cardIds.length === 0 || rule.cardIds.includes(cardId))
    && (!rule.payload.condition || evaluateCondition(rule.payload.condition, cardFacts)));

  if (overallRule) {
    for (const format of validated.formats) {
      legalities[format] = overallRule.status;
    }
    return { overallStatus: overallRule.status, legalities, fallbackFormats };
  }

  for (const format of validated.formats) {
    const match = validated.rules.find(rule => {
      if ('kind' in rule) {
        return facts.formatBanlist?.[format]?.[cardId] != null;
      }

      return (rule.formats.length === 0 || rule.formats.includes(format))
        && (rule.cardIds.length === 0 || rule.cardIds.includes(cardId))
        && (!rule.payload.condition || evaluateCondition(rule.payload.condition, cardFacts, undefined, format));
    });
    if (match) {
      legalities[format] = 'kind' in match ? facts.formatBanlist![format]![cardId]! : match.status;
    } else {
      legalities[format] = 'legal';
      fallbackFormats.push(format);
    }
  }

  return { overallStatus: null, legalities, fallbackFormats };
}
