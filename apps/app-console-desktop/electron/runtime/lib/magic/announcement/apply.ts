import { facet } from '@tcg-cards/model/magic/schema/legality';
import { changeStatusByType } from '@tcg-cards/model/magic/schema/announcement';

import { banlistSourceOrder, banlistStatusOrder } from './data/banlist-order';
import { magicEternalFormats, magicFormatKeywordMap, magicRotatingFormats } from './data/format-keywords';
import { cloneSourceFormats, formatKeywordKey, isFormatKeyword, isSentinelCardId, resolveFormatTargets } from './projection';
import type { FormatTarget } from './projection';

/** Omit the facet when the status has no classification. */
function details(item: { facet?: string }) {
  return item.facet ? { facet: facet.parse(item.facet) } : {};
}

/** A format row the replay needs: identity plus its validity window. */
export interface ApplyFormatInput {
  formatId:  string;
  birthday:  string | null;
  deathdate: string | null;
}

/** A set row used to resolve card entry dates. */
export interface ApplySetInput {
  setId:       string;
  releaseDate: string | null;
}

/** The authored announcement-item fields the replay applies. `id` keys the returned projection. */
export interface ApplyItemInput {
  id:            string;
  type:          string;
  effectiveDate: string | null;
  format:        string | null;
  status:        string | null;
  facet?:        string;
  score:         number | null;
  group:         string | null;
  cardId:        string | null;
  setId:         string | null;
  ruleId:        string | null;
  relatedCards:  string[];
}

/** An announcement row with its authored items. */
export interface ApplyAnnouncementInput {
  date:          string;
  effectiveDate: string | null;
  items:         ApplyItemInput[];
}

/** Card metadata for sentinel eligibility, entry dates, and rotation of individual restrictions. */
export interface ApplyCardMeta {
  typeMain:                    string[];
  rarities:                    string[];
  sets:                        string[];
  releaseDate:                 string | null;
  maxCharacteristicManaValue?: number | null;
}

/** Everything the replay derives from: plain rows plus the resolved sentinel groups and the replay cutoff. */
export interface ApplyInput {
  formats:         ApplyFormatInput[];
  formatKeywords?: Record<string, string[]>;
  sets:            ApplySetInput[];
  announcements:   ApplyAnnouncementInput[];
  cardMeta:        Record<string, ApplyCardMeta>;
  groupCards:      Record<string, string[]>;
  /** set -> cardIds, for the set_change projection fan-out. */
  setCards:        Record<string, string[]>;
  today:           string;
}

/** One banlist entry of a format's derived state. */
export interface ApplyBanlistEntry {
  cardId: string;
  status: string;
  facet?: string;
  score:  number | null;
  date:   string;
  group:  string | null;
}

/** The derived state of one format after the replay. */
export interface ApplyFormatState {
  formatId: string;
  sets:     string[] | null;
  banlist:  ApplyBanlistEntry[];
}

/** One projected card with its applied status, date, and optional copy metadata. */
export interface ApplyProjectionCard {
  cardId:         string;
  formatId?:      string;
  status:         string | null;
  effectiveDate:  string | null;
  facet?:         string;
  score?:         number | null;
  sourceFormats?: string[];
}

/** A restriction removed by rotation in one specific format. */
export interface ApplyDerivedCard extends ApplyProjectionCard {
  formatId: string;
  group:    string | null;
}

/** The derived projection of one announcement item. */
export interface ApplyItemProjection {
  id:         string;
  projection: {
    formats:       string[];
    formatDates:   { formatId: string, effectiveDate: string }[];
    cards:         ApplyProjectionCard[];
    derivedCards?: ApplyDerivedCard[];
  };
}

/** The replay result: every format's new state, every item's projection, and aggregated data problems. */
export interface ApplyResult {
  formats:     ApplyFormatState[];
  projections: ApplyItemProjection[];
  warnings:    string[];
}

const setInheritance = new Map([
  ['standard-brawl', 'standard'],
  ['brawl', 'historic'],
  ['competitive-brawl', 'historic'],
  ['gladiator', 'historic'],
]);
const rotatingFormats = new Set<string>([...magicRotatingFormats, ...setInheritance.keys()]);
// The existing keyword groups still target these formats for card announcements.
// Tiny Leaders Reborn uses an open set pool independently of the default keyword targets.
const eternalFormats = new Set<string>([
  ...magicEternalFormats.filter(formatId => !rotatingFormats.has(formatId)),
  'tiny-leader-reborn',
]);

interface FormatState {
  sets:     string[] | null;
  banlist:  Map<string, ApplyBanlistEntry>;
  /** Armed sentinel group bans: every future set-in re-bans the group's newly entering cards. */
  watchers: Map<string, { facet?: string, status: string, score: number | null, itemId: string }>;
}

/** Replay position in the target format's effective timeline. */
interface ReplayPosition {
  date:     string;
  sequence: number;
}

/** Positions during which an authored group rule remains active in one format. */
interface GroupWindow {
  start: ReplayPosition;
  end:   ReplayPosition | null;
}

/** One item expanded to one target format and its effective timeline date. */
interface ReplayEvent {
  item:              ApplyItemInput;
  announcement:      ApplyAnnouncementInput;
  formatId:          string;
  originalDate:      string;
  effectiveDate:     string;
  announcementIndex: number;
  itemIndex:         number;
  formatIndex:       number;
  sequence:          number;
}

/** Compares timeline positions by date and replay order. */
function comparePosition(a: ReplayPosition, b: ReplayPosition): number {
  return a.date.localeCompare(b.date) || a.sequence - b.sequence;
}

/** Checks format-specific card pool requirements before applying a group restriction. */
export function groupCardEligible(meta: ApplyCardMeta | undefined, formatId: string): boolean {
  if (meta == null) {
    return false;
  }
  if (formatId === 'pauper') {
    return meta.rarities.includes('common');
  }
  if (formatId === 'pauper-commander' || formatId === 'pauper-duelcommander') {
    return meta.typeMain.includes('creature')
      ? (meta.rarities.includes('common') || meta.rarities.includes('uncommon'))
      : meta.rarities.includes('common');
  }
  if (formatId === 'tiny-leader-reborn') {
    return meta.maxCharacteristicManaValue != null && meta.maxCharacteristicManaValue <= 3;
  }
  return true;
}

/**
 * Rebuilds everything derivable from the announcement stream (ADR-0017):
 * start each rotating format's set pool empty, replay every announcement
 * chronologically inside its birthday/deathdate window —
 * maintaining rotation, banlists, and armed sentinel group bans — and produce
 * both the new format states and every item's projection. Persisting is the
 * caller's job. Data problems collect into warnings instead of aborting.
 */
export function runApply(input: ApplyInput): ApplyResult {
  const warnings: string[] = [];
  const formatKeywords = input.formatKeywords ?? magicFormatKeywordMap;
  const formatWindow = new Map(input.formats.map(f => [f.formatId, f]));
  /** Expands an authored selector and preserves its catch-up mode for inherited formats. */
  const expandFormatTargets = (item: ApplyItemInput): FormatTarget[] => {
    const formats = resolveFormatTargets(item.format, formatKeywords);
    if (item.type !== 'set_change') {
      return formats;
    }
    // A keyword applies to an inheriting format's sets through its source format.
    const targets = new Map(formats.map(target => [target.formatId, target]));
    for (const [target, source] of setInheritance) {
      const sourceTarget = targets.get(source);
      if (sourceTarget != null) {
        if (formatWindow.has(target)) {
          targets.set(target, { formatId: target, carryForward: sourceTarget.carryForward });
        }
      } else if (isFormatKeyword(item.format)) {
        targets.delete(target);
      }
    }
    return [...targets.values()];
  };
  for (const announcement of input.announcements) {
    for (const item of announcement.items) {
      const keyword = formatKeywordKey(item.format);
      if (keyword != null && !Object.prototype.hasOwnProperty.call(formatKeywords, keyword)) {
        warnings.push(`公告「${announcement.date}」仍使用未配置的赛制词“${item.format}”，对应条目未重放。`);
      }
    }
  }
  const releaseBySet = new Map<string, string>();
  for (const set of input.sets) {
    if (set.releaseDate != null) {
      releaseBySet.set(set.setId, set.releaseDate);
    }
  }

  const state = new Map<string, FormatState>();
  for (const format of input.formats) {
    state.set(format.formatId, {
      sets:     eternalFormats.has(format.formatId) ? null : [],
      banlist:  new Map(),
      watchers: new Map(),
    });
  }
  const inFormatLifetime = (formatId: string, effective: string): boolean => {
    const window = formatWindow.get(formatId);
    return window != null
      && (window.birthday == null || effective >= window.birthday)
      && (window.deathdate == null || effective <= window.deathdate);
  };
  /** Checks format lifetime and excludes implicit set rotation from eternal formats. */
  const itemApplies = (item: ApplyItemInput, formatId: string, effective: string): boolean => {
    if (!inFormatLifetime(formatId, effective)) {
      return false;
    }
    if (item.type !== 'set_change') {
      return true;
    }
    if (isFormatKeyword(item.format) && eternalFormats.has(formatId)) {
      return false;
    }
    const source = setInheritance.get(formatId);
    return source == null || item.format === formatId || inFormatLifetime(source, effective);
  };
  /** Resolves the authored date before target-format birthday adjustment. */
  const originalEffectiveDate = (item: ApplyItemInput, announcement: ApplyAnnouncementInput): string =>
    item.effectiveDate ?? announcement.effectiveDate ?? announcement.date;
  /** Applies birthday catch-up only to selectors that request it. */
  const effectiveDateForTarget = (target: FormatTarget, originalDate: string): string => {
    const birthday = formatWindow.get(target.formatId)?.birthday;
    return target.carryForward && birthday != null && birthday > originalDate ? birthday : originalDate;
  };
  const replayEvents = input.announcements.flatMap((announcement, announcementIndex) =>
    announcement.items.flatMap((item, itemIndex) => expandFormatTargets(item).map((target, formatIndex) => {
      const originalDate = originalEffectiveDate(item, announcement);
      return {
        item,
        announcement,
        formatId:      target.formatId,
        originalDate,
        effectiveDate: effectiveDateForTarget(target, originalDate),
        announcementIndex,
        itemIndex,
        formatIndex,
      };
    })),
  ).sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)
    || a.originalDate.localeCompare(b.originalDate)
    || a.announcement.date.localeCompare(b.announcement.date)
    || a.announcementIndex - b.announcementIndex
    || a.itemIndex - b.itemIndex
    || a.formatIndex - b.formatIndex)
    .map((event, sequence): ReplayEvent => ({ ...event, sequence }));
  const replayEventsByItem = new Map<string, ReplayEvent[]>();
  for (const event of replayEvents) {
    const events = replayEventsByItem.get(event.item.id) ?? [];
    events.push(event);
    replayEventsByItem.set(event.item.id, events);
  }

  // Bound each group rule by its next authored change, before expanding future releases.
  // A direct card change also supersedes an older deferred group result for that card.
  const groupWindows = new Map<string, Map<string, GroupWindow>>();
  const cardChanges = new Map<string, Map<string, ReplayPosition[]>>();
  const activeGroups = new Map<string, Map<string, string>>();
  // Explicit changes in the same announcement take priority over copies regardless of item order.
  const explicitByAnnouncement = new Map<ApplyAnnouncementInput, Map<string, Set<string>>>(
    input.announcements.map(announcement => [announcement, new Map<string, Set<string>>()] as const),
  );
  for (const { item, announcement, formatId, effectiveDate } of replayEvents) {
    if (item.type !== 'card_change' || item.cardId == null || item.cardId.startsWith('#') || item.status == null
      || effectiveDate > input.today || !itemApplies(item, formatId, effectiveDate)) {
      continue;
    }
    const explicit = explicitByAnnouncement.get(announcement)!;
    const cards = explicit.get(formatId) ?? new Set<string>();
    cards.add(item.cardId);
    explicit.set(formatId, cards);
  }
  for (const { item, formatId, effectiveDate, sequence } of replayEvents) {
    if (item.type !== 'card_change' || item.cardId == null || cloneSourceFormats(item.cardId) != null
      || item.status == null || !changeStatusByType.card_change.statuses.includes(item.status as never)) {
      continue;
    }
    if (!itemApplies(item, formatId, effectiveDate)) {
      continue;
    }
    if (isSentinelCardId(item.cardId)) {
      const group = item.cardId.slice(1);
      const windows = groupWindows.get(formatId) ?? new Map<string, GroupWindow>();
      const active = activeGroups.get(formatId) ?? new Map<string, string>();
      const previous = active.get(group);
      if (previous != null) {
        windows.get(previous)!.end = { date: effectiveDate, sequence };
      }
      windows.set(item.id, { start: { date: effectiveDate, sequence }, end: null });
      active.set(group, item.id);
      groupWindows.set(formatId, windows);
      activeGroups.set(formatId, active);
    } else {
      const changes = cardChanges.get(formatId) ?? new Map<string, ReplayPosition[]>();
      const positions = changes.get(item.cardId) ?? [];
      positions.push({ date: effectiveDate, sequence });
      changes.set(item.cardId, positions);
      cardChanges.set(formatId, changes);
    }
  }

  /** Whether an older group rule still controls a card on its actual entry date. */
  const groupApplies = (formatId: string, itemId: string, cardId: string, at: ReplayPosition): boolean => {
    const window = groupWindows.get(formatId)?.get(itemId);
    if (window == null || comparePosition(at, window.start) < 0
      || (window.end != null && comparePosition(at, window.end) >= 0)) {
      return false;
    }
    const format = formatWindow.get(formatId)!;
    if (format.deathdate != null && at.date > format.deathdate) {
      return false;
    }
    return !(cardChanges.get(formatId)?.get(cardId) ?? []).some(change =>
      comparePosition(change, window.start) >= 0 && comparePosition(change, at) <= 0,
    );
  };
  // Per-item sentinel accumulation: itemId -> group -> the cards the replay applied, keyed for date upserts.
  const sentinelAccumulator = new Map<string, Map<string, ApplyProjectionCard[]>>();
  const cloneCards = new Map<string, Map<string, ApplyProjectionCard>>();
  const derivedCards = new Map<string, ApplyDerivedCard[]>();

  // A card enters a format with its earliest released set that is in the format at that moment; eternal formats and setless cards fall back to its first release.
  const entryIntoFormat = (cardId: string, formatSets: string[] | null, fallback: string): string => {
    const meta = input.cardMeta[cardId];
    if (meta == null) {
      return fallback;
    }
    if (formatSets != null && formatSets.length > 0) {
      const entries = meta.sets
        .filter(setId => formatSets.includes(setId))
        .map(setId => releaseBySet.get(setId))
        .filter((d): d is string => d != null)
        .sort();
      if (entries.length > 0) {
        return entries[0]!;
      }
    }
    return meta.releaseDate ?? fallback;
  };

  /** Members of a sentinel group eligible in the format; with tracked sets, only cards a set already carries are members. */
  const groupMembersInFormat = (group: string, formatId: string, fs: FormatState, enteringSetId?: string): string[] => {
    return (input.groupCards[group] ?? []).filter(cardId => {
      const meta = input.cardMeta[cardId];
      if (!groupCardEligible(meta, formatId)) {
        return false;
      }
      if (enteringSetId != null) {
        return meta?.sets.includes(enteringSetId) ?? false;
      }
      if (fs.sets == null) {
        return true;
      }
      return meta?.sets.some(s => fs.sets!.includes(s)) ?? false;
    });
  };

  /** Applies an active group rule at the later of its effective date and card entry date. */
  const banGroupCard = (fs: FormatState, cardId: string, status: string, score: number | null, qualifier: string | undefined, group: string, effective: string, itemId: string, formatId: string, sequence: number): string | null => {
    const entryDate = entryIntoFormat(cardId, fs.sets, effective);
    const date = effective > entryDate ? effective : entryDate;
    const sequenceAtDate = date === effective ? sequence : Number.POSITIVE_INFINITY;
    if (!groupApplies(formatId, itemId, cardId, { date, sequence: sequenceAtDate })) {
      return null;
    }
    fs.banlist.set(cardId, { cardId, status, score, ...details({ facet: qualifier }), date, group });
    return date;
  };

  for (const { item, announcement, formatId, effectiveDate, sequence } of replayEvents) {
    if (effectiveDate > input.today) {
      continue;
    }
    const fs = state.get(formatId);
    if (fs == null) {
      warnings.push(`unknown format ${formatId} for item of ${announcement.date}`);
      continue;
    }
    if (!itemApplies(item, formatId, effectiveDate)) {
      continue;
    }

    // Explicit set events in eternal formats belong to history, not tracked rotation state.
    if (item.type === 'set_change' && fs.sets != null) {
      applySetChange(input, entryIntoFormat, groupApplies, sentinelAccumulator, derivedCards, fs, formatId, item, effectiveDate, sequence, announcement.date, warnings);
    } else if (item.type === 'card_change') {
      const sources = item.cardId == null ? null : cloneSourceFormats(item.cardId);
      if (sources != null) {
        if (item.status != null && !changeStatusByType.card_change.statuses.includes(item.status as never)) {
          warnings.push(`invalid card_change status ${item.status} for ${item.cardId} in ${formatId}`);
          continue;
        }
        const explicit = explicitByAnnouncement.get(announcement)?.get(formatId) ?? new Set<string>();
        const candidates = new Map<string, { entry: ApplyBanlistEntry, sourceFormats: string[], conflict: boolean }>();
        for (const sourceId of sources) {
          const source = state.get(sourceId);
          if (source == null) {
            throw new Error(`禁排表来源赛制不存在：${sourceId}`);
          }
          for (const entry of source.banlist.values()) {
            if (entry.date > effectiveDate || entry.status === 'legal' || entry.status === 'unavailable') {
              continue;
            }
            if (explicit.has(entry.cardId)) {
              continue;
            }
            const candidate = candidates.get(entry.cardId);
            if (candidate != null) {
              candidate.sourceFormats.push(sourceId);
              if (candidate.entry.status !== entry.status || candidate.entry.score !== entry.score
                || candidate.entry.facet !== entry.facet) {
                candidate.conflict = true;
              }
              continue;
            }
            candidates.set(entry.cardId, { entry, sourceFormats: [sourceId], conflict: false });
          }
        }
        const projected = cloneCards.get(item.id) ?? new Map<string, ApplyProjectionCard>();
        for (const { entry, sourceFormats, conflict } of candidates.values()) {
          if (conflict || fs.banlist.has(entry.cardId)) {
            continue;
          }
          const status = item.status ?? entry.status;
          const score = item.score ?? entry.score;
          const metadata = details(item.facet != null || item.status != null ? item : entry);
          if (status !== 'legal' && status !== 'unavailable') {
            fs.banlist.set(entry.cardId, { cardId: entry.cardId, status, score, ...metadata, date: effectiveDate, group: entry.group });
          }
          projected.set(`${formatId}\0${entry.cardId}`, { cardId: entry.cardId, formatId, status, score, ...metadata, effectiveDate, sourceFormats });
        }
        cloneCards.set(item.id, projected);
      } else {
        applyCardChange(groupMembersInFormat, banGroupCard, sentinelAccumulator, fs, formatId, item, effectiveDate, sequence, warnings);
      }
    }
    // card_update / rule_change / format_birth / format_death / card_split / card_merge do not touch format state.
  }

  const formats = input.formats.map(f => {
    const fs = state.get(f.formatId)!;
    let sets = fs.sets;
    // An empty tracked pool means no sets are legal; null means the format does not track set membership.
    if (eternalFormats.has(f.formatId) || (sets != null && sets.length === 0 && !rotatingFormats.has(f.formatId))) {
      sets = null;
    }
    const banlist = [...fs.banlist.values()].sort((a, b) => {
      const statusOrder = banlistStatusOrder.indexOf(a.status as typeof banlistStatusOrder[number])
        - banlistStatusOrder.indexOf(b.status as typeof banlistStatusOrder[number]);
      if (statusOrder !== 0) {
        return statusOrder;
      }
      const groupOrder = banlistSourceOrder.indexOf(a.group as typeof banlistSourceOrder[number])
        - banlistSourceOrder.indexOf(b.group as typeof banlistSourceOrder[number]);
      if (groupOrder !== 0) {
        return groupOrder;
      }
      return a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0;
    });
    return { formatId: f.formatId, sets, banlist };
  });

  // Projections: the display index of every item, derived from the same replay.
  // Format-scoped cards carry their target format and effective date; sentinel
  // expansions override status and dates with the replay's per-card values.
  const projections: ApplyItemProjection[] = [];
  for (const announcement of input.announcements) {
    for (const item of announcement.items) {
      const effective = originalEffectiveDate(item, announcement);
      const itemEvents = [...(replayEventsByItem.get(item.id) ?? [])]
        .filter(event => itemApplies(item, event.formatId, event.effectiveDate))
        .sort((a, b) => a.formatIndex - b.formatIndex);
      const cards = new Map<string, ApplyProjectionCard>();
      const cardIds = new Set<string>();
      if (item.cardId != null && !isSentinelCardId(item.cardId) && cloneSourceFormats(item.cardId) == null) {
        cardIds.add(item.cardId);
      }
      for (const id of item.relatedCards) {
        cardIds.add(id);
      }
      if (item.type === 'set_change' && item.setId != null) {
        for (const id of input.setCards[item.setId] ?? []) {
          cardIds.add(id);
        }
      }
      /** Adds one card to the projection while retaining its target format. */
      const addCard = (cardId: string, formatId: string | undefined, effectiveDate: string) => {
        const key = formatId == null ? cardId : `${formatId}\0${cardId}`;
        if (!cards.has(key)) {
          cards.set(key, {
            cardId,
            ...(formatId == null ? {} : { formatId }),
            status: item.status,
            ...details(item),
            effectiveDate,
          });
        }
      };
      if (item.format == null) {
        for (const cardId of cardIds) {
          addCard(cardId, undefined, effective);
        }
      } else {
        for (const event of itemEvents) {
          for (const cardId of cardIds) {
            addCard(cardId, event.formatId, event.effectiveDate);
          }
        }
      }
      projections.push({
        id:         item.id,
        projection: {
          formats:     itemEvents.map(event => event.formatId),
          formatDates: itemEvents.map(event => ({ formatId: event.formatId, effectiveDate: event.effectiveDate })),
          cards:       [...cards.values()],
          ...(derivedCards.has(item.id) ? { derivedCards: derivedCards.get(item.id)! } : {}),
        },
      });
    }
  }
  // Sentinel expansions accumulated during the replay merge into their items' projections.
  for (const [itemId, groups] of sentinelAccumulator) {
    const target = projections.find(p => p.id === itemId);
    if (target == null) {
      continue;
    }
    for (const accumulatedCards of groups.values()) {
      for (const card of accumulatedCards) {
        const index = target.projection.cards.findIndex(c => c.cardId === card.cardId && c.formatId === card.formatId);
        if (index === -1) {
          target.projection.cards.push(card);
        } else {
          target.projection.cards[index] = card;
        }
      }
    }
  }
  for (const [itemId, cards] of cloneCards) {
    const target = projections.find(p => p.id === itemId);
    if (target != null) {
      for (const card of cards.values()) {
        const index = target.projection.cards.findIndex(c => c.cardId === card.cardId && c.formatId === card.formatId);
        if (index === -1) {
          target.projection.cards.push(card);
        } else {
          target.projection.cards[index] = card;
        }
      }
    }
  }

  return { formats, projections, warnings };
}

/** Updates set membership and card restrictions when cards leave or re-enter a format. */
function applySetChange(
  input: ApplyInput,
  entryIntoFormat: (cardId: string, formatSets: string[] | null, fallback: string) => string,
  groupApplies: (formatId: string, itemId: string, cardId: string, at: ReplayPosition) => boolean,
  sentinelAccumulator: Map<string, Map<string, ApplyProjectionCard[]>>,
  derivedCards: Map<string, ApplyDerivedCard[]>,
  fs: FormatState,
  formatId: string,
  item: ApplyItemInput,
  effective: string,
  sequence: number,
  announcementDate: string,
  warnings: string[],
): void {
  if (item.setId == null) {
    warnings.push(`set_change without setId in ${announcementDate}`);
    return;
  }
  if (item.status === 'legal') {
    // Eternal formats do not track rotation; a set-in event is a no-op for their state.
    if (fs.sets == null) {
      return;
    }
    if (fs.sets.includes(item.setId)) {
      warnings.push(`set ${item.setId} already in ${formatId}`);
    } else {
      fs.sets.push(item.setId);
      // Rotation exclusions expire on re-entry; armed group bans are reapplied below.
      for (const [cardId, entry] of fs.banlist) {
        if (entry.status === 'unavailable' && input.cardMeta[cardId]?.sets.includes(item.setId)) {
          fs.banlist.delete(cardId);
        }
      }
      // Armed group bans re-fire: cards the entering set brings in are banned at their entry date.
      for (const [group, watcher] of fs.watchers) {
        const entering = (input.groupCards[group] ?? []).filter(cardId => {
          const meta = input.cardMeta[cardId];
          return meta?.sets.includes(item.setId!) ?? false;
        });
        for (const cardId of entering) {
          if (!groupCardEligible(input.cardMeta[cardId], formatId)) {
            continue;
          }
          const current = fs.banlist.get(cardId);
          if (current?.status === watcher.status && current.facet === watcher.facet) {
            continue;
          }
          const entryDate = entryIntoFormat(cardId, fs.sets, effective);
          const date = effective > entryDate ? effective : entryDate;
          const sequenceAtDate = date === effective ? sequence : Number.POSITIVE_INFINITY;
          if (!groupApplies(formatId, watcher.itemId, cardId, { date, sequence: sequenceAtDate })) {
            continue;
          }
          fs.banlist.set(cardId, { cardId, status: watcher.status, score: watcher.score, ...details(watcher), date, group });
          recordSentinelEntry(sentinelAccumulator, watcher.itemId, group, formatId, cardId, watcher.status, date, watcher.facet);
        }
      }
    }
    return;
  }
  if (item.status === 'unavailable') {
    if (fs.sets == null || !fs.sets.includes(item.setId)) {
      warnings.push(`set ${item.setId} not in ${formatId}`);
      return;
    }
    fs.sets = fs.sets.filter(s => s !== item.setId);
    // Cards leaving their last legal set no longer belong in the banlist.
    // Reprints in a remaining set retain their restrictions.
    for (const [cardId, entry] of fs.banlist) {
      const meta = input.cardMeta[cardId];
      const staysRelevant = meta == null || meta.sets.some(s => fs.sets!.includes(s));
      if (!staysRelevant) {
        // Preserve the removal as a dated event without retaining it in current state.
        const cards = derivedCards.get(item.id) ?? [];
        cards.push({ formatId, cardId, status: 'unavailable', effectiveDate: effective, group: entry.group });
        derivedCards.set(item.id, cards);
        fs.banlist.delete(cardId);
      }
    }
    return;
  }
  warnings.push(`invalid set_change status ${item.status} for ${item.setId} in ${formatId}`);
}

function applyCardChange(
  groupMembersInFormat: (group: string, formatId: string, fs: FormatState) => string[],
  banGroupCard: (fs: FormatState, cardId: string, status: string, score: number | null, qualifier: string | undefined, group: string, effective: string, itemId: string, formatId: string, sequence: number) => string | null,
  sentinelAccumulator: Map<string, Map<string, ApplyProjectionCard[]>>,
  fs: FormatState,
  formatId: string,
  item: ApplyItemInput,
  effective: string,
  sequence: number,
  warnings: string[],
): void {
  if (item.cardId == null) {
    warnings.push(`card_change without cardId in ${formatId}`);
    return;
  }
  const status = item.status;
  if (status == null) {
    warnings.push(`card_change without status for ${item.cardId} in ${formatId}`);
    return;
  }
  if (!changeStatusByType.card_change.statuses.includes(status as never)) {
    warnings.push(`invalid card_change status ${status} for ${item.cardId} in ${formatId}`);
    return;
  }

  if (isSentinelCardId(item.cardId)) {
    const group = item.cardId.slice(1);
    if (status === 'legal' || status === 'unavailable') {
      if (!fs.watchers.has(group)) {
        warnings.push(`group ${group} is not armed in ${formatId}`);
        return;
      }
      fs.watchers.delete(group);
      for (const [cardId, entry] of [...fs.banlist]) {
        if (entry.group === group) {
          // History needs the same per-card expansion for lifting a group ban.
          recordSentinelEntry(sentinelAccumulator, item.id, group, formatId, cardId, status, effective);
          fs.banlist.delete(cardId);
        }
      }
      return;
    }
    fs.watchers.set(group, { status, score: item.score ?? null, ...details(item), itemId: item.id });
    for (const cardId of groupMembersInFormat(group, formatId, fs)) {
      const appliedDate = banGroupCard(fs, cardId, status, item.score ?? null, item.facet, group, effective, item.id, formatId, sequence);
      if (appliedDate == null) {
        continue;
      }
      recordSentinelEntry(sentinelAccumulator, item.id, group, formatId, cardId, status, appliedDate, item.facet);
    }
    return;
  }

  if (status === 'legal') {
    // Preserve an explicit legal override so announcement legality can admit cards outside a format's set-derived pool.
    fs.banlist.set(item.cardId, {
      cardId: item.cardId,
      status,
      score:  item.score ?? null,
      ...details(item),
      date:   effective,
      group:  item.group ?? null,
    });
    return;
  }
  if (status === 'unavailable') {
    fs.banlist.delete(item.cardId);
    return;
  }
  fs.banlist.set(item.cardId, {
    cardId: item.cardId,
    status,
    score:  item.score ?? null,
    ...details(item),
    date:   effective,
    group:  item.group ?? null,
  });
}

/** Accumulates one applied sentinel entry: the latest application date wins per (item, group, format, card). */
function recordSentinelEntry(
  sentinelAccumulator: Map<string, Map<string, ApplyProjectionCard[]>>,
  itemId: string,
  group: string,
  formatId: string,
  cardId: string,
  status: string | null,
  date: string,
  qualifier?: string,
): void {
  const groups = sentinelAccumulator.get(itemId) ?? sentinelAccumulator.set(itemId, new Map()).get(itemId)!;
  const cards = groups.get(group) ?? groups.set(group, []).get(group)!;
  const existing = cards.find(c => c.cardId === cardId && c.formatId === formatId);
  if (existing == null) {
    cards.push({ cardId, formatId, status, ...details({ facet: qualifier }), effectiveDate: date });
    return;
  }
  existing.status = status;
  if (existing.effectiveDate == null || date > existing.effectiveDate) {
    existing.effectiveDate = date;
  }
}
