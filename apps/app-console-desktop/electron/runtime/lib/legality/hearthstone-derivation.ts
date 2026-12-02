import type { Facts } from '@tcg-cards/model/legality/condition';
import type { Config } from '@tcg-cards/model/legality/config';
import type { DerivationRelation, MissingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';
import { formatStatusReferences } from '@tcg-cards/shared/legality/condition';
import { createLegalityCalculator } from '@tcg-cards/shared/legality/compute';

/** Current and terminal rule facts for a card appearing in the latest patch. */
export type DerivationCard = {
  facts:    Facts;
  byFormat: Record<string, Facts>;
};

/** Identifies cards that may occur independently of an incoming relation. */
const startingStatuses = new Set(['legal', 'minor', 'derived']);

/** Identifies restrictions that retain their displayed status along a valid path. */
const restrictedStatuses = new Set(['banned_in_deck', 'banned_in_card_pool']);

/** Identifies states that stop derivation at either end of a relation. */
const blockedStatuses = new Set(['banned', 'cosmetic']);

/** Resolves cross-format dependencies before a format uses their computed statuses. */
function formatsInDependencyOrder(config: Config): string[] {
  const ordered = new Set<string>();

  /** Adds one selected format after its validated dependencies. */
  function visit(format: string) {
    if (ordered.has(format)) {
      return;
    }
    for (const rule of config.rules) {
      if (!('kind' in rule) && rule.payload.condition && (rule.formats.length === 0 || rule.formats.includes(format))) {
        formatStatusReferences(rule.payload.condition).forEach(visit);
      }
    }
    ordered.add(format);
  }

  config.formats.forEach(visit);
  return [...ordered];
}

/** Finds cards produced by a valid path at each format's selected patch. */
export function calculateHearthstoneDerivation(
  config: Config,
  availableFormats: string[],
  relations: DerivationRelation[],
  cards: ReadonlyMap<string, DerivationCard>,
): { byFormat: ReadonlyMap<string, ReadonlySet<string>>, missingRelations: MissingDerivationRelation[] } {
  const missingRelations: MissingDerivationRelation[] = [];
  const valid = relations.filter(relation => {
    const missingSource = !cards.has(relation.sourceCardId);
    const missingTarget = !cards.has(relation.targetCardId);
    if (missingSource || missingTarget) {
      missingRelations.push({ ...relation, missingSource, missingTarget });
      return false;
    }
    return true;
  });
  const byFormat = new Map<string, Set<string>>();
  if (valid.length === 0) {
    return { byFormat, missingRelations };
  }
  const calculator = createLegalityCalculator('hearthstone', config, availableFormats, [], { derivation: byFormat });

  for (const format of formatsInDependencyOrder(config)) {
    const outgoing = new Map<string, Set<string>>();
    const baseline = new Map<string, string>();
    const reachable = new Set<string>();
    const queue = new Set<string>();

    /** Reads the format's real status using the same rules used for display. */
    function statusOf(cardId: string): string {
      const { facts, byFormat: cardByFormat } = cards.get(cardId)!;
      const { legalities } = calculator.computeCard(cardId, facts, id => cardByFormat[id] ?? facts);
      return typeof legalities === 'string' ? legalities : legalities[format] ?? 'unavailable';
    }

    /** Checks for an entity at this format's historical cutoff when it has one. */
    function exists(cardId: string): boolean {
      return cards.get(cardId)!.byFormat[format]?.formatCardExists?.[format] !== false;
    }

    for (const { sourceCardId, targetCardId, formatId } of valid) {
      if ((formatId != null && formatId !== format) || !exists(sourceCardId) || !exists(targetCardId)) {
        continue;
      }
      const targets = outgoing.get(sourceCardId) ?? new Set<string>();
      targets.add(targetCardId);
      outgoing.set(sourceCardId, targets);
      for (const cardId of [sourceCardId, targetCardId]) {
        if (!baseline.has(cardId)) {
          baseline.set(cardId, statusOf(cardId));
        }
      }
    }

    byFormat.set(format, reachable);
    for (const cardId of outgoing.keys()) {
      if (startingStatuses.has(baseline.get(cardId)!)) {
        queue.add(cardId);
      }
    }

    // A Set iterator picks up newly added sources and visits each source once, including cycles.
    for (const source of queue) {
      for (const target of outgoing.get(source) ?? []) {
        const status = baseline.get(target)!;
        if (reachable.has(target) || blockedStatuses.has(status)) {
          continue;
        }
        if (restrictedStatuses.has(status)) {
          queue.add(target);
          continue;
        }
        reachable.add(target);
        if (startingStatuses.has(statusOf(target))) {
          queue.add(target);
        }
      }
    }
  }

  return { byFormat, missingRelations };
}
