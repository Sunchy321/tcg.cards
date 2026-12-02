import { os } from '@orpc/server';
import { z } from 'zod';
import { eq, lte } from 'drizzle-orm';

import { db } from '#db/db';
import { Format } from '#schema/shared/hearthstone';
import { format } from '@tcg-cards/model/hearthstone/schema/format';

const get = os
  .route({
    method:      'GET',
    description: 'Get a format by id',
    tags:        ['Hearthstone', 'Format'],
  })
  .input(z.object({ formatId: z.string() }))
  .output(format.nullable())
  .handler(async ({ input }) => {
    const row = await db
      .select()
      .from(Format)
      .where(eq(Format.formatId, input.formatId))
      .then(rows => rows[0])
      .catch(error => {
        if (isMissingTable(error)) return undefined;
        throw error;
      });

    return row ?? null;
  });

/** Lists formats whose end date has arrived, using the same UTC day as the calculation. */
const ended = os
  .output(z.array(z.string()))
  .handler(async () => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = await db
      .select({ formatId: Format.formatId })
      .from(Format)
      .where(lte(Format.deathdate, today))
      .catch(error => {
        if (isMissingTable(error)) {
          return [];
        }
        throw error;
      });

    return rows.map(row => row.formatId);
  });

export const formatTrpc = {
  get,
  ended,
};

/** Recognizes older databases without the format table. */
function isMissingTable(error: unknown): boolean {
  if (typeof error !== 'object' || error == null) return false;
  if ('code' in error && error.code === '42P01') return true;
  if ('message' in error && typeof error.message === 'string' && error.message.includes('hearthstone.formats')) return true;
  return 'cause' in error && isMissingTable(error.cause);
}
