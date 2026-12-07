import { and, asc, eq } from 'drizzle-orm';

import {
  Announcement,
  AnnouncementItem,
  Format as HearthstoneFormat,
  PatchView,
} from '@tcg-cards/db/schema/local/hearthstone';

import type { PoolAnnouncementSources } from '@tcg-cards/model/hearthstone/schema/legality-comparison';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import { constructedFormats, replayConstructedAnnouncements } from '../hearthstone/announcement/apply-constructed';
import { loadCardSetLookup } from './hearthstone-card-sets';
import { hearthstoneFormatFacts } from './bulk';
import {
  latestImportedBuildNumber,
  mergeBattlegroundsBanlist,
  replayBattlegroundsAnnouncements,
  selectHearthstoneTerminalPatch,
} from './hearthstone-history';
import type { FormatFacts } from './bulk';
import type { HearthstoneCoreVersions } from './hearthstone-core-versions';

/** Announcement and patch facts captured for one legality calculation. */
export type HearthstoneLegalityHistory = {
  formatFacts:                FormatFacts;
  patchByFormat:              Record<string, number>;
  latestImportedBuildNumber?: number;
  replayWarnings:             string[];
  cardAnnouncementSources?:   Record<string, PoolAnnouncementSources>;
  battlegroundsBaseline?:     ReadonlyMap<string, string>;
};

/** Counts local database statements performed while preparing one calculation. */
export type HistoryQueryTracking = { onQuery?: () => void };

/** Loads patches whose client data and card projections are both ready. */
export function loadImportedHearthstonePatches(database: LocalDb) {
  return database.select({
    buildNumber: PatchView.buildNumber,
    releaseDate: PatchView.releaseDate,
  }).from(PatchView)
    .where(and(eq(PatchView.importStatus, 'completed'), eq(PatchView.projectionStatus, 'completed')));
}

/** Loads format-specific announcement and patch facts for preview or batch calculation. */
export async function loadHearthstoneLegalityHistory(
  database: LocalDb,
  selectedFormatIds: string[],
  tracking?: HistoryQueryTracking & { equivalentCardIds?: HearthstoneCoreVersions },
  today = new Date().toISOString().slice(0, 10),
): Promise<HearthstoneLegalityHistory> {
  const equivalentCardIds = tracking?.equivalentCardIds;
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
  const patchPromise = loadImportedHearthstonePatches(database);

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
  const needsCardSets = selectedFormatIds.some(formatId => (constructedFormats as readonly string[]).includes(formatId));
  const legalCardIds = new Set<string>();
  if (needsCardSets) {
    for (const item of items) {
      if (item.type !== 'card_change' || item.status !== 'legal' || item.cardId == null) {
        continue;
      }
      for (const cardId of equivalentCardIds?.get(item.cardId) ?? [item.cardId]) {
        legalCardIds.add(cardId);
      }
    }
  }
  const cardSetAt = needsCardSets
    ? await loadCardSetLookup(database, [...legalCardIds], () => tracking?.onQuery?.())
    : undefined;
  const replay = replayConstructedAnnouncements({
    equivalentCardIds,
    cardSetAt,
    formatIds:     formats.map(format => format.formatId),
    announcements: announcements.map(announcement => ({
      id:            announcement.id,
      date:          announcement.date,
      effectiveDate: announcement.effectiveDate,
      version:       announcement.version,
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
    equivalentCardIds,
    today,
    formatCutoff: battlegroundsFormat?.deathdate != null && battlegroundsFormat.deathdate <= today
      ? battlegroundsFormat.deathdate
      : undefined,
    announcements: announcements.map(announcement => ({
      id:            announcement.id,
      date:          announcement.date,
      effectiveDate: announcement.effectiveDate,
      version:       announcement.version,
      items:         (itemsByAnnouncement.get(announcement.id) ?? []).map(item => ({
        order:         item.order,
        type:          item.type,
        effectiveDate: item.effectiveDate,
        format:        item.format,
        status:        item.status,
        cardId:        item.cardId,
        group:         item.group,
        ruleId:        item.ruleId,
      })),
    })),
  });
  /** Applies stored restrictions to both versions in effective-date order. */
  const expandStoredBanlist = (banlist: (typeof formats)[number]['banlist']) => {
    if (!equivalentCardIds?.size) {
      return banlist;
    }
    const byCard = new Map<string, (typeof banlist)[number]>();
    for (const entry of [...banlist].sort((left, right) => left.date.localeCompare(right.date))) {
      for (const cardId of equivalentCardIds?.get(entry.cardId) ?? [entry.cardId]) {
        byCard.set(cardId, { ...entry, cardId });
      }
    }
    return [...byCard.values()];
  };
  const battlegroundsBaseline = expandStoredBanlist(battlegroundsFormat?.banlist ?? []);
  const rows = formats.filter(format => format.formatId !== 'battlegrounds')
    .map(format => replayedByFormat.get(format.formatId) ?? { ...format, banlist: expandStoredBanlist(format.banlist) });
  const includeBattlegrounds = battlegroundsFormat != null || selectedFormatIds.includes('battlegrounds');
  const formatFacts = hearthstoneFormatFacts([
    ...rows,
    // The format is selectable before reference metadata has been saved.
    ...(includeBattlegrounds
      ? [{
        formatId: 'battlegrounds',
        sets:     battlegroundsFormat?.sets ?? null,
        banlist:  mergeBattlegroundsBanlist(
          battlegroundsBaseline,
          battlegroundsReplay.banlist,
        ),
      }]
      : []),
  ]);
  formatFacts.enabledMechanics = battlegroundsReplay.enabledMechanics;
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

  const announcementsById = new Map(announcements.map(announcement => [announcement.id, announcement]));
  const cardAnnouncementSources = {
    ...replay.cardSourcesByFormat,
    battlegrounds: battlegroundsReplay.cardSources,
  };
  for (const sources of Object.values(cardAnnouncementSources)) {
    for (const [cardId, source] of sources) {
      const announcement = announcementsById.get(source.id);
      if (announcement != null) {
        sources.set(cardId, { ...source, name: announcement.name.trim() || undefined });
      }
    }
  }

  return {
    formatFacts,
    cardAnnouncementSources,
    battlegroundsBaseline:     new Map(battlegroundsBaseline.map(item => [item.cardId, item.status])),
    patchByFormat,
    latestImportedBuildNumber: latestImportedBuildNumber(importedPatches),
    replayWarnings:            [...replay.warnings, ...battlegroundsReplay.warnings],
  };
}
