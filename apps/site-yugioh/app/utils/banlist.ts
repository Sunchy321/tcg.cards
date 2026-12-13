import { restrictionLabels, type RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';

// Shared status icons use the same identifiers as the other games.
export const restrictionIcons = {
  banned: 'banned',
  limited: 'restricted',
  semi_limited: 'semi-restricted',
  legal: 'legal',
  score: 'score',
};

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

const statusOrder = { banned: 0, limited: 1, semi_limited: 2, score: 3, legal: 4 };

/** Fields common to fixed lists and snapshots reconstructed from announcements. */
type SortableEntry = Pick<RestrictionChange, 'status' | 'score' | 'effectiveDate' | 'cardId'>;

/** Orders the displayed snapshot without changing the replay order of the source. */
export function sortBanlist<T extends readonly SortableEntry[]>(entries: T, order: 'name' | 'date'): T[number][] {
  return entries.toSorted((a, b) => {
    if (order === 'date') {
      return a.effectiveDate.localeCompare(b.effectiveDate);
    }

    return statusOrder[a.status] - statusOrder[b.status]
      || (b.score ?? 0) - (a.score ?? 0)
      || Number(a.cardId) - Number(b.cardId);
  });
}

/** Tracks the end-of-day totals without retaining a full card list per date. */
export function timeline<T extends RestrictionChange>(changes: readonly T[]) {
  const counts = { banned: 0, limited: 0, semi_limited: 0, score: 0 };
  const days = Map.groupBy(changes, change => change.effectiveDate);

  return Array.from(days, ([date, entries], index) => {
    let tightened = 0;
    let eased = 0;
    for (const { previous, status, score, previousScore } of entries) {
      // The first published list is the baseline, not a batch of new restrictions.
      if (index > 0) {
        const before = severity(previous, previousScore);
        const after = severity(status, score);
        tightened += Number(after > before);
        eased += Number(after < before);
      }

      if (previous !== 'legal' && (previous !== 'score' || previousScore)) {
        counts[previous]--;
      }
      if (status !== 'legal' && (status !== 'score' || score)) {
        counts[status]++;
      }
    }

    return { date, changes: entries, tightened, eased, counts: { ...counts } };
  });
}

/** Ranks copy limits and places positive points between unrestricted and banned. */
function severity(status: RestrictionChange['status'], score = 0) {
  if (status === 'score') {
    return score;
  }

  return { legal: 0, semi_limited: 1, limited: 2, banned: Infinity }[status];
}
