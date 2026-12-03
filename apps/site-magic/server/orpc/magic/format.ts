import { ORPCError, os } from '@orpc/server';

import { z } from 'zod';
import { and, asc, eq, isNotNull, or, sql } from 'drizzle-orm';

import { format as formatSchema } from '@tcg-cards/model/magic/schema/format';
import { announcementItem, linkEntry } from '@tcg-cards/model/magic/schema/announcement';

import { db } from '#db/db';
import { Announcement, AnnouncementItem } from '#schema/shared/magic/announcement';
import { Format } from '#schema/shared/magic/format';

import { effectiveDateForFormat, expandFormatChanges } from '../../utils/format-changes';

/**
 * One format change event projected from announcements:
 * an announcement item that applies to a format, carrying the announcement header.
 * Mirrors the hearthstone timeline view (announcement item + header fields).
 */
const formatChange = announcementItem.extend({
  /** Effective event date after applying this format's projected timeline date. */
  date:       z.string(),
  source:     z.string(),
  name:       z.string(),
  link:       linkEntry.array(),
  /** Actual source formats of an expanded copied card; absent for ordinary changes. */
  copiedFrom: z.string().array().optional(),
});

type FormatChange = z.infer<typeof formatChange>;
/** Carries source timeline keys while expanded changes are sorted. */
type OrderedFormatChange = FormatChange & {
  __sourceDate?:       string;
  __announcementDate?: string;
  __itemOrder?:        number;
  __rowIndex?:         number;
};

const list = os
  .route({
    method:      'GET',
    description: 'Get list of formats',
    tags:        ['Magic', 'Format'],
  })
  .input(z.any())
  .output(z.string().array())
  .handler(async () => {
    const formats = await db.select({ formatId: Format.formatId })
      .from(Format);

    return formats.map(f => f.formatId);
  });

const full = os
  .route({
    method:      'GET',
    description: 'Get full format info',
    tags:        ['Magic', 'Format'],
  })
  .input(z.object({ formatId: z.string() }))
  .output(formatSchema)
  .handler(async ({ input }) => {
    const { formatId } = input;

    const fmt = await db.select()
      .from(Format)
      .where(eq(Format.formatId, formatId))
      .then(rows => rows[0]);

    if (fmt == null) {
      throw new ORPCError('NOT_FOUND');
    }

    return {
      formatId:     fmt.formatId,
      localization: fmt.localization,
      sets:         fmt.sets,
      banlist:      fmt.banlist,
      birthday:     fmt.birthday ?? null,
      deathdate:    fmt.deathdate ?? null,
      tags:         fmt.tags,
    };
  });

const changes = os
  .route({
    method:      'GET',
    description: 'Get format changes (announcement items) ordered by date',
    tags:        ['Magic', 'Format'],
  })
  .input(z.object({ formatId: z.string() }))
  .output(formatChange.array())
  .handler(async ({ input }) => {
    const { formatId } = input;

    const rows = await db
      .select({
        item:         AnnouncementItem,
        announcement: {
          date:          Announcement.date,
          effectiveDate: Announcement.effectiveDate,
          source:        Announcement.source,
          name:          Announcement.name,
          link:          Announcement.link,
        },
      })
      .from(AnnouncementItem)
      .innerJoin(Announcement, eq(Announcement.id, AnnouncementItem.announcementId))
      // Match the format either by the raw item.format value or by the projected
      // projection.formats array. Global (format IS NULL) items stay excluded.
      .where(and(
        isNotNull(AnnouncementItem.format),
        or(
          eq(AnnouncementItem.format, formatId),
          sql`(${AnnouncementItem.projection}->'formats') @> ${JSON.stringify([formatId])}::jsonb`,
        ),
      ))
      .orderBy(asc(Announcement.date), asc(AnnouncementItem.order));

    const changes: OrderedFormatChange[] = rows
      .map(({ item, announcement }, rowIndex) => ({
        ...item,
        score:     item.score ?? ('score' in item.projection && typeof item.projection.score === 'number' ? item.projection.score : null),
        type:      item.type as FormatChange['type'],
        status:    item.status as FormatChange['status'],
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),

        date:               effectiveDateForFormat(item, formatId, item.effectiveDate ?? announcement.effectiveDate ?? announcement.date),
        source:             announcement.source,
        name:               announcement.name,
        link:               announcement.link,
        __sourceDate:       item.effectiveDate ?? announcement.effectiveDate ?? announcement.date,
        __announcementDate: announcement.date,
        __itemOrder:        item.order,
        __rowIndex:         rowIndex,
      }));

    const expanded = expandFormatChanges(changes, formatId)
      .sort((a, b) => a.date.localeCompare(b.date)
        || a.__sourceDate!.localeCompare(b.__sourceDate!)
        || a.__announcementDate!.localeCompare(b.__announcementDate!)
        || a.__itemOrder! - b.__itemOrder!
        || a.__rowIndex! - b.__rowIndex!);

    return expanded.map(change => {
      const result = { ...change };
      delete result.__sourceDate;
      delete result.__announcementDate;
      delete result.__itemOrder;
      delete result.__rowIndex;
      return result;
    });
  });

export const formatTrpc = {
  list,
  full,
  changes,
};

export const formatApi = {
  '': full,
  list,
  changes,
};
