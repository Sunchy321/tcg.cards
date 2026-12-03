import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/server';

import { classificationPoolMissingMessage } from '@tcg-cards/shared/legality/condition';
import { classificationPoolValidationError, updateExistingClassificationPoolName } from './classification-pool-rpc';

test('returns missing-list validation as a client-visible bad request', () => {
  const error = classificationPoolValidationError(new Error(classificationPoolMissingMessage));
  expect(error).toBeInstanceOf(ORPCError);
  expect(error).toMatchObject({ code: 'BAD_REQUEST', message: classificationPoolMissingMessage });
});

test('reports a missing list instead of recreating it during a stale edit', async () => {
  const update = async () => false;
  await expect(updateExistingClassificationPoolName(update)).rejects.toMatchObject({
    code:    'NOT_FOUND',
    message: '名单已不存在，请刷新后重试。',
  });
});

test('accepts updates to an existing list', async () => {
  await expect(updateExistingClassificationPoolName(async () => true)).resolves.toBeUndefined();
});
