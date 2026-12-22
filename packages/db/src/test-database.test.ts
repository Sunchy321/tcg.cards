import { describe, expect, test } from 'bun:test';

import { assertDisposableTestDatabase } from './test-database';

/** Builds a database stub that reports one current database name. */
function databaseNamed(name: string) {
  return {
    $client: {
      async unsafe() {
        return [{ name }];
      },
    },
  };
}

describe('disposable test database guard', () => {
  test('accepts a database whose name ends with _test', async () => {
    expect(await assertDisposableTestDatabase(databaseNamed('tcg_cards_test'))).toBe('tcg_cards_test');
  });

  test('rejects the local development database and other non-test names', async () => {
    await expect(assertDisposableTestDatabase(databaseNamed('local'))).rejects.toThrow('_test');
    await expect(assertDisposableTestDatabase(databaseNamed('tcg_cards_local_dev'))).rejects.toThrow('_test');
    await expect(assertDisposableTestDatabase(databaseNamed(''))).rejects.toThrow('_test');
  });
});
