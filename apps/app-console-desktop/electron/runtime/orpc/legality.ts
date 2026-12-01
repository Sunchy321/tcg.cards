import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { os } from '@orpc/server';
import { z } from 'zod';

import { Card as MagicCard, CardPart as MagicCardPart, Print as MagicPrint, Format as MagicFormat, LegalityConfig as MagicConfig } from '@tcg-cards/db/schema/local/magic';
import { Card as HearthstoneCard, Entity as HearthstoneEntity, LatestEntity as HearthstoneLatestEntity, Set as HearthstoneSet, Format as HearthstoneFormat, LegalityConfig as HearthstoneConfig } from '@tcg-cards/db/schema/local/hearthstone';
import { formats as hearthstoneFormatIds } from '@tcg-cards/model/hearthstone/schema/basic';
import { comparisonException, comparisonExceptionList } from '@tcg-cards/model/legality/comparison';
import type { ComparisonException } from '@tcg-cards/model/legality/comparison';
import { parseComparisonExceptions } from '@tcg-cards/shared/legality/comparison';
import { config, formatKeywordList, pennyDreadfulNotListedRuleId, payload, printRuleList, statuses } from '@tcg-cards/model/legality/config';
import type { Config, FormatKeyword, Game } from '@tcg-cards/model/legality/config';
import { parseConfig, parsePrintRules } from '@tcg-cards/shared/legality/config';
import { formats as magicFormatIds } from '@tcg-cards/model/magic/schema/basic';
import { computeCardWithPrintRulesAndRuleTrace, computeCardWithRuleTrace } from '@tcg-cards/shared/legality/compute';
import { fields } from '@tcg-cards/model/legality/condition';
import type { Condition, Facts } from '@tcg-cards/model/legality/condition';
import { conditionReferencesPennyList } from '@tcg-cards/shared/legality/condition';
import { ruleSlug } from '@tcg-cards/model/legality/slug';
import { assertUniqueRuleSlugs, defaultRuleSlug } from '@tcg-cards/shared/legality/slug';

import { getLocalDb } from '../lib/hearthstone/hsdata-local-db';
import { hearthstoneFactsAtPatches, magicFormatFacts } from '../lib/legality/bulk';
import type { HearthstoneEntityFact } from '../lib/legality/bulk';
import { loadHearthstoneLegalityHistory } from '../lib/legality/hearthstone-history-data';
import { maxCharacteristicManaValue } from '../lib/legality/magic-mana-value';
import { loadPennySnapshot } from '../lib/legality/penny';
import { magicFormatKeywordMap } from '../lib/magic/announcement/data/format-keywords';

const formatItem = z.strictObject({
  formatId: z.string(),
  name:     z.string(),
});

const formatScopeContent = z.strictObject({
  formats: z.array(z.string().min(1)),
});
const formatScopeInput = formatScopeContent;

const previewRuleMatch = z.strictObject({
  source: z.enum(['overall', 'format', 'announcement', 'default']),
  slug:   z.string(),
});
const previewRuleMatchTrace = z.strictObject({
  overall: previewRuleMatch.nullable(),
  formats: z.record(z.string(), previewRuleMatch),
});

const overallRuleContent = z.strictObject({
  position: z.number().int().nonnegative(),
  slug:     ruleSlug.optional(),
  cardIds:  z.array(z.string().min(1)),
  status:   z.string().min(1),
  payload,
});

const formatRuleContent = z.strictObject({
  position: z.number().int().nonnegative(),
  slug:     ruleSlug.optional(),
  formats:  z.array(z.string().min(1)),
  cardIds:  z.array(z.string().min(1)),
  status:   z.string().min(1),
  payload,
});

const storedFormatRuleContent = z.union([
  formatRuleContent,
  z.strictObject({
    position: z.number().int().nonnegative(),
    slug:     ruleSlug.optional(),
    source:   z.literal('announcement'),
  }),
  z.strictObject({
    position: z.number().int().nonnegative(),
    slug:     ruleSlug.optional(),
    source:   z.literal('penny_dreadful'),
  }),
]);

const formatKeywordContent = z.strictObject({ keywords: formatKeywordList });
const printRuleContent = z.union([
  z.strictObject({
    position: z.number().int().nonnegative(),
    slug:     ruleSlug.optional(),
    mode:     z.literal('overall'),
    payload,
  }),
  z.strictObject({
    position: z.number().int().nonnegative(),
    slug:     ruleSlug.optional(),
    mode:     z.literal('format'),
    format:   z.string().min(1),
    payload,
  }),
  z.strictObject({
    position: z.number().int().nonnegative(),
    slug:     ruleSlug.optional(),
    payload,
  }),
]);
const comparisonExceptionContent = comparisonException.omit({ id: true });

const formatScopeId = 'format-scope';
const formatKeywordsId = 'format-keywords';
const ruleSlugLockKey = 49102026;
const ruleSlugLock = sql`SELECT pg_advisory_xact_lock(${ruleSlugLockKey})`;
const magicRuleKinds = new Set(['overall', 'format', 'print_overall', 'print', 'scryfall_exception']);
const hearthstoneRuleKinds = new Set(['overall', 'format']);

type StoredRuleRow = { id: string, kind: string, content: Record<string, unknown> };

/** Checks slug uniqueness across every stored rule in both games. */
function assertGlobalRuleSlugs(magicRows: StoredRuleRow[], hearthstoneRows: StoredRuleRow[]) {
  const slugs = [...magicRows.filter(row => magicRuleKinds.has(row.kind)), ...hearthstoneRows.filter(row => hearthstoneRuleKinds.has(row.kind))]
    .map(row => typeof row.content.slug === 'string' ? row.content.slug : defaultRuleSlug(row.id));
  assertUniqueRuleSlugs(slugs);
}

/** Counts local database statements performed while preparing one calculation. */
export type QueryTracking = { onQuery?: () => void };

/** Card facts and Hearthstone entity rows loaded for one trial. */
type CardFactSnapshot = { facts: Facts, hearthstoneEntities: HearthstoneEntityFact[] };

/** Loads the same registered facts a future bulk run will pass to the calculator. */
async function readFacts(game: Game, cardId: string): Promise<CardFactSnapshot> {
  const db = getLocalDb();
  if (game === 'magic') {
    const cards = await db.select({ version: MagicCard.version, category: MagicCard.category, manaValue: MagicCard.manaValue })
      .from(MagicCard).where(and(eq(MagicCard.cardId, cardId), isNull(MagicCard.deletedAt))).limit(1);
    const card = cards[0];
    if (!card) {
      throw new Error('找不到这张卡牌');
    }
    const [parts, prints] = await Promise.all([
      db.select({
        partIndex: MagicCardPart.partIndex,
        typeMain:  MagicCardPart.typeMain,
        typeSub:   MagicCardPart.typeSub,
        manaValue: MagicCardPart.manaValue,
        cost:      MagicCardPart.cost,
        text:      MagicCardPart.text,
      })
        .from(MagicCardPart).where(and(eq(MagicCardPart.cardId, cardId), eq(MagicCardPart.version, card.version), isNull(MagicCardPart.deletedAt))),
      db.select({
        set:           MagicPrint.set,
        number:        MagicPrint.number,
        lang:          MagicPrint.lang,
        source:        MagicPrint.source,
        games:         MagicPrint.games,
        rarity:        MagicPrint.rarity,
        releaseDate:   MagicPrint.releaseDate,
        borderColor:   MagicPrint.borderColor,
        securityStamp: MagicPrint.securityStamp,
        printTags:     MagicPrint.printTags,
      })
        .from(MagicPrint).where(and(eq(MagicPrint.cardId, cardId), eq(MagicPrint.version, card.version), isNull(MagicPrint.deletedAt))),
    ]);
    const front = parts.find(part => part.partIndex === 0);
    return {
      facts: {
        card: {
          id:                         cardId,
          category:                   card.category,
          typeMain:                   [...new Set(parts.flatMap(part => part.typeMain))],
          typeSub:                    [...new Set(parts.flatMap(part => part.typeSub ?? []))],
          frontTypeMain:              front?.typeMain ?? [],
          frontTypeSub:               front?.typeSub ?? [],
          maxCharacteristicManaValue: maxCharacteristicManaValue(card.manaValue, parts),
        },
        prints: prints.map(print => ({ ...print })),
      },
      hearthstoneEntities: [],
    };
  }

  const cards = await db.select({ cardId: HearthstoneCard.cardId }).from(HearthstoneCard)
    .where(eq(HearthstoneCard.cardId, cardId)).limit(1);
  if (!cards[0]) {
    throw new Error('找不到这张卡牌');
  }
  const [currentEntity, entities] = await Promise.all([
    db.select({ set: HearthstoneLatestEntity.set, collectible: HearthstoneLatestEntity.collectible })
      .from(HearthstoneLatestEntity)
      .where(eq(HearthstoneLatestEntity.cardId, cardId))
      .limit(1),
    db.select({
      cardId:      HearthstoneEntity.cardId,
      version:     HearthstoneEntity.version,
      set:         HearthstoneEntity.set,
      collectible: HearthstoneEntity.collectible,
      rarity:      HearthstoneEntity.rarity,
      releaseDate: HearthstoneSet.releaseDate,
    })
      .from(HearthstoneEntity)
      .leftJoin(HearthstoneSet, eq(HearthstoneSet.setId, HearthstoneEntity.set))
      .where(eq(HearthstoneEntity.cardId, cardId)),
  ]);
  return {
    facts: {
      card: {
        id:          cardId,
        set:         currentEntity[0]?.set ?? null,
        collectible: currentEntity[0]?.collectible ?? false,
      },
      prints: entities.map(entity => ({ set: entity.set, rarity: entity.rarity, releaseDate: entity.releaseDate })),
    },
    hearthstoneEntities: entities,
  };
}

/** One ordered rule stored in a typed row with JSONB content. */
type RuleRow = {
  id:      string;
  kind:    'overall' | 'format';
  content: Record<string, unknown>;
};

/** Returns the built-in keyword definitions used before any custom list is saved. */
function defaultFormatKeywords(): FormatKeyword[] {
  return Object.entries(magicFormatKeywordMap).map(([keyword, formats]) => ({ keyword, formats: [...formats] }));
}

/** Reads the saved Magic keyword list, falling back to the built-in definitions for old databases. */
export async function readMagicFormatKeywords(): Promise<FormatKeyword[]> {
  const db = getLocalDb();
  const [rows, availableFormats] = await Promise.all([
    db.select({ content: MagicConfig.content })
      .from(MagicConfig)
      .where(eq(MagicConfig.kind, 'format_keywords'))
      .limit(1),
    listFormats('magic'),
  ]);
  const row = rows[0];
  const keywords = row ? formatKeywordContent.parse(row.content).keywords : defaultFormatKeywords();
  return parseConfig({ formats: [], overallRules: [], rules: [], formatKeywords: keywords }, 'magic', availableFormats.map(format => format.formatId)).formatKeywords ?? [];
}

/** Reads the available formats for a game's rules. */
export async function listFormats(game: Game, tracking?: QueryTracking) {
  const db = getLocalDb();
  if (game === 'magic') {
    tracking?.onQuery?.();
    const rows = await db.select({ formatId: MagicFormat.formatId, localization: MagicFormat.localization }).from(MagicFormat);
    const names = new Map(rows.map(row => [
      row.formatId,
      row.localization.find(name => name.lang === 'zhs')?.name
      ?? row.localization.find(name => name.lang === 'en')?.name
      ?? row.formatId,
    ]));
    return magicFormatIds.map(formatId => ({ formatId, name: names.get(formatId) ?? formatId }));
  }

  tracking?.onQuery?.();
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
function toConfig(scope: { content: Record<string, unknown> } | undefined, rows: RuleRow[], formatKeywords: FormatKeyword[] = []): Config {
  const formats = scope ? formatScopeContent.parse(scope.content).formats : [];
  const overallRules = rows
    .filter(row => row.kind === 'overall')
    .map(row => ({ id: row.id, value: overallRuleContent.parse(row.content) }))
    .sort((left, right) => left.value.position - right.value.position)
    .map(({ id, value }) => ({
      id,
      slug:    value.slug ?? defaultRuleSlug(id),
      cardIds: value.cardIds,
      status:  value.status,
      payload: value.payload,
    }));
  const formatRuleValues = rows
    .filter(row => row.kind === 'format')
    .map(row => ({ id: row.id, value: storedFormatRuleContent.parse(row.content) }))
    .sort((left, right) => left.value.position - right.value.position);
  const occupiedSlugs = new Set([
    ...overallRules.map(rule => rule.slug),
    ...formatRuleValues.map(({ id, value }) => value.slug ?? defaultRuleSlug(id)),
  ]);
  const rules: Config['rules'] = [];
  for (const { id, value } of formatRuleValues) {
    if ('source' in value) {
      if (value.source === 'announcement') {
        rules.push({ id, slug: value.slug ?? 'announcement', kind: 'announcement' });
        continue;
      }

      const slug = value.slug ?? 'penny-dreadful';
      let notListedSlug = `${slug}-not-listed`;
      let suffix = 2;
      while (occupiedSlugs.has(notListedSlug)) {
        notListedSlug = `${slug}-not-listed-${suffix}`;
        suffix += 1;
      }
      occupiedSlugs.add(notListedSlug);
      const pennyList: Condition = { kind: 'pennyList' };
      rules.push(
        {
          id,
          slug,
          formats: ['penny'],
          cardIds: [],
          status:  'legal',
          payload: { condition: pennyList },
        },
        {
          id:      pennyDreadfulNotListedRuleId,
          slug:    notListedSlug,
          formats: ['penny'],
          cardIds: [],
          status:  'unavailable',
          payload: { condition: { kind: 'not', child: pennyList } },
        },
      );
      continue;
    }

    rules.push({
      id,
      slug:    value.slug ?? defaultRuleSlug(id),
      formats: value.formats,
      cardIds: value.cardIds,
      status:  value.status,
      payload: value.payload,
    });
  }

  return { formats, overallRules, rules, formatKeywords };
}

/** Loads one game's saved scope and ordered card rules. */
export async function readConfig(game: Game, tracking?: QueryTracking): Promise<Config> {
  const db = getLocalDb();
  if (game === 'magic') {
    tracking?.onQuery?.();
    tracking?.onQuery?.();
    tracking?.onQuery?.();
    const [scope, rows, keywordRows] = await Promise.all([
      db.select({ content: MagicConfig.content })
        .from(MagicConfig)
        .where(eq(MagicConfig.kind, 'format_scope'))
        .limit(1),
      db.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content })
        .from(MagicConfig)
        .where(inArray(MagicConfig.kind, ['overall', 'format'])),
      db.select({ content: MagicConfig.content })
        .from(MagicConfig)
        .where(eq(MagicConfig.kind, 'format_keywords'))
        .limit(1),
    ]);
    const keywords = keywordRows[0] ? formatKeywordContent.parse(keywordRows[0].content).keywords : defaultFormatKeywords();
    return toConfig(scope[0], rows.map(row => ({
      ...row,
      kind: row.kind as RuleRow['kind'],
    })), keywords);
  }

  tracking?.onQuery?.();
  tracking?.onQuery?.();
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
  })), []);
}

/** Reads Magic print rules without validating the complete rule list. */
export async function readStoredPrintRules(tracking?: QueryTracking) {
  const db = getLocalDb();
  tracking?.onQuery?.();
  const rows = await db.select({ id: MagicConfig.id, content: MagicConfig.content })
    .from(MagicConfig)
    .where(inArray(MagicConfig.kind, ['print_overall', 'print']));
  const rules = rows
    .map(row => ({ id: row.id, value: printRuleContent.parse(row.content) }))
    .sort((left, right) => left.value.position - right.value.position)
    .map(({ id, value }) => 'mode' in value
      ? value.mode === 'overall'
        ? { id, slug: value.slug ?? defaultRuleSlug(id), mode: value.mode, payload: value.payload }
        : { id, slug: value.slug ?? defaultRuleSlug(id), mode: value.mode, format: value.format, payload: value.payload }
      : { id, slug: value.slug ?? defaultRuleSlug(id), mode: 'overall' as const, payload: value.payload });

  return rules;
}

/** Reads and validates the saved Magic Scryfall comparison exceptions. */
export async function readStoredComparisonExceptions(tracking?: QueryTracking): Promise<ComparisonException[]> {
  const db = getLocalDb();
  tracking?.onQuery?.();
  const rows = await db.select({ id: MagicConfig.id, content: MagicConfig.content })
    .from(MagicConfig)
    .where(eq(MagicConfig.kind, 'scryfall_exception'))
    .orderBy(asc(MagicConfig.id));

  return parseComparisonExceptions(rows.map(row => ({ id: row.id, ...comparisonExceptionContent.parse(row.content) })));
}

/** Replaces only the saved Magic Scryfall comparison exceptions. */
async function writeComparisonExceptions(value: unknown): Promise<ComparisonException[]> {
  const db = getLocalDb();
  const exceptions = parseComparisonExceptions(value);
  const rows = exceptions.map(item => ({
    id:      item.id,
    kind:    'scryfall_exception' as const,
    content: {
      computedStatus: item.computedStatus,
      scryfallStatus: item.scryfallStatus,
      slug:           item.slug,
      formats:        item.formats,
      payload:        item.payload,
    },
  }));

  await db.transaction(async tx => {
    await tx.execute(ruleSlugLock);
    const current = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
    const hearthstoneRows = await tx.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content }).from(HearthstoneConfig);
    assertGlobalRuleSlugs(
      [...current.filter(row => row.kind !== 'scryfall_exception'), ...rows],
      hearthstoneRows,
    );
    const otherIds = new Set(current.filter(row => row.kind !== 'scryfall_exception').map(row => row.id));
    if (rows.some(row => otherIds.has(row.id))) {
      throw new Error('Comparison exception IDs must be unique across legality settings');
    }

    const existingIds = new Set(current.filter(row => row.kind === 'scryfall_exception').map(row => row.id));
    const incomingIds = new Set(rows.map(row => row.id));
    const removedIds = [...existingIds].filter(id => !incomingIds.has(id));
    for (const row of rows) {
      await tx.insert(MagicConfig).values(row)
        .onConflictDoUpdate({ target: MagicConfig.id, set: { kind: row.kind, content: row.content } });
    }
    if (removedIds.length > 0) {
      // This current-state configuration intentionally has no soft-delete metadata.
      await tx.delete(MagicConfig).where(inArray(MagicConfig.id, removedIds));
    }
  });

  return exceptions;
}

/** Reads and validates Magic print rules for single-card trials. */
async function readPrintRules() {
  const [rules, formats] = await Promise.all([
    readStoredPrintRules(),
    listFormats('magic'),
  ]);
  return parsePrintRules(rules, 'magic', formats.map(format => format.formatId));
}

/** Stores rule order and rule data inside the content JSONB value. */
function toRuleRows(value: Config): RuleRow[] {
  return [
    ...value.overallRules.map((rule, position) => ({
      id:      rule.id,
      kind:    'overall' as const,
      content: {
        position,
        slug:    rule.slug,
        cardIds: rule.cardIds,
        status:  rule.status,
        payload: rule.payload,
      },
    })),
    ...value.rules.map((rule, position) => 'kind' in rule
      ? {
        id:      rule.id,
        kind:    'format' as const,
        content: { position, slug: rule.slug, source: 'announcement' },
      }
      : {
        id:      rule.id,
        kind:    'format' as const,
        content: {
          position,
          slug:    rule.slug,
          formats: rule.formats,
          cardIds: rule.cardIds,
          status:  rule.status,
          payload: rule.payload,
        },
      }),
  ];
}

/** Writes the current scope and rule rows, deleting rules omitted from the saved configuration. */
async function writeConfig(game: Game, value: Config) {
  const db = getLocalDb();
  const ruleRows = toRuleRows(value);

  if (game === 'magic') {
    const rows = [
      ...ruleRows,
      {
        id:      formatKeywordsId,
        kind:    'format_keywords' as const,
        content: { keywords: value.formatKeywords ?? defaultFormatKeywords() },
      },
    ];
    await db.transaction(async tx => {
      await tx.execute(ruleSlugLock);
      const current = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
      const hearthstoneRows = await tx.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content }).from(HearthstoneConfig);
      assertGlobalRuleSlugs(
        [...current.filter(row => row.kind !== 'overall' && row.kind !== 'format'), ...rows],
        hearthstoneRows,
      );
      await tx.insert(MagicConfig).values({
        id:      formatScopeId,
        kind:    'format_scope',
        content: { formats: value.formats },
      }).onConflictDoUpdate({ target: MagicConfig.id, set: { content: { formats: value.formats } } });

      const existing = current.filter(row => ['overall', 'format', 'format_keywords'].includes(row.kind));
      const existingPrintRules = current.filter(row => ['print_overall', 'print', 'scryfall_exception'].includes(row.kind));
      const incomingIds = new Set(rows.map(rule => rule.id));
      if (existingPrintRules.some(rule => incomingIds.has(rule.id))) {
        throw new Error('Legality rule IDs must be unique');
      }
      const removedIds = existing.filter(row => !incomingIds.has(row.id)).map(row => row.id);
      for (const rule of rows) {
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
    await tx.execute(ruleSlugLock);
    const magicRows = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
    const hearthstoneRows = await tx.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content }).from(HearthstoneConfig);
    assertGlobalRuleSlugs(
      magicRows,
      [...hearthstoneRows.filter(row => row.kind !== 'overall' && row.kind !== 'format'), ...ruleRows],
    );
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

/** Saves Magic print rules without changing card or format rules. */
async function writePrintRules(value: unknown) {
  const db = getLocalDb();
  const formats = await listFormats('magic');
  const rules = parsePrintRules(value, 'magic', formats.map(format => format.formatId));
  const rows = rules.map((rule, position) => ({
    id:      rule.id,
    kind:    'print' as const,
    content: {
      position,
      slug:    rule.slug,
      mode:    rule.mode,
      ...(rule.mode === 'format' ? { format: rule.format } : {}),
      payload: rule.payload,
    },
  }));

  await db.transaction(async tx => {
    await tx.execute(ruleSlugLock);
    const magicRows = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
    const hearthstoneRows = await tx.select({ id: HearthstoneConfig.id, kind: HearthstoneConfig.kind, content: HearthstoneConfig.content }).from(HearthstoneConfig);
    assertGlobalRuleSlugs(
      [...magicRows.filter(row => row.kind !== 'print_overall' && row.kind !== 'print'), ...rows],
      hearthstoneRows,
    );
    const existing = await tx.select({ id: MagicConfig.id }).from(MagicConfig)
      .where(inArray(MagicConfig.kind, ['print_overall', 'print']));
    const incomingIds = new Set(rows.map(row => row.id));
    const existingCardRules = await tx.select({ id: MagicConfig.id }).from(MagicConfig)
      .where(inArray(MagicConfig.kind, ['overall', 'format', 'scryfall_exception']));
    if (existingCardRules.some(rule => incomingIds.has(rule.id))) {
      throw new Error('Legality rule IDs must be unique');
    }
    const removedIds = existing.filter(row => !incomingIds.has(row.id)).map(row => row.id);

    for (const row of rows) {
      await tx.insert(MagicConfig).values(row)
        .onConflictDoUpdate({ target: MagicConfig.id, set: { kind: row.kind, content: row.content } });
    }
    if (removedIds.length > 0) {
      // This current-state configuration intentionally has no soft-delete metadata.
      await tx.delete(MagicConfig).where(inArray(MagicConfig.id, removedIds));
    }
  });

  return rules;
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

/** Saves only Magic's announcement keyword list without touching rule edits. */
async function writeFormatKeywords(keywords: FormatKeyword[]) {
  const db = getLocalDb();
  const content = { keywords };
  await db.insert(MagicConfig).values({ id: formatKeywordsId, kind: 'format_keywords', content })
    .onConflictDoUpdate({ target: MagicConfig.id, set: { content } });
}

/** Exposes configuration editing and unsaved single-card trial for one game. */
export function createLegalityRouter(game: Game) {
  return {
    load: os.output(z.strictObject({
      formats:  z.array(formatItem),
      statuses: z.array(z.string()),
      fields:   z.array(z.strictObject({ id: z.string(), label: z.string(), scope: z.enum(['card', 'print']), type: z.enum(['text', 'date', 'list', 'number', 'boolean']) })),
      config,
    })).handler(async () => {
      const formats = await listFormats(game);
      const value = await readConfig(game);
      return {
        formats,
        statuses: [...statuses[game]],
        fields:   fields[game],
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
      const current = await readConfig(game);
      const parsed = parseConfig(
        { ...current, formats: input.formats },
        game,
        availableFormats.map(format => format.formatId),
      );
      await writeFormatScope(game, parsed.formats);
      return { formats: parsed.formats };
    }),
    saveFormatKeywords: os.input(z.strictObject({ formatKeywords: formatKeywordList }))
      .output(z.strictObject({ formatKeywords: formatKeywordList }))
      .handler(async ({ input }) => {
        if (game !== 'magic') {
          throw new Error('Announcement format keywords are available only for Magic');
        }
        const availableFormats = await listFormats('magic');
        const parsed = parseConfig(
          { formats: [], overallRules: [], rules: [], formatKeywords: input.formatKeywords },
          'magic',
          availableFormats.map(format => format.formatId),
        );
        const formatKeywords = parsed.formatKeywords ?? [];
        await writeFormatKeywords(formatKeywords);
        return { formatKeywords };
      }),
    loadPrintRules: os.output(printRuleList).handler(async () => {
      if (game !== 'magic') {
        throw new Error('Print availability rules are available only for Magic');
      }
      return readPrintRules();
    }),
    savePrintRules: os.input(printRuleList).output(printRuleList).handler(async ({ input }) => {
      if (game !== 'magic') {
        throw new Error('Print availability rules are available only for Magic');
      }
      return writePrintRules(input);
    }),
    loadComparisonExceptions: os.output(comparisonExceptionList).handler(async () => {
      if (game !== 'magic') {
        throw new Error('Scryfall comparison exceptions are available only for Magic');
      }
      return readStoredComparisonExceptions();
    }),
    saveComparisonExceptions: os.input(comparisonExceptionList).output(comparisonExceptionList).handler(async ({ input }) => {
      if (game !== 'magic') {
        throw new Error('Scryfall comparison exceptions are available only for Magic');
      }
      return writeComparisonExceptions(input);
    }),
    preview: os.input(z.strictObject({
      cardId:     z.string().min(1),
      config,
      printRules: printRuleList.optional(),
    })).output(z.strictObject({
      legalities:      z.union([z.string(), z.record(z.string(), z.string())]),
      fallbackFormats: z.array(z.string()),
      ruleMatchTrace:  previewRuleMatchTrace,
      pennyList:       z.strictObject({ fileName: z.string(), unmatchedCount: z.number().int().nonnegative() }).nullable().optional(),
      prints:          z.array(z.strictObject({
        set:        z.string(),
        number:     z.string(),
        lang:       z.string(),
        source:     z.string(),
        legalities: z.union([z.string(), z.record(z.string(), z.string())]),
      })),
    })).handler(async ({ input }) => {
      const formats = await listFormats(game);
      const availableFormats = formats.map(format => format.formatId);
      const validatedConfig = parseConfig(input.config, game, availableFormats);
      const factSnapshot = await readFacts(game, input.cardId);
      const facts = factSnapshot.facts;
      const db = getLocalDb();
      const usesPennyList = validatedConfig.rules.some(rule => !('kind' in rule) && conditionReferencesPennyList(rule.payload.condition));
      const pennySnapshot = game === 'magic' && usesPennyList && validatedConfig.formats.includes('penny')
        ? await loadPennySnapshot(db)
        : null;
      if (game === 'magic') {
        const formatRows = await db.select({ formatId: MagicFormat.formatId, sets: MagicFormat.sets, banlist: MagicFormat.banlist })
          .from(MagicFormat)
          .where(inArray(MagicFormat.formatId, validatedConfig.formats));
        Object.assign(facts, magicFormatFacts(formatRows));
      } else {
        const history = await loadHearthstoneLegalityHistory(db, validatedConfig.formats);
        Object.assign(facts, history.formatFacts);
        const formatFactsByFormat = hearthstoneFactsAtPatches(
          input.cardId,
          history.patchByFormat,
          history.formatFacts,
          factSnapshot.hearthstoneEntities,
        );
        return {
          ...computeCardWithRuleTrace(game, input.cardId, validatedConfig, availableFormats, facts, format => formatFactsByFormat[format] ?? facts),
          pennyList: null,
          prints:    [],
        };
      }
      if (game === 'magic') {
        const result = computeCardWithPrintRulesAndRuleTrace(
          game,
          input.cardId,
          validatedConfig,
          availableFormats,
          facts,
          input.printRules ?? await readPrintRules(),
          pennySnapshot ? { pennyCardIds: pennySnapshot.cardIds } : {},
        );
        const prints = facts.prints.map((print, index) => ({
          set:        typeof print.set === 'string' ? print.set : '',
          number:     typeof print.number === 'string' ? print.number : '',
          lang:       typeof print.lang === 'string' ? print.lang : '',
          source:     typeof print.source === 'string' ? print.source : '',
          legalities: result.printLegalities[index] ?? {},
        }));
        return {
          legalities:      result.legalities,
          fallbackFormats: result.fallbackFormats,
          ruleMatchTrace:  result.ruleMatchTrace,
          pennyList:       pennySnapshot ? { fileName: pennySnapshot.fileName, unmatchedCount: pennySnapshot.unmatchedCount } : null,
          prints,
        };
      }

      return {
        ...computeCardWithRuleTrace(game, input.cardId, validatedConfig, availableFormats, facts),
        pennyList: null,
        prints:    [],
      };
    }),
  };
}
