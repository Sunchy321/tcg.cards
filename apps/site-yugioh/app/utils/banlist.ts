import { restrictionLabels, type RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';

// A prior state describes legality, while a change to legal announces a release.
const previousLabels = { ...restrictionLabels, legal: '无限制' };

/** Displays the old or new value in a restriction or points history. */
export function valueLabel(status: RestrictionChange['status'], score?: number, previous = false) {
  if (status === 'score') {
    return score + ' 分';
  }
  return previous ? previousLabels[status] : restrictionLabels[status];
}

/** Applies published changes in replay order through the requested day, inclusive. */
export function banlistAt<T extends RestrictionChange>(changes: readonly T[], date: string) {
  const active = new Map<string, T>();
  for (const change of changes) {
    if (change.effectiveDate > date) {
      break;
    }

    if (change.status === 'legal' || change.score === 0) {
      active.delete(change.cardId);
    } else {
      active.set(change.cardId, change);
    }
  }

  return [...active.values()];
}

/** Tracks the end-of-day totals without retaining a full card list per date. */
export function timeline<T extends RestrictionChange>(changes: readonly T[]) {
  const counts = { banned: 0, limited: 0, semi_limited: 0, score: 0 };
  const days = Map.groupBy(changes, change => change.effectiveDate);

  return Array.from(days, ([date, entries]) => {
    for (const { previous, status, score, previousScore } of entries) {
      if (status === 'score') {
        counts.score += Number(Boolean(score)) - Number(Boolean(previousScore));
        continue;
      }
      if (previous !== 'legal') {
        counts[previous]--;
      }
      if (status !== 'legal') {
        counts[status]++;
      }
    }

    return { date, changes: entries, counts: { ...counts } };
  });
}
