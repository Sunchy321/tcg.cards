import { and, asc, eq } from 'drizzle-orm';

import {
  Announcement,
  AnnouncementItem,
  Format as HearthstoneFormat,
  PatchView,
} from '@tcg-cards/db/schema/local/hearthstone';
import { legality } from '@tcg-cards/model/hearthstone/schema/legality';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { replayConstructedAnnouncements } from '../hearthstone/announcement/apply-constructed';
import { hearthstoneFormatFacts } from './bulk';
import { selectHearthstoneTerminalPatch } from './hearthstone-history';
import type { FormatFacts } from './bulk';

/** Announcement and patch facts captured for one legality calculation. */
export type HearthstoneLegalityHistory = {
  formatFacts:                FormatFacts;
  patchByFormat:              Record<string, number>;
  latestImportedBuildNumber?: number;
  replayWarnings:             string[];
};

/** Returns the newest build that has completed its Hearthstone entity import. */
export function latestImportedBuildNumber(patches: { buildNumber: number }[]): number | undefined {
  return patches.reduce<number | undefined>((latest, patch) => latest == null || patch.buildNumber > latest
    ? patch.buildNumber
    : latest, undefined);
}

type BattlegroundsReplayItem = {
  order:         number;
  type:          string;
  effectiveDate: string | null;
  format:        string | null;
  status:        string | null;
  cardId:        string | null;
};

type BattlegroundsReplayAnnouncement = {
  id:            string;
  date:          string;
  effectiveDate: string | null;
  items:         BattlegroundsReplayItem[];
};

/** Replays effective Battlegrounds card changes while preserving unavailable overrides. */
export function replayBattlegroundsAnnouncements(input: {
  today:         string;
  formatCutoff?: string;
  announcements: BattlegroundsReplayAnnouncement[];
}): { banlist: { cardId: string, status: string }[], warnings: string[] } {
  const cutoff = input.formatCutoff ?? input.today;
  const events = input.announcements.flatMap(announcement => announcement.items.flatMap(item => {
    if (item.type !== 'card_change' || item.format !== 'battlegrounds') {
      return [];
    }
    const effectiveDate = item.effectiveDate ?? announcement.effectiveDate ?? announcement.date;
    return effectiveDate <= cutoff ? [{ announcement, item, effectiveDate }] : [];
  })).sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate)
    || left.announcement.date.localeCompare(right.announcement.date)
    || left.announcement.id.localeCompare(right.announcement.id)
    || left.item.order - right.item.order);

  const statuses = new Map<string, string>();
  const warnings: string[] = [];
  for (const { announcement, item } of events) {
    if (item.cardId == null || item.cardId.length === 0 || item.cardId.startsWith('#') || item.cardId.startsWith('@')) {
      warnings.push(`公告“${announcement.date}”的战棋卡牌调整缺少有效卡牌，未应用。`);
      continue;
    }
    if (item.status === 'unavailable') {
      statuses.set(item.cardId, 'unavailable');
      continue;
    }
    if (item.status == null || !legality.safeParse(item.status).success) {
      warnings.push(`公告“${announcement.date}”中卡牌 ${item.cardId} 的状态无法用于可用性计算。`);
      continue;
    }
    statuses.set(item.cardId, item.status);
  }

  return {
    banlist: [...statuses].map(([cardId, status]) => ({ cardId, status })).sort((left, right) => left.cardId.localeCompare(right.cardId)),
    warnings,
  };
}

/** Overlays replayed Battlegrounds changes on the format's saved baseline statuses. */
export function mergeBattlegroundsBanlist(
  baseline: { cardId: string, status: string }[],
  replayed: { cardId: string, status: string }[],
): { cardId: string, status: string }[] {
  const statuses = new Map(baseline.map(item => [item.cardId, item.status]));
  for (const item of replayed) {
    statuses.set(item.cardId, item.status);
  }
  return [...statuses].map(([cardId, status]) => ({ cardId, status })).sort((left, right) => left.cardId.localeCompare(right.cardId));
}

/** Counts local database statements performed while preparing one calculation. */
export type HistoryQueryTracking = { onQuery?: () => void };

/** Loads format-specific announcement and patch facts for preview or batch calculation. */
export async function loadHearthstoneLegalityHistory(
  database: LocalDb,
  selectedFormatIds: string[],
  tracking?: HistoryQueryTracking,
  today = new Date().toISOString().slice(0, 10),
): Promise<HearthstoneLegalityHistory> {
  tracking?.onQuery?.();
  const formatPromise = database.select({
    formatId:     HearthstoneFormat.formatId,
    localization: HearthstoneFormat.localization,
    sets:         HearthstoneFormat.sets,
    banlist:      HearthstoneFormat.banlist,
    deathdate:    HearthstoneFormat.deathdate,
  }).from(HearthstoneFormat);

  tracking?.onQuery?.();
  const announcementPromise = database.select().from(Announcement)
    .orderBy(asc(Announcement.date), asc(Announcement.id));

  tracking?.onQuery?.();
  const itemPromise = database.select().from(AnnouncementItem)
    .orderBy(asc(AnnouncementItem.order), asc(AnnouncementItem.id));

  tracking?.onQuery?.();
  const patchPromise = database.select({
    buildNumber:      PatchView.buildNumber,
    releaseDate:      PatchView.releaseDate,
    importStatus:     PatchView.importStatus,
    projectionStatus: PatchView.projectionStatus,
  }).from(PatchView)
    .where(and(eq(PatchView.importStatus, 'completed'), eq(PatchView.projectionStatus, 'completed')));

  const [formats, announcements, items, importedPatches] = await Promise.all([
    formatPromise,
    announcementPromise,
    itemPromise,
    patchPromise,
  ]);

  const itemsByAnnouncement = new Map<string, typeof items>();
  for (const item of items) {
    const announcementItems = itemsByAnnouncement.get(item.announcementId) ?? [];
    announcementItems.push(item);
    itemsByAnnouncement.set(item.announcementId, announcementItems);
  }

  const replayCutoffs = Object.fromEntries(formats.flatMap(format =>
    format.deathdate != null && format.deathdate <= today ? [[format.formatId, format.deathdate]] : [],
  ));
  const replay = replayConstructedAnnouncements({
    formatIds:     formats.map(format => format.formatId),
    announcements: announcements.map(announcement => ({
      id:            announcement.id,
      date:          announcement.date,
      effectiveDate: announcement.effectiveDate,
      items:         (itemsByAnnouncement.get(announcement.id) ?? []).map(item => ({
        order:         item.order,
        type:          item.type,
        effectiveDate: item.effectiveDate,
        format:        item.format,
        status:        item.status,
        score:         item.score,
        group:         item.group,
        cardId:        item.cardId,
        setId:         item.setId,
      })),
    })),
    today,
    formatCutoffs: replayCutoffs,
  });

  const replayedByFormat = new Map(replay.formats.map(format => [format.formatId, format]));
  const battlegroundsFormat = formats.find(format => format.formatId === 'battlegrounds');
  const battlegroundsReplay = replayBattlegroundsAnnouncements({
    today,
    formatCutoff: battlegroundsFormat?.deathdate != null && battlegroundsFormat.deathdate <= today
      ? battlegroundsFormat.deathdate
      : undefined,
    announcements: announcements.map(announcement => ({
      id:            announcement.id,
      date:          announcement.date,
      effectiveDate: announcement.effectiveDate,
      items:         (itemsByAnnouncement.get(announcement.id) ?? []).map(item => ({
        order:         item.order,
        type:          item.type,
        effectiveDate: item.effectiveDate,
        format:        item.format,
        status:        item.status,
        cardId:        item.cardId,
      })),
    })),
  });
  const formatFacts = hearthstoneFormatFacts(formats.map(format => format.formatId === 'battlegrounds'
    ? {
      formatId: format.formatId,
      sets:     format.sets,
      banlist:  mergeBattlegroundsBanlist(
        format.banlist.map(item => ({ cardId: item.cardId, status: item.status })),
        battlegroundsReplay.banlist,
      ),
    }
    : replayedByFormat.get(format.formatId) ?? {
      formatId: format.formatId,
      sets:     format.sets,
      banlist:  format.banlist,
    }));
  const availablePatches = importedPatches.flatMap(patch => patch.releaseDate == null
    ? []
    : [{ buildNumber: patch.buildNumber, releaseDate: patch.releaseDate }]);
  const formatsById = new Map(formats.map(format => [format.formatId, format]));
  const patchByFormat: Record<string, number> = {};
  for (const formatId of selectedFormatIds) {
    const format = formatsById.get(formatId);
    if (format?.deathdate == null || format.deathdate > today) {
      continue;
    }
    const patch = selectHearthstoneTerminalPatch(format.deathdate, availablePatches);
    if (patch == null) {
      throw new Error(`赛制 ${formatId} 已结束，但终止日期前没有已导入的补丁实体数据。`);
    }
    patchByFormat[formatId] = patch.buildNumber;
  }

  return {
    formatFacts,
    patchByFormat,
    latestImportedBuildNumber: latestImportedBuildNumber(importedPatches),
    replayWarnings:            [...replay.warnings, ...battlegroundsReplay.warnings],
  };
}
