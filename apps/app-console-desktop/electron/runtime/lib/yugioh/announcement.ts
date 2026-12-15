import { affectedFormats } from '@tcg-cards/model/yugioh/schema/announcement';
import type { Announcement, RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';
import type { FormatBanlistEntry } from '@tcg-cards/model/yugioh/schema/format';

/** Actionable feedback that can be shown to announcement editors. */
export class AnnouncementError extends Error {}

/** Projections and current per-format banlists produced by one replay. */
export type AnnouncementReplay = {
  changes:  Map<string, RestrictionChange[]>;
  banlists: Map<string, FormatBanlistEntry[]>;
};

/** Replays dated changes independently of the order in which notices were entered. */
export function replayAnnouncements(
  rows: (Announcement & { id: string })[],
  cards: Set<string>,
  today?: string,
): AnnouncementReplay {
  const results = new Map<string, RestrictionChange[]>();
  const states = new Map<string, Map<string, RestrictionChange>>();
  const currentStates = new Map<string, Map<string, RestrictionChange>>();
  for (const row of rows) {
    for (const formatId of affectedFormats(row.format)) {
      if (!currentStates.has(formatId)) {
        currentStates.set(formatId, new Map());
      }
    }
  }
  const events = rows.flatMap(row => {
    results.set(row.id, []);
    const seen = new Set<string>();
    const listed = new Set(row.items.map(item => item.cardId));
    const entries = row.items.map((item, index) => {
      const date = item.effectiveDate ?? row.effectiveDate;
      const key = date + ':' + item.cardId;
      const location = row.name + ' 第 ' + (index + 1) + ' 条';
      if (!cards.has(item.cardId)) {
        throw new AnnouncementError(location + '：找不到卡牌 ' + item.cardId);
      }
      if (seen.has(key)) {
        throw new AnnouncementError(location + '：同一卡牌在同一天重复出现');
      }
      seen.add(key);
      return { row, date, item, listed };
    });

    // An explicit override wins over the implicit release on the default date.
    return [
      ...(row.mode === 'full' ? [{ row, date: row.effectiveDate, item: null, listed }] : []),
      ...entries,
    ];
  });
  events.sort((a, b) => a.date.localeCompare(b.date) || a.row.date.localeCompare(b.row.date));

  for (const { row, date, item, listed } of events) {
    const isCurrent = today == null || date <= today;
    for (const formatId of affectedFormats(row.format)) {
      const state = states.get(formatId) ?? new Map<string, RestrictionChange>();
      states.set(formatId, state);
      const current = currentStates.get(formatId) ?? new Map<string, RestrictionChange>();
      currentStates.set(formatId, current);
      const ids = item ? [item.cardId] : [...state.keys()].filter(id => !listed.has(id));
      for (const cardId of ids) {
        const before = state.get(cardId);
        const change: RestrictionChange = {
          formatId,
          cardId,
          effectiveDate: date,
          previous:      before?.status ?? 'legal',
          status:        item?.score === 0 ? 'legal' : item?.status ?? 'legal',
        };
        if (before?.status === 'score') {
          change.previousScore = before.score;
        }
        if (change.status === 'score') {
          change.score = item?.score ?? undefined;
        } else if (formatId === 'tcg-traditional' && change.status === 'banned') {
          // Compare after mapping so a ban replacing a limit produces no Traditional event.
          change.status = 'limited';
        }

        if (change.status === change.previous && change.score === change.previousScore) {
          continue;
        }
        results.get(row.id)!.push(change);
        if (change.status === 'legal') {
          state.delete(cardId);
          if (isCurrent) {
            current.delete(cardId);
          }
        } else {
          state.set(cardId, change);
          if (isCurrent) {
            current.set(cardId, change);
          }
        }
      }
    }
  }

  const banlists = new Map<string, FormatBanlistEntry[]>();
  for (const [formatId, state] of currentStates) {
    banlists.set(formatId, [...state.values()]
      .flatMap(change => change.status === 'legal'
        ? []
        : [{
          cardId: change.cardId,
          status: change.status,
          ...(change.status === 'score' && change.score != null ? { score: change.score } : {}),
          date:   change.effectiveDate,
        }])
      .sort((a, b) => a.cardId.localeCompare(b.cardId, 'en', { numeric: true })));
  }
  return { changes: results, banlists };
}

/** Replays dated changes and returns only per-notice change projections. */
export function applyAnnouncements(rows: (Announcement & { id: string })[], cards: Set<string>) {
  return replayAnnouncements(rows, cards).changes;
}
