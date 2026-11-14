import { eq, inArray } from 'drizzle-orm';
import { os } from '@orpc/server';
import { z } from 'zod';

import { Format as MagicFormat, LegalityConfig as MagicConfig } from '@tcg-cards/db/schema/local/magic';
import { Format as HearthstoneFormat, LegalityConfig as HearthstoneConfig } from '@tcg-cards/db/schema/local/hearthstone';
import { formats as hearthstoneFormatIds } from '@tcg-cards/model/hearthstone/schema/basic';
import { config, parseConfig, statuses, type Config, type Game } from '@tcg-cards/model/legality/config';
import { formats as magicFormatIds } from '@tcg-cards/model/magic/schema/basic';
import { computeCard } from '@tcg-cards/model/legality/compute';

import { getLocalDb } from '../lib/hearthstone/hsdata-local-db';

const formatItem = z.strictObject({
  formatId: z.string(),
  name:     z.string(),
});

const formatScopeContent = z.strictObject({
  formats: z.array(z.string().min(1)),
});
const formatScopeInput = formatScopeContent;

const overallRuleContent = z.strictObject({
  position: z.number().int().nonnegative(),
  cardIds:  z.array(z.string().min(1)),
  status:   z.string().min(1),
  payload:  z.record(z.string(), z.unknown()).default({}),
});

const formatRuleContent = z.strictObject({
  position: z.number().int().nonnegative(),
  formats:  z.array(z.string().min(1)),
  cardIds:  z.array(z.string().min(1)),
  status:   z.string().min(1),
  payload:  z.record(z.string(), z.unknown()).default({}),
});

const formatScopeId = 'format-scope';

/** One ordered rule stored in a typed row with JSONB content. */
type RuleRow = {
  id:      string;
  kind:    'overall' | 'format';
  content: Record<string, unknown>;
};

/** Reads the available formats for a game's rules. */
async function listFormats(game: Game) {
  const db = getLocalDb();
  if (game === 'magic') {
    const rows = await db.select({ formatId: MagicFormat.formatId, localization: MagicFormat.localization }).from(MagicFormat);
    const names = new Map(rows.map(row => [
      row.formatId,
      row.localization.find(name => name.lang === 'zhs')?.name
      ?? row.localization.find(name => name.lang === 'en')?.name
      ?? row.formatId,
    ]));
    return magicFormatIds.map(formatId => ({ formatId, name: names.get(formatId) ?? formatId }));
  }

  const rows = await db.select({ formatId: HearthstoneFormat.formatId, localization: HearthstoneFormat.localization }).from(HearthstoneFormat);
  const names = new Map(rows.map(row => [
    row.formatId,
    row.localization.find(name => name.lang === 'zhs')?.name
    ?? row.localization.find(name => name.lang === 'en')?.name
    ?? row.formatId,
  ]));
  return hearthstoneFormatIds.map(formatId => ({ formatId, name: names.get(formatId) ?? formatId }));
}

/** Reassembles ordered rules and the selected scope from their JSONB content. */
function toConfig(scope: { content: Record<string, unknown> } | undefined, rows: RuleRow[]): Config {
  const formats = scope ? formatScopeContent.parse(scope.content).formats : [];
  const overallRules = rows
    .filter(row => row.kind === 'overall')
    .map(row => ({ id: row.id, value: overallRuleContent.parse(row.content) }))
    .sort((left, right) => left.value.position - right.value.position)
    .map(({ id, value }) => ({
      id,
      cardIds: value.cardIds,
      status:  value.status,
      payload: value.payload,
    }));
  const rules = rows
    .filter(row => row.kind === 'format')
    .map(row => ({ id: row.id, value: formatRuleContent.parse(row.content) }))
    .sort((left, right) => left.value.position - right.value.position)
    .map(({ id, value }) => ({
      id,
      formats: value.formats,
      cardIds: value.cardIds,
      status:  value.status,
      payload: value.payload,
    }));

  return { formats, overallRules, rules };
}

/** Loads one scope row and ordered rules, filtering directly by kind. */
async function readConfig(game: Game): Promise<Config> {
  const db = getLocalDb();
  if (game === 'magic') {
    const [scope, rows] = await Promise.all([
      db.select({ content: MagicConfig.content })
        .from(MagicConfig)
        .where(eq(MagicConfig.kind, 'format_scope'))
        .limit(1),
      db.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content })
        .from(MagicConfig)
        .where(inArray(MagicConfig.kind, ['overall', 'format'])),
    ]);
    return toConfig(scope[0], rows.map(row => ({
      ...row,
      kind: row.kind as RuleRow['kind'],
    })));
  }

  const [scope, rows] = await Promise.all([
    db.select({ content: HearthstoneConfig.content })
      .from(HearthstoneConfig)
      .where(eq(HearthstoneConfig.kind, 'format_scope'))
      .limit(1),
    db.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content })
      .from(HearthstoneConfig)
      .where(inArray(HearthstoneConfig.kind, ['overall', 'format'])),
  ]);
  return toConfig(scope[0], rows.map(row => ({
    ...row,
    kind: row.kind as RuleRow['kind'],
  })));
}

/** Stores rule order and rule data inside the content JSONB value. */
function toRuleRows(value: Config): RuleRow[] {
  return [
    ...value.overallRules.map((rule, position) => ({
      id:      rule.id,
      kind:    'overall' as const,
      content: {
        position,
        cardIds: rule.cardIds,
        status:  rule.status,
        payload: rule.payload,
      },
    })),
    ...value.rules.map((rule, position) => ({
      id:      rule.id,
      kind:    'format' as const,
      content: {
        position,
        formats: rule.formats,
        cardIds: rule.cardIds,
        status:  rule.status,
        payload: rule.payload,
      },
    })),
  ];
}

/** Writes the current scope and rule rows, deleting rules omitted from the saved configuration. */
async function writeConfig(game: Game, value: Config) {
  const db = getLocalDb();
  const ruleRows = toRuleRows(value);

  if (game === 'magic') {
    await db.transaction(async tx => {
      await tx.insert(MagicConfig).values({
        id:      formatScopeId,
        kind:    'format_scope',
        content: { formats: value.formats },
      }).onConflictDoUpdate({ target: MagicConfig.id, set: { content: { formats: value.formats } } });

      const existing = await tx.select({ id: MagicConfig.id }).from(MagicConfig)
        .where(inArray(MagicConfig.kind, ['overall', 'format']));
      const incomingIds = new Set(ruleRows.map(rule => rule.id));
      const removedIds = existing.filter(row => !incomingIds.has(row.id)).map(row => row.id);
      for (const rule of ruleRows) {
        await tx.insert(MagicConfig).values(rule)
          .onConflictDoUpdate({ target: MagicConfig.id, set: { kind: rule.kind, content: rule.content } });
      }
      if (removedIds.length > 0) {
        // This current-state configuration intentionally has no soft-delete metadata.
        await tx.delete(MagicConfig).where(inArray(MagicConfig.id, removedIds));
      }
    });
    return;
  }

  await db.transaction(async tx => {
    await tx.insert(HearthstoneConfig).values({
      id:      formatScopeId,
      kind:    'format_scope',
      content: { formats: value.formats },
    }).onConflictDoUpdate({ target: HearthstoneConfig.id, set: { content: { formats: value.formats } } });

    const existing = await tx.select({ id: HearthstoneConfig.id }).from(HearthstoneConfig)
      .where(inArray(HearthstoneConfig.kind, ['overall', 'format']));
    const incomingIds = new Set(ruleRows.map(rule => rule.id));
    const removedIds = existing.filter(row => !incomingIds.has(row.id)).map(row => row.id);
    for (const rule of ruleRows) {
      await tx.insert(HearthstoneConfig).values(rule)
        .onConflictDoUpdate({ target: HearthstoneConfig.id, set: { kind: rule.kind, content: rule.content } });
    }
    if (removedIds.length > 0) {
      // This current-state configuration intentionally has no soft-delete metadata.
      await tx.delete(HearthstoneConfig).where(inArray(HearthstoneConfig.id, removedIds));
    }
  });
}

/** Saves only the selected format scope without writing the card rules. */
async function writeFormatScope(game: Game, formats: string[]) {
  const db = getLocalDb();
  const content = { formats };

  if (game === 'magic') {
    await db.insert(MagicConfig).values({ id: formatScopeId, kind: 'format_scope', content })
      .onConflictDoUpdate({ target: MagicConfig.id, set: { content } });
    return;
  }

  await db.insert(HearthstoneConfig).values({ id: formatScopeId, kind: 'format_scope', content })
    .onConflictDoUpdate({ target: HearthstoneConfig.id, set: { content } });
}

/** Exposes configuration editing and unsaved single-card trial for one game. */
export function createLegalityRouter(game: Game) {
  return {
    load: os.output(z.strictObject({
      formats:  z.array(formatItem),
      statuses: z.array(z.string()),
      config,
    })).handler(async () => {
      const formats = await listFormats(game);
      const value = await readConfig(game);
      return {
        formats,
        statuses: [...statuses[game]],
        config:   parseConfig(value, game, formats.map(format => format.formatId)),
      };
    }),
    save: os.input(config).output(config).handler(async ({ input }) => {
      const formats = await listFormats(game);
      const parsed = parseConfig(input, game, formats.map(format => format.formatId));
      await writeConfig(game, parsed);
      return parsed;
    }),
    saveFormats: os.input(formatScopeInput).output(formatScopeInput).handler(async ({ input }) => {
      const availableFormats = await listFormats(game);
      const parsed = parseConfig(
        { formats: input.formats, overallRules: [], rules: [] },
        game,
        availableFormats.map(format => format.formatId),
      );
      await writeFormatScope(game, parsed.formats);
      return { formats: parsed.formats };
    }),
    preview: os.input(z.strictObject({
      cardId: z.string().min(1),
      config,
    })).output(z.strictObject({
      overallStatus:   z.string().nullable(),
      legalities:      z.record(z.string(), z.string()),
      fallbackFormats: z.array(z.string()),
    })).handler(async ({ input }) => {
      const formats = await listFormats(game);
      return computeCard(game, input.cardId, input.config, formats.map(format => format.formatId));
    }),
  };
}
