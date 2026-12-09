import { inArray, or, sql } from 'drizzle-orm';

import { Set, Year } from '@tcg-cards/db/schema/local/hearthstone';
import type { Year as HearthstoneYear } from '@tcg-cards/model/hearthstone/schema/year';
import { hearthstoneClientLocales, readHearthstoneSetNames } from '@tcg-cards/shared/hearthstone/localization';

import type { LocalDb } from './hsdata-local-db';
import { readHearthstoneYear, readHsdataStrings, resolveSeriesYear, type HearthstoneYearNameSource } from './timeline-source';
import defaultMetadata from './timeline-metadata.json';

/** Identifies the client build, series release dates, and source of each year name. */
interface TimelineImportMetadata {
  seriesBuild: number;
  series:      { setId: string, dbfId: number, type: 'expansion' | 'adventure', date: string }[];
  years:       (Omit<HearthstoneYear, 'names'> & { source: HearthstoneYearNameSource })[];
}

/** Imports the series catalog and named years from a set of local client sources. */
export async function importHearthstoneTimeline(
  source: { hsdata: string, unpack: string, metadata?: TimelineImportMetadata },
  db?: LocalDb,
) {
  const metadata = source.metadata ?? defaultMetadata as TimelineImportMetadata;
  const build = String(metadata.seriesBuild);
  const strings = new Map(await Promise.all(Object.entries(hearthstoneClientLocales).map(async ([directory, locale]) => ([
    locale, await readHsdataStrings(source.hsdata, build, directory, 'GLOBAL'),
  ] as const))));
  const clientSets = new Map((await readHearthstoneSetNames(strings)).map(row => [row.dbfId, row]));
  const years: HearthstoneYear[] = [];
  for (const entry of metadata.years) {
    years.push(await readHearthstoneYear(entry, source.hsdata, source.unpack));
  }
  const series = metadata.series.map(entry => {
    const client = clientSets.get(entry.dbfId);
    if (!client || Object.keys(client.localization).length !== strings.size) {
      throw new Error(`Client build ${build} is missing localized names for ${entry.setId} (DBF ${entry.dbfId}).`);
    }
    const year = resolveSeriesYear(years, entry.date);
    if (!year) {
      throw new Error(`No Hearthstone year covers ${entry.setId}.`);
    }
    return {
      setId:        entry.setId,
      dbfId:        entry.dbfId,
      rawName:      client.name,
      type:         entry.type,
      year:         year.id,
      releaseDate:  entry.date,
      localization: client.localization,
    };
  });

  if (db) {
    await db.transaction(async tx => {
      const existing = await tx.select({ setId: Set.setId, dbfId: Set.dbfId, localization: Set.localization }).from(Set)
        .where(or(inArray(Set.dbfId, series.map(set => set.dbfId)), inArray(Set.setId, series.map(set => set.setId))))
        .for('update');
      const knownIds = new Map(series.map(set => [set.dbfId, set.setId]));
      const byId = new Map(existing.map(set => [set.setId, set]));
      for (const row of existing) {
        if (row.dbfId != null && row.setId !== knownIds.get(row.dbfId)) {
          throw new Error(`Set DBF ${row.dbfId} already belongs to ${row.setId}; resolve the identity before import.`);
        }
      }
      await tx.insert(Year).values(years).onConflictDoUpdate({
        target: Year.id,
        set:    { year: sql`excluded.year`, start: sql`excluded.start`, names: sql`excluded.names`, colors: sql`excluded.colors` },
      });
      for (const set of series) {
        const current = byId.get(set.setId)?.localization;
        await tx.insert(Set).values(set).onConflictDoUpdate({
          target: Set.setId,
          set:    {
            dbfId:        set.dbfId,
            rawName:      set.rawName,
            type:         set.type,
            year:         set.year,
            releaseDate:  set.releaseDate,
            localization: {
              ...current,
              ...Object.fromEntries(Object.entries(set.localization).map(([locale, names]) => [
                locale, { ...current?.[locale], ...names },
              ])),
            },
          },
        });
      }
    });
  }

  return { series: series.length, years: years.length, languages: strings.size, build };
}
