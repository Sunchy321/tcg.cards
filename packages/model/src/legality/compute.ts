import type { Config, Game } from './config';
import { parseConfig } from './config';

/** The result for one card, including formats that reached the fixed fallback. */
export type Result = {
  overallStatus:   string | null;
  legalities:      Record<string, string>;
  fallbackFormats: string[];
};

/** Evaluates the first matching rule in each selected format. */
export function computeCard(game: Game, cardId: string, config: Config, availableFormats: string[]): Result {
  const validated = parseConfig(config, game, availableFormats);
  const legalities: Record<string, string> = {};
  const fallbackFormats: string[] = [];
  const overallRule = validated.overallRules.find(rule =>
    rule.cardIds.length === 0 || rule.cardIds.includes(cardId));

  if (overallRule) {
    for (const format of validated.formats) {
      legalities[format] = overallRule.status;
    }
    return { overallStatus: overallRule.status, legalities, fallbackFormats };
  }

  for (const format of validated.formats) {
    const match = validated.rules.find(rule =>
      (rule.formats.length === 0 || rule.formats.includes(format))
      && (rule.cardIds.length === 0 || rule.cardIds.includes(cardId)));
    if (match) {
      legalities[format] = match.status;
    } else {
      legalities[format] = 'unavailable';
      fallbackFormats.push(format);
    }
  }

  return { overallStatus: null, legalities, fallbackFormats };
}
