import { canonicalGameStatus } from '@tcg-cards/model/game-change';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { deburr } from 'lodash-es';
import { parse as parseYaml } from 'yaml';

import { createDb } from '@tcg-cards/db';
import {
  Card as MagicCard,
  CardLocalization as MagicCardLocalization,
  CardPart as MagicCardPart,
  CardPartLocalization as MagicCardPartLocalization,
  Format as MagicFormat,
  LegalityConfig,
  Set as MagicSet,
} from '@tcg-cards/db/schema/local/magic';
import { statuses, pennyDreadfulRuleId, pennyDreadfulNotListedRuleId, announcementRuleId } from '@tcg-cards/model/legality/config';
import type { Condition } from '@tcg-cards/model/legality/condition';
import { ruleSlug } from '@tcg-cards/model/legality/slug';
import { formats as magicFormatIds } from '@tcg-cards/model/magic/schema/basic';

type LegacyPattern = string | { set: string };
type LegacyStatus<T> = { format: string | string[], value: T };
type LegacyRule<T> = { status: LegacyStatus<T> | LegacyStatus<T>[], exclusive?: boolean, patterns: LegacyPattern[] };
type PlannedRow = {
  id:      string;
  kind:    'format_scope' | 'overall' | 'format' | 'scryfall_exception';
  content: Record<string, unknown>;
};
type StatusGroup<T> = { value: T, formats: string[] };

const uuidNamespace = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const formatScopeId = 'format-scope';
const basicLandIds = ['plains', 'island', 'swamp', 'mountain', 'forest'];
const nonCardCategories = ['token', 'auxiliary', 'minigame', 'art', 'decklist', 'player', 'advertisement'];
const casualCardTypes = ['conspiracy', 'scheme', 'vanguard', 'plane', 'phenomenon', 'emblem', 'dungeon'];
const stickersFormats = ['legacy', 'vintage', 'duelcommander', 'oathbreaker', 'pauper'];
const alchemyFormats = ['alchemy', 'historic', 'brawl'];

const formatAliases: Record<string, string> = {
  standard_brawl:       'standard-brawl',
  pauper_commander:     'pauper-commander',
  pauper_duelcommander: 'pauper-duelcommander',
  canadian_highlander:  'canadian-highlander',
  leviathan_commander:  'leviathan-commander',
};

const compare = (field: string, operator: Extract<Condition, { kind: 'compare' }>['operator'], value: string | string[]): Condition => ({
  kind: 'compare',
  field,
  operator,
  value,
});
const andCondition = (...children: Condition[]): Condition => children.length === 1 ? children[0]! : { kind: 'and', children };
const orCondition = (...children: Condition[]): Condition => children.length === 1 ? children[0]! : { kind: 'or', children };
const notCondition = (child: Condition): Condition => ({ kind: 'not', child });
const anyPrint = (child: Condition): Condition => ({ kind: 'anyPrint', child });
const allPrint = (child: Condition): Condition => ({ kind: 'allPrint', child });
const containsAny = (field: string, values: string[]): Condition => orCondition(...values.map(value => compare(field, 'contains', value)));

function asArray<T>(value: T | T[]): T[] {
  return Array.isArray(value) ? value : [value];
}

/** Matches the old source's identifier conversion for card-name references. */
function legacyCardIdentifier(value: string): string {
  return deburr(value)
    .trim()
    .toLowerCase()
    .replace(/ \/\/ /g, '____')
    .replace(/\/(?!mog$)/, '____')
    .replace(/[^a-z0-9]/g, '_');
}

/** Creates an RFC 4122 UUID v5 from a fixed namespace and source identity. */
function uuidV5(sourceIdentity: string): string {
  const namespace = Buffer.from(uuidNamespace.replaceAll('-', ''), 'hex');
  const digest = createHash('sha1').update(namespace).update(sourceIdentity).digest();
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Converts a stable source identity into the rule's editable slug. */
function slugFromSourceIdentity(sourceIdentity: string): string {
  const slug = sourceIdentity.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return ruleSlug.parse(slug);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value != null && typeof value === 'object') {
    return `{${Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function readYaml<T>(path: string): T {
  return parseYaml(readFileSync(path, 'utf8')) as T;
}

function parseArgs(argv: string[]) {
  let sourceRoot = resolve(import.meta.dir, '../../../../source');
  let dryRun = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;
    if (argument === '--dry-run') {
      dryRun = true;
    } else if (argument === '--source-root') {
      const next = argv[index + 1];
      if (!next) throw new Error('--source-root requires a directory.');
      sourceRoot = resolve(next);
      index += 1;
    } else if (argument.startsWith('--source-root=')) {
      sourceRoot = resolve(argument.slice('--source-root='.length));
    } else if (argument === '--help') {
      console.log('Usage: bun scripts/migrate-legacy-magic-legality.ts [--source-root DIR] [--dry-run]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return { sourceRoot, dryRun };
}

function makeIdentityMaps(
  cards: { cardId: string, name: string }[],
  localizations: { cardId: string, name: string }[],
  parts: { cardId: string, name: string }[],
  partLocalizations: { cardId: string, name: string }[],
) {
  const idsByIdentifier = new Map<string, Set<string>>();
  const idsByCardIdIdentifier = new Map<string, Set<string>>();
  const add = (name: string, cardId: string) => {
    const identifier = legacyCardIdentifier(name);
    if (!identifier) return;
    const ids = idsByIdentifier.get(identifier) ?? new Set<string>();
    ids.add(cardId);
    idsByIdentifier.set(identifier, ids);
  };
  for (const card of cards) {
    add(card.cardId, card.cardId);
    add(card.name, card.cardId);
    const identifier = legacyCardIdentifier(card.cardId);
    const ids = idsByCardIdIdentifier.get(identifier) ?? new Set<string>();
    ids.add(card.cardId);
    idsByCardIdIdentifier.set(identifier, ids);
  }
  for (const localization of localizations) {
    add(localization.name, localization.cardId);
  }
  for (const part of parts) {
    add(part.name, part.cardId);
  }
  for (const localization of partLocalizations) {
    add(localization.name, localization.cardId);
  }
  return { idsByIdentifier, idsByCardIdIdentifier };
}

function buildMigration(sourceRoot: string, input: {
  cards:             { cardId: string, name: string }[];
  localizations:     { cardId: string, name: string }[];
  parts:             { cardId: string, name: string }[];
  partLocalizations: { cardId: string, name: string }[];
  setIds:            Set<string>;
  formatIds:         string[];
  formats:           { formatId: string, sets: string[] | null }[];
}, options: { releaseFilteredPrints?: boolean, groupFormatSetRules?: boolean, includeSlugs?: boolean } = {}) {
  const releaseFilteredPrints = options.releaseFilteredPrints ?? true;
  const groupFormatSetRules = options.groupFormatSetRules ?? true;
  const includeSlugs = options.includeSlugs ?? true;
  const slugContent = (sourceIdentity: string, slug?: string) => includeSlugs ? { slug: slug ?? slugFromSourceIdentity(sourceIdentity) } : {};
  const dataRoot = join(sourceRoot, 'packages/common/data/magic/legality');
  const ruleDir = join(dataRoot, 'rule');
  const setDir = join(dataRoot, 'set');
  const mismatchDir = join(dataRoot, 'scryfall-mismatch');
  const { idsByIdentifier: aliases, idsByCardIdIdentifier: cardIdAliases } = makeIdentityMaps(input.cards, input.localizations, input.parts, input.partLocalizations);
  const preservedLegacyCardIds: { source: string, name: string, cardId: string }[] = [];
  const unknownSets: { source: string, set: string }[] = [];
  const unknownFormats = new Set<string>();
  const invalidStatuses: { source: string, status: string }[] = [];
  const cardReferences = { total: 0, mapped: 0, preservedLegacyIds: 0 };
  const setReferences = { total: 0, mapped: 0 };

  const resolveCard = (name: string, source: string): string[] | null => {
    cardReferences.total += 1;
    const identifier = legacyCardIdentifier(name);
    const exactCardIds = cardIdAliases.get(identifier);
    if (exactCardIds?.size === 1) {
      cardReferences.mapped += 1;
      return [...exactCardIds];
    }
    const matches = aliases.get(identifier);
    if (matches?.size) {
      cardReferences.mapped += 1;
      return [...matches].sort();
    }
    // Preserve the legacy identifier rather than applying a rebalanced name to
    // its base card when the local catalog has no corresponding entity.
    preservedLegacyCardIds.push({ source, name, cardId: identifier });
    cardReferences.preservedLegacyIds += 1;
    return [identifier];
  };

  const resolveSet = (set: string, source: string): string | null => {
    setReferences.total += 1;
    if (input.setIds.has(set)) {
      setReferences.mapped += 1;
      return set;
    }
    unknownSets.push({ source, set });
    // Legacy set rules compare the source code directly with print.set, so
    // this value is intentionally preserved even when the set catalog omits it.
    setReferences.mapped += 1;
    return set;
  };

  const formatMap = (oldId: string, source: string): string | null => {
    if (oldId === '*') return '*';
    const mapped = formatAliases[oldId] ?? oldId;
    if (!input.formatIds.includes(mapped)) {
      unknownFormats.add(`${source}: ${oldId} → ${mapped}`);
      return null;
    }
    return mapped;
  };

  const formatIdsByStatus = <T>(entries: LegacyStatus<T>[], source: string): Map<string, T | null> => {
    const statusByFormat = new Map<string, T | null>();
    for (const entry of entries) {
      for (const oldId of asArray(entry.format)) {
        const formatId = formatMap(oldId, source);
        if (formatId != null) statusByFormat.set(formatId, entry.value as T | null);
      }
    }
    return statusByFormat;
  };

  const formatStatusGroups = <T>(statusByFormat: Map<string, T | null>): StatusGroup<T>[] => {
    const groups = new Map<string, StatusGroup<T>>();
    for (const formatId of input.formatIds) {
      const value = statusByFormat.has(formatId) ? statusByFormat.get(formatId) : statusByFormat.get('*');
      if (value == null) continue;
      const key = canonicalJson(value);
      const group = groups.get(key) ?? { value, formats: [] };
      group.formats.push(formatId);
      groups.set(key, group);
    }
    return [...groups.values()];
  };

  const compilePatterns = (patterns: LegacyPattern[], source: string) => {
    const cardIds = new Set<string>();
    const setIds = new Set<string>();
    for (const pattern of patterns) {
      if (typeof pattern === 'string') {
        const resolvedCardIds = resolveCard(pattern, source);
        if (resolvedCardIds != null) resolvedCardIds.forEach(cardId => cardIds.add(cardId));
      } else if (pattern && typeof pattern.set === 'string') {
        const setId = resolveSet(pattern.set, source);
        if (setId != null) setIds.add(setId);
      } else {
        throw new Error(`Unsupported source pattern in ${source}`);
      }
    }
    return { cardIds: [...cardIds], setIds: [...setIds] };
  };

  const basicIds = basicLandIds.flatMap(id => resolveCard(id, 'fixed:basic-land-exclusion') ?? []);
  const patternCondition = (patterns: { cardIds: string[], setIds: string[] }, excludeBasicLands: boolean): Condition | undefined => {
    const pieces: Condition[] = [];
    if (patterns.cardIds.length > 0) {
      pieces.push(compare('card.id', 'in', patterns.cardIds));
    }
    if (patterns.setIds.length > 0) {
      const setMatch = anyPrint(compare('print.set', 'in', patterns.setIds));
      pieces.push(excludeBasicLands && basicIds.length > 0
        ? andCondition(setMatch, compare('card.id', 'notIn', basicIds))
        : setMatch);
    }
    return pieces.length === 0 ? undefined : orCondition(...pieces);
  };

  const allowedStatuses = new Set<string>(statuses.magic);
  const validateStatus = (status: string, source: string) => {
    if (!allowedStatuses.has(status)) invalidStatuses.push({ source, status });
  };
  const formatRules: PlannedRow[] = [];
  const overallRules: PlannedRow[] = [];
  const comparisonRows: PlannedRow[] = [];
  const pushRule = (sourceIdentity: string, formats: string[], status: string, patterns: { cardIds: string[], setIds: string[] }, condition?: Condition, slug?: string) => {
    validateStatus(status, sourceIdentity);
    const compiledCondition = condition ?? patternCondition(patterns, true);
    formatRules.push({
      id:      uuidV5(`magic-legality:${sourceIdentity}`),
      kind:    'format',
      content: {
        position: formatRules.length,
        ...slugContent(sourceIdentity, slug),
        formats,
        cardIds:  compiledCondition ? [] : patterns.cardIds,
        status,
        payload:  compiledCondition ? { condition: compiledCondition } : {},
      },
    });
  };

  const ruleFileNames = readdirSync(ruleDir).filter(fileName => fileName.endsWith('.yml'));
  const ruleSourceFiles = ruleFileNames.length;
  let emptyRuleFiles = 0;

  // The old algorithm checks card-wide release and category rules before formats.
  overallRules.push({
    id:      uuidV5('magic-legality:dynamic:not-released'),
    kind:    'overall',
    content: {
      position: overallRules.length,
      ...slugContent('dynamic:not-released'),
      cardIds:  [],
      status:   'unavailable',
      payload:  { condition: notCondition(anyPrint(compare('print.releaseDate', 'lteToday', ''))) },
    },
  });
  overallRules.push({
    id:      uuidV5('magic-legality:dynamic:non-card'),
    kind:    'overall',
    content: {
      position: overallRules.length,
      ...slugContent('dynamic:non-card'),
      cardIds:  [],
      status:   'unavailable',
      payload:  { condition: compare('card.category', 'in', nonCardCategories) },
    },
  });

  const gleemoxIds = resolveCard('Gleemox', 'fixed:gleemox');
  if (gleemoxIds?.length) {
    pushRule('fixed:gleemox', [], 'banned', { cardIds: gleemoxIds, setIds: [] });
  }
  const pennyListCondition: Condition = { kind: 'pennyList' };
  formatRules.push({
    id:      pennyDreadfulRuleId,
    kind:    'format',
    content: {
      position: formatRules.length,
      ...slugContent('penny-dreadful'),
      formats:  ['penny'],
      cardIds:  [],
      status:   'legal',
      payload:  { condition: pennyListCondition },
    },
  });
  formatRules.push({
    id:      pennyDreadfulNotListedRuleId,
    kind:    'format',
    content: {
      position: formatRules.length,
      ...slugContent('penny-dreadful-not-listed'),
      formats:  ['penny'],
      cardIds:  [],
      status:   'unavailable',
      payload:  { condition: { kind: 'not', child: pennyListCondition } },
    },
  });

  for (const fileName of ruleFileNames) {
    const source = `rule/${fileName}`;
    const yaml = readYaml<LegacyRule<string>>(join(ruleDir, fileName));
    if (!Array.isArray(yaml.patterns) || yaml.patterns.length === 0) {
      emptyRuleFiles += 1;
      continue;
    }
    const patterns = compilePatterns(yaml.patterns, source);
    const statusByFormat = formatIdsByStatus(asArray(yaml.status), source);
    for (const group of formatStatusGroups(statusByFormat)) {
      pushRule(`legacy:${fileName}:status:${String(group.value)}`, group.formats, canonicalGameStatus(String(group.value)), patterns);
    }
    if (yaml.exclusive) {
      const explicitFormats = [...statusByFormat.keys()].filter(formatId => formatId !== '*' && input.formatIds.includes(formatId));
      if (explicitFormats.length > 0) {
        pushRule(`legacy:${fileName}:exclusive`, explicitFormats, 'unavailable', { cardIds: [], setIds: [] });
      }
    }
  }

  const alchemyCards = readYaml<string[]>(join(dataRoot, 'alchemy.yml'));
  const alchemyIds = alchemyCards.flatMap(name => resolveCard(name, 'alchemy.yml') ?? []);
  if (alchemyIds.length > 0) {
    pushRule('dynamic:alchemy-base', alchemyFormats.map(id => formatMap(id, 'dynamic:alchemy-base')).filter((id): id is string => id != null), 'unavailable', { cardIds: alchemyIds, setIds: [] });
    const alchemyVariants = alchemyCards.flatMap(name => resolveCard(name.split(' // ').map(part => `A-${part}`).join(' // '), 'dynamic:alchemy-variants') ?? []);
    const notAlchemyFormats = input.formatIds.filter(formatId => !['alchemy', 'historic', 'brawl'].includes(formatId));
    if (alchemyVariants.length > 0) {
      pushRule('dynamic:alchemy-variants', notAlchemyFormats, 'unavailable', { cardIds: alchemyVariants, setIds: [] });
    }
  }

  const setFileNames = readdirSync(setDir).filter(fileName => fileName.endsWith('.yml'));
  const setLists = new Map<string, string[]>();
  for (const fileName of setFileNames) {
    const listName = fileName.slice(0, -4);
    const source = `set/${fileName}`;
    const values = readYaml<string[]>(join(setDir, fileName));
    setLists.set(listName, values.map(setId => resolveSet(setId, source)).filter((setId): setId is string => setId != null));
  }
  const informalSets = setLists.get('informal') ?? [];
  const specialSets = setLists.get('special') ?? [];
  const mtgaSets = setLists.get('mtga') ?? [];
  const pauperExclusiveSets = [...new Set([...mtgaSets, ...(setLists.get('pauper-exclusive') ?? [])])];
  const pauperCommanderExclusiveSets = setLists.get('pauper-commander-exclusive') ?? [];
  const releasedPrint = compare('print.releaseDate', 'lteToday', '');
  const futurePrint = compare('print.releaseDate', 'gtToday', '');

  const mtgaExclusiveSetFormats = input.formatIds.filter(formatId => ![
    'alchemy', 'historic', 'brawl', 'timeless', 'competitive-brawl', 'gladiator',
  ].includes(formatId));
  // Preserve the deterministic rule ID while exposing its corrected meaning as the slug.
  pushRule('dynamic:not-on-mtga', mtgaExclusiveSetFormats, 'unavailable', { cardIds: [], setIds: [] }, allPrint(orCondition(
    ...(releaseFilteredPrints ? [futurePrint] : []),
    compare('print.set', 'in', mtgaSets),
  )), 'mtga-exclusive-sets');

  const allUncard = allPrint(orCondition(
    ...(releaseFilteredPrints ? [futurePrint] : []),
    compare('print.set', 'in', [...informalSets, ...specialSets]),
    compare('print.securityStamp', 'eq', 'acorn'),
    compare('print.borderColor', 'eq', 'silver'),
  ));
  const uncardMark = orCondition(
    anyPrint(compare('print.set', 'in', informalSets)),
    anyPrint(compare('print.securityStamp', 'eq', 'acorn')),
    anyPrint(compare('print.borderColor', 'eq', 'silver')),
  );
  const hasUncardMark = releaseFilteredPrints
    ? anyPrint(andCondition(releasedPrint, orCondition(
      compare('print.set', 'in', informalSets),
      compare('print.securityStamp', 'eq', 'acorn'),
      compare('print.borderColor', 'eq', 'silver'),
    )))
    : uncardMark;
  pushRule('dynamic:un-card', [], 'unavailable', { cardIds: [], setIds: [] }, andCondition(allUncard, hasUncardMark));

  formatRules.push({
    id:      announcementRuleId,
    kind:    'format',
    content: { position: formatRules.length, ...slugContent('announcement'), source: 'announcement' },
  });

  pushRule('dynamic:casual-type', [], 'unavailable', { cardIds: [], setIds: [] }, containsAny('card.typeMain', casualCardTypes));
  pushRule('dynamic:stickers-attractions', stickersFormats.map(id => formatMap(id, 'dynamic:stickers-attractions')).filter((id): id is string => id != null), 'unavailable', { cardIds: [], setIds: [] }, orCondition(
    containsAny('card.typeMain', ['stickers']),
    containsAny('card.typeSub', ['attraction']),
  ));
  pushRule('dynamic:explorer-not-in-common', ['explorer'], 'unavailable', { cardIds: [], setIds: [] }, orCondition(
    { kind: 'formatStatus', format: 'timeless', status: 'unavailable' },
    { kind: 'formatStatus', format: 'pioneer', status: 'unavailable' },
  ));

  const formatSetRuleFormats = input.formatIds.filter(formatId => formatId !== 'explorer'
    && input.formats.some(item => item.formatId === formatId && item.sets != null));
  if (groupFormatSetRules && formatSetRuleFormats.length > 0) {
    const inFormatSets = releaseFilteredPrints
      ? anyPrint(andCondition(releasedPrint, compare('print.set', 'inFormatSets', '')))
      : anyPrint(compare('print.set', 'inFormatSets', ''));
    pushRule('dynamic:format-set', formatSetRuleFormats, 'unavailable', { cardIds: [], setIds: [] }, notCondition(inFormatSets));
  } else if (formatSetRuleFormats.length > 0) {
    const inFormatSets = releaseFilteredPrints
      ? anyPrint(andCondition(releasedPrint, compare('print.set', 'inFormatSets', '')))
      : anyPrint(compare('print.set', 'inFormatSets', ''));
    for (const formatId of formatSetRuleFormats) {
      pushRule(`dynamic:format-set:${formatId}`, [formatId], 'unavailable', { cardIds: [], setIds: [] }, notCondition(inFormatSets));
    }
  }

  pushRule('dynamic:pauper-no-common', ['pauper'], 'unavailable', { cardIds: [], setIds: [] }, notCondition(anyPrint(andCondition(
    ...(releaseFilteredPrints ? [releasedPrint] : []),
    compare('print.set', 'notIn', pauperExclusiveSets),
    compare('print.rarity', 'eq', 'common'),
  ))));

  const commanderCandidate = orCondition(
    andCondition(
      compare('card.frontTypeMain', 'contains', 'creature'),
      notCondition(compare('card.frontTypeMain', 'contains', 'land')),
    ),
    compare('card.frontTypeSub', 'contains', 'background'),
  );
  const pauperCommanderCommon = anyPrint(andCondition(
    ...(releaseFilteredPrints ? [releasedPrint] : []),
    compare('print.set', 'notIn', pauperCommanderExclusiveSets),
    compare('print.rarity', 'eq', 'common'),
  ));
  const pauperCommanderUncommon = anyPrint(andCondition(
    ...(releaseFilteredPrints ? [releasedPrint] : []),
    compare('print.set', 'notIn', pauperCommanderExclusiveSets),
    compare('print.rarity', 'eq', 'uncommon'),
  ));
  const pauperCommanderFormats = ['pauper-commander', 'pauper-duelcommander'];
  pushRule('dynamic:pauper-commander-no-rarity', pauperCommanderFormats, 'unavailable', { cardIds: [], setIds: [] }, andCondition(
    commanderCandidate,
    notCondition(orCondition(pauperCommanderCommon, pauperCommanderUncommon)),
  ));
  pushRule('dynamic:pauper-regular-no-common', pauperCommanderFormats, 'unavailable', { cardIds: [], setIds: [] }, andCondition(
    notCondition(commanderCandidate),
    notCondition(pauperCommanderCommon),
  ));

  const mismatchFileNames = readdirSync(mismatchDir).filter(fileName => fileName.endsWith('.yml'));
  const addComparison = (sourceIdentity: string, computedStatus: string, scryfallStatus: string, formats: string[], condition?: Condition) => {
    validateStatus(computedStatus, sourceIdentity);
    comparisonRows.push({
      id:      uuidV5(`magic-legality:${sourceIdentity}`),
      kind:    'scryfall_exception',
      content: {
        ...slugContent(sourceIdentity),
        computedStatus,
        scryfallStatus,
        formats,
        payload: condition ? { condition } : {},
      },
    });
  };

  const pauperCommanderLegacyCondition = andCondition(
    anyPrint(compare('print.rarity', 'eq', 'uncommon')),
    orCondition(
      compare('card.frontTypeMain', 'contains', 'creature'),
      compare('card.frontTypeSub', 'contains', 'background'),
    ),
  );
  addComparison('legacy-comparison:commander-game-changer', 'game-changer', 'legal', ['commander']);
  addComparison('legacy-comparison:pauper-commander-uncommon', 'legal', 'unavailable', ['pauper-commander'], pauperCommanderLegacyCondition);

  for (const fileName of mismatchFileNames) {
    const source = `scryfall-mismatch/${fileName}`;
    const yaml = readYaml<LegacyRule<[string, string]>>(join(mismatchDir, fileName));
    if (!Array.isArray(yaml.patterns) || yaml.patterns.length === 0) continue;
    const patterns = compilePatterns(yaml.patterns, source);
    const condition = patternCondition(patterns, true);
    const statusByFormat = formatIdsByStatus(asArray(yaml.status), source);
    const statusGroups = new Map<string, { pair: [string, string], formats: string[] }>();
    for (const formatId of input.formatIds) {
      const inputPair = statusByFormat.has(formatId) ? statusByFormat.get(formatId) : statusByFormat.get('*');
      if (!inputPair) continue;
      const pair: [string, string] = [canonicalGameStatus(inputPair[0]), inputPair[1]];
      validateStatus(pair[0], source);
      const key = canonicalJson(pair);
      const group = statusGroups.get(key) ?? { pair, formats: [] };
      group.formats.push(formatId);
      statusGroups.set(key, group);
    }
    for (const [index, group] of [...statusGroups.values()].entries()) {
      addComparison(`legacy:${fileName}:pair:${index}:${group.pair[0]}:${group.pair[1]}`, group.pair[0], group.pair[1], group.formats, condition);
    }
  }

  const rows: PlannedRow[] = [
    { id: formatScopeId, kind: 'format_scope', content: { formats: input.formatIds } },
    ...overallRules,
    ...formatRules,
    ...comparisonRows,
  ];
  const duplicateIds = [...new Set(rows.map(row => row.id).filter((id, index, all) => all.indexOf(id) !== index))];
  const slugs = rows.flatMap(row => row.kind !== 'format_scope' && typeof row.content.slug === 'string' ? [row.content.slug] : []);
  const duplicateSlugs = [...new Set(slugs.filter((slug, index, all) => all.indexOf(slug) !== index))];

  return {
    rows,
    summary: {
      sourceFiles: {
        rules:                ruleSourceFiles,
        nonEmptyRules:        ruleSourceFiles - emptyRuleFiles,
        skippedEmptyRules:    emptyRuleFiles,
        sets:                 setFileNames.length,
        comparisonExceptions: mismatchFileNames.length,
      },
      mappedReferences: {
        cards:   cardReferences,
        sets:    setReferences,
        formats: input.formatIds.length,
      },
      legacySetCodesAbsentFromCatalog: unknownSets,
      preservedLegacyCardIds,
      rows:                            {
        formatScope:          1,
        overall:              overallRules.length,
        format:               formatRules.length,
        comparisonExceptions: comparisonRows.length,
        total:                rows.length,
      },
    },
    problems: {
      unknownFormats: [...unknownFormats],
      invalidStatuses,
      duplicateIds,
      duplicateSlugs,
    },
  };
}

function compareExistingRows(existing: { id: string, kind: string, content: Record<string, unknown> }[], expected: PlannedRow[]) {
  const expectedById = new Map(expected.map(row => [row.id, row]));
  if (existing.length === expected.length && existing.every(row => {
    const target = expectedById.get(row.id);
    return target != null && row.kind === target.kind && canonicalJson(row.content) === canonicalJson(target.content);
  })) {
    return { state: 'identical' as const, conflicts: [] as string[] };
  }
  if (existing.length === 0) {
    return { state: 'empty' as const, conflicts: [] as string[] };
  }
  const conflicts = existing.map(row => {
    const target = expectedById.get(row.id);
    if (!target) return `${row.id}: unexpected existing row (${row.kind})`;
    if (row.kind !== target.kind) return `${row.id}: expected ${target.kind}, found ${row.kind}`;
    if (canonicalJson(row.content) !== canonicalJson(target.content)) return `${row.id}: content differs from migration target`;
    return null;
  }).filter((value): value is string => value != null);
  if (existing.length !== expected.length && conflicts.length === 0) {
    conflicts.push(`row count differs: expected ${expected.length}, found ${existing.length}`);
  }
  return { state: 'conflict' as const, conflicts };
}

async function main() {
  const { sourceRoot, dryRun } = parseArgs(process.argv.slice(2));
  const connection = process.env.DESKTOP_LOCAL_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!connection) {
    throw new Error('Configure DESKTOP_LOCAL_DATABASE_URL or DATABASE_URL before running the migration.');
  }

  const database = createDb(connection);
  try {
    const [cards, localizations, parts, partLocalizations, sets, formats, existingRows] = await Promise.all([
      database.select({ cardId: MagicCard.cardId, name: MagicCard.name }).from(MagicCard).where(isNull(MagicCard.deletedAt)),
      database.select({ cardId: MagicCardLocalization.cardId, name: MagicCardLocalization.name })
        .from(MagicCardLocalization)
        .where(and(eq(MagicCardLocalization.locale, 'en'), isNull(MagicCardLocalization.deletedAt))),
      database.select({ cardId: MagicCardPart.cardId, name: MagicCardPart.name }).from(MagicCardPart).where(isNull(MagicCardPart.deletedAt)),
      database.select({ cardId: MagicCardPartLocalization.cardId, name: MagicCardPartLocalization.name })
        .from(MagicCardPartLocalization)
        .where(and(eq(MagicCardPartLocalization.locale, 'en'), isNull(MagicCardPartLocalization.deletedAt))),
      database.select({ setId: MagicSet.setId }).from(MagicSet),
      database.select({ formatId: MagicFormat.formatId, sets: MagicFormat.sets }).from(MagicFormat),
      database.select({ id: LegalityConfig.id, kind: LegalityConfig.kind, content: LegalityConfig.content }).from(LegalityConfig),
    ]);
    const formatIds = magicFormatIds.filter(formatId => formats.some(row => row.formatId === formatId));
    const migrationInput = {
      cards,
      localizations,
      parts,
      partLocalizations,
      setIds: new Set(sets.map(row => row.setId)),
      formatIds,
      formats,
    };
    const generated = buildMigration(sourceRoot, migrationInput);
    const previousVersions = [
      buildMigration(sourceRoot, migrationInput, { releaseFilteredPrints: true, groupFormatSetRules: false, includeSlugs: false }),
      buildMigration(sourceRoot, migrationInput, { releaseFilteredPrints: false, groupFormatSetRules: false, includeSlugs: false }),
    ];
    const existingState = compareExistingRows(existingRows, generated.rows);
    const previousVersion = previousVersions.find(version => compareExistingRows(existingRows, version.rows).state === 'identical');
    const recognizesPreviousVersion = existingState.state === 'conflict' && previousVersion != null;
    const hasProblems = generated.problems.unknownFormats.length > 0
      || generated.problems.invalidStatuses.length > 0
      || generated.problems.duplicateIds.length > 0
      || generated.problems.duplicateSlugs.length > 0;
    const report = {
      sourceRoot,
      mode:           dryRun ? 'dry-run' : 'write',
      ...generated.summary,
      localCards:     cards.length,
      localFormats:   formatIds.length,
      existingConfig: {
        state:     recognizesPreviousVersion ? 'previous-migration-version' : existingState.state,
        rows:      existingRows.length,
        conflicts: recognizesPreviousVersion ? [] : existingState.conflicts,
      },
      problems: generated.problems,
    };
    console.log(JSON.stringify(report, null, 2));

    if (hasProblems) {
      throw new Error('Source identities or rule data could not be fully mapped; no database changes were made.');
    }
    if (existingState.state === 'conflict' && !recognizesPreviousVersion) {
      throw new Error('Existing legality configuration is partial or different; no database changes were made.');
    }
    if (dryRun || existingState.state === 'identical') {
      return;
    }

    let writtenRows = 0;
    let updatedRows = 0;
    let removedRows = 0;
    await database.transaction(async transaction => {
      await transaction.execute(sql`LOCK TABLE magic_data.legality_config IN EXCLUSIVE MODE`);
      const current = await transaction.select({ id: LegalityConfig.id, kind: LegalityConfig.kind, content: LegalityConfig.content }).from(LegalityConfig);
      const currentState = compareExistingRows(current, generated.rows);
      if (currentState.state === 'identical') return;
      if (currentState.state === 'empty') {
        await transaction.insert(LegalityConfig).values(generated.rows);
        writtenRows = generated.rows.length;
        return;
      }

      const currentPreviousVersion = previousVersions.find(version => compareExistingRows(current, version.rows).state === 'identical');
      if (!currentPreviousVersion) {
        throw new Error('Legality configuration changed after preflight; transaction made no changes.');
      }
      const currentById = new Map(current.map(row => [row.id, row]));
      const expectedIds = new Set(generated.rows.map(row => row.id));
      for (const row of generated.rows) {
        const previous = currentById.get(row.id);
        if (!previous) {
          await transaction.insert(LegalityConfig).values(row);
          writtenRows += 1;
        } else if (previous.kind !== row.kind || canonicalJson(previous.content) !== canonicalJson(row.content)) {
          await transaction.update(LegalityConfig)
            .set({ kind: row.kind, content: row.content })
            .where(eq(LegalityConfig.id, row.id));
          updatedRows += 1;
        }
      }
      const removedIds = current.filter(row => !expectedIds.has(row.id)).map(row => row.id);
      if (removedIds.length > 0) {
        // This current-state configuration has no soft-delete metadata; obsolete migration rows must be removed atomically.
        await transaction.delete(LegalityConfig).where(inArray(LegalityConfig.id, removedIds));
        removedRows = removedIds.length;
      }
    });
    console.log(JSON.stringify({ writtenRows, updatedRows, removedRows, transaction: 'committed' }));
  } finally {
    await database.$client.end();
  }
}

await main();
