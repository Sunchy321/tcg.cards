import { affectedFormats } from '@tcg-cards/model/yugioh/schema/announcement';
import type { Announcement, RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';

/** Actionable feedback that can be shown to announcement editors. */
export class AnnouncementError extends Error {}

/** Replays dated changes independently of the order in which notices were entered. */
export function applyAnnouncements(rows: (Announcement & { id: string })[], cards: Set<string>) {
  const results = new Map<string, RestrictionChange[]>();
  const states = new Map<string, Map<string, RestrictionChange>>();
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
    for (const formatId of affectedFormats(row.format)) {
      const state = states.get(formatId) ?? new Map<string, RestrictionChange>();
      states.set(formatId, state);
      const ids = item ? [item.cardId] : [...state.keys()].filter(id => !listed.has(id));
      for (const cardId of ids) {
        const before = state.get(cardId);
        const change: RestrictionChange = {
          formatId,
          cardId,
          effectiveDate: date,
          previous:      before?.status ?? 'legal',
          status:        item?.status ?? 'legal',
        };
        // A full list omission releases the previous restriction in its original unit.
        if (!item && before?.status === 'score') {
          change.status = 'score';
        }
        if (before?.status === 'score' || (!before && change.status === 'score')) {
          change.previous = 'score';
          change.previousScore = before?.score ?? 0;
        }
        if (change.status === 'score') {
          change.score = item?.score ?? 0;
        } else if (formatId === 'tcg-traditional' && change.status === 'banned') {
          // Compare after mapping so a ban replacing a limit produces no Traditional event.
          change.status = 'limited';
        }

        if (change.status === change.previous && change.score === change.previousScore) {
          continue;
        }
        results.get(row.id)!.push(change);
        if (change.status === 'legal' || change.score === 0) {
          state.delete(cardId);
        } else {
          state.set(cardId, change);
        }
      }
    }
  }
  return results;
}
