import { comparisonFormat, poolComparisonException, poolComparisonExceptionKey, type PoolComparisonException, type ComparisonFormat, type PoolAnnouncementSource, type PoolComparisonReport } from '@tcg-cards/model/hearthstone/schema/legality-comparison';
import { and, asc, eq } from 'drizzle-orm';

import { LegalityConfig } from '@tcg-cards/db/schema/local/hearthstone';
import { legality } from '@tcg-cards/model/hearthstone/schema/legality';

import type { LocalDb } from '../hearthstone/hsdata-local-db';
import type { BatchCard, FormatFacts, LegalitiesValue } from './bulk';
import type { BattlegroundsPoolTagRow } from './hearthstone-pool-facts';

const battlegroundsMarkers = {
  minion: 'IS_BACON_POOL_MINION',
  spell:  'IS_BACON_POOL_SPELL',
  hero:   'BACON_HERO_CAN_BE_DRAFTED',
} as const;

/** Boolean client tags whose absence must remain distinguishable from an explicit zero. */
export const hearthstoneClientMarkerNames = ['COLLECTIBLE', ...Object.values(battlegroundsMarkers)];

/** The explicit markers for one imported card in one build. */
type ClientMarkers = Record<string, boolean>;

/** Stores only explicit boolean markers on the entity itself. */
export function hearthstoneClientMarkers(rows: BattlegroundsPoolTagRow[]): Map<string, ClientMarkers> {
  const markers = new Map<string, ClientMarkers>();
  for (const { cardId, tagName, tagValue, isReferenceTag } of rows) {
    if (isReferenceTag || tagName == null || !hearthstoneClientMarkerNames.includes(tagName) || (tagValue !== 0 && tagValue !== 1)) {
      continue;
    }
    const values = markers.get(cardId) ?? {};
    values[tagName] = tagValue === 1;
    markers.set(cardId, values);
  }
  return markers;
}

/** Resolves base pool eligibility when the selected patch contains an applicable client marker. */
export function hearthstoneClientPool(
  format: ComparisonFormat,
  entity: { type: string, set: string } | undefined,
  markers?: ClientMarkers,
  sets?: readonly string[] | null,
): boolean | undefined {
  if (entity == null || markers == null) {
    return undefined;
  }
  if (format === 'battlegrounds') {
    const marker = Object.hasOwn(battlegroundsMarkers, entity.type)
      ? battlegroundsMarkers[entity.type as keyof typeof battlegroundsMarkers]
      : undefined;
    return marker == null ? undefined : markers[marker];
  }
  if (markers.COLLECTIBLE == null || sets == null) {
    return undefined;
  }
  return markers.COLLECTIBLE && sets.includes(entity.set);
}

/** Chooses the same terminal or latest build as the legality calculator for each compared format. */
export function hearthstoneComparisonBuilds(
  formats: string[],
  terminalBuilds: Record<string, number>,
  latestBuild?: number,
): Map<ComparisonFormat, number | undefined> {
  const builds = new Map<ComparisonFormat, number | undefined>();
  for (const format of comparisonFormat.options) {
    if (formats.includes(format)) {
      builds.set(format, terminalBuilds[format] ?? latestBuild);
    }
  }
  return builds;
}

/** Reads each format's client eligibility from the card entity and markers at that build. */
export function hearthstoneCardClientPool(
  cardId: string,
  entities: { version: number[], set: string, type: string }[],
  builds: ReadonlyMap<ComparisonFormat, number | undefined>,
  markersByBuild: ReadonlyMap<number, ReadonlyMap<string, ClientMarkers>>,
  setsByFormat?: FormatFacts['formatSets'],
): BatchCard['hearthstoneClientPool'] {
  return Object.fromEntries([...builds].map(([format, build]) => [
    format,
    build == null
      ? undefined
      : hearthstoneClientPool(
        format,
        entities.find(entity => entity.version.includes(build)),
        markersByBuild.get(build)?.get(cardId),
        setsByFormat?.[format],
      ),
  ]));
}

/** Starts a report before any selected card and format have been compared. */
export function emptyHearthstoneComparison(): PoolComparisonReport {
  return { missing: 0, same: 0, explained: [], unresolved: [] };
}

/** Combines bounded reports without changing their row order. */
export function appendHearthstoneComparison(target: PoolComparisonReport, page: PoolComparisonReport): void {
  target.missing += page.missing;
  target.same += page.same;
  target.explained.push(...page.explained);
  target.unresolved.push(...page.unresolved);
}

/** Statuses that intentionally differ from "the client lists this card in the pool". */
const restrictedStatuses = new Set(['banned', 'banned_in_card_pool', 'banned_in_deck', 'minor', 'cosmetic', 'score']);

/** Reads the replayed status, its source, and whether the card's mechanic is currently enabled. */
export type PoolDiffResolution = {
  status?: string;
  source?: PoolAnnouncementSource;
  active?: boolean;
};

/** Compares direct entry and keeps the computed status on every difference. */
export function compareHearthstonePool(
  card: BatchCard,
  legalities: LegalitiesValue,
  formats: { formatId: ComparisonFormat, formatName: string }[],
  exceptions: ReadonlySet<string>,
  resolve: (format: ComparisonFormat, clientInPool: boolean) => PoolDiffResolution,
): PoolComparisonReport {
  const report = emptyHearthstoneComparison();
  for (const { formatId, formatName } of formats) {
    const clientInPool = card.hearthstoneClientPool?.[formatId];
    if (clientInPool == null) {
      report.missing++;
      continue;
    }
    const computed = legality.safeParse(typeof legalities === 'string' ? legalities : legalities[formatId]);
    if (!computed.success) {
      report.missing++;
      continue;
    }
    const resolution = resolve(formatId, clientInPool);
    // A mechanic that is switched off makes its content unobtainable, so a stale
    // client pool marker must not be read as "the client expects this card to be legal".
    const expectedInPool = resolution.active === false ? false : clientInPool;
    if (expectedInPool === (computed.data === 'legal')) {
      report.same++;
      continue;
    }

    const difference = { cardId: card.cardId, cardName: card.name, formatId, formatName, computedStatus: computed.data, clientInPool };
    // An announcement explains a difference only when it carries a restriction
    // status; a plain pool status that contradicts the client stays unresolved.
    if (resolution.source != null && resolution.status != null && restrictedStatuses.has(resolution.status)) {
      report.explained.push({ ...difference, announcement: resolution.source });
    } else if (exceptions.has(poolComparisonExceptionKey(difference))) {
      report.explained.push(difference);
    } else {
      report.unresolved.push(difference);
    }
  }
  return report;
}

const comparisonExceptionKind = 'pool_comparison_exception';

/** Lists saved Hearthstone exceptions without reading the conditions or format scope. */
export async function readPoolComparisonExceptions(db: LocalDb): Promise<PoolComparisonException[]> {
  const rows = await db.select({ content: LegalityConfig.content }).from(LegalityConfig)
    .where(eq(LegalityConfig.kind, comparisonExceptionKind))
    .orderBy(asc(LegalityConfig.id));
  return rows.map(row => poolComparisonException.parse(row.content));
}

/** Saves a single exact acknowledgment, allowing a repeated request. */
export async function addPoolComparisonException(db: LocalDb, item: PoolComparisonException): Promise<void> {
  await db.insert(LegalityConfig)
    .values({ id: `pool-comparison:${poolComparisonExceptionKey(item)}`, kind: comparisonExceptionKind, content: item })
    .onConflictDoNothing();
}

/** Withdraws one acknowledgment without editing the computed card state. */
export async function removePoolComparisonException(db: LocalDb, item: PoolComparisonException): Promise<void> {
  await db.delete(LegalityConfig).where(and(
    eq(LegalityConfig.id, `pool-comparison:${poolComparisonExceptionKey(item)}`),
    eq(LegalityConfig.kind, comparisonExceptionKind),
  ));
}
