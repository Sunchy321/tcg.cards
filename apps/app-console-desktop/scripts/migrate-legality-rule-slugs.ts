import { eq, inArray, sql } from 'drizzle-orm';

import { createDb } from '@tcg-cards/db';
import { LegalityConfig as MagicConfig } from '@tcg-cards/db/schema/local/magic';
import { LegalityConfig as HearthstoneConfig } from '@tcg-cards/db/schema/local/hearthstone';
import { ruleSlug } from '@tcg-cards/model/legality/slug';
import { assertUniqueRuleSlugs, defaultRuleSlug } from '@tcg-cards/shared/legality/slug';

type StoredRule = { id: string, kind: string, content: Record<string, unknown> };
type RuleUpdate = { id: string, content: Record<string, unknown> };

const ruleKinds = ['overall', 'format', 'print_overall', 'print', 'scryfall_exception'] as const;
const ruleSlugLockKey = 49102026;

function parseArgs(argv: string[]) {
  const unknown = argv.filter(argument => argument !== '--dry-run' && argument !== '--help');
  if (unknown.length > 0) {
    throw new Error(`Unknown argument: ${unknown[0]}`);
  }
  const dryRun = argv.includes('--dry-run');
  if (argv.includes('--help')) {
    console.log('Usage: bun scripts/migrate-legality-rule-slugs.ts [--dry-run]');
    process.exit(0);
  }
  return { dryRun };
}

function planRuleUpdates(magicRows: StoredRule[], hearthstoneRows: StoredRule[]) {
  const updates: { magic: RuleUpdate[], hearthstone: RuleUpdate[] } = { magic: [], hearthstone: [] };
  const slugs: string[] = [];
  for (const [game, rows] of [['magic', magicRows], ['hearthstone', hearthstoneRows]] as const) {
    for (const row of rows) {
      const currentSlug = row.content.slug;
      const slug = currentSlug == null ? defaultRuleSlug(row.id) : ruleSlug.parse(currentSlug);
      slugs.push(slug);
      if (currentSlug == null) {
        updates[game].push({ id: row.id, content: { ...row.content, slug } });
      }
    }
  }
  assertUniqueRuleSlugs(slugs);
  return updates;
}

async function main() {
  const { dryRun } = parseArgs(process.argv.slice(2));
  const connection = process.env.DESKTOP_LOCAL_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connection) {
    throw new Error('Configure DESKTOP_LOCAL_DATABASE_URL or DATABASE_URL before the migration.');
  }

  const database = createDb(connection);
  try {
    const [magicRows, hearthstoneRows] = await Promise.all([
      database.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content })
        .from(MagicConfig)
        .where(inArray(MagicConfig.kind, ruleKinds)),
      database.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content })
        .from(HearthstoneConfig)
        .where(inArray(HearthstoneConfig.kind, ['overall', 'format'])),
    ]);
    const updates = planRuleUpdates(magicRows, hearthstoneRows);
    console.log(JSON.stringify({
      mode:          dryRun ? 'dry-run' : 'write',
      existingRules: { magic: magicRows.length, hearthstone: hearthstoneRows.length },
      missingSlugs:  { magic: updates.magic.length, hearthstone: updates.hearthstone.length },
    }, null, 2));
    if (dryRun || (updates.magic.length === 0 && updates.hearthstone.length === 0)) {
      return;
    }

    let updatedMagic = 0;
    let updatedHearthstone = 0;
    await database.transaction(async transaction => {
      await transaction.execute(sql`SELECT pg_advisory_xact_lock(${ruleSlugLockKey})`);
      const [currentMagic, currentHearthstone] = await Promise.all([
        transaction.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content })
          .from(MagicConfig)
          .where(inArray(MagicConfig.kind, ruleKinds)),
        transaction.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content })
          .from(HearthstoneConfig)
          .where(inArray(HearthstoneConfig.kind, ['overall', 'format'])),
      ]);
      const currentUpdates = planRuleUpdates(currentMagic, currentHearthstone);
      for (const row of currentUpdates.magic) {
        await transaction.update(MagicConfig).set({ content: row.content }).where(eq(MagicConfig.id, row.id));
        updatedMagic += 1;
      }
      for (const row of currentUpdates.hearthstone) {
        await transaction.update(HearthstoneConfig).set({ content: row.content }).where(eq(HearthstoneConfig.id, row.id));
        updatedHearthstone += 1;
      }
    });
    console.log(JSON.stringify({ updatedMagic, updatedHearthstone, transaction: 'committed' }));
  } finally {
    await database.$client.end();
  }
}

await main();
