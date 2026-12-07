import { inArray } from 'drizzle-orm';

import { Entity, Patch } from '@tcg-cards/db/schema/local/hearthstone';

import type { LocalDb } from '../hearthstone/hsdata-local-db';

/** Resolves the set a card belonged to on a given calendar date. */
export type CardSetLookup = (cardId: string, date: string) => string | undefined;

/** One card revision and the builds where it was in effect. */
type CardSetRevision = {
  set:     string;
  version: number[];
};

/**
 * Builds a date-aware card→set lookup from imported entity revisions. The
 * announcement replay uses it to decide whether a per-card legal override was
 * tied to a set that later left the format, and whether the card has since
 * moved to another set.
 */
export async function loadCardSetLookup(
  database: LocalDb,
  cardIds: readonly string[],
  trackQuery: () => void = () => {},
): Promise<CardSetLookup> {
  if (cardIds.length === 0) {
    return () => undefined;
  }

  trackQuery();
  const [patches, rows] = await Promise.all([
    database.select({ buildNumber: Patch.buildNumber, releaseDate: Patch.releaseDate }).from(Patch),
    database.select({ cardId: Entity.cardId, set: Entity.set, version: Entity.version })
      .from(Entity)
      .where(inArray(Entity.cardId, [...cardIds])),
  ]);
  const builds = patches
    .filter((patch): patch is { buildNumber: number, releaseDate: string } => (patch.releaseDate ?? '').length > 0)
    .sort((left, right) => left.releaseDate.localeCompare(right.releaseDate) || left.buildNumber - right.buildNumber);

  const revisionsByCard = new Map<string, CardSetRevision[]>();
  for (const row of rows) {
    const revisions = revisionsByCard.get(row.cardId) ?? [];
    revisions.push({ set: row.set, version: row.version });
    revisionsByCard.set(row.cardId, revisions);
  }
  for (const revisions of revisionsByCard.values()) {
    revisions.sort((left, right) => (left.version.at(-1) ?? 0) - (right.version.at(-1) ?? 0));
  }

  /** Latest build released on or before the date, or the earliest build. */
  const buildAt = (date: string): number | undefined => {
    let candidate: number | undefined;
    for (const patch of builds) {
      if (patch.releaseDate > date) {
        break;
      }
      candidate = patch.buildNumber;
    }
    return candidate ?? builds[0]?.buildNumber;
  };

  return (cardId, date) => {
    const build = buildAt(date);
    const revisions = revisionsByCard.get(cardId);
    if (build == null || revisions == null) {
      return undefined;
    }
    const exact = revisions.find(revision => revision.version.includes(build));
    if (exact != null) {
      return exact.set;
    }
    // No revision lists that build; fall back to the newest one before it. An
    // announcement can predate the first imported revision (release-day entries
    // often do), so use the earliest revision's set rather than losing the card.
    let fallback: CardSetRevision | undefined;
    for (const revision of revisions) {
      const latest = revision.version.at(-1);
      if (latest != null && latest <= build) {
        fallback = revision;
      }
    }
    return fallback?.set ?? revisions[0]?.set;
  };
}
