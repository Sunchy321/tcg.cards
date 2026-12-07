import { z } from 'zod';

import { legality } from './legality';

/** Formats covered by the Hearthstone client pool comparison. */
export const comparisonFormat = z.enum(['standard', 'wild', 'twist', 'classic', 'battlegrounds']);

/** One exact difference acknowledged by a maintainer. */
export const poolComparisonException = z.strictObject({
  cardId:         z.string().trim().min(1),
  formatId:       comparisonFormat,
  computedStatus: legality,
  clientInPool:   z.boolean(),
});

/** Locates the effective announcement behind a replayed card change. */
export const poolAnnouncementSource = z.strictObject({
  id:            z.string(),
  effectiveDate: z.string(),
  name:          z.string().optional(),
  version:       z.number().int().nullable().optional(),
});

/** One difference between the client's direct pool and the computed state. */
export const poolComparisonDifference = poolComparisonException.extend({
  cardName:     z.string(),
  formatName:   z.string(),
  announcement: poolAnnouncementSource.optional(),
});

/** Counts matches and preserves the details of every difference. */
export const poolComparisonReport = z.strictObject({
  missing:    z.number().int().nonnegative(),
  same:       z.number().int().nonnegative(),
  explained:  z.array(poolComparisonDifference),
  unresolved: z.array(poolComparisonDifference),
});

/** One supported format in the direct pool comparison. */
export type ComparisonFormat = z.infer<typeof comparisonFormat>;

/** A saved acknowledgment for one exact difference. */
export type PoolComparisonException = z.infer<typeof poolComparisonException>;

/** The source of a replayed card change. */
export type PoolAnnouncementSource = z.infer<typeof poolAnnouncementSource>;

/** The source of each effective card change, indexed by card ID. */
export type PoolAnnouncementSources = Map<string, PoolAnnouncementSource>;

/** A difference with the labels and source available to the desktop report. */
export type PoolComparisonDifference = z.infer<typeof poolComparisonDifference>;

/** The results of one or more comparison batches. */
export type PoolComparisonReport = z.infer<typeof poolComparisonReport>;

/** Identifies an exception independently of field ordering in stored JSON. */
export function poolComparisonExceptionKey(item: PoolComparisonException): string {
  return JSON.stringify([item.cardId, item.formatId, item.computedStatus, item.clientInPool]);
}
