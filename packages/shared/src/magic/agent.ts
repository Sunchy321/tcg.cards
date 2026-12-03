import { z } from 'zod';

import { evidenceBundle } from '@tcg-cards/model/magic/schema/agent';

/** Builds a narrowed agent tool result schema from its data schema. */
export function toolResultOf<T extends z.ZodType>(dataSchema: T) {
  return z.strictObject({
    data:     dataSchema,
    evidence: evidenceBundle,
  });
}
