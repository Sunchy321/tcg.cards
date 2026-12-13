import type { Announcement, RestrictionChange } from '@tcg-cards/model/yugioh/schema/announcement';

/** Actionable feedback that can be shown to announcement editors. */
export class AnnouncementError extends Error {}

/** Replays dated OCG changes independently of the order in which notices were entered. */
export function applyAnnouncements(rows: (Announcement & { id: string })[], cards: Set<string>) {
  const results = new Map<string, RestrictionChange[]>();
  const state = new Map<string, RestrictionChange['status']>();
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
    const ids = item ? [item.cardId] : [...state.keys()].filter(id => !listed.has(id));
    for (const cardId of ids) {
      const previous = state.get(cardId) ?? 'legal';
      const status = item?.status ?? 'legal';
      if (status === previous) {
        continue;
      }
      results.get(row.id)!.push({ cardId, effectiveDate: date, previous, status });
      if (status === 'legal') {
        state.delete(cardId);
      } else {
        state.set(cardId, status);
      }
    }
  }
  return results;
}
