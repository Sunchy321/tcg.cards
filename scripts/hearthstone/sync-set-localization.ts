#!/usr/bin/env bun

/**
 * Syncs Hearthstone set localization from the game's string tables.
 *
 * Set names are NOT stored in the DBF; they live in GameStrings.cs static maps
 * (TAG_CARD_SET enum -> localization key) combined with the game's string table
 * files (Strings/{locale}/GLOBAL.txt). The key mapping is irregular and must be
 * extracted by decompiling the game assembly with ilspy.
 *
 * Flow:
 *   1. ilspy decompiles `TAG_CARD_SET` (member -> value) and `GameStrings`
 *      (member -> { full/short/initials/mini keys }).
 *   2. Reads `GLOBAL.txt` for all 14 locales.
 *   3. For each enum member, upserts the matching set row by dbfId/rawName
 *      (creating a placeholder row when missing) and overwrites its
 *      `localization` JSONB with the current names.
 *
 * Usage:
 *   bun --env-file=scripts/.env run scripts/hearthstone/sync-set-localization.ts --dry-run
 *   bun --env-file=scripts/.env run scripts/hearthstone/sync-set-localization.ts
 *
 * `--dry-run` prints the would-be updates/creates without touching the DB.
 *
 * Env:
 *   HSDATA_STRINGS_DIR  path to the hsdata `Strings` directory (default:
 *                       ../data/hearthstone/hsdata/Strings)
 *   HEARTHSTONE_ASSEMBLY path to Assembly-CSharp.dll (default:
 *                       /Applications/Hearthstone/Hearthstone.app/Contents/Resources/Data/Managed/Assembly-CSharp.dll)
 *   ILSPYCMD            ilspy binary (default: ilspycmd)
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import { Set } from '@tcg-cards/db/schema/shared/hearthstone/set';
import { hearthstoneClientLocales, parseHearthstoneStrings, readHearthstoneSetNames } from '@tcg-cards/shared/hearthstone/localization';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const STRINGS_DIR = process.env.HSDATA_STRINGS_DIR ?? join(REPO_ROOT, '..', 'data', 'hearthstone', 'hsdata', 'Strings');
/** Placeholder setId convention reused from the hsdata import flow. */
function placeholderSetId(dbfId: number): string {
  return `__hsdata_missing_set_dbf_${dbfId}`;
}

/** Synchronizes the client names into the existing series catalog. */
async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const db = createDb(process.env.DATABASE_URL!);
  const localeDirs = new globalThis.Set(readdirSync(STRINGS_DIR));
  const stringTables = new Map(Object.entries(hearthstoneClientLocales)
    .filter(([directory]) => localeDirs.has(directory))
    .map(([directory, locale]) => [
      locale,
      parseHearthstoneStrings(readFileSync(join(STRINGS_DIR, directory, 'GLOBAL.txt'), 'utf8')),
    ]));
  const members = await readHearthstoneSetNames(stringTables);

  // Locate existing set rows once, keyed by dbfId and rawName.
  const existingRows = await db.select({
    setId:   Set.setId,
    dbfId:   Set.dbfId,
    rawName: Set.rawName,
  }).from(Set);
  const byDbfId = new Map<number, typeof existingRows[number]>();
  const byRawName = new Map<string, typeof existingRows[number]>();
  for (const row of existingRows) {
    if (row.dbfId != null) byDbfId.set(row.dbfId, row);
    if (row.rawName != null) byRawName.set(row.rawName, row);
  }

  let created = 0;
  let updated = 0;

  for (const member of members) {
    const { localization, dbfId } = member;
    const existing = byDbfId.get(dbfId) ?? byRawName.get(member.name);
    const targetSetId = existing?.setId ?? placeholderSetId(dbfId);
    const preview = localization.zhs?.full ?? localization.en?.full ?? '';

    if (dryRun) {
      console.log(`[dry-run] ${existing ? 'update' : 'create'} ${targetSetId} (${member.name}, dbfId ${dbfId}) -> ${preview}`);
      if (existing) updated += 1;
      else created += 1;
      continue;
    }

    if (existing) {
      await db.update(Set)
        .set({ rawName: member.name, localization })
        .where(eq(Set.setId, existing.setId));
      updated += 1;
    } else {
      await db.insert(Set).values({
        setId:         placeholderSetId(dbfId),
        dbfId:         dbfId,
        rawName:       member.name,
        localization,
        type:          'unknown',
        releaseDate:   '',
        cardCountFull: null,
        cardCount:     null,
        group:         null,
      });
      created += 1;
    }
  }

  console.log(`[sync-set-localization] ${members.length} members, ${updated} updated, ${created} created${dryRun ? ' (dry-run)' : ''}`);
  await db.$client.end({ timeout: 1 });
}

await main();
