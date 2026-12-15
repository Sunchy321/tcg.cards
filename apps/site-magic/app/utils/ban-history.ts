import type { Legality } from '@tcg-cards/model/magic/schema/announcement';

export const historyStatuses: Legality[] = [
  'banned', 'banned-in-bo1', 'banned-as-commander', 'banned-as-companion',
  'restricted', 'suspended', 'score', 'game-changer',
];

// The list also shows Game Changers and changes that remove restrictions from a card.
export const banlistStatusOrder: Legality[] = [...historyStatuses, 'legal', 'unavailable'];

/** Format events already expanded and ordered by effective date. */
interface Event {
  date:   string;
  type:   string;
  cardId: string | null;
  status: string | null;
  score?: number | null;
}

/** Replay the card changes once, keeping a snapshot per effective date. */
export function banHistory(events: Event[], cutoff: string) {
  const cards = new Map<string, Event>();
  const counts: Record<string, number> = {};
  const days = Map.groupBy(events.filter(event => event.type === 'card_change' && event.date <= cutoff), event => event.date);

  return Array.from(days, ([date, changes], index) => {
    let tightened = 0;
    let eased = 0;
    for (const change of changes) {
      const { cardId, status } = change;
      if (!cardId) {
        continue;
      }

      const prior = cards.get(cardId);
      if (prior?.status) {
        counts[prior.status] = counts[prior.status]! - 1;
        cards.delete(cardId);
      }

      if (status && historyStatuses.includes(status as Legality)) {
        counts[status] = (counts[status] ?? 0) + 1;
        cards.set(cardId, change);
      }

      if (index > 0) {
        const next = cards.get(cardId);
        tightened += Number(stricter(next, prior));
        eased += Number(stricter(prior, next));
      }
    }

    return { date, counts: { ...counts }, tightened, eased };
  });
}

/** A new incomparable restriction both replaces the old rule and introduces its own. */
function stricter(next?: Event, prior?: Event) {
  if (!next || !prior) {
    return Boolean(next);
  }
  if (next.status === prior.status) {
    return next.status === 'score' && (next.score ?? 0) > (prior.score ?? 0);
  }

  return prior.status !== 'banned';
}
