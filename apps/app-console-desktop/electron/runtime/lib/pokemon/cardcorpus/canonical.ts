import { createHash } from 'node:crypto';

/** Recursively orders object keys while preserving array order for stable source hashing. */
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(item => normalize(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) {
        sorted[key] = normalize(child);
      }
    }
    return sorted;
  }
  return value;
}

/** Produces the canonical JSON text where object keys are sorted and array order is kept. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

/** Computes the lowercase hexadecimal SHA-256 of canonical JSON source content. */
export function hashJson(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}
