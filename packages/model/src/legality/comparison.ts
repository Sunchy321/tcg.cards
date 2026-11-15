import { z } from 'zod';

import { payload, statuses } from './config';
import { type Facts } from './condition';
import { ruleSlug } from './slug';

/** Normalized status values available in a Scryfall legality snapshot. */
export const scryfallStatus = z.enum(['legal', 'banned', 'unavailable', 'restricted']);

/** One exact calculated/Scryfall status pair acknowledged under a card condition. */
export const comparisonException = z.strictObject({
  id:             z.uuid(),
  slug:           ruleSlug.optional(),
  computedStatus: z.enum([...statuses.magic]),
  scryfallStatus,
  formats:        z.array(z.string().min(1)).default([]),
  payload,
});

/** Persisted Scryfall comparison exceptions. */
export const comparisonExceptionList = z.array(comparisonException)
  .transform(items => items.map(item => ({ ...item, slug: item.slug ?? `rule-${item.id.replaceAll('-', '').toLowerCase()}` })));

/** Validated Scryfall comparison exception. */
export type ComparisonException = Omit<z.output<typeof comparisonExceptionList>[number], 'formats'> & { formats?: string[] };
export type ParsedComparisonException = z.output<typeof comparisonExceptionList>[number];

/** One format included in a comparison run. */
export type ComparisonFormat = { formatId: string, formatName: string };

/** One card's calculated and external states with facts used by exception conditions. */
export type ComparisonCard = {
  cardId:   string;
  cardName: string;
  facts:    Facts;
  computed: string | Record<string, string>;
  scryfall: Record<string, string> | null;
};

/** One card/format difference shown in the report. */
export type ComparisonDifference = {
  cardId:         string;
  cardName:       string;
  formatId:       string;
  formatName:     string;
  computedStatus: string;
  scryfallStatus: string;
};

/** Counts coverage and passed comparisons while retaining every difference. */
export type ComparisonReport = {
  covered:    number;
  missing:    number;
  same:       number;
  explained:  ComparisonDifference[];
  unresolved: ComparisonDifference[];
};
