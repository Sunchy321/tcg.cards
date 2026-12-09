import type { GameChangeType } from '@tcg-cards/model/hearthstone/schema/announcement';

/** Selects the kind of announcement events shown in a card's history. */
export type CardHistoryFilter = 'all' | 'availability' | 'card';

/** Identifies the announcement and heading associated with a card history event. */
interface CardHistoryEvent {
  announcementId: string;
  date:           string | null;
  name:           string | null;
  type:           GameChangeType;
}

/** Holds all events from one announcement in their original display order. */
interface CardHistoryGroup<T> {
  id:     string;
  date:   string | null;
  name:   string | null;
  events: T[];
}

/** Checks whether an event describes the selected kind of change. */
function matchesFilter(type: GameChangeType, filter: CardHistoryFilter) {
  switch (filter) {
  case 'availability': return type === 'card_change' || type === 'set_change';
  case 'card': return type === 'card_update';
  case 'all': return true;
  }
}

/** Lists announcements oldest first and preserves the event order within each announcement. */
export function groupCardHistory<T extends CardHistoryEvent>(
  events: T[],
  filter: CardHistoryFilter = 'all',
): CardHistoryGroup<T>[] {
  const groups = new Map<string, CardHistoryGroup<T>>();
  for (const event of events) {
    if (!matchesFilter(event.type, filter)) {
      continue;
    }

    const { announcementId, date, name } = event;
    const group = groups.get(announcementId);
    if (group) {
      group.events.push(event);
    } else {
      groups.set(announcementId, { id: announcementId, date, name, events: [event] });
    }
  }

  return [...groups.values()].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
}
