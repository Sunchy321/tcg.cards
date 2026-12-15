import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ORPCError, os } from '@orpc/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { Card as MagicCard, CardPart as MagicCardPart, Print as MagicPrint, Format as MagicFormat, LegalityConfig as MagicConfig } from '@tcg-cards/db/schema/local/magic';
import { Card as HearthstoneCard, Format as HearthstoneFormat, LegalityClassificationPool, LegalityClassificationPoolMember, LegalityConfig as HearthstoneConfig, LegalityDerivationRelation } from '@tcg-cards/db/schema/local/hearthstone';
import { Card as YugiohCard, Format as YugiohFormat, LegalityConfig as YugiohConfig } from '@tcg-cards/db/schema/local/yugioh';
import { formats as hearthstoneFormatIds } from '@tcg-cards/model/hearthstone/schema/basic';
import { poolComparisonException } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import { derivationRelation, missingDerivationRelation } from '@tcg-cards/model/hearthstone/schema/legality';
import { comparisonException, comparisonExceptionList } from '@tcg-cards/model/legality/comparison';
import type { ComparisonException } from '@tcg-cards/model/legality/comparison';
import { parseComparisonExceptions } from '@tcg-cards/shared/legality/comparison';
import { config, formatKeywordList, pennyDreadfulNotListedRuleId, payload, printRuleList, ruleStatuses } from '@tcg-cards/model/legality/config';
import type { Config, FormatKeyword, Game } from '@tcg-cards/model/legality/config';
import { parseConfig, parsePrintRules } from '@tcg-cards/shared/legality/config';
import { formats as magicFormatIds } from '@tcg-cards/model/magic/schema/basic';
import { formatGroups as yugiohFormatGroups, initialFormats as yugiohInitialFormats } from '@tcg-cards/model/yugioh/schema/format';
import { computeCardWithPrintRulesAndRuleTrace, computeCardWithRuleTrace } from '@tcg-cards/shared/legality/compute';
import { fields } from '@tcg-cards/model/legality/condition';
import type { Condition, Facts } from '@tcg-cards/model/legality/condition';
import { assertClassificationPoolsExist, conditionReferencesPennyList, derivationConditionMessage } from '@tcg-cards/shared/legality/condition';
import { isYugiohSkillCard } from '@tcg-cards/shared/yugioh/card-type';
import { ruleSlug } from '@tcg-cards/model/legality/slug';
import { assertUniqueRuleSlugs, defaultRuleSlug, RuleSlugValidationError } from '@tcg-cards/shared/legality/slug';

import { getLocalDb } from '../lib/hearthstone/hsdata-local-db';
import { resolveCardNames } from '../lib/hearthstone/card-search';
import { attachHearthstonePoolFacts, currentHearthstoneFacts, hearthstoneFactsAtPatches, magicFormatFacts } from '../lib/legality/bulk';
import type { HearthstoneCardFlags, HearthstoneEntityFact } from '../lib/legality/bulk';
import { addPoolComparisonException, readPoolComparisonExceptions, removePoolComparisonException } from '../lib/legality/hearthstone-comparison';
import { loadHearthstonePoolFacts, loadTrinketPoolMemberIds } from '../lib/legality/hearthstone-pool-facts';
import { loadHearthstoneLegalityHistory, loadImportedHearthstonePatches } from '../lib/legality/hearthstone-history-data';
import { loadMercenaryCardIds } from '../lib/legality/hearthstone-mercenaries';
import { loadCoinSkinCardIds } from '../lib/legality/hearthstone-coins';
import { loadBattlegroundsHeroSkinCardIds } from '../lib/legality/hearthstone-skins';
import { loadHearthstoneDerivation, readDerivationRelations } from '../lib/legality/hearthstone-derivation-data';
import { attachHearthstoneCoreFacts, loadHearthstoneCoreFacts, loadHearthstoneCoreVersions, readHearthstoneEntityFacts } from '../lib/legality/hearthstone-core-versions';
import { latestImportedBuildNumber, unusedBattlegroundsMechanics } from '../lib/legality/hearthstone-history';
import { classificationPoolValidationError, updateExistingClassificationPoolName } from '../lib/legality/classification-pool-rpc';
import { maxCharacteristicManaValue } from '../lib/legality/magic-mana-value';
import { loadReleaseIndex } from '../lib/legality/yugioh-releases';
import { yugiohFormatFacts } from '../lib/legality/yugioh-facts';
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
    source:   z.enum(['announcement', 'trinket']),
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
const ruleSlugLock = {
  magic:       sql`SELECT pg_advisory_xact_lock(${49102026})`,
  hearthstone: sql`SELECT pg_advisory_xact_lock(${49102027})`,
  yugioh:      sql`SELECT pg_advisory_xact_lock(${49102028})`,
};
const magicRuleKinds = new Set(['overall', 'format', 'print_overall', 'print', 'scryfall_exception']);

type StoredRuleRow = { id: string, kind: string, content: Record<string, unknown> };

/** Checks Magic slugs across its card rules, print rules and comparison exceptions. */
function assertMagicRuleSlugs(rows: StoredRuleRow[]) {
  const slugs = rows.filter(row => magicRuleKinds.has(row.kind))
    .map(row => typeof row.content.slug === 'string' ? row.content.slug : defaultRuleSlug(row.id));
  assertUniqueRuleSlugs(slugs);
}

/** Counts local database statements performed while preparing one calculation. */
export type QueryTracking = { onQuery?: () => void };

/** Card facts and Hearthstone entity rows loaded for one trial. */
type CardFactSnapshot = { facts: Facts, hearthstoneEntities: HearthstoneEntityFact[] };

/** Loads the same registered facts a future bulk run will pass to the calculator. */
async function readFacts(
  game: Game,
  cardId: string,
  buildNumber?: number,
  flags: HearthstoneCardFlags = {},
  releases?: Awaited<ReturnType<typeof loadReleaseIndex>>,
): Promise<CardFactSnapshot> {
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

  if (game === 'yugioh') {
    const cards = await db.select({
      id:       YugiohCard.id,
      cid:      YugiohCard.cid,
      typeMain: YugiohCard.typeMain,
      typeSub:  YugiohCard.typeSub,
      ot:       YugiohCard.ot,
    }).from(YugiohCard)
      .where(and(eq(YugiohCard.id, cardId), isNull(YugiohCard.deletedAt))).limit(1);
    const card = cards[0];
    if (!card) {
      throw new Error('找不到这张卡牌');
    }
    const regional = releases?.(card.cid);
    return {
      facts: {
        todayByField: regional?.todayByField,
        card:         {
          ...regional?.card,
          id:       cardId,
          typeMain: card.typeMain,
          typeSub:  card.typeSub,
          skill:    isYugiohSkillCard(card.ot),
        },
        prints: [],
      },
      hearthstoneEntities: [],
    };
  }

  const cards = await db.select({ cardId: HearthstoneCard.cardId }).from(HearthstoneCard)
    .where(eq(HearthstoneCard.cardId, cardId)).limit(1);
  if (!cards[0]) {
    throw new Error('找不到这张卡牌');
  }
  const entities = await readHearthstoneEntityFacts(db, [cardId]);
  return {
    facts:               currentHearthstoneFacts(cardId, entities, buildNumber, flags),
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

  if (game === 'yugioh') {
    tracking?.onQuery?.();
    const rows = await db.select({ formatId: YugiohFormat.formatId, localization: YugiohFormat.localization }).from(YugiohFormat);
    const names = new Map(rows.map(row => [
      row.formatId,
      row.localization.find(name => name.lang === 'zhs')?.name
      ?? row.localization.find(name => name.lang === 'en')?.name
      ?? row.formatId,
    ]));
    const fallbackNames = new Map(yugiohInitialFormats.map(format => [
      format.formatId,
      format.localization.find(name => name.lang === 'zhs')?.name
      ?? format.localization.find(name => name.lang === 'en')?.name
      ?? format.formatId,
    ]));
    return yugiohFormatGroups.flat().map(formatId => ({
      formatId,
      name: names.get(formatId) ?? fallbackNames.get(formatId) ?? formatId,
    }));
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
      if (value.source === 'trinket') {
        // Drop the obsolete rule entry while preserving all authored rules and their order.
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

  if (game === 'yugioh') {
    tracking?.onQuery?.();
    tracking?.onQuery?.();
    const [scope, rows] = await Promise.all([
      db.select({ content: YugiohConfig.content })
        .from(YugiohConfig)
        .where(eq(YugiohConfig.kind, 'format_scope'))
        .limit(1),
      db.select({ id: YugiohConfig.id, kind: YugiohConfig.kind, content: YugiohConfig.content })
        .from(YugiohConfig)
        .where(inArray(YugiohConfig.kind, ['overall', 'format'])),
    ]);
    return toConfig(scope[0], rows.map(row => ({
      ...row,
      kind: row.kind as RuleRow['kind'],
    })), []);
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
    await tx.execute(ruleSlugLock.magic);
    const current = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
    assertMagicRuleSlugs([...current.filter(row => row.kind !== 'scryfall_exception'), ...rows]);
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
      await tx.execute(ruleSlugLock.magic);
      const current = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
      assertMagicRuleSlugs([...current.filter(row => row.kind !== 'overall' && row.kind !== 'format'), ...rows]);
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

  const configTable = game === 'yugioh' ? YugiohConfig : HearthstoneConfig;
  await db.transaction(async tx => {
    await tx.execute(ruleSlugLock[game]);
    await tx.insert(configTable).values({
      id:      formatScopeId,
      kind:    'format_scope',
      content: { formats: value.formats },
    }).onConflictDoUpdate({ target: configTable.id, set: { content: { formats: value.formats } } });

    const existing = await tx.select({ id: configTable.id }).from(configTable)
      .where(inArray(configTable.kind, ['overall', 'format']));
    const incomingIds = new Set(ruleRows.map(rule => rule.id));
    const removedIds = existing.filter(row => !incomingIds.has(row.id)).map(row => row.id);
    for (const rule of ruleRows) {
      await tx.insert(configTable).values(rule)
        .onConflictDoUpdate({ target: configTable.id, set: { kind: rule.kind, content: rule.content } });
    }
    if (removedIds.length > 0) {
      // This current-state configuration intentionally has no soft-delete metadata.
      await tx.delete(configTable).where(inArray(configTable.id, removedIds));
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
    await tx.execute(ruleSlugLock.magic);
    const magicRows = await tx.select({ id: MagicConfig.id, kind: MagicConfig.kind, content: MagicConfig.content }).from(MagicConfig);
    assertMagicRuleSlugs([...magicRows.filter(row => row.kind !== 'print_overall' && row.kind !== 'print'), ...rows]);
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

  const configTable = game === 'yugioh' ? YugiohConfig : HearthstoneConfig;
  await db.insert(configTable).values({ id: formatScopeId, kind: 'format_scope', content })
    .onConflictDoUpdate({ target: configTable.id, set: { content } });
}

/** Saves only Magic's announcement keyword list without touching rule edits. */
async function writeFormatKeywords(keywords: FormatKeyword[]) {
  const db = getLocalDb();
  const content = { keywords };
  await db.insert(MagicConfig).values({ id: formatKeywordsId, kind: 'format_keywords', content })
    .onConflictDoUpdate({ target: MagicConfig.id, set: { content } });
}

const classificationPool = z.strictObject({
  id:      z.uuid(),
  name:    z.string().min(1),
  cardIds: z.array(z.string().min(1)),
});
const saveClassificationPoolInput = z.strictObject({
  id:      z.uuid().optional(),
  name:    z.string().trim().min(1),
  cardIds: z.array(z.string().min(1)),
});
const deleteClassificationPoolInput = z.strictObject({ id: z.uuid() });

/** Loads active named lists and their sorted card members for the Hearthstone editor. */
async function readClassificationPools() {
  const db = getLocalDb();
  const [pools, members] = await Promise.all([
    db.select({ id: LegalityClassificationPool.id, name: LegalityClassificationPool.name })
      .from(LegalityClassificationPool)
      .orderBy(asc(LegalityClassificationPool.name)),
    db.select({ poolId: LegalityClassificationPoolMember.poolId, cardId: LegalityClassificationPoolMember.cardId })
      .from(LegalityClassificationPoolMember)
      .orderBy(asc(LegalityClassificationPoolMember.poolId), asc(LegalityClassificationPoolMember.cardId)),
  ]);
  const membersByPool = new Map<string, string[]>();
  for (const member of members) {
    const cardIds = membersByPool.get(member.poolId) ?? [];
    cardIds.push(member.cardId);
    membersByPool.set(member.poolId, cardIds);
  }
  return {
    pools: pools.map(pool => ({ id: pool.id, name: pool.name, cardIds: membersByPool.get(pool.id) ?? [] })),
  };
}

/** Loads the active list IDs and rejects stale rule references without exposing those IDs. */
async function assertActiveClassificationPoolsExist(value: Config) {
  const db = getLocalDb();
  const pools = await db.select({ id: LegalityClassificationPool.id }).from(LegalityClassificationPool);
  try {
    assertClassificationPoolsExist(value, new Set(pools.map(pool => pool.id)));
  } catch (cause) {
    throw classificationPoolValidationError(cause);
  }
}

/** Replaces one current list and its membership within a single transaction. */
async function saveClassificationPool(input: z.infer<typeof saveClassificationPoolInput>) {
  if (new Set(input.cardIds).size !== input.cardIds.length) {
    throw new Error('名单成员不能重复');
  }
  const id = input.id ?? randomUUID();
  const name = input.name.trim();
  const db = getLocalDb();
  await db.transaction(async tx => {
    const duplicateNames = await tx.select({ id: LegalityClassificationPool.id })
      .from(LegalityClassificationPool)
      .where(eq(LegalityClassificationPool.name, name))
      .limit(1);
    if (duplicateNames[0] && duplicateNames[0].id !== id) {
      throw new Error('名单名称已存在');
    }
    if (input.id == null) {
      await tx.insert(LegalityClassificationPool).values({ id, name });
    } else {
      await updateExistingClassificationPoolName(async () => {
        const updated = await tx.update(LegalityClassificationPool)
          .set({ name })
          .where(eq(LegalityClassificationPool.id, id))
          .returning({ id: LegalityClassificationPool.id });
        return updated.length > 0;
      });
    }

    const currentMembers = await tx.select({ cardId: LegalityClassificationPoolMember.cardId })
      .from(LegalityClassificationPoolMember)
      .where(eq(LegalityClassificationPoolMember.poolId, id));
    const currentCardIds = new Set(currentMembers.map(member => member.cardId));
    const nextCardIds = new Set(input.cardIds);
    const addedCardIds = [...nextCardIds].filter(cardId => !currentCardIds.has(cardId));
    const removedCardIds = [...currentCardIds].filter(cardId => !nextCardIds.has(cardId));
    if (addedCardIds.length > 0) {
      await tx.insert(LegalityClassificationPoolMember).values(addedCardIds.map(cardId => ({ poolId: id, cardId })));
    }
    if (removedCardIds.length > 0) {
      // Hard deletion is intentional because list membership is a current fact with no historical meaning.
      await tx.delete(LegalityClassificationPoolMember).where(and(
        eq(LegalityClassificationPoolMember.poolId, id),
        inArray(LegalityClassificationPoolMember.cardId, removedCardIds),
      ));
    }
  });
  return { id, name, cardIds: [...input.cardIds].sort() };
}

/** Creates Hearthstone-only classification-list procedures. */
function createClassificationPoolProcedures() {
  return {
    loadClassificationPools: os.output(z.strictObject({ pools: z.array(classificationPool) }))
      .handler(readClassificationPools),
    loadTrinketPoolMembers: os.output(z.array(z.strictObject({
      cardId: z.string(),
      name:   z.string(),
    }))).handler(async () => {
      const db = getLocalDb();
      const buildNumber = latestImportedBuildNumber(await loadImportedHearthstonePatches(db));
      if (buildNumber == null) {
        return [];
      }
      const ids = await loadTrinketPoolMemberIds(db, buildNumber);
      const names = new Map((await resolveCardNames(db, ids)).map(card => [card.cardId, card.nameZh ?? card.nameEn]));
      return ids.map(cardId => ({ cardId, name: names.get(cardId) ?? cardId }));
    }),
    saveClassificationPool: os.input(saveClassificationPoolInput).output(classificationPool)
      .handler(async ({ input }) => saveClassificationPool(input)),
    deleteClassificationPool: os.input(deleteClassificationPoolInput).output(z.strictObject({ deleted: z.literal(true) }))
      .handler(async ({ input }) => {
        const db = getLocalDb();
        await db.transaction(async tx => {
          // Hard deletion is intentional because card lists have no historical meaning; missing IDs remain visible to rule validation.
          await tx.delete(LegalityClassificationPool).where(eq(LegalityClassificationPool.id, input.id));
        });
        return { deleted: true as const };
      }),
  };
}

/** Reports an invalid derivation condition so the maintainer can correct the rule. */
function parseEditableConfig(value: unknown, game: Game, formats: string[]): Config {
  try {
    return parseConfig(value, game, formats);
  } catch (cause) {
    if (cause instanceof Error && cause.message === derivationConditionMessage) {
      throw new ORPCError('BAD_REQUEST', { message: derivationConditionMessage });
    }
    throw cause;
  }
}

/** Returns rule slug validation errors to the editor with their original messages. */
const ruleEditor = os.use(async ({ next }) => {
  try {
    return await next();
  } catch (cause) {
    if (cause instanceof RuleSlugValidationError) {
      throw new ORPCError('BAD_REQUEST', { message: cause.message });
    }
    throw cause;
  }
});

/** Exposes configuration editing and unsaved single-card trial for one game. */
function createBaseLegalityRouter(game: Game) {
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
        statuses: [...ruleStatuses[game]],
        fields:   fields[game],
        config:   parseConfig(value, game, formats.map(format => format.formatId)),
      };
    }),
    save: ruleEditor.input(config).output(config).handler(async ({ input }) => {
      const formats = await listFormats(game);
      const parsed = parseEditableConfig(input, game, formats.map(format => format.formatId));
      if (game === 'hearthstone') {
        await assertActiveClassificationPoolsExist(parsed);
      }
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
    savePrintRules: ruleEditor.input(printRuleList).output(printRuleList).handler(async ({ input }) => {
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
    saveComparisonExceptions: ruleEditor.input(comparisonExceptionList).output(comparisonExceptionList).handler(async ({ input }) => {
      if (game !== 'magic') {
        throw new Error('Scryfall comparison exceptions are available only for Magic');
      }
      return writeComparisonExceptions(input);
    }),
    preview: ruleEditor.input(z.strictObject({
      cardId:     z.string().min(1),
      config,
      printRules: printRuleList.optional(),
    })).output(z.strictObject({
      legalities:                 z.union([z.string(), z.record(z.string(), z.string())]),
      fallbackFormats:            z.array(z.string()),
      ruleMatchTrace:             previewRuleMatchTrace,
      unusedMechanics:            z.array(z.string()).optional(),
      missingDerivationRelations: z.array(missingDerivationRelation).optional(),
      pennyList:                  z.strictObject({ fileName: z.string(), unmatchedCount: z.number().int().nonnegative() }).nullable().optional(),
      prints:                     z.array(z.strictObject({
        set:        z.string(),
        number:     z.string(),
        lang:       z.string(),
        source:     z.string(),
        legalities: z.union([z.string(), z.record(z.string(), z.string())]),
      })),
    })).handler(async ({ input }) => {
      const formats = await listFormats(game);
      const availableFormats = formats.map(format => format.formatId);
      const validatedConfig = parseEditableConfig(input.config, game, availableFormats);
      if (game === 'hearthstone') {
        await assertActiveClassificationPoolsExist(validatedConfig);
      }
      const db = getLocalDb();
      const coreVersions = game === 'hearthstone' ? await loadHearthstoneCoreVersions(db) : null;
      const history = coreVersions != null
        ? await loadHearthstoneLegalityHistory(db, validatedConfig.formats, { equivalentCardIds: coreVersions })
        : null;
      const mercenaryCardIds = history != null
        && history.latestImportedBuildNumber != null
        && validatedConfig.formats.includes('mercenaries')
        ? await loadMercenaryCardIds(db, history.latestImportedBuildNumber)
        : null;
      const battlegroundsSkinIds = history?.latestImportedBuildNumber != null
        ? await loadBattlegroundsHeroSkinCardIds(db, history.latestImportedBuildNumber)
        : null;
      const coinSkinIds = history?.latestImportedBuildNumber != null
        ? await loadCoinSkinCardIds(db, history.latestImportedBuildNumber)
        : null;
      const mercenary = {
        mercenaryCollectible:      mercenaryCardIds?.collectible.has(input.cardId) === true,
        mercenarySkin:             mercenaryCardIds?.skins.has(input.cardId) === true,
        mercenarySkillOrEquipment: mercenaryCardIds?.skillOrEquipment.has(input.cardId) === true,
        battlegroundsSkin:         battlegroundsSkinIds?.has(input.cardId) === true,
        coinSkin:                  coinSkinIds?.has(input.cardId) === true,
      };
      const releases = game === 'yugioh' ? await loadReleaseIndex(validatedConfig) : undefined;
      const factSnapshot = await readFacts(game, input.cardId, history?.latestImportedBuildNumber, mercenary, releases);
      const facts = factSnapshot.facts;
      const usesPennyList = validatedConfig.rules.some(rule => !('kind' in rule) && conditionReferencesPennyList(rule.payload.condition));
      const pennySnapshot = game === 'magic' && usesPennyList && validatedConfig.formats.includes('penny')
        ? await loadPennySnapshot(db)
        : null;
      if (game === 'magic') {
        const formatRows = await db.select({ formatId: MagicFormat.formatId, sets: MagicFormat.sets, banlist: MagicFormat.banlist })
          .from(MagicFormat)
          .where(inArray(MagicFormat.formatId, validatedConfig.formats));
        Object.assign(facts, magicFormatFacts(formatRows));
      } else if (game === 'yugioh') {
        const formatRows = await db.select({ formatId: YugiohFormat.formatId, sets: YugiohFormat.sets, banlist: YugiohFormat.banlist })
          .from(YugiohFormat)
          .where(inArray(YugiohFormat.formatId, validatedConfig.formats));
        Object.assign(facts, yugiohFormatFacts(formatRows));
      } else if (history != null && coreVersions != null) {
        Object.assign(facts, history.formatFacts);
        const [poolFactsByCard, coreFacts, derivation] = await Promise.all([
          loadHearthstonePoolFacts(db, [input.cardId], history.patchByFormat.battlegrounds ?? history.latestImportedBuildNumber),
          loadHearthstoneCoreFacts(db, coreVersions, history, undefined, undefined, [input.cardId]),
          loadHearthstoneDerivation(db, validatedConfig, availableFormats, history, undefined, undefined, {
            versions: coreVersions,
            flags:    cardId => ({
              mercenaryCollectible:      mercenaryCardIds?.collectible.has(cardId) === true,
              mercenarySkin:             mercenaryCardIds?.skins.has(cardId) === true,
              mercenarySkillOrEquipment: mercenaryCardIds?.skillOrEquipment.has(cardId) === true,
              battlegroundsSkin:         battlegroundsSkinIds?.has(cardId) === true,
              coinSkin:                  coinSkinIds?.has(cardId) === true,
            }),
          }),
        ]);
        const poolFacts = poolFactsByCard[input.cardId]!;
        const historicalFactsByFormat = hearthstoneFactsAtPatches(
          input.cardId,
          history.patchByFormat,
          history.formatFacts,
          factSnapshot.hearthstoneEntities,
          mercenary,
        );
        const attachedFacts = attachHearthstoneCoreFacts(
          attachHearthstonePoolFacts(facts, historicalFactsByFormat, poolFacts),
          coreFacts.byCard.get(input.cardId),
        );
        return {
          ...computeCardWithRuleTrace(
            game,
            input.cardId,
            validatedConfig,
            availableFormats,
            attachedFacts.facts,
            format => attachedFacts.formatFactsByFormat[format] ?? attachedFacts.facts,
            { derivation: derivation.byFormat },
          ),
          unusedMechanics:            unusedBattlegroundsMechanics(validatedConfig, history.formatFacts.enabledMechanics),
          missingDerivationRelations: derivation.missingRelations,
          pennyList:                  null,
          prints:                     [],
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

type BaseLegalityRouter = ReturnType<typeof createBaseLegalityRouter>;
type ClassificationPoolProcedures = ReturnType<typeof createClassificationPoolProcedures>;
/** Maintenance procedures for the current Hearthstone derivation relations. */
type DerivationProcedures = ReturnType<typeof createDerivationProcedures>;
/** Shared legality operations with Hearthstone-only maintenance where applicable. */
type LegalityRouterFor<G extends Game> = BaseLegalityRouter & (G extends 'hearthstone'
  ? ClassificationPoolProcedures & DerivationProcedures & ReturnType<typeof createPoolComparisonProcedures>
  : object);

/** Exposes Hearthstone's current derivation relations for maintenance. */
function createDerivationProcedures() {
  return {
    listDerivationRelations: os.output(z.array(derivationRelation.extend({ id: z.uuid() })))
      .handler(() => readDerivationRelations(getLocalDb())),
    addDerivationRelation: os.input(derivationRelation).handler(async ({ input }) => {
      const db = getLocalDb();
      if (input.formatId != null && !(await listFormats('hearthstone')).some(format => format.formatId === input.formatId)) {
        throw new ORPCError('BAD_REQUEST', { message: '所选赛制不存在。' });
      }
      await db.insert(LegalityDerivationRelation).values(input).onConflictDoNothing();
    }),
    removeDerivationRelation: os.input(z.object({ id: z.uuid() })).handler(async ({ input }) => {
      // Removing this current relation withdraws it immediately; no historical relation is stored.
      await getLocalDb().delete(LegalityDerivationRelation).where(eq(LegalityDerivationRelation.id, input.id));
    }),
  };
}

/** Exposes Hearthstone's direct-pool acknowledgments for maintenance. */
function createPoolComparisonProcedures() {
  return {
    listPoolComparisonExceptions: os.output(z.array(poolComparisonException))
      .handler(() => readPoolComparisonExceptions(getLocalDb())),
    addPoolComparisonException: os.input(poolComparisonException)
      .handler(({ input }) => addPoolComparisonException(getLocalDb(), input)),
    removePoolComparisonException: os.input(poolComparisonException)
      .handler(({ input }) => removePoolComparisonException(getLocalDb(), input)),
  };
}

/** Adds Hearthstone-only maintenance procedures to the shared legality API. */
export function createLegalityRouter<G extends Game>(game: G): LegalityRouterFor<G> {
  const base = createBaseLegalityRouter(game);
  return (game === 'hearthstone' ? { ...base, ...createClassificationPoolProcedures(), ...createDerivationProcedures(), ...createPoolComparisonProcedures() } : base) as LegalityRouterFor<G>;
}
