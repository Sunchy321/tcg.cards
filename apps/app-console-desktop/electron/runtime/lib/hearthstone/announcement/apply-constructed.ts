import { legality } from '@tcg-cards/model/hearthstone/schema/legality';
import type { PoolAnnouncementSources } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import type { Legality } from '@tcg-cards/model/hearthstone/schema/legality';

/** Constructed Hearthstone formats whose pools are rebuilt from announcements. */
export const constructedFormats = ['classic', 'standard', 'twist', 'wild'] as const;

const constructedFormatSet = new Set<string>(constructedFormats);
const formatKeywords: Readonly<Record<string, readonly string[]>> = {
  constructed: ['standard', 'wild'],
  standard:    ['standard'],
  wild:        ['wild'],
  twist:       ['twist'],
  classic:     ['classic'],
};

/** One authored announcement item used to rebuild constructed pool facts. */
export type ConstructedReplayItem = {
  order:         number;
  type:          string;
  effectiveDate: string | null;
  format:        string | null;
  status:        string | null;
  score:         number | null;
  group:         string | null;
  cardId:        string | null;
  setId:         string | null;
};

/** One announcement and its authored items in display order. */
export type ConstructedReplayAnnouncement = {
  id:            string;
  date:          string;
  effectiveDate: string | null;
  items:         ConstructedReplayItem[];
};

/** Complete source data and cutoff used to rebuild constructed format facts. */
export type ConstructedReplayInput = {
  equivalentCardIds?: ReadonlyMap<string, readonly string[]>;
  formatIds:          string[];
  announcements:      ConstructedReplayAnnouncement[];
  today:              string;
  formatCutoffs?:     Record<string, string>;
};

/** One replayed per-card status preserved for the shared legality rules. */
export type ConstructedBanlistEntry = {
  cardId: string;
  status: Legality;
  score:  number | null;
  date:   string;
  group:  string | null;
};

/** Final constructed pool and per-card statuses for one format. */
export type ConstructedFormatState = {
  formatId: string;
  sets:     string[];
  banlist:  ConstructedBanlistEntry[];
};

/** Rebuilt constructed facts and authored-data warnings. */
export type ConstructedReplayResult = {
  formats:             ConstructedFormatState[];
  warnings:            string[];
  cardSourcesByFormat: Record<string, PoolAnnouncementSources>;
};

/** One dated announcement change expanded to a constructed format. */
type ReplayEvent = {
  announcement:  ConstructedReplayAnnouncement;
  item:          ConstructedReplayItem;
  formatId:      string;
  effectiveDate: string;
  targetOrder:   number;
};

/** Mutable pool state accumulated while replaying one constructed format. */
type FormatState = {
  sets:        Set<string>;
  banlist:     Map<string, ConstructedBanlistEntry>;
  cardSources: PoolAnnouncementSources;
};

/** Maps a stored format selector to its constructed targets. */
function resolveConstructedTargets(format: string | null, availableFormats: ReadonlySet<string>): string[] {
  const targets = format == null
    ? constructedFormats
    : formatKeywords[format] ?? [format];

  return targets.filter(target => availableFormats.has(target) && constructedFormatSet.has(target));
}

/** Rebuilds constructed series pools and card overrides from the announcement history. */
export function replayConstructedAnnouncements(input: ConstructedReplayInput): ConstructedReplayResult {
  const availableFormats = new Set(input.formatIds.filter(formatId => constructedFormatSet.has(formatId)));
  const formats = [...availableFormats].sort();
  const states = new Map<string, FormatState>(formats.map(formatId => [formatId, {
    sets:        new Set<string>(),
    banlist:     new Map<string, ConstructedBanlistEntry>(),
    cardSources: new Map(),
  }] as const));
  const warnings: string[] = [];
  const events: ReplayEvent[] = [];

  for (const announcement of input.announcements) {
    for (const item of announcement.items) {
      if (item.type !== 'set_change' && item.type !== 'card_change') {
        continue;
      }

      const targets = resolveConstructedTargets(item.format, availableFormats);
      const effectiveDate = item.effectiveDate ?? announcement.effectiveDate ?? announcement.date;
      for (const [targetOrder, formatId] of targets.entries()) {
        const cutoff = input.formatCutoffs?.[formatId] ?? input.today;
        if (effectiveDate <= cutoff) {
          events.push({ announcement, item, formatId, effectiveDate, targetOrder });
        }
      }
    }
  }

  events.sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate)
    || left.announcement.date.localeCompare(right.announcement.date)
    || left.announcement.id.localeCompare(right.announcement.id)
    || left.item.order - right.item.order
    || left.targetOrder - right.targetOrder);

  for (const event of events) {
    const { announcement, item, formatId, effectiveDate } = event;
    const state = states.get(formatId);
    if (state == null) {
      continue;
    }

    if (item.type === 'set_change') {
      if (item.setId == null) {
        warnings.push(`公告“${announcement.date}”的系列调整缺少系列，未应用。`);
        continue;
      }
      if (item.status === 'legal' || item.status === 'extend') {
        state.sets.add(item.setId);
      } else if (item.status === 'unavailable') {
        state.sets.delete(item.setId);
      } else {
        warnings.push(`公告“${announcement.date}”的系列调整缺少可用状态，未应用。`);
      }
      continue;
    }

    if (item.cardId == null || item.cardId.length === 0 || item.cardId.startsWith('#') || item.cardId.startsWith('@')) {
      warnings.push(`公告“${announcement.date}”的卡牌调整缺少有效卡牌，未应用。`);
      continue;
    }
    const status = legality.safeParse(item.status);
    if (!status.success) {
      warnings.push(`公告“${announcement.date}”中卡牌 ${item.cardId} 的状态无法用于可用性计算。`);
      continue;
    }

    for (const cardId of input.equivalentCardIds?.get(item.cardId) ?? [item.cardId]) {
      if (status.data === 'unavailable') {
        state.banlist.delete(cardId);
        state.cardSources.delete(cardId);
        continue;
      }
      state.cardSources.set(cardId, { id: announcement.id, effectiveDate });
      state.banlist.set(cardId, { cardId, status: status.data, score: item.score, date: effectiveDate, group: item.group });
    }
  }

  return {
    formats: formats.map(formatId => {
      const state = states.get(formatId)!;
      return {
        formatId,
        sets:    [...state.sets].sort(),
        banlist: [...state.banlist.values()].sort((left, right) => left.cardId.localeCompare(right.cardId)),
      };
    }),
    warnings,
    cardSourcesByFormat: Object.fromEntries([...states].map(([formatId, state]) => [formatId, state.cardSources])),
  };
}
