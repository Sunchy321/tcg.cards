import { z } from 'zod';

import { legality as hearthstoneLegality } from '../hearthstone/schema/announcement';
import { legality as magicLegality } from '../magic/schema/announcement';
import { condition, validateCondition } from './condition';

/** Games supported by the first legality editor. */
export const game = z.enum(['magic', 'hearthstone']);

/** Shared legality states, available to every game. */
export const baseStatus = z.enum(['legal', 'banned', 'unavailable']);

/** A rule's optional condition stored in its JSONB payload. */
export const payload = z.looseObject({ condition: condition.optional() }).default({});

/** Game-specific states augment the shared states. */
export const statuses = {
  magic:       magicLegality.options,
  hearthstone: hearthstoneLegality.options,
} as const;

/** One rule assigns an overall card state before format rules run. */
export const overallRule = z.strictObject({
  id:      z.uuid(),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
});

/** One rule matches a card and a format before assigning a format result. */
export const rule = z.strictObject({
  id:      z.uuid(),
  formats: z.array(z.string().min(1)),
  cardIds: z.array(z.string().min(1)),
  status:  z.string().min(1),
  payload,
});

/** One game's selected formats and ordered rules. */
export const config = z.strictObject({
  formats:      z.array(z.string().min(1)),
  overallRules: z.array(overallRule),
  rules:        z.array(rule),
});

export type Game = z.infer<typeof game>;
export type OverallRule = z.infer<typeof overallRule>;
export type Rule = z.infer<typeof rule>;
export type Config = z.infer<typeof config>;

/** Validates a complete configuration against available formats and game statuses. */
export function parseConfig(value: unknown, selectedGame: Game, availableFormats: string[]): Config {
  const parsed = config.parse(value);
  const allowedFormats = new Set(availableFormats);
  const allowedStatuses: ReadonlySet<string> = new Set(statuses[selectedGame]);

  if (new Set(parsed.formats).size !== parsed.formats.length || parsed.formats.some(format => !allowedFormats.has(format))) {
    throw new Error('Selected formats contain an unknown or duplicate format');
  }

  const ruleIds = new Set<string>();
  for (const item of [...parsed.overallRules, ...parsed.rules]) {
    if (ruleIds.has(item.id)) {
      throw new Error('Rule IDs must be unique');
    }
    ruleIds.add(item.id);
    if (!allowedStatuses.has(item.status)) {
      throw new Error(`Status is not available for ${selectedGame}: ${item.status}`);
    }
    if (new Set(item.cardIds).size !== item.cardIds.length) {
      throw new Error('Rule card IDs must be unique');
    }
    if (item.payload.condition) {
      validateCondition(item.payload.condition, selectedGame, 'card', 'formats' in item);
    }
  }

  for (const item of parsed.rules) {
    if (new Set(item.formats).size !== item.formats.length || item.formats.some(format => !allowedFormats.has(format))) {
      throw new Error('Rule formats contain an unknown or duplicate format');
    }
  }

  return parsed;
}
