import { ORPCError } from '@orpc/server';

import { classificationPoolMissingMessage } from '@tcg-cards/shared/legality/condition';

/** Converts missing-list validation into a client-visible request error. */
export function classificationPoolValidationError(cause: unknown): unknown {
  if (cause instanceof Error && cause.message === classificationPoolMissingMessage) {
    return new ORPCError('BAD_REQUEST', { message: classificationPoolMissingMessage });
  }
  return cause;
}

/** Updates an existing list name and refuses to recreate a list deleted elsewhere. */
export async function updateExistingClassificationPoolName(
  update: () => Promise<boolean>,
): Promise<void> {
  if (!await update()) {
    throw new ORPCError('NOT_FOUND', { message: '名单已不存在，请刷新后重试。' });
  }
}
