import { and, asc, eq } from 'drizzle-orm';

import {
  Announcement,
  AnnouncementItem,
  Format as HearthstoneFormat,
  PatchView,
} from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { replayConstructedAnnouncements } from '../hearthstone/announcement/apply-constructed';
import { hearthstoneFormatFacts } from './bulk';
import { selectHearthstoneTerminalPatch } from './hearthstone-history';
import type { FormatFacts } from './bulk';

/** Announcement and patch facts captured for one legality calculation. */
export type HearthstoneLegalityHistory = {
  formatFacts:    FormatFacts;
  patchByFormat:  Record<string, number>;
  replayWarnings: string[];
};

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
  const formatFacts = hearthstoneFormatFacts(formats.map(format => replayedByFormat.get(format.formatId) ?? {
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

  return { formatFacts, patchByFormat, replayWarnings: replay.warnings };
}
