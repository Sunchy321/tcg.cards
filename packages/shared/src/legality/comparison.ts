import { comparisonExceptionList, type ComparisonCard, type ComparisonException, type ComparisonFormat, type ComparisonReport, type ParsedComparisonException } from '@tcg-cards/model/legality/comparison';
import { legalityStatus } from '@tcg-cards/model/magic/schema/legality';
import { evaluateCondition, validateCondition } from './condition';
import { assertUniqueRuleSlugs } from './slug';

/** Parses and validates exceptions against Magic facts and statuses. */
export function parseComparisonExceptions(value: unknown): ParsedComparisonException[] {
  const parsed = comparisonExceptionList.parse(value);
  const ids = new Set<string>();
  assertUniqueRuleSlugs(parsed.map(item => item.slug));

  for (const item of parsed) {
    if (ids.has(item.id)) {
      throw new Error('Comparison exception IDs must be unique');
    }
    ids.add(item.id);
    if (item.payload.condition) {
      validateCondition(item.payload.condition, 'magic', 'card', true, false);
    }
    if (new Set(item.formats).size !== item.formats.length) {
      throw new Error('Comparison exception formats must be unique');
    }
  }

  return parsed;
}

/** Creates an empty comparison report for one batch or complete run. */
export function emptyComparisonReport(): ComparisonReport {
  return { covered: 0, missing: 0, same: 0, explained: [], unresolved: [] };
}

/** Compares each selected format without changing the computed card state. */
export function compareCardLegalities(
  card: ComparisonCard,
  formats: ComparisonFormat[],
  exceptions: ComparisonException[],
): ComparisonReport {
  const report = emptyComparisonReport();
  const facts = { ...card.facts, card: { ...card.facts.card, id: card.cardId } };

  for (const format of formats) {
    const computedValue = typeof card.computed === 'string' ? card.computed : card.computed[format.formatId];
    const sourceStatus = card.scryfall?.[format.formatId];

    if (computedValue == null || sourceStatus == null) {
      report.missing += 1;
      continue;
    }

    report.covered += 1;
    const computedStatus = legalityStatus(computedValue);
    // Scryfall uses restricted for commander-only bans in these formats.
    const hasCommanderRestrictions = format.formatId === 'duelcommander' || format.formatId === 'tiny-leader-reborn';
    const comparableStatus = hasCommanderRestrictions && sourceStatus === 'restricted'
      ? 'banned_as_commander'
      : sourceStatus;
    if (computedStatus === comparableStatus) {
      report.same += 1;
      continue;
    }

    const difference = {
      cardId:         card.cardId,
      cardName:       card.cardName,
      formatId:       format.formatId,
      formatName:     format.formatName,
      computedStatus,
      scryfallStatus: sourceStatus,
    };
    const matched = exceptions.some(item => item.computedStatus === computedStatus
      && item.scryfallStatus === sourceStatus
      && ((item.formats ?? []).length === 0 || item.formats!.includes(format.formatId))
      && (!item.payload?.condition || evaluateCondition(item.payload.condition, facts, undefined, format.formatId)));

    if (matched) {
      report.explained.push(difference);
    } else {
      report.unresolved.push(difference);
    }
  }

  return report;
}
