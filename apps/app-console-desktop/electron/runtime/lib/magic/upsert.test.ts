import { describe, expect, test } from 'bun:test';

import { PgDialect } from 'drizzle-orm/pg-core';

import { Card } from '@tcg-cards/db/schema/shared/magic/card';

import { upsertBatch } from './upsert';

const dialect = new PgDialect();

describe('Magic import upserts', () => {
  test('retains calculated legalities on conflict while still inserting incoming rows', async () => {
    const row = {
      cardId:     'card',
      version:    '',
      partCount:  1,
      legalities: { standard: 'legal' },
      name:       'Card',
    };
    let conflict: { set: Record<string, unknown>, where: unknown } | undefined;
    let insertedRows: unknown[] = [];
    const database = {
      insert: () => ({
        values: (values: unknown[]) => {
          insertedRows = values;
          return {
            onConflictDoUpdate: (options: { set: Record<string, unknown>, where: unknown }) => {
              conflict = options;
              return { returning: async () => [] };
            },
          };
        },
      }),
    };

    await upsertBatch(database, Card, [row], [Card.cardId, Card.version], ['cardId', 'version'], {
      preserveOnUpdate: ['legalities'],
    });

    expect(insertedRows).toEqual([row]);
    expect(conflict?.set).not.toHaveProperty('legalities');
    expect(dialect.sqlToQuery(conflict?.where as any).sql).not.toContain('legalities');
  });
});
