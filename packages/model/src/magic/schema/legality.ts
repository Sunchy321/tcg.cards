import { z } from 'zod';

export const legality = z.enum([
  'banned-as-commander',
  'banned-as-companion',
  'banned-in-bo1',
  'banned',
  'game-changer',
  'legal',
  'restricted',
  'suspended',
  'unavailable',
  'score',
]).describe('legality');

export type Legality = z.infer<typeof legality>;

/** A single kebab-case qualifier for a legality status. */
export const facet = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);

/** Encodes a single format entry for storage on cards and search records. */
export function encodeLegality(entry: { status: string, score?: number | null, facet?: string }) {
  const suffix = entry.facet ? '/' + facet.parse(entry.facet) : '';
  const points = entry.status === 'score' && entry.score != null ? ':' + entry.score : '';
  return entry.status + suffix + points;
}

/** Reads an encoded legality without treating hyphens in identifiers as separators. */
export function decodeLegality(value: string) {
  const [head = '', points] = value.split(':');
  const [status = '', qualifier] = head.split('/');
  const score = status === 'score' && points && /^\d+(?:\.\d+)?$/.test(points) ? Number(points) : null;
  return { status, score, facet: qualifier };
}

/** Rules compare only the primary status. */
export function legalityStatus(value: string): string {
  return value.split(/[/:]/, 1)[0]!;
}
